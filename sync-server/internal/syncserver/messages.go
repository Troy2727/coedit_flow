package syncserver

import (
	"encoding/json"

	"github.com/coder/websocket"
)

// Close codes of our own. Clients use them to decide whether to reconnect.
const (
	closeBadToken  websocket.StatusCode = 4401
	closeWrongRoom websocket.StatusCode = 4403
	closeNoHello   websocket.StatusCode = 4408
	closeTooBig    websocket.StatusCode = 4413
	closeDeleted   websocket.StatusCode = 4410
	closeTooSlow   websocket.StatusCode = 4429
	closeFull      websocket.StatusCode = 4503
)

// inbound is any message from a browser. []byte fields travel as base64.
type inbound struct {
	Type    string `json:"type"`
	Token   string `json:"token"`
	LastSeq int64  `json:"lastSeq"`
	ID      string `json:"id"`
	Data    []byte `json:"data"`
}

type updateMessage struct {
	Type string `json:"type"`
	Update
}

type awarenessMessage struct {
	Type string `json:"type"`
	Data []byte `json:"data"`
}

type readyMessage struct {
	Type  string `json:"type"`
	Seq   int64  `json:"seq"`
	Role  string `json:"role"`
	Ended bool   `json:"ended"`
}

type ackMessage struct {
	Type string `json:"type"`
	ID   string `json:"id"`
	Seq  int64  `json:"seq"`
}

type endedMessage struct {
	Type string `json:"type"`
	At   int64  `json:"at"`
}

type errorMessage struct {
	Type    string `json:"type"`
	Code    string `json:"code"`
	Message string `json:"message"`
	ID      string `json:"id,omitempty"` // the change that was refused, if it was about one
}

func encode(msg any) []byte {
	b, err := json.Marshal(msg)
	if err != nil {
		panic(err) // only possible for a message type that can never be encoded
	}
	return b
}

func encodeUpdate(u Update) []byte { return encode(updateMessage{Type: "update", Update: u}) }
