package main

import (
	"context"
	crand "crypto/rand"
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/Troy2727/coedit_flow/sync-server/internal/syncserver"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

// The test starts this same program again with RUN_SERVER set, so what it kills is the real main.
func TestMain(m *testing.M) {
	if os.Getenv("RUN_SERVER") != "" {
		main()
		return
	}
	os.Exit(m.Run())
}

func TestKilledServerKeepsEveryAckedChange(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()

	free, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := free.Addr().String()
	free.Close()
	_, port, _ := net.SplitHostPort(addr)
	secret := crand.Text() + crand.Text()
	t.Setenv("RUN_SERVER", "1")
	t.Setenv("SYNC_SECRET", secret)
	t.Setenv("SYNC_ALLOWED_ORIGINS", "http://localhost:3001")
	t.Setenv("SYNC_DB", filepath.Join(t.TempDir(), "sync.db"))
	t.Setenv("PORT", port)

	people := []*person{{name: "ada"}, {name: "bob"}, {name: "cleo"}}
	typing := make(chan error, 100) // nil each time someone is connected and typing, or what went wrong
	stop := make(chan struct{})
	var done sync.WaitGroup
	// Locked while the server is down, and nobody connects until it is unlocked. Antivirus can hold a
	// new program back while it runs its own copy first (seen on Windows with Norton), and changes sent
	// to that copy disappear with it.
	var down sync.RWMutex
	down.Lock()
	for _, p := range people {
		p.acked = map[string]int64{}
		p.token, err = syncserver.SignToken([]byte(secret), syncserver.Claims{
			Room: "room", User: p.name, Name: p.name, Role: syncserver.RoleEditor, Exp: time.Now().Add(time.Hour).Unix(),
		})
		if err != nil {
			t.Fatal(err)
		}
		done.Go(func() { p.run(ctx, addr, &down, typing, stop) })
	}
	// Kills land at random moments, and few hit the middle of a save, so do many: ten, or as many as
	// fit in a minute when starting is slow.
	kills := 0
	for began := time.Now(); ; kills++ {
		server := exec.Command(os.Args[0])
		server.Stderr = t.Output()
		if err := server.Start(); err != nil {
			t.Fatal(err)
		}
		kill := func() { server.Process.Kill(); server.Wait() }
		defer kill()
		down.Unlock()
		for range people {
			select {
			case err := <-typing:
				if err != nil {
					t.Fatal(err)
				}
			case <-ctx.Done():
				t.Fatal("people could not connect")
			}
		}
		time.Sleep(time.Duration(50+rand.IntN(200)) * time.Millisecond)
		if kills == 10 || time.Since(began) > time.Minute {
			break
		}
		down.Lock()
		kill()
	}
	close(stop)
	done.Wait()

	var saved []syncserver.Update
	for more := true; more; {
		req, _ := http.NewRequestWithContext(ctx, "GET", fmt.Sprintf("http://%s/rooms/room/history?after=%d", addr, len(saved)), nil)
		req.Header.Set("Authorization", "Bearer "+people[0].token)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		var page struct {
			Updates []syncserver.Update
			More    bool
		}
		err = json.NewDecoder(res.Body).Decode(&page)
		res.Body.Close()
		if err != nil || len(page.Updates) == 0 {
			t.Fatalf("history after %d: status %d, error %v", len(saved), res.StatusCode, err)
		}
		saved, more = append(saved, page.Updates...), page.More
	}

	times := map[string]int{}
	for i, u := range saved {
		times[u.ID]++
		if u.Seq != int64(i+1) {
			t.Fatalf("change %d has number %d", i+1, u.Seq)
		}
	}
	t.Logf("killed the server %d times", kills)
	for _, p := range people {
		if p.err != nil {
			t.Error(p.err)
		}
		if p.cutOff != kills || p.unsaved == 0 {
			t.Errorf("%s was cut off %d times with %d changes on their way; the kills did not interrupt anything", p.name, p.cutOff, p.unsaved)
		}
		for id, seq := range p.acked {
			if seq > int64(len(saved)) || saved[seq-1].ID != id {
				t.Errorf("%s was acked as %d but is not saved there", id, seq)
			}
		}
		for n := range p.made {
			if id := p.change(n + 1); times[id] != 1 {
				t.Errorf("%s is saved %d times", id, times[id])
			}
		}
		t.Logf("%s made %d changes, %d acked, %d on their way when the server was killed", p.name, p.made, len(p.acked), p.unsaved)
	}
}

// person always has five changes on their way to the server, and reconnects whenever it dies.
type person struct {
	name, token string
	lastSeq     int64
	made        int
	waiting     []string         // changes not yet known to be saved, oldest first
	acked       map[string]int64 // changes the server promised are saved, and their numbers
	cutOff      int              // times the connection broke
	unsaved     int              // changes that were waiting at those moments
	err         error
}

func (p *person) change(n int) string { return fmt.Sprint(p.name, "-", n) }

func (p *person) run(ctx context.Context, addr string, down *sync.RWMutex, typing chan<- error, stop <-chan struct{}) {
	for ctx.Err() == nil {
		down.RLock()
		down.RUnlock()
		conn, _, err := websocket.Dial(ctx, "ws://"+addr+"/rooms/room/ws", nil)
		if err != nil {
			time.Sleep(20 * time.Millisecond) // the server isn't listening yet
			continue
		}
		finished := p.typeUntilCutOff(ctx, conn, typing, stop)
		conn.CloseNow()
		if p.err != nil {
			typing <- p.err
		}
		if finished {
			return
		}
		p.cutOff++
		p.unsaved += len(p.waiting)
	}
}

func (p *person) typeUntilCutOff(ctx context.Context, conn *websocket.Conn, typing chan<- error, stop <-chan struct{}) (finished bool) {
	// A failed send is ignored here because the next read fails too
	send := func(id string) {
		wsjson.Write(ctx, conn, map[string]any{"type": "update", "id": id, "data": []byte(id)})
	}
	wsjson.Write(ctx, conn, map[string]any{"type": "hello", "token": p.token, "lastSeq": p.lastSeq})
	ready := false
	for {
		var m struct {
			Type, ID, Code string
			Seq            int64
		}
		if wsjson.Read(ctx, conn, &m) != nil {
			return false
		}
		switch m.Type {
		case "ready":
			ready = true
			for _, id := range p.waiting {
				send(id)
			}
			typing <- nil
		case "update", "ack":
			if m.Seq != p.lastSeq+1 {
				p.err = fmt.Errorf("%s got change %d after %d", p.name, m.Seq, p.lastSeq)
				return true
			}
			p.lastSeq = m.Seq
			if m.Type == "ack" {
				p.acked[m.ID] = m.Seq
			}
			// Our own change comes back as an update when it was saved but the ack never reached us
			p.waiting = slices.DeleteFunc(p.waiting, func(id string) bool { return id == m.ID })
		default:
			p.err = fmt.Errorf("%s got %+v", p.name, m)
			return true
		}
		select {
		case <-stop:
			if len(p.waiting) == 0 {
				return true
			}
		default:
			for ready && len(p.waiting) < 5 {
				p.made++
				p.waiting = append(p.waiting, p.change(p.made))
				send(p.change(p.made))
			}
		}
	}
}
