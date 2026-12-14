// Package syncserver orders, saves and sends the changes of shared coding sessions.
// Yjs merges the changes in the browser; here they are numbered, opaque bytes.
package syncserver

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"golang.org/x/time/rate"
)

type limits struct {
	helloTimeout   time.Duration
	writeTimeout   time.Duration
	pingEvery      time.Duration
	messageBytes   int
	outboxMessages int
	outboxBytes    int
	pageSize       int

	helloBytes        int        // the first message comes from a stranger, so it must be small
	connections       int        // on the whole server
	personConnections int        // one person's open tabs, over all rooms
	roomConnections   int        // guests can get a new identity, so rooms have a limit too
	messageRate       rate.Limit // messages per second, per person
	messageBurst      int        // and how many at once, such as after working offline
	roomChanges       int64
	roomBytes         int64
}

var defaultLimits = limits{
	helloTimeout:   5 * time.Second,
	writeTimeout:   10 * time.Second,
	pingEvery:      30 * time.Second,
	messageBytes:   1 << 20,
	outboxMessages: 512,
	outboxBytes:    8 << 20,
	pageSize:       1000,

	helloBytes:        8 << 10,
	connections:       1000,
	personConnections: 20,
	roomConnections:   50,
	messageRate:       100,
	messageBurst:      1000,
	roomChanges:       100_000,
	roomBytes:         32 << 20,
}

// person is someone with at least one open connection.
type person struct {
	open int // guarded by Server.mu
	pace *rate.Limiter
}

type Server struct {
	secret  []byte
	origins []string
	store   *Store
	limits  limits

	ctx    context.Context // ends when connections must be cut
	cancel context.CancelFunc

	mu      sync.Mutex
	rooms   map[string]*room
	people  map[string]*person
	open    int // sockets, including those that haven't said hello
	closing bool
	active  sync.WaitGroup // open sockets
}

// New makes a server. Origins are exact, such as https://coeditflow.vercel.app.
func New(store *Store, secret []byte, origins []string) *Server {
	ctx, cancel := context.WithCancel(context.Background())
	return &Server{secret: secret, origins: origins, store: store, limits: defaultLimits,
		ctx: ctx, cancel: cancel, rooms: map[string]*room{}, people: map[string]*person{}}
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", s.handleHealth)
	mux.HandleFunc("GET /rooms/{room}/ws", s.withOrigin(s.handleSocket))
	mux.HandleFunc("GET /rooms/{room}/history", s.withOrigin(s.handleHistory))
	mux.HandleFunc("POST /rooms/{room}/end", s.withOrigin(s.handleEnd))
	mux.HandleFunc("DELETE /rooms/{room}", s.withOrigin(s.handleDelete))
	mux.HandleFunc("OPTIONS /rooms/{room}/{action}", s.withOrigin(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST")
		w.Header().Set("Access-Control-Allow-Headers", "Authorization")
		w.Header().Set("Access-Control-Max-Age", "600")
		w.WriteHeader(http.StatusNoContent)
	}))
	return mux
}

// Close asks every client to reconnect elsewhere and waits for them to go.
func (s *Server) Close() {
	s.mu.Lock()
	s.closing = true
	for _, r := range s.rooms {
		r.disconnectAll(websocket.StatusServiceRestart, "server restarting")
	}
	s.mu.Unlock()

	done := make(chan struct{})
	go func() { s.active.Wait(); close(done) }()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
	}
	s.cancel()
	<-done
}

// begin counts a new socket, unless the server is closing or full.
func (s *Server) begin() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closing || s.open >= s.limits.connections {
		return false
	}
	s.open++
	s.active.Add(1)
	return true
}

func (s *Server) finish() {
	s.mu.Lock()
	s.open--
	s.mu.Unlock()
	s.active.Done()
}

// enter lets a connection into its room, unless the room is full or this person has too
// many connections already. Call leave when the connection ends.
func (s *Server) enter(c Claims) (r *room, p *person, ok bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if r := s.rooms[c.Room]; r != nil && r.refs >= s.limits.roomConnections {
		return nil, nil, false
	}
	p = s.people[c.User]
	if p == nil {
		p = &person{pace: rate.NewLimiter(s.limits.messageRate, s.limits.messageBurst)}
		s.people[c.User] = p
	}
	if p.open >= s.limits.personConnections {
		return nil, nil, false
	}
	p.open++
	return s.acquireLocked(c.Room), p, true
}

func (s *Server) leave(r *room, user string) {
	s.release(r)
	s.mu.Lock()
	defer s.mu.Unlock()
	p := s.people[user]
	p.open--
	if p.open == 0 {
		delete(s.people, user)
	}
}

// acquire returns the one live room with this id. Rooms leave memory with their last user.
func (s *Server) acquire(id string) *room {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.acquireLocked(id)
}

func (s *Server) acquireLocked(id string) *room {
	r := s.rooms[id]
	if r == nil {
		r = &room{id: id, store: s.store, limits: s.limits, clients: map[*client]struct{}{}}
		s.rooms[id] = r
	}
	r.refs++
	return r
}

func (s *Server) release(r *room) {
	s.mu.Lock()
	defer s.mu.Unlock()
	r.refs--
	if r.refs == 0 {
		delete(s.rooms, r.id)
	}
}

func (s *Server) handleHealth(w http.ResponseWriter, req *http.Request) {
	if err := s.store.Ping(req.Context()); err != nil {
		respondError(w, http.StatusServiceUnavailable, "storage", "Storage is not available.")
		return
	}
	respond(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleHistory(w http.ResponseWriter, req *http.Request) {
	if _, ok := s.authorize(w, req); !ok {
		return
	}
	after, okAfter := queryInt(req, "after", 0, 0)
	limit, okLimit := queryInt(req, "limit", 1000, 1)
	if !okAfter || !okLimit {
		respondError(w, http.StatusBadRequest, "bad_query", "after and limit must be whole numbers.")
		return
	}
	id := req.PathValue("room")
	st, err := s.store.roomState(req.Context(), id)
	if err != nil {
		s.storageError(w, id, err)
		return
	}
	page, more, err := s.store.updatesAfter(req.Context(), id, after, int(min(limit, 1000)))
	if err != nil {
		s.storageError(w, id, err)
		return
	}
	respond(w, http.StatusOK, struct {
		Updates []Update `json:"updates"`
		More    bool     `json:"more"`
		EndedAt int64    `json:"endedAt"` // 0 while the session is open
	}{page, more, st.endedAt})
}

func (s *Server) handleEnd(w http.ResponseWriter, req *http.Request) {
	claims, ok := s.authorize(w, req)
	if !ok {
		return
	}
	if claims.Role != RoleOwner {
		respondError(w, http.StatusForbidden, "not_owner", "Only the owner can end the session.")
		return
	}
	r := s.acquire(claims.Room)
	defer s.release(r)
	at, err := r.end()
	if err != nil {
		s.storageError(w, claims.Room, err)
		return
	}
	respond(w, http.StatusOK, map[string]int64{"endedAt": at})
}

// handleDelete is for the app's own server, which then deletes the session itself.
func (s *Server) handleDelete(w http.ResponseWriter, req *http.Request) {
	claims, ok := s.authorize(w, req)
	if !ok {
		return
	}
	if claims.Role != RoleOwner {
		respondError(w, http.StatusForbidden, "not_owner", "Only the owner can delete the session.")
		return
	}
	r := s.acquire(claims.Room)
	defer s.release(r)
	if err := r.erase(); err != nil {
		s.storageError(w, claims.Room, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// withOrigin refuses browsers on other sites. Programs that aren't browsers send no origin;
// they still need a pass.
func (s *Server) withOrigin(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, req *http.Request) {
		w.Header().Add("Vary", "Origin")
		if origin := req.Header.Get("Origin"); origin != "" {
			if !slices.Contains(s.origins, origin) {
				respondError(w, http.StatusForbidden, "bad_origin", "This site can't use the sync server.")
				return
			}
			w.Header().Set("Access-Control-Allow-Origin", origin)
		}
		next(w, req)
	}
}

func (s *Server) authorize(w http.ResponseWriter, req *http.Request) (Claims, bool) {
	token, _ := strings.CutPrefix(req.Header.Get("Authorization"), "Bearer ")
	claims, err := verifyToken(s.secret, token, time.Now())
	if err != nil {
		respondError(w, http.StatusUnauthorized, "bad_token", "The pass is not valid or has expired.")
		return Claims{}, false
	}
	if claims.Room != req.PathValue("room") {
		respondError(w, http.StatusForbidden, "wrong_room", "This pass is for another room.")
		return Claims{}, false
	}
	return claims, true
}

func (s *Server) storageError(w http.ResponseWriter, room string, err error) {
	slog.Error("storage failed", "room", room, "error", err)
	respondError(w, http.StatusInternalServerError, "storage", "Something went wrong. Try again.")
}

func queryInt(req *http.Request, key string, fallback, least int64) (int64, bool) {
	raw := req.URL.Query().Get(key)
	if raw == "" {
		return fallback, true
	}
	n, err := strconv.ParseInt(raw, 10, 64)
	return n, err == nil && n >= least
}

func respond(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(body)
}

func respondError(w http.ResponseWriter, status int, code, message string) {
	respond(w, status, map[string]string{"code": code, "message": message})
}
