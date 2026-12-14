package syncserver

import (
	"context"
	crand "crypto/rand"
	"encoding/json"
	"fmt"
	"io"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
)

const testOrigin = "https://livedocs.example"

// Made fresh for every run, so there is no secret in the code
var testSecret = crand.Text() + crand.Text()

type harness struct {
	t      *testing.T
	db     string
	store  *Store
	server *Server
	http   *httptest.Server
}

func start(t *testing.T, db string, tweak func(*limits)) *harness {
	t.Helper()
	if db == "" {
		db = filepath.Join(t.TempDir(), "sync.db")
	}
	store, err := OpenStore(db)
	if err != nil {
		t.Fatal(err)
	}
	s := New(store, []byte(testSecret), []string{testOrigin})
	if tweak != nil {
		tweak(&s.limits)
	}
	h := &harness{t: t, db: db, store: store, server: s, http: httptest.NewServer(s.Handler())}
	t.Cleanup(h.stop)
	return h
}

func (h *harness) stop() {
	h.server.Close()
	h.http.Close()
	h.store.Close()
}

func claims(user, role string) Claims {
	return Claims{Room: "room", User: user, Name: "Name " + user, Color: "#7C3AED", Role: role, Exp: time.Now().Add(time.Minute).Unix()}
}

func pass(c Claims) string {
	token, err := SignToken([]byte(testSecret), c)
	if err != nil {
		panic(err)
	}
	return token
}

// message has every field the server can send.
type message struct {
	Type, ID, User, Name, Code, Role string
	Seq, At                          int64
	Data                             []byte
	Ended                            bool
}

type peer struct {
	t    *testing.T
	conn *websocket.Conn
}

func testContext(t *testing.T) context.Context {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	t.Cleanup(cancel)
	return ctx
}

func (h *harness) dial() *peer {
	h.t.Helper()
	url := "ws" + strings.TrimPrefix(h.http.URL, "http") + "/rooms/room/ws"
	conn, _, err := websocket.Dial(testContext(h.t), url, &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {testOrigin}}})
	if err != nil {
		h.t.Fatal(err)
	}
	conn.SetReadLimit(-1)
	h.t.Cleanup(func() { conn.CloseNow() })
	return &peer{t: h.t, conn: conn}
}

// join connects and returns what was missed, and the ready message.
func (h *harness) join(user, role string, lastSeq int64) (p *peer, missed []message, ready message) {
	h.t.Helper()
	p = h.dial()
	p.send(map[string]any{"type": "hello", "token": pass(claims(user, role)), "lastSeq": lastSeq})
	for {
		m := p.next()
		switch m.Type {
		case "update":
			missed = append(missed, m)
		case "ready":
			return p, missed, m
		default:
			h.t.Fatalf("before ready: %+v", m)
		}
	}
}

func (p *peer) send(msg any) {
	p.t.Helper()
	raw, _ := json.Marshal(msg)
	if err := p.conn.Write(testContext(p.t), websocket.MessageText, raw); err != nil {
		p.t.Fatal(err)
	}
}

func (p *peer) update(id string, data string) {
	p.t.Helper()
	p.send(map[string]any{"type": "update", "id": id, "data": []byte(data)})
}

func (p *peer) read() (m message, err error) {
	_, raw, err := p.conn.Read(testContext(p.t))
	if err != nil {
		return m, err
	}
	return m, json.Unmarshal(raw, &m)
}

func (p *peer) next() message {
	p.t.Helper()
	m, err := p.read()
	if err != nil {
		p.t.Fatal(err)
	}
	return m
}

func (p *peer) expect(kind string) message {
	p.t.Helper()
	m := p.next()
	if m.Type != kind {
		p.t.Fatalf("got %+v, want type %q", m, kind)
	}
	return m
}

// expectClose reads until the connection closes and checks why.
func (p *peer) expectClose(want websocket.StatusCode) {
	p.t.Helper()
	for {
		if _, err := p.read(); err != nil {
			if got := websocket.CloseStatus(err); got != want {
				p.t.Fatalf("closed with %d (%v), want %d", got, err, want)
			}
			return
		}
	}
}

func (h *harness) request(method, path, token, origin string) (int, http.Header, string) {
	h.t.Helper()
	req, _ := http.NewRequest(method, h.http.URL+path, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		h.t.Fatal(err)
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(res.Body)
	return res.StatusCode, res.Header, string(body)
}

// history pages through the saved log the way the replay will.
func (h *harness) history(limit int) []Update {
	h.t.Helper()
	var all []Update
	for after := int64(0); ; after = all[len(all)-1].Seq {
		status, _, body := h.request("GET", fmt.Sprintf("/rooms/room/history?after=%d&limit=%d", after, limit), pass(claims("watcher", RoleViewer)), "")
		var page struct {
			Updates []Update
			More    bool
		}
		if err := json.Unmarshal([]byte(body), &page); err != nil || status != 200 {
			h.t.Fatalf("history: %d %s", status, body)
		}
		all = append(all, page.Updates...)
		if !page.More {
			return all
		}
	}
}

func checkNumbers(t *testing.T, who string, seqs []int64, want int) {
	t.Helper()
	if len(seqs) != want {
		t.Errorf("%s saw %d changes, want %d", who, len(seqs), want)
	}
	for i, seq := range seqs {
		if seq != int64(i+1) {
			t.Fatalf("%s: change %d in arrival order has number %d", who, i+1, seq)
		}
	}
}

func TestEveryoneGetsTheSameChangesInTheSameOrder(t *testing.T) {
	h := start(t, "", nil)
	const people, each = 6, 80
	type seen struct {
		seqs []int64
		ids  []string
	}
	results := make([]seen, people)
	peers := make([]*peer, people)
	for i := range peers {
		peers[i], _, _ = h.join(fmt.Sprint("u", i), RoleEditor, 0)
	}
	var wg sync.WaitGroup
	for i, p := range peers {
		wg.Go(func() {
			for n := range each {
				raw, _ := json.Marshal(map[string]any{"type": "update", "id": fmt.Sprintf("u%d-%d", i, n), "data": []byte("x")})
				if err := p.conn.Write(testContext(t), websocket.MessageText, raw); err != nil {
					t.Error(err)
					return
				}
			}
		})
		wg.Go(func() { // own changes arrive as acks, everyone else's as updates
			for range people * each {
				m, err := p.read()
				if err != nil || (m.Type != "ack" && m.Type != "update") {
					t.Errorf("peer %d: %+v %v", i, m, err)
					return
				}
				if mine := strings.HasPrefix(m.ID, fmt.Sprintf("u%d-", i)); mine != (m.Type == "ack") {
					t.Errorf("peer %d got its own change echoed, or someone else's ack: %+v", i, m)
				}
				results[i].seqs = append(results[i].seqs, m.Seq)
				results[i].ids = append(results[i].ids, m.ID)
			}
		})
	}
	wg.Wait()
	for i, r := range results {
		checkNumbers(t, fmt.Sprint("peer ", i), r.seqs, people*each)
		if !slices.Equal(r.ids, results[0].ids) {
			t.Errorf("peer %d saw a different order from peer 0", i)
		}
	}
	var saved []string
	for _, u := range h.history(1000) {
		saved = append(saved, u.ID)
	}
	if !slices.Equal(saved, results[0].ids) {
		t.Error("the saved order differs from the live order")
	}
}

func TestReconnectingLosesAndRepeatsNothing(t *testing.T) {
	// Tiny pages, so people often join while changes are still arriving
	h := start(t, "", func(l *limits) { l.pageSize = 3 })
	const total, readers = 400, 5
	writer, _, _ := h.join("writer", RoleEditor, 0)
	go func() {
		for n := range total {
			raw, _ := json.Marshal(map[string]any{"type": "update", "id": fmt.Sprint("w-", n), "data": []byte("x")})
			if writer.conn.Write(testContext(t), websocket.MessageText, raw) != nil {
				return
			}
			time.Sleep(time.Millisecond)
		}
	}()
	for r := range readers {
		t.Run(fmt.Sprint("reader ", r), func(t *testing.T) {
			t.Parallel()
			h := &harness{t: t, http: h.http}
			rng := rand.New(rand.NewPCG(uint64(r), 1))
			var seqs []int64
			for len(seqs) < total {
				p := h.dial()
				p.send(map[string]any{"type": "hello", "token": pass(claims(fmt.Sprint("r", r), RoleViewer)), "lastSeq": len(seqs)})
				// Never more than 29 messages, so everyone reconnects often, even in the middle of catching up
				for range rng.IntN(30) {
					if len(seqs) == total {
						break
					}
					switch m := p.next(); m.Type {
					case "update":
						seqs = append(seqs, m.Seq)
					case "ready":
						if m.Seq != int64(len(seqs)) {
							t.Fatalf("ready at %d after %d changes", m.Seq, len(seqs))
						}
					default:
						t.Fatalf("got %+v", m)
					}
				}
				p.conn.CloseNow() // no goodbye, like a lost connection
			}
			checkNumbers(t, "reader", seqs, total)
		})
	}
}

func TestResentChangeIsAckedButNotSavedAgain(t *testing.T) {
	h := start(t, "", nil)
	a, _, _ := h.join("a", RoleOwner, 0)
	b, _, _ := h.join("b", RoleEditor, 0)
	a.update("one", "1")
	a.update("two", "2")
	a.expect("ack")
	a.expect("ack")
	a.conn.CloseNow()

	a, _, _ = h.join("a", RoleOwner, 2)
	a.update("one", "1")
	if m := a.expect("ack"); m.Seq != 1 {
		t.Errorf("resend acked as %d, want its first number", m.Seq)
	}
	a.update("three", "3")
	if m := a.expect("ack"); m.Seq != 3 {
		t.Errorf("next change numbered %d, want 3", m.Seq)
	}
	for want := int64(1); want <= 3; want++ {
		if m := b.expect("update"); m.Seq != want {
			t.Errorf("b got %d, want %d", m.Seq, want)
		}
	}
	if n := len(h.history(1000)); n != 3 {
		t.Errorf("%d changes saved, want 3", n)
	}
	// A change saved just before the end, whose ack was lost, is still acked afterwards
	h.request("POST", "/rooms/room/end", pass(claims("a", RoleOwner)), "")
	a.expect("ended")
	a.update("two", "2")
	if m := a.expect("ack"); m.Seq != 2 {
		t.Errorf("resend after the end acked as %d", m.Seq)
	}
}

func TestUpdateCarriesWhoAndWhen(t *testing.T) {
	h := start(t, "", nil)
	a, _, _ := h.join("a", RoleEditor, 0)
	b, _, _ := h.join("b", RoleViewer, 0)
	before := time.Now().UnixMilli()
	a.send(map[string]any{"type": "update", "id": "x", "data": []byte{0, 255, 1}, "user": "mallory", "name": "Mallory"})
	m := b.expect("update")
	if m.User != "a" || m.Name != "Name a" || string(m.Data) != "\x00\xff\x01" || m.At < before || m.At > time.Now().UnixMilli() {
		t.Errorf("%+v", m)
	}
}

func TestBadPassesAreRefused(t *testing.T) {
	h := start(t, "", nil)
	good := claims("a", RoleOwner)
	expired, otherRoom, oddRole, noUser := good, good, good, good
	expired.Exp = time.Now().Unix() - 1
	otherRoom.Room = "another"
	oddRole.Role = "admin"
	noUser.User = ""
	forged, _ := SignToken([]byte(testSecret+"x"), good)
	_, viewerSignature, _ := strings.Cut(pass(claims("a", RoleViewer)), ".")
	ownerPayload, _, _ := strings.Cut(pass(good), ".")

	for name, tc := range map[string]struct {
		token  string
		close  websocket.StatusCode
		status int
	}{
		"empty":             {"", closeBadToken, 401},
		"no signature":      {ownerPayload, closeBadToken, 401},
		"empty signature":   {ownerPayload + ".", closeBadToken, 401},
		"wrong secret":      {forged, closeBadToken, 401},
		"swapped signature": {ownerPayload + "." + viewerSignature, closeBadToken, 401},
		"expired":           {pass(expired), closeBadToken, 401},
		"unknown role":      {pass(oddRole), closeBadToken, 401},
		"no user":           {pass(noUser), closeBadToken, 401},
		"another room":      {pass(otherRoom), closeWrongRoom, 403},
	} {
		t.Run(name, func(t *testing.T) {
			p := h.dial()
			p.send(map[string]any{"type": "hello", "token": tc.token})
			p.expectClose(tc.close)
			for _, r := range [][2]string{{"POST", "/rooms/room/end"}, {"GET", "/rooms/room/history"}} {
				if status, _, _ := h.request(r[0], r[1], tc.token, ""); status != tc.status {
					t.Errorf("%s %s: %d, want %d", r[0], r[1], status, tc.status)
				}
			}
		})
	}
	if _, _, ready := h.join("a", RoleOwner, 0); ready.Ended {
		t.Error("a refused pass ended the session")
	}
}

func TestViewersCannotEdit(t *testing.T) {
	h := start(t, "", nil)
	v, _, ready := h.join("v", RoleViewer, 0)
	if ready.Role != RoleViewer {
		t.Errorf("ready role %q", ready.Role)
	}
	v.update("x", "x")
	if m := v.expect("error"); m.Code != "read_only" || m.ID != "x" {
		t.Errorf("%+v", m)
	}
	if n := len(h.history(1000)); n != 0 {
		t.Errorf("%d changes saved", n)
	}
}

func TestEndedSessionIsLocked(t *testing.T) {
	h := start(t, "", nil)
	owner, _, _ := h.join("o", RoleOwner, 0)
	guest, _, _ := h.join("g", RoleEditor, 0)
	owner.update("before", "x")
	owner.expect("ack")
	guest.expect("update")

	for _, role := range []string{RoleEditor, RoleViewer} {
		if status, _, _ := h.request("POST", "/rooms/room/end", pass(claims("g", role)), ""); status != 403 {
			t.Errorf("%s ended the session: %d", role, status)
		}
	}
	_, _, first := h.request("POST", "/rooms/room/end", pass(claims("o", RoleOwner)), "")
	time.Sleep(5 * time.Millisecond)
	status, _, second := h.request("POST", "/rooms/room/end", pass(claims("o", RoleOwner)), "")
	if status != 200 || first != second {
		t.Errorf("ending twice: %d %s then %s", status, first, second)
	}
	if guest.expect("ended").At == 0 {
		t.Error("ended without a time")
	}
	owner.expect("ended")
	for _, p := range []*peer{owner, guest} {
		p.update("after", "x")
		if m := p.expect("error"); m.Code != "ended" {
			t.Errorf("%+v", m)
		}
	}

	h.stop()
	h = start(t, h.db, nil) // everything is still there, and still locked, after a restart
	late, missed, ready := h.join("o", RoleOwner, 0)
	if !ready.Ended || len(missed) != 1 || missed[0].ID != "before" {
		t.Errorf("after restart: ended %v, changes %+v", ready.Ended, missed)
	}
	late.update("after", "x")
	if m := late.expect("error"); m.Code != "ended" {
		t.Errorf("%+v", m)
	}
}

// Ending while people are typing must not let anything in afterwards.
func TestNothingIsSavedAfterTheEnd(t *testing.T) {
	h := start(t, "", func(l *limits) { l.messageBurst = 5000 })
	p, _, _ := h.join("a", RoleOwner, 0)
	watcher, _, _ := h.join("w", RoleViewer, 0)
	const total = 2000
	go func() {
		for n := range total {
			raw, _ := json.Marshal(map[string]any{"type": "update", "id": fmt.Sprint(n), "data": []byte("x")})
			if p.conn.Write(context.Background(), websocket.MessageText, raw) != nil {
				return
			}
		}
	}()
	answers := make(chan int)
	go func() { // every change is answered, and "ended" arrives once
		acked := 0
		for range total + 1 {
			m, err := p.read()
			if err != nil {
				t.Error(err)
				break
			}
			if m.Type == "ack" {
				acked++
			}
		}
		answers <- acked
	}()
	const before = 20
	for range before {
		watcher.expect("update")
	}
	h.request("POST", "/rooms/room/end", pass(claims("a", RoleOwner)), "")
	seen := before
	for watcher.next().Type == "update" {
		seen++
	}
	acked := <-answers
	if saved := len(h.history(1000)); saved != seen || saved != acked || saved == total {
		t.Errorf("saved %d, watcher saw %d before the end, acked %d", saved, seen, acked)
	}
}

func TestRestartKeepsEverySavedChange(t *testing.T) {
	h := start(t, "", nil)
	a, _, _ := h.join("a", RoleEditor, 0)
	go func() { // types without waiting for acks, until cut off
		for n := 0; ; n++ {
			raw, _ := json.Marshal(map[string]any{"type": "update", "id": fmt.Sprint(n), "data": []byte("x")})
			if a.conn.Write(context.Background(), websocket.MessageText, raw) != nil {
				return
			}
		}
	}()
	acked := map[string]int64{}
	checkSaved := func(when string, saved []Update) {
		t.Helper()
		for i, u := range saved {
			if u.Seq != int64(i+1) {
				t.Fatalf("%s: change %d has number %d", when, i+1, u.Seq)
			}
		}
		for id, seq := range acked {
			if seq > int64(len(saved)) || saved[seq-1].ID != id {
				t.Errorf("%s: %s was acked as %d but is not saved there", when, id, seq)
			}
		}
	}
	stopped := make(chan struct{})
	for {
		m, err := a.read()
		if err != nil {
			break
		}
		acked[m.ID] = m.Seq
		if len(acked) == 100 {
			// What a new server would find if this one died right now
			other, err := OpenStore(h.db)
			if err != nil {
				t.Fatal(err)
			}
			saved, _, err := other.updatesAfter(context.Background(), "room", 0, 10000)
			if err != nil {
				t.Fatal(err)
			}
			checkSaved("sudden death", saved)
			other.Close()
			go func() { h.stop(); close(stopped) }()
		}
	}
	<-stopped

	h = start(t, h.db, nil)
	b, missed, _ := h.join("b", RoleEditor, 0)
	checkSaved("restart", h.history(1000))
	b.update("next", "x")
	if m := b.expect("ack"); m.Seq != int64(len(missed)+1) {
		t.Errorf("numbering continued at %d after %d changes", m.Seq, len(missed))
	}
}

func TestOneSlowPersonDoesNotHoldUpTheRoom(t *testing.T) {
	h := start(t, "", func(l *limits) { l.outboxMessages = 20 })
	fast, _, _ := h.join("fast", RoleEditor, 0)
	watcher, _, _ := h.join("watcher", RoleViewer, 0)
	slow, _, _ := h.join("slow", RoleViewer, 0) // reads nothing from here on

	big := strings.Repeat("x", 200_000)
	const total = 120 // about 32 MB, far more than the network buffers hold
	var longest time.Duration
	for n := range total {
		began := time.Now()
		fast.update(fmt.Sprint(n), big)
		fast.expect("ack")
		watcher.expect("update")
		longest = max(longest, time.Since(began))
	}
	t.Logf("slowest round trip for the others: %v", longest)
	if longest > 2*time.Second {
		t.Errorf("the others waited %v", longest)
	}
	slow.expectClose(closeTooSlow)
	// ...and they can come back and catch up
	if _, missed, _ := h.join("slow", RoleViewer, 0); len(missed) != total {
		t.Errorf("caught up with %d changes, want %d", len(missed), total)
	}
}

func TestConnectionRules(t *testing.T) {
	h := start(t, "", func(l *limits) { l.helloTimeout = 500 * time.Millisecond })
	t.Run("silent", func(t *testing.T) { h.dial().expectClose(closeNoHello) })
	t.Run("not a hello", func(t *testing.T) {
		p := h.dial()
		p.update("x", "x")
		p.expectClose(closeNoHello)
	})
	t.Run("hello too big", func(t *testing.T) {
		p := h.dial()
		p.send(map[string]any{"type": "hello", "token": strings.Repeat("x", 1<<20)})
		p.expectClose(closeTooBig)
	})
	t.Run("message too big", func(t *testing.T) {
		p, _, _ := h.join("a", RoleEditor, 0)
		p.update("x", strings.Repeat("x", 1<<20))
		p.expectClose(closeTooBig)
	})
	t.Run("nonsense is answered, not fatal", func(t *testing.T) {
		p, _, _ := h.join("a", RoleEditor, 0)
		for _, raw := range []string{`{`, `[]`, `{"type":"dance"}`, `{"type":"update","data":"eA=="}`, `{"type":"update","id":"x","data":"!"}`, `{"type":"update","id":"x"}`} {
			p.conn.Write(testContext(t), websocket.MessageText, []byte(raw))
			if m := p.expect("error"); m.Code != "bad_message" {
				t.Errorf("%s: %+v", raw, m)
			}
		}
		p.update("fine", "x")
		p.expect("ack")
	})
	t.Run("ahead of the server", func(t *testing.T) {
		p := h.dial()
		p.send(map[string]any{"type": "hello", "token": pass(claims("a", RoleEditor)), "lastSeq": 999})
		if m := p.expect("error"); m.Code != "ahead_of_server" {
			t.Errorf("%+v", m)
		}
		p.expectClose(websocket.StatusPolicyViolation)
	})
	if n := len(h.history(1000)); n != 1 {
		t.Errorf("%d changes saved, want only the good one", n)
	}
}

func TestAwarenessIsPassedOnButNeverSaved(t *testing.T) {
	h := start(t, "", nil)
	a, _, _ := h.join("a", RoleEditor, 0)
	b, _, _ := h.join("b", RoleViewer, 0)
	a.send(map[string]any{"type": "awareness", "data": []byte("cursor")})
	if m := b.expect("awareness"); string(m.Data) != "cursor" {
		t.Errorf("%+v", m)
	}
	a.update("x", "x")
	a.expect("ack") // so the awareness was not echoed back first
	if n := len(h.history(1000)); n != 1 {
		t.Errorf("%d saved", n)
	}
}

func TestOrigins(t *testing.T) {
	h := start(t, "", nil)
	token := pass(claims("a", RoleOwner))
	for _, origin := range []string{"https://evil.example", "https://livedocs.example.evil.example", "http://livedocs.example", "null"} {
		_, res, err := websocket.Dial(testContext(t), h.http.URL+"/rooms/room/ws", &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {origin}}})
		if err == nil || res.StatusCode != 403 {
			t.Errorf("socket from %s: %v", origin, err)
		}
		if status, header, _ := h.request("GET", "/rooms/room/history", token, origin); status != 403 || header.Get("Access-Control-Allow-Origin") != "" {
			t.Errorf("history from %s: %d", origin, status)
		}
	}
	status, header, _ := h.request("OPTIONS", "/rooms/room/end", "", testOrigin)
	if status != 204 || header.Get("Access-Control-Allow-Origin") != testOrigin || header.Get("Access-Control-Allow-Headers") != "Authorization" {
		t.Errorf("preflight: %d %v", status, header)
	}
	if status, _, _ := h.request("GET", "/rooms/room/history", token, testOrigin); status != 200 {
		t.Errorf("history from our site: %d", status)
	}
}

func TestHistoryPages(t *testing.T) {
	h := start(t, "", nil)
	a, _, _ := h.join("a", RoleEditor, 0)
	for n := range 25 {
		a.update(fmt.Sprint(n), strings.Repeat("x", 300_000)) // 25 of these pass the 4 MB page size
		a.expect("ack")
	}
	for _, limit := range []int{1, 7, 25, 1000, 5000} {
		var seqs []int64
		for _, u := range h.history(limit) {
			seqs = append(seqs, u.Seq)
		}
		checkNumbers(t, fmt.Sprint("limit ", limit), seqs, 25)
	}
	for _, q := range []string{"after=-1", "after=x", "limit=0", "limit=x"} {
		if status, _, _ := h.request("GET", "/rooms/room/history?"+q, pass(claims("a", RoleViewer)), ""); status != 400 {
			t.Errorf("%s: %d", q, status)
		}
	}
	if status, _, _ := h.request("GET", "/healthz", "", ""); status != 200 {
		t.Errorf("healthz: %d", status)
	}
}

func TestFailedSaveIsNeverAcked(t *testing.T) {
	h := start(t, "", nil)
	a, _, _ := h.join("a", RoleEditor, 0)
	b, _, _ := h.join("b", RoleViewer, 0)
	h.store.write.Close() // the disk goes away
	a.update("x", "x")
	for _, p := range []*peer{a, b} {
		if m, err := p.read(); websocket.CloseStatus(err) != websocket.StatusInternalError {
			t.Errorf("got %+v %v, want a close", m, err)
		}
	}
}

func TestClosingAsksEveryoneToReconnect(t *testing.T) {
	h := start(t, "", nil)
	a, _, _ := h.join("a", RoleEditor, 0)
	go h.server.Close()
	a.expectClose(websocket.StatusServiceRestart)
}

func TestEmptyRoomsLeaveMemory(t *testing.T) {
	h := start(t, "", nil)
	a, _, _ := h.join("a", RoleEditor, 0)
	b, _, _ := h.join("b", RoleEditor, 0)
	a.conn.CloseNow()
	b.conn.Close(websocket.StatusNormalClosure, "")
	deadline := time.Now().Add(5 * time.Second)
	for {
		h.server.mu.Lock()
		n := len(h.server.rooms)
		h.server.mu.Unlock()
		if n == 0 {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("%d rooms still in memory", n)
		}
		time.Sleep(10 * time.Millisecond)
	}
}
