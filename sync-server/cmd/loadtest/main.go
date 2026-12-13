// Command loadtest types into a running sync server as many people at once, checks that
// nobody missed anything, and prints how long changes took.
package main

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"math/rand/v2"
	"os"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"

	"github.com/Troy2727/coedit_flow/sync-server/internal/syncserver"
)

var (
	url     = flag.String("url", "ws://localhost:8787", "server address")
	rooms   = flag.Int("rooms", 50, "sessions at once")
	people  = flag.Int("people", 3, "people typing in each session")
	rate    = flag.Float64("rate", 5, "changes per second, per person")
	seconds = flag.Int("seconds", 15, "how long they type")
	joinGap = flag.Duration("join-gap", 20*time.Millisecond, "time between one person joining and the next")
)

type message struct {
	Type, ID, Code string
	Seq            int64
	Data           []byte
}

type result struct {
	acks, deliveries []time.Duration
	sent             int
	err              error
}

func main() {
	flag.Parse()
	secret := []byte(os.Getenv("SYNC_SECRET"))
	if len(secret) == 0 {
		log.Fatal("set SYNC_SECRET to the server's secret")
	}
	run := fmt.Sprintf("load-%d", time.Now().UnixNano())
	total := *rooms * *people
	fmt.Printf("%d rooms, %d people each, %g changes/s per person, %ds (%s/%s, %d CPUs)\n",
		*rooms, *people, *rate, *seconds, runtime.GOOS, runtime.GOARCH, runtime.NumCPU())

	results := make([]result, total)
	var ready, done sync.WaitGroup
	ready.Add(total)
	begin := make(chan struct{})
	for i := range total {
		time.Sleep(*joinGap)
		done.Go(func() {
			room := fmt.Sprintf("%s-%d", run, i / *people)
			results[i] = typist(secret, room, fmt.Sprint("p", i), ready.Done, begin)
		})
	}
	ready.Wait()
	close(begin)
	done.Wait()

	var acks, deliveries []time.Duration
	sent, failed := 0, 0
	for i, r := range results {
		if r.err != nil {
			failed++
			log.Printf("person %d: %v", i, r.err)
		}
		sent += r.sent
		acks = append(acks, r.acks...)
		deliveries = append(deliveries, r.deliveries...)
	}
	fmt.Printf("saved %d changes (%.0f/s), delivered %d\n", len(acks), float64(len(acks))/float64(*seconds), len(deliveries))
	report("typed to saved", acks)
	report("typed to seen by others", deliveries)
	if failed > 0 || len(acks) != sent || len(deliveries) != sent*(*people-1) {
		fmt.Printf("FAILED: %d people had errors, %d of %d changes saved, %d of %d delivered\n",
			failed, len(acks), sent, len(deliveries), sent*(*people-1))
		os.Exit(1)
	}
	fmt.Println("everyone got every change, in order, exactly once")
}

// typist sends changes at a steady pace, and reads until it has seen everything in the room.
func typist(secret []byte, room, user string, ready func(), begin <-chan struct{}) (res result) {
	isReady := sync.OnceFunc(ready)
	defer isReady()
	limit := time.Duration(*seconds+60)*time.Second + time.Duration(*rooms**people)**joinGap
	ctx, cancel := context.WithTimeout(context.Background(), limit)
	defer cancel()

	conn, _, err := websocket.Dial(ctx, *url+"/rooms/"+room+"/ws", nil)
	if err != nil {
		return result{err: err}
	}
	defer conn.CloseNow()
	token, err := syncserver.SignToken(secret, syncserver.Claims{Room: room, User: user, Name: user, Role: syncserver.RoleEditor, Exp: time.Now().Add(time.Minute).Unix()})
	if err != nil {
		return result{err: err}
	}
	send := func(msg any) error {
		raw, err := json.Marshal(msg)
		if err != nil {
			return err
		}
		return conn.Write(ctx, websocket.MessageText, raw)
	}
	read := func() (m message, err error) {
		_, raw, err := conn.Read(ctx)
		if err == nil {
			err = json.Unmarshal(raw, &m)
		}
		return m, err
	}
	if err := send(map[string]any{"type": "hello", "token": token}); err != nil {
		return result{err: err}
	}
	if m, err := read(); err != nil || m.Type != "ready" {
		return result{err: fmt.Errorf("joining: %+v %v", m, err)}
	}
	isReady()
	<-begin

	each := max(1, int(*rate*float64(*seconds)))
	gap := time.Duration(float64(time.Second) / *rate)
	sendErr := make(chan error, 1)
	unacked := make(chan time.Time, each)
	go func() {
		time.Sleep(time.Duration(rand.Int64N(int64(gap) + 1))) // people don't type in step
		tick := time.NewTicker(gap)
		defer tick.Stop()
		for n := range each {
			// The change holds the time it was sent, padded to about the size of a Yjs keystroke
			now := time.Now()
			data := binary.LittleEndian.AppendUint64(make([]byte, 0, 32), uint64(now.UnixNano()))
			unacked <- now
			if err := send(map[string]any{"type": "update", "id": fmt.Sprintf("%s-%d", user, n), "data": data[:32]}); err != nil {
				sendErr <- err
				return
			}
			<-tick.C
		}
	}()

	res.sent = each
	sentAt := func(m message) time.Time { return time.Unix(0, int64(binary.LittleEndian.Uint64(m.Data))) }
	for next := int64(1); next <= int64(each**people); next++ {
		m, err := read()
		now := time.Now()
		if err != nil {
			select {
			case err = <-sendErr:
			default:
			}
			res.err = err
			return res
		}
		if m.Seq != next {
			res.err = fmt.Errorf("expected change %d, got %+v", next, m)
			return res
		}
		if m.Type == "update" && !strings.HasPrefix(m.ID, user+"-") {
			res.deliveries = append(res.deliveries, now.Sub(sentAt(m)))
		} else if m.Type == "ack" {
			res.acks = append(res.acks, now.Sub(<-unacked)) // acks come back in sending order
		}
	}
	return res
}

func report(what string, d []time.Duration) {
	if len(d) == 0 {
		return
	}
	slices.Sort(d)
	at := func(p float64) time.Duration { return d[int(p*float64(len(d)-1))].Round(10 * time.Microsecond) }
	fmt.Printf("%-24s half within %v, 95%% within %v, 99%% within %v, slowest %v\n", what, at(.5), at(.95), at(.99), at(1))
}
