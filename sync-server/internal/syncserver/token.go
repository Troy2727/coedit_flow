package syncserver

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

const (
	RoleOwner  = "owner"
	RoleEditor = "editor"
	RoleViewer = "viewer"
)

// Claims is what the Next app vouches for when it lets someone into a room.
type Claims struct {
	Room  string `json:"room"`
	User  string `json:"user"`
	Name  string `json:"name"`
	Color string `json:"color"`
	Role  string `json:"role"`
	Exp   int64  `json:"exp"` // Unix seconds
}

func (c Claims) canEdit() bool { return c.Role == RoleOwner || c.Role == RoleEditor }

// One error for every failure, so a caller learns nothing about which check failed.
var errBadToken = errors.New("bad or expired token")

var tokenEncoding = base64.RawURLEncoding.Strict()

// SignToken makes a pass. The server only verifies passes; tests and the load test sign them.
func SignToken(secret []byte, c Claims) (string, error) {
	payload, err := json.Marshal(c)
	if err != nil {
		return "", err
	}
	encoded := tokenEncoding.EncodeToString(payload)
	return encoded + "." + tokenEncoding.EncodeToString(sign(secret, encoded)), nil
}

func verifyToken(secret []byte, token string, now time.Time) (Claims, error) {
	encoded, signature, found := strings.Cut(token, ".")
	if !found {
		return Claims{}, errBadToken
	}
	got, err := tokenEncoding.DecodeString(signature)
	if err != nil || !hmac.Equal(got, sign(secret, encoded)) {
		return Claims{}, errBadToken
	}
	payload, err := tokenEncoding.DecodeString(encoded)
	if err != nil {
		return Claims{}, errBadToken
	}
	var c Claims
	if err := json.Unmarshal(payload, &c); err != nil {
		return Claims{}, errBadToken
	}
	knownRole := c.Role == RoleOwner || c.Role == RoleEditor || c.Role == RoleViewer
	if c.Room == "" || c.User == "" || !knownRole || now.Unix() >= c.Exp {
		return Claims{}, errBadToken
	}
	return c, nil
}

func sign(secret []byte, encodedPayload string) []byte {
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte(encodedPayload))
	return mac.Sum(nil)
}
