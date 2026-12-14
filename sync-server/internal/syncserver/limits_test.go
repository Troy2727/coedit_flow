package syncserver

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestTypingTooFastIsSlowedDownButNothingIsLost(t *testing.T) {
	h := start(t, "", func(l *limits) { l.messageRate, l.messageBurst = 50, 5 })
	tabs := make([]*peer, 2) // two tabs of one person share the limit
	for i := range tabs {
		tabs[i], _, _ = h.join("a", RoleEditor, 0)
	}
	const each = 20
	began := time.Now()
	for n := range each {
		for i, p := range tabs {
			p.update(fmt.Sprintf("%d-%d", i, n), "x")
		}
	}
	for _, p := range tabs {
		for range 2 * each { // own acks, and the other tab's changes
			if m := p.next(); m.Type != "ack" && m.Type != "update" {
				t.Fatalf("%+v", m)
			}
		}
	}
	// 40 messages, 5 at once and then 50 a second
	if took := time.Since(began); took < 600*time.Millisecond {
		t.Errorf("40 messages took only %v", took)
	}
	if n := len(h.history(1000)); n != 2*each {
		t.Errorf("%d saved, want %d", n, 2*each)
	}
}

// joinsEventually waits for the server to notice that someone left.
func (h *harness) joinsEventually(user string) {
	h.t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		p := h.dial()
		p.send(map[string]any{"type": "hello", "token": pass(claims(user, RoleEditor)), "lastSeq": 0})
		if m, err := p.read(); err == nil && m.Type == "ready" {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	h.t.Errorf("%s can't join after someone left", user)
}

func (h *harness) expectFull(user string) {
	h.t.Helper()
	p := h.dial()
	p.send(map[string]any{"type": "hello", "token": pass(claims(user, RoleEditor)), "lastSeq": 0})
	p.expectClose(closeFull)
}

func TestOnePersonCanOnlyOpenSoManyConnections(t *testing.T) {
	h := start(t, "", func(l *limits) { l.personConnections = 2 })
	first, _, _ := h.join("a", RoleEditor, 0)
	h.join("a", RoleEditor, 0)
	h.expectFull("a")
	h.join("b", RoleEditor, 0) // others are not affected
	first.conn.CloseNow()
	h.joinsEventually("a")
}

func TestRoomCanOnlyHoldSoManyConnections(t *testing.T) {
	h := start(t, "", func(l *limits) { l.roomConnections = 2 })
	first, _, _ := h.join("a", RoleEditor, 0)
	h.join("b", RoleEditor, 0)
	h.expectFull("c")
	h.server.mu.Lock()
	if n := len(h.server.people); n != 2 {
		t.Errorf("%d people in memory, want only those who got in", n)
	}
	h.server.mu.Unlock()
	first.conn.CloseNow()
	h.joinsEventually("c")
}

func TestServerCanOnlyHoldSoManyConnections(t *testing.T) {
	h := start(t, "", func(l *limits) { l.connections = 2 })
	first, _, _ := h.join("a", RoleEditor, 0)
	h.dial() // counts before it says who it is
	url := "ws" + strings.TrimPrefix(h.http.URL, "http") + "/rooms/room/ws"
	_, res, err := websocket.Dial(testContext(t), url, nil)
	if err == nil || res == nil || res.StatusCode != 503 {
		t.Fatalf("third connection: %v", err)
	}
	first.conn.CloseNow()
	for deadline := time.Now().Add(5 * time.Second); ; time.Sleep(10 * time.Millisecond) {
		conn, _, err := websocket.Dial(testContext(t), url, nil)
		if err == nil {
			conn.CloseNow()
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("still full after someone left")
		}
	}
}

func TestSessionCanOnlyGrowSoBig(t *testing.T) {
	for name, tweak := range map[string]func(*limits){
		"changes": func(l *limits) { l.roomChanges = 2 },
		"bytes":   func(l *limits) { l.roomBytes = 10 },
	} {
		t.Run(name, func(t *testing.T) {
			h := start(t, "", tweak)
			a, _, _ := h.join("a", RoleEditor, 0)
			for _, id := range []string{"1", "2"} {
				a.update(id, "12345")
				a.expect("ack")
			}
			check := func(p *peer) {
				t.Helper()
				p.update("3", "x")
				if m := p.expect("error"); m.Code != "full" || m.ID != "3" {
					t.Errorf("%+v", m)
				}
				p.update("2", "12345") // already saved, so a resend is still confirmed
				if m := p.expect("ack"); m.Seq != 2 {
					t.Errorf("%+v", m)
				}
			}
			check(a)
			a.conn.CloseNow() // so the server doesn't wait for them to hang up
			h.stop()
			h = start(t, h.db, tweak) // the size is counted again after a restart
			b, _, _ := h.join("b", RoleEditor, 2)
			check(b)
			if n := len(h.history(1000)); n != 2 {
				t.Errorf("%d saved, want 2", n)
			}
		})
	}
}

func TestDeletedSessionIsGoneForGood(t *testing.T) {
	h := start(t, "", nil)
	owner, _, _ := h.join("o", RoleOwner, 0)
	guest, _, _ := h.join("g", RoleEditor, 0)
	owner.update("secret", "x")
	owner.expect("ack")
	guest.expect("update")
	other := Update{Seq: 1, ID: "kept", User: "u", Name: "U", At: 1, Data: []byte("x")}
	if err := h.store.append(t.Context(), "other", other); err != nil {
		t.Fatal(err)
	}

	for _, role := range []string{RoleEditor, RoleViewer} {
		if status, _, _ := h.request("DELETE", "/rooms/room", pass(claims("g", role)), ""); status != 403 {
			t.Errorf("%s: %d", role, status)
		}
	}
	if status, _, _ := h.request("DELETE", "/rooms/other", pass(claims("o", RoleOwner)), ""); status != 403 {
		t.Errorf("with a pass for another room: %d", status)
	}
	if status, _, _ := h.request("DELETE", "/rooms/room", "", ""); status != 401 {
		t.Errorf("without a pass: %d", status)
	}
	if n := len(h.history(1000)); n != 1 {
		t.Fatalf("%d saved after refused deletes, want 1", n)
	}

	for range 2 { // doing it twice is harmless
		if status, _, body := h.request("DELETE", "/rooms/room", pass(claims("o", RoleOwner)), ""); status != 204 {
			t.Fatalf("delete: %d %s", status, body)
		}
	}
	owner.expectClose(closeDeleted)
	guest.expectClose(closeDeleted)

	checkGone := func(when string) {
		t.Helper()
		// A browser that still has the code reconnects, and must not be able to put it back
		p := h.dial()
		p.send(map[string]any{"type": "hello", "token": pass(claims("g", RoleEditor)), "lastSeq": 1})
		if m := p.expect("error"); m.Code != "ahead_of_server" {
			t.Errorf("%s: %+v", when, m)
		}
		p, missed, ready := h.join("g", RoleEditor, 0)
		if len(missed) != 0 || !ready.Ended {
			t.Errorf("%s: missed %+v, ready %+v", when, missed, ready)
		}
		p.update("everything", "x")
		if m := p.expect("error"); m.Code != "ended" {
			t.Errorf("%s: %+v", when, m)
		}
		if n := len(h.history(1000)); n != 0 {
			t.Errorf("%s: %d changes left", when, n)
		}
		p.conn.CloseNow()
	}
	checkGone("after deleting")
	h.stop()
	h = start(t, h.db, nil)
	checkGone("after a restart")

	_, _, body := h.request("GET", "/rooms/other/history", pass(Claims{Room: "other", User: "o", Role: RoleOwner, Exp: time.Now().Add(time.Minute).Unix()}), "")
	var page struct{ Updates []Update }
	if err := json.Unmarshal([]byte(body), &page); err != nil || len(page.Updates) != 1 {
		t.Errorf("the other session lost its changes: %s", body)
	}
}

// Deleting while someone types must leave nothing behind.
func TestNothingIsSavedAfterDeleting(t *testing.T) {
	h := start(t, "", nil)
	p, _, _ := h.join("a", RoleOwner, 0)
	go func() {
		for n := 0; ; n++ {
			raw, _ := json.Marshal(map[string]any{"type": "update", "id": fmt.Sprint(n), "data": []byte("x")})
			if p.conn.Write(t.Context(), websocket.MessageText, raw) != nil {
				return
			}
		}
	}()
	for range 20 {
		p.expect("ack")
	}
	if status, _, _ := h.request("DELETE", "/rooms/room", pass(claims("a", RoleOwner)), ""); status != 204 {
		t.Fatalf("delete: %d", status)
	}
	p.expectClose(closeDeleted)
	if n := len(h.history(1000)); n != 0 {
		t.Errorf("%d changes left", n)
	}
}
