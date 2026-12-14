package syncserver

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"time"

	"github.com/coder/websocket"
	"golang.org/x/time/rate"
)

type client struct {
	conn   *websocket.Conn
	claims Claims
	out    *outbox
	pace   *rate.Limiter // shared by all of this person's connections
}

var errTooBig = errors.New("message too big")

func (s *Server) handleSocket(w http.ResponseWriter, req *http.Request) {
	if !s.begin() {
		http.Error(w, "full or shutting down", http.StatusServiceUnavailable)
		return
	}
	defer s.finish()

	// withOrigin has already checked the origin, more strictly than the library would.
	conn, err := websocket.Accept(w, req, &websocket.AcceptOptions{InsecureSkipVerify: true})
	if err != nil {
		return // Accept has answered the request
	}
	defer conn.CloseNow()
	conn.SetReadLimit(-1) // readMessage has its own limit, so we can choose the close code

	roomID := req.PathValue("room")
	claims, lastSeq, ok := s.hello(conn, roomID)
	if !ok {
		return
	}
	r, p, ok := s.enter(claims)
	if !ok {
		conn.Close(closeFull, "too many connections")
		return
	}
	defer s.leave(r, claims.User)

	c := &client{conn: conn, claims: claims, out: newOutbox(s.limits.outboxMessages, s.limits.outboxBytes), pace: p.pace}
	if !s.catchUp(r, c, lastSeq) {
		return
	}
	defer r.leave(c)

	writerDone := make(chan struct{})
	go func() {
		defer close(writerDone)
		s.writeLoop(c)
	}()
	go s.keepAlive(c, writerDone)

	code, reason := s.readLoop(r, c)
	c.out.close(code, reason)
	<-writerDone
}

// hello waits for the first message and checks the pass in it.
func (s *Server) hello(conn *websocket.Conn, roomID string) (claims Claims, lastSeq int64, ok bool) {
	// Not a context deadline: that would cut the connection without sending a close code.
	timer := time.AfterFunc(s.limits.helloTimeout, func() { conn.Close(closeNoHello, "no hello") })
	raw, err := s.readMessage(conn, s.limits.helloBytes)
	if !timer.Stop() {
		return claims, 0, false
	}
	if errors.Is(err, errTooBig) {
		conn.Close(closeTooBig, "message too big")
		return claims, 0, false
	}
	if err != nil {
		return claims, 0, false
	}
	var msg inbound
	if err := json.Unmarshal(raw, &msg); err != nil || msg.Type != "hello" || msg.LastSeq < 0 {
		conn.Close(closeNoHello, "the first message must be a hello")
		return claims, 0, false
	}
	claims, err = verifyToken(s.secret, msg.Token, time.Now())
	if err != nil {
		conn.Close(closeBadToken, err.Error())
		return claims, 0, false
	}
	if claims.Room != roomID {
		conn.Close(closeWrongRoom, "this pass is for another room")
		return claims, 0, false
	}
	return claims, msg.LastSeq, true
}

// catchUp sends everything the client missed and adds it to the room. It writes straight to
// the connection, because a long history would overflow the outbox.
func (s *Server) catchUp(r *room, c *client, after int64) bool {
	fail := func(err error) bool {
		if errors.Is(err, errAheadOfServer) {
			s.write(c.conn, encode(errorMessage{Type: "error", Code: "ahead_of_server", Message: "Reconnect with lastSeq 0 and send your changes again."}))
			c.conn.Close(websocket.StatusPolicyViolation, "lastSeq is ahead of the server")
			return false
		}
		slog.Error("catch up failed", "room", r.id, "error", err)
		c.conn.Close(websocket.StatusInternalError, "could not load the session")
		return false
	}
	send := func(page []Update) bool {
		for _, u := range page {
			if s.write(c.conn, encodeUpdate(u)) != nil {
				return false
			}
			after = u.Seq
		}
		return true
	}
	// Most of a long history goes out here, without holding up the room.
	for more := true; more; {
		var page []Update
		var err error
		page, more, err = s.store.updatesAfter(s.ctx, r.id, after, s.limits.pageSize)
		if err != nil {
			return fail(err)
		}
		if !send(page) {
			return false
		}
	}
	for {
		page, joined, st, err := r.join(c, after, s.limits.pageSize)
		if err != nil {
			return fail(err)
		}
		if !send(page) {
			r.leave(c)
			return false
		}
		if joined {
			ready := readyMessage{Type: "ready", Seq: st.seq, Role: c.claims.Role, Ended: st.endedAt != 0}
			if s.write(c.conn, encode(ready)) != nil {
				r.leave(c)
				return false
			}
			return true
		}
	}
}

// readLoop handles messages until the connection ends, and says how it should be closed.
func (s *Server) readLoop(r *room, c *client) (websocket.StatusCode, string) {
	for {
		c.out.waitForSpace()
		// Someone too fast is slowed down, not refused, so none of their changes are lost.
		if c.pace.Wait(s.ctx) != nil {
			return websocket.StatusServiceRestart, "server restarting"
		}
		raw, err := s.readMessage(c.conn, s.limits.messageBytes)
		if errors.Is(err, errTooBig) {
			return closeTooBig, "message too big"
		}
		if err != nil {
			return websocket.StatusNormalClosure, ""
		}
		var msg inbound
		err = json.Unmarshal(raw, &msg)
		switch {
		case err == nil && msg.Type == "update" && msg.ID != "" && len(msg.ID) <= 64 && len(msg.Data) > 0:
			r.update(c, msg.ID, msg.Data)
		case err == nil && msg.Type == "awareness" && len(msg.Data) > 0:
			r.awareness(c, msg.Data)
		default:
			c.out.push(encode(errorMessage{Type: "error", Code: "bad_message", Message: "The server did not understand that message.", ID: msg.ID}))
		}
	}
}

func (s *Server) readMessage(conn *websocket.Conn, maxBytes int) ([]byte, error) {
	_, reader, err := conn.Reader(s.ctx)
	if err != nil {
		return nil, err
	}
	raw, err := io.ReadAll(io.LimitReader(reader, int64(maxBytes)+1))
	if err != nil {
		return nil, err
	}
	if len(raw) > maxBytes {
		return nil, errTooBig
	}
	return raw, nil
}

// writeLoop is the only place that writes to a joined client, including its close message.
func (s *Server) writeLoop(c *client) {
	for {
		if closed, code, reason := c.out.closing(); closed {
			c.conn.Close(code, reason)
			return
		}
		msg := c.out.pop()
		if msg == nil {
			<-c.out.wake
			continue
		}
		if s.write(c.conn, msg) != nil {
			c.out.close(websocket.StatusNormalClosure, "")
			c.conn.CloseNow() // makes readLoop return
			return
		}
	}
}

func (s *Server) write(conn *websocket.Conn, msg []byte) error {
	ctx, cancel := context.WithTimeout(s.ctx, s.limits.writeTimeout)
	defer cancel()
	return conn.Write(ctx, websocket.MessageText, msg)
}

// keepAlive notices connections that died without saying so, such as a closed laptop.
func (s *Server) keepAlive(c *client, done <-chan struct{}) {
	ticker := time.NewTicker(s.limits.pingEvery)
	defer ticker.Stop()
	for {
		select {
		case <-done:
			return
		case <-ticker.C:
			ctx, cancel := context.WithTimeout(s.ctx, s.limits.writeTimeout)
			err := c.conn.Ping(ctx)
			cancel()
			if err != nil {
				c.conn.CloseNow()
				return
			}
		}
	}
}
