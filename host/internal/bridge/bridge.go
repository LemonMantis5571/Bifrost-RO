// Package bridge relays a browser WebSocket to a TCP game server.
//
// Browsers cannot open raw TCP sockets, and Ragnarok Online is a TCP protocol, so a bridge sits on the
// host: the client opens `wss://<tunnel>/ws?to=<host:port>&token=<token>` and every binary WebSocket
// message is written to the TCP socket (and the other way round). The bridge never interprets packets.
//
// It is deliberately not an open proxy: only targets on the allowlist can be reached, and every session
// needs the invite token. With rAthena advertising 127.0.0.1 for its char and map servers, the allowlist is
// just the three local ports. An entry can also route a target to another address ("127.0.0.1:6900=
// 127.0.0.1:16900"), for a game server whose ports Docker publishes elsewhere: clients and rAthena keep
// naming the usual ports, and only the bridge knows where they really are.
package bridge

import (
	"context"
	"crypto/subtle"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"
)

// relayBufPool reuses 32 KiB copy buffers across sessions instead of allocating two per connection.
var relayBufPool = sync.Pool{
	New: func() any {
		buf := make([]byte, 32*1024)
		return &buf
	},
}

// Config describes a bridge.
type Config struct {
	// Allow lists the "host:port" targets a client may reach. Anything else is refused. An entry written
	// "host:port=host:port" lets clients ask for the first address and connects them to the second.
	Allow []string
	// Token is the invite token a client must present. An empty token disables the check, which is only
	// acceptable when the bridge listens on loopback.
	Token string
	// MaxSessions caps simultaneous sessions. Zero means 64.
	MaxSessions int
	// DialTimeout bounds the TCP connect. Zero means 5 seconds.
	DialTimeout time.Duration
	// OriginPatterns lists extra origins (host patterns such as "play.example.com") allowed to open a
	// WebSocket. Browsers always send an Origin, and by default only the bridge's own host is accepted.
	OriginPatterns []string
	// Logger receives one line per session. Nil discards.
	Logger *slog.Logger
}

// Handler serves the bridge. Mount it at /ws.
type Handler struct {
	allow    map[string]string
	token    string
	max      int64
	timeout  time.Duration
	origins  []string
	log      *slog.Logger
	sessions atomic.Int64
}

// New validates the configuration and returns a handler.
func New(cfg Config) (*Handler, error) {
	if len(cfg.Allow) == 0 {
		return nil, errors.New("bridge: the allowlist is empty, nothing could be reached")
	}

	h := &Handler{
		allow:   make(map[string]string, len(cfg.Allow)),
		token:   cfg.Token,
		max:     int64(cfg.MaxSessions),
		timeout: cfg.DialTimeout,
		origins: cfg.OriginPatterns,
		log:     cfg.Logger,
	}
	for _, entry := range cfg.Allow {
		target, dial, routed := strings.Cut(entry, "=")
		if !routed {
			dial = target
		}
		for _, address := range []string{target, dial} {
			if _, _, err := net.SplitHostPort(address); err != nil {
				return nil, errors.New("bridge: allowlist entry " + entry + " is not host:port or host:port=host:port")
			}
		}
		h.allow[target] = dial
	}
	if h.max <= 0 {
		h.max = 64
	}
	if h.timeout <= 0 {
		h.timeout = 5 * time.Second
	}
	if h.log == nil {
		h.log = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	return h, nil
}

// ActiveSessions reports how many sessions are open right now.
func (h *Handler) ActiveSessions() int64 { return h.sessions.Load() }

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()

	// Compare in constant time so the token cannot be guessed from response timing.
	if h.token != "" && subtle.ConstantTimeCompare([]byte(query.Get("token")), []byte(h.token)) != 1 {
		http.Error(w, "invalid token", http.StatusUnauthorized)
		return
	}

	target := query.Get("to")
	dial, ok := h.allow[target]
	if !ok {
		http.Error(w, "target not allowed", http.StatusForbidden)
		return
	}

	// Reject immediately when full without dialing the game server, but wait to reserve the slot until after
	// dialing and the WebSocket handshake succeed so slow dials or refused origins do not occupy capacity.
	if h.sessions.Load() >= h.max {
		http.Error(w, "too many sessions", http.StatusServiceUnavailable)
		return
	}

	// Dial before upgrading, so an unreachable game server is a clean HTTP error instead of a dropped socket.
	tcp, err := (&net.Dialer{Timeout: h.timeout}).DialContext(r.Context(), "tcp", dial)
	if err != nil {
		h.log.Warn("target unreachable", "target", target, "address", dial, "error", err)
		http.Error(w, "target unreachable", http.StatusBadGateway)
		return
	}
	defer tcp.Close()

	ws, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: h.origins})
	if err != nil {
		// Accept has already written the HTTP error.
		return
	}
	defer ws.CloseNow()

	if h.sessions.Add(1) > h.max {
		h.sessions.Add(-1)
		_ = ws.Close(websocket.StatusTryAgainLater, "too many sessions")
		return
	}
	defer h.sessions.Add(-1)

	// The pump ends when either side closes; cancelling the context then tears the other side down.
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	conn := websocket.NetConn(ctx, ws, websocket.MessageBinary)

	h.log.Info("session open", "target", target, "remote", r.RemoteAddr)
	started := time.Now()

	clientDone := make(chan struct{})
	serverDone := make(chan struct{})
	go func() {
		buf := relayBufPool.Get().(*[]byte)
		defer relayBufPool.Put(buf)
		_, _ = io.CopyBuffer(tcp, conn, *buf)
		close(clientDone)
	}()
	go func() {
		buf := relayBufPool.Get().(*[]byte)
		defer relayBufPool.Put(buf)
		_, _ = io.CopyBuffer(conn, tcp, *buf)
		close(serverDone)
	}()
	select {
	case <-serverDone:
		// The game server hung up, which is how rAthena refuses a bad login. Close the WebSocket properly
		// so the browser still reads the refusal that was sent just before; an abrupt close can drop it.
		_ = ws.Close(websocket.StatusNormalClosure, "")
	case <-clientDone:
	}
	cancel()
	_ = tcp.Close()
	_ = ws.CloseNow()
	<-clientDone
	<-serverDone
	h.log.Info("session closed", "target", target, "duration", time.Since(started).Round(time.Second))
}
