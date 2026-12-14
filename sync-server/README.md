# Sync server

The live connection behind LiveDocs code sessions. It checks who may join, puts everyone's
changes in one numbered order, saves them, and sends them on. The same saved log lets people
reconnect without losing anything, and powers the replay.

Yjs merges the changes in the browser. To this server they are numbered, opaque bytes.

## Run it

Needs Go 1.27. There is no C compiler or separate database to install.

```sh
SYNC_SECRET=at-least-32-characters-shared-with-the-app \
SYNC_ALLOWED_ORIGINS=http://localhost:3001 \
go run .
```

| Setting | Meaning |
|---|---|
| `SYNC_SECRET` | Required, at least 32 characters. The Next app signs passes with the same secret. |
| `SYNC_ALLOWED_ORIGINS` | Required. Sites whose pages may connect, separated by commas. |
| `SYNC_DB` | Database file. Default `sync.db`. |
| `PORT` | Default `8787`. |

Run one server process per database file.

## The pass

`base64url(payload) + "." + base64url(HMAC_SHA256(SYNC_SECRET, base64url(payload)))`, unpadded.

```json
{"room":"id","user":"id","name":"Ada","color":"#7C3AED","role":"owner|editor|viewer","exp":1234567890}
```

`exp` is in Unix seconds. The pass is checked when connecting, so it can be short-lived. Never put
it in a URL or a log.

## Live connection: `GET /rooms/{room}/ws`

JSON messages. `data` is base64, and every `at` is Unix milliseconds.

| Direction | Message | Meaning |
|---|---|---|
| to server | `{"type":"hello","token":"...","lastSeq":0}` | First message, within 5 seconds |
| to server | `{"type":"update","id":"uuid","data":"..."}` | A change |
| both | `{"type":"awareness","data":"..."}` | Cursor position, never saved |
| to browser | `{"type":"update","seq":1,"id":"uuid","user":"...","name":"...","at":0,"data":"..."}` | Someone else's change, or one you missed |
| to browser | `{"type":"ready","seq":12,"role":"editor","ended":false}` | All missed changes have been sent |
| to browser | `{"type":"ack","id":"uuid","seq":13}` | Your change is on disk |
| to browser | `{"type":"ended","at":0}` | The session is locked |
| to browser | `{"type":"error","code":"...","message":"...","id":"uuid"}` | `read_only`, `ended`, `full`, `bad_message` or `ahead_of_server`. `id` is there when it is about one change |

What a client can rely on:

- Numbers start at 1 in each room, with no gaps. Every number reaches you exactly once, as an
  `update` or as your own `ack`, in order. So `lastSeq` is simply the last number you saw.
- After reconnecting, send every change that was never acked again, with the same `id`. If it was
  already saved you get its first number back, and it is not saved twice.

| Close code | Meaning | Reconnect? |
|---|---|---|
| 4401 | Bad or expired pass | With a new pass |
| 4403 | Pass is for another room | No |
| 4408 | No hello in time | Yes |
| 4410 | Session deleted | No |
| 4413 | Message over 1 MiB, or a hello over 8 KiB | Not with the same message |
| 4429 | Too far behind | Yes, and you catch up |
| 4503 | Too many connections in the room, or by this person | Yes, after a pause |
| 1011 | Saving failed | Yes, after a pause |
| 1012 | Server restarting | Yes |

## Limits

They keep one person or one session from using up the server. Each is set in `defaultLimits`.

| Limit | Value | Over it |
|---|---|---|
| Connections to the server | 1,000 | Refused with HTTP 503 |
| Connections in one room | 50 | Closed with 4503 |
| Connections by one person, over all rooms | 20 | Closed with 4503 |
| Messages by one person | 100 a second, after a burst of 1,000 | Slowed down. Nothing is lost |
| Saved changes in one room | 100,000, or 32 MiB | Refused with the error `full` |

Guests can get a new identity by joining again, so the room limits are the ones that stop them.

## Other addresses

These need the header `Authorization: Bearer <pass>`.

- `POST /rooms/{room}/end`: owner only. Locks the session for good. Calling it twice is harmless.
- `DELETE /rooms/{room}`: owner only. Erases every saved change and sends everyone away. The room stays
  locked, so a browser that still has the code can't put it back. Calling it twice is harmless. It is
  meant for the app's own server, which then deletes the session itself.
- `GET /rooms/{room}/history?after=0&limit=1000`: `{"updates":[...],"more":false,"endedAt":0}`.
  While `more` is true, ask again with `after` set to the last `seq`.

`GET /healthz` needs no pass.

## Put it online

`Dockerfile` works on any host that runs containers and has a disk that stays. `fly.toml` is for
[Fly.io](https://fly.io). With its [command line tool](https://fly.io/docs/flyctl/install/), from this folder:

```sh
fly auth login
fly apps create livedocs-sync        # names are shared by everyone, so it may be taken
fly secrets set SYNC_SECRET=...      # 64 characters from: openssl rand -hex 32
fly deploy --ha=false                # one machine, never two
```

If you pick another name, change `app` in `fly.toml` first. Check it with
`curl https://livedocs-sync.fly.dev/healthz`, then give the Next app the same `SYNC_SECRET` and
`NEXT_PUBLIC_SYNC_URL=https://livedocs-sync.fly.dev`, and deploy it again: the address is built in.

- Add a card to the Fly.io account, even on the Free plan. Without one, Fly.io stops the server after 5 minutes.
- Sites that may connect are in `fly.toml`, under `SYNC_ALLOWED_ORIGINS`.
- A new version takes the server down for a moment. Browsers keep what people type and reconnect.
- Fly.io copies the disk every day and keeps each copy for 5 days, so a deleted session can stay in a
  copy for that long.
- Long replays are compressed by Fly.io. On another host, turn compression on there.

## Tests

```sh
go vet ./... && go test ./...
```

They use real connections and a real database file. Add `-race` where a C compiler is available.

## Load test

With a server running, and the same `SYNC_SECRET` set:

```sh
go run ./cmd/loadtest -rooms 20 -people 3 -rate 5 -seconds 15
```

It fails if anyone misses a change, or gets one twice or out of order. Measured on 2026-12-13 with
the client and server on one Windows 11 PC (20 logical CPUs, NVMe SSD, Go 1.27.3), everyone typing
5 changes a second without stopping:

| People | Changes per second | Half seen by others within | 95% within | 99% within |
|---|---|---|---|---|
| 60 | 300 | 2.5 ms | 5.5 ms | 8.6 ms |
| 120 | 600 | 0.58 s | 1.9 s | 2.5 s |
| 180 | 900 | 0.75 s | 2.1 s | 2.8 s |

Nothing was lost at any level. Each change waits for its own write to disk before it is acked, so
past a few hundred a second, changes queue up. Saving several changes in one write would raise that.

## Good to know

- Cursor messages are passed on as they are, so a client can show any name on its cursor. Names on
  saved changes come from the pass and can't be faked.
- The server can't tell whether a change is valid Yjs data. Clients should survive one that isn't.
