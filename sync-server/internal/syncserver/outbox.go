package syncserver

import (
	"sync"

	"github.com/coder/websocket"
)

// outbox holds messages waiting to go to one client. Adding never blocks, so one slow
// person cannot hold up the room: when their outbox is full they are disconnected, and
// they catch up from the saved changes when they reconnect.
type outbox struct {
	maxMessages, maxBytes int

	mu       sync.Mutex
	messages [][]byte
	bytes    int
	closed   bool
	code     websocket.StatusCode
	reason   string

	wake  chan struct{} // holds at most one signal
	space *sync.Cond    // signalled when the outbox empties to half, or closes
}

func newOutbox(maxMessages, maxBytes int) *outbox {
	o := &outbox{maxMessages: maxMessages, maxBytes: maxBytes, wake: make(chan struct{}, 1)}
	o.space = sync.NewCond(&o.mu)
	return o
}

// push queues a message. It reports false when the client is too far behind.
func (o *outbox) push(msg []byte) bool {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.closed {
		return true
	}
	if len(o.messages) >= o.maxMessages || o.bytes+len(msg) > o.maxBytes {
		return false
	}
	o.messages = append(o.messages, msg)
	o.bytes += len(msg)
	o.signal()
	return true
}

// pushIfRoom queues a message that may be lost, such as a cursor position. It leaves half
// the outbox free for changes.
func (o *outbox) pushIfRoom(msg []byte) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.closed || o.halfFull() {
		return
	}
	o.messages = append(o.messages, msg)
	o.bytes += len(msg)
	o.signal()
}

// close drops whatever is waiting and tells the writer to hang up. Only the first call counts.
func (o *outbox) close(code websocket.StatusCode, reason string) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.closed {
		return
	}
	o.closed, o.code, o.reason = true, code, reason
	o.messages, o.bytes = nil, 0
	o.space.Broadcast()
	o.signal()
}

// waitForSpace blocks while the outbox is half full. Waiting here before reading a client's
// next message means a burst from them can't fill their own outbox with our replies.
func (o *outbox) waitForSpace() {
	o.mu.Lock()
	defer o.mu.Unlock()
	for !o.closed && o.halfFull() {
		o.space.Wait()
	}
}

func (o *outbox) halfFull() bool {
	return len(o.messages) >= o.maxMessages/2 || o.bytes >= o.maxBytes/2
}

// pop removes the oldest message. It returns nil when nothing is waiting or the outbox is closed.
func (o *outbox) pop() []byte {
	o.mu.Lock()
	defer o.mu.Unlock()
	if len(o.messages) == 0 {
		return nil
	}
	msg := o.messages[0]
	o.messages[0] = nil
	o.messages = o.messages[1:]
	o.bytes -= len(msg)
	if !o.halfFull() {
		o.space.Broadcast()
	}
	return msg
}

func (o *outbox) closing() (closed bool, code websocket.StatusCode, reason string) {
	o.mu.Lock()
	defer o.mu.Unlock()
	return o.closed, o.code, o.reason
}

func (o *outbox) signal() {
	select {
	case o.wake <- struct{}{}:
	default:
	}
}
