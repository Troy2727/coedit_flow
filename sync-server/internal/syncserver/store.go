package syncserver

import (
	"context"
	"database/sql"
	"errors"

	_ "modernc.org/sqlite"
)

// Update is one saved change. Data is raw Yjs bytes, which the server never looks inside.
type Update struct {
	Seq  int64  `json:"seq"`
	ID   string `json:"id"`
	User string `json:"user"`
	Name string `json:"name"`
	At   int64  `json:"at"` // Unix milliseconds, never going backwards within a room
	Data []byte `json:"data"`
}

// Store keeps every room's numbered changes in SQLite.
type Store struct {
	write *sql.DB // a single connection: SQLite allows one writer at a time
	read  *sql.DB
}

const schema = `
CREATE TABLE IF NOT EXISTS updates (
	room TEXT    NOT NULL,
	seq  INTEGER NOT NULL,
	id   TEXT    NOT NULL,
	user TEXT    NOT NULL,
	name TEXT    NOT NULL,
	at   INTEGER NOT NULL,
	data BLOB    NOT NULL,
	PRIMARY KEY (room, seq),
	UNIQUE (room, id)
);
CREATE TABLE IF NOT EXISTS ended_rooms (
	room TEXT    PRIMARY KEY,
	at   INTEGER NOT NULL
);`

func OpenStore(path string) (*Store, error) {
	// synchronous(FULL) makes each commit reach the disk before we ack it, so an acked
	// change survives a power cut and not only a crash.
	dsn := path + "?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=synchronous(FULL)"
	write, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	write.SetMaxOpenConns(1)
	if _, err := write.Exec(schema); err != nil {
		return nil, errors.Join(err, write.Close())
	}
	read, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, errors.Join(err, write.Close())
	}
	read.SetMaxOpenConns(4)
	return &Store{write: write, read: read}, nil
}

func (s *Store) Close() error { return errors.Join(s.read.Close(), s.write.Close()) }

func (s *Store) Ping(ctx context.Context) error { return s.read.PingContext(ctx) }

type roomState struct {
	seq     int64 // number of the last saved change
	lastAt  int64
	endedAt int64 // 0 while the session is open
}

func (s *Store) roomState(ctx context.Context, room string) (roomState, error) {
	var st roomState
	err := s.read.QueryRowContext(ctx, `
		SELECT COALESCE((SELECT seq FROM updates WHERE room = ?1 ORDER BY seq DESC LIMIT 1), 0),
		       COALESCE((SELECT at FROM updates WHERE room = ?1 ORDER BY seq DESC LIMIT 1), 0),
		       COALESCE((SELECT at FROM ended_rooms WHERE room = ?1), 0)`, room).Scan(&st.seq, &st.lastAt, &st.endedAt)
	return st, err
}

// size is how many bytes of changes a room has saved.
func (s *Store) size(ctx context.Context, room string) (int64, error) {
	var bytes int64
	err := s.read.QueryRowContext(ctx, `SELECT COALESCE(SUM(LENGTH(data)), 0) FROM updates WHERE room = ?`, room).Scan(&bytes)
	return bytes, err
}

// seqOf finds the number a change was saved under, or 0 if it never was.
func (s *Store) seqOf(ctx context.Context, room, id string) (int64, error) {
	var seq int64
	err := s.read.QueryRowContext(ctx, `SELECT seq FROM updates WHERE room = ? AND id = ?`, room, id).Scan(&seq)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	return seq, err
}

func (s *Store) append(ctx context.Context, room string, u Update) error {
	_, err := s.write.ExecContext(ctx,
		`INSERT INTO updates (room, seq, id, user, name, at, data) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		room, u.Seq, u.ID, u.User, u.Name, u.At, u.Data)
	return err
}

func (s *Store) end(ctx context.Context, room string, at int64) error {
	_, err := s.write.ExecContext(ctx, `INSERT INTO ended_rooms (room, at) VALUES (?, ?)`, room, at)
	return err
}

// erase deletes a room's changes. The room stays ended, so nobody can fill it again.
func (s *Store) erase(ctx context.Context, room string, at int64) error {
	tx, err := s.write.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback() // does nothing after a commit
	if _, err := tx.ExecContext(ctx, `DELETE FROM updates WHERE room = ?`, room); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO ended_rooms (room, at) VALUES (?, ?) ON CONFLICT DO NOTHING`, room, at); err != nil {
		return err
	}
	return tx.Commit()
}

// maxPageBytes keeps one page small enough to hold in memory. A page always has at least
// one change, so a reader always makes progress.
const maxPageBytes = 4 << 20

// updatesAfter returns changes in order, and whether there are more after them.
func (s *Store) updatesAfter(ctx context.Context, room string, after int64, limit int) (page []Update, more bool, err error) {
	rows, err := s.read.QueryContext(ctx, `
		SELECT seq, id, user, name, at, data FROM updates
		WHERE room = ? AND seq > ? ORDER BY seq LIMIT ?`, room, after, limit+1)
	if err != nil {
		return nil, false, err
	}
	defer rows.Close()
	page = []Update{}
	size := 0
	for rows.Next() {
		if len(page) == limit || size >= maxPageBytes {
			return page, true, nil
		}
		var u Update
		if err := rows.Scan(&u.Seq, &u.ID, &u.User, &u.Name, &u.At, &u.Data); err != nil {
			return nil, false, err
		}
		size += len(u.Data)
		page = append(page, u)
	}
	return page, false, rows.Err()
}
