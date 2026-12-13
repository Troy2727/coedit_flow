// Command sync-server runs the live connection behind LiveDocs code sessions.
package main

import (
	"cmp"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/Troy2727/coedit_flow/sync-server/internal/syncserver"
)

func main() {
	if err := run(); err != nil {
		slog.Error("sync server stopped", "error", err)
		os.Exit(1)
	}
}

func run() error {
	secret := os.Getenv("SYNC_SECRET")
	if len(secret) < 32 {
		return errors.New("SYNC_SECRET must be at least 32 characters")
	}
	var origins []string
	for o := range strings.SplitSeq(os.Getenv("SYNC_ALLOWED_ORIGINS"), ",") {
		if o = strings.TrimRight(strings.TrimSpace(o), "/"); o != "" {
			origins = append(origins, o)
		}
	}
	if len(origins) == 0 {
		return errors.New("SYNC_ALLOWED_ORIGINS must list at least one site, such as http://localhost:3001")
	}
	store, err := syncserver.OpenStore(cmp.Or(os.Getenv("SYNC_DB"), "sync.db"))
	if err != nil {
		return err
	}
	defer store.Close()

	sync := syncserver.New(store, []byte(secret), origins)
	server := &http.Server{
		Addr:              ":" + cmp.Or(os.Getenv("PORT"), "8787"),
		Handler:           sync.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       2 * time.Minute,
	}

	stop, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	failed := make(chan error, 1)
	go func() { failed <- server.ListenAndServe() }()
	slog.Info("sync server listening", "addr", server.Addr, "origins", origins)

	select {
	case err := <-failed:
		return err
	case <-stop.Done():
	}
	slog.Info("shutting down")
	ctx, cancelShutdown := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancelShutdown()
	err = server.Shutdown(ctx) // stops new requests; open sockets are ours to close
	sync.Close()
	return err
}
