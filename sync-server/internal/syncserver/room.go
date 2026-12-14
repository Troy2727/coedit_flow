package syncserver

import (
	"context"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// room puts one session's changes in order. Its lock is held while a change is numbered,
// saved and handed to everyone's outbox, which is what gives every client the same order.
type room struct {
	id     string
	store  *Store
	limits limits
	refs   int // guarded by Server.mu

	mu      sync.Mutex
	loaded  bool
	state   roomState
	bytes   int64 // size of all saved changes
	clients map[*client]struct{}
}

var errAheadOfServer = errors.New("client has changes the server does not")

// load reads the room's saved state the first time it is needed. Call with mu held.
func (r *room) load() error {
	if r.loaded {
		return nil
	}
	st, err := r.store.roomState(context.Background(), r.id)
	if err != nil {
		return err
	}
	bytes, err := r.store.size(context.Background(), r.id)
	if err != nil {
		return err
	}
	r.state, r.bytes, r.loaded = st, bytes, true
	return nil
}

// join adds the client once it is close enough to up to date. Reading the last missed
// changes and joining happen under one lock, so nothing can be saved in between and be
// missed or sent twice. When joined is false, send the page and call again.
func (r *room) join(c *client, after int64, pageSize int) (page []Update, joined bool, st roomState, err error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if err := r.load(); err != nil {
		return nil, false, st, err
	}
	if after > r.state.seq {
		return nil, false, st, errAheadOfServer
	}
	page, more, err := r.store.updatesAfter(context.Background(), r.id, after, pageSize)
	if err != nil || more {
		return page, false, st, err
	}
	r.clients[c] = struct{}{}
	return page, true, r.state, nil
}

func (r *room) leave(c *client) {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.clients, c)
}

// update saves a change, then acks it to its sender and sends it to everyone else.
func (r *room) update(c *client, id string, data []byte) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, here := r.clients[c]; !here {
		return // disconnected a moment ago; they will resend it when they reconnect
	}
	if !c.claims.canEdit() {
		r.send(c, encode(errorMessage{Type: "error", Code: "read_only", Message: "You can watch this session but not edit it.", ID: id}))
		return
	}
	ctx := context.Background() // finish saving even if the sender disconnects
	seq, err := r.store.seqOf(ctx, r.id, id)
	if err != nil {
		r.storageFailed(err)
		return
	}
	if seq > 0 { // a resend: the ack got lost, not the change
		r.send(c, encode(ackMessage{Type: "ack", ID: id, Seq: seq}))
		return
	}
	if r.state.endedAt != 0 {
		r.send(c, encode(errorMessage{Type: "error", Code: "ended", Message: "This session has ended.", ID: id}))
		return
	}
	if r.state.seq >= r.limits.roomChanges || r.bytes+int64(len(data)) > r.limits.roomBytes {
		r.send(c, encode(errorMessage{Type: "error", Code: "full", Message: "This session has reached its size limit.", ID: id}))
		return
	}
	u := Update{Seq: r.state.seq + 1, ID: id, User: c.claims.User, Name: c.claims.Name, At: r.now(), Data: data}
	if err := r.store.append(ctx, r.id, u); err != nil {
		r.storageFailed(err)
		return
	}
	r.state.seq, r.state.lastAt = u.Seq, u.At
	r.bytes += int64(len(data))
	r.broadcast(c, encodeUpdate(u))
	r.send(c, encode(ackMessage{Type: "ack", ID: id, Seq: u.Seq}))
}

// awareness passes on a cursor position. It is never saved, and skipped for anyone behind.
func (r *room) awareness(from *client, data []byte) {
	msg := encode(awarenessMessage{Type: "awareness", Data: data})
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.state.endedAt != 0 {
		return
	}
	for c := range r.clients {
		if c != from {
			c.out.pushIfRoom(msg)
		}
	}
}

// end locks the session for good. Calling it again returns the first time.
func (r *room) end() (at int64, err error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if err := r.load(); err != nil {
		return 0, err
	}
	if r.state.endedAt != 0 {
		return r.state.endedAt, nil
	}
	at = r.now()
	if err := r.store.end(context.Background(), r.id, at); err != nil {
		r.storageFailed(err)
		return 0, err
	}
	r.state.endedAt = at
	r.broadcast(nil, encode(endedMessage{Type: "ended", At: at}))
	return at, nil
}

// erase deletes everything the session saved and sends everyone away. Doing it again is harmless.
func (r *room) erase() error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if err := r.store.erase(context.Background(), r.id, r.now()); err != nil {
		r.storageFailed(err)
		return err
	}
	r.loaded = false
	r.dropAll(closeDeleted, "session deleted")
	return nil
}

func (r *room) disconnectAll(code websocket.StatusCode, reason string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.dropAll(code, reason)
}

// The methods below are called with mu held.

func (r *room) now() int64 { return max(time.Now().UnixMilli(), r.state.lastAt) }

func (r *room) broadcast(except *client, msg []byte) {
	for c := range r.clients {
		if c != except {
			r.send(c, msg)
		}
	}
}

func (r *room) send(c *client, msg []byte) {
	if !c.out.push(msg) {
		slog.Warn("client too slow, disconnecting", "room", r.id, "user", c.claims.User)
		delete(r.clients, c)
		c.out.close(closeTooSlow, "too slow")
	}
}

func (r *room) dropAll(code websocket.StatusCode, reason string) {
	for c := range r.clients {
		c.out.close(code, reason)
	}
	clear(r.clients)
}

// storageFailed starts the room over. After a failed write we can't be sure what reached
// the disk, so everyone reconnects and catches up from what is really there.
func (r *room) storageFailed(err error) {
	slog.Error("storage failed", "room", r.id, "error", err)
	r.loaded = false
	r.dropAll(websocket.StatusInternalError, "storage failed")
}
