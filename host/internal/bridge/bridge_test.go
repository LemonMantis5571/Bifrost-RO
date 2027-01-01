package bridge

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

// startEcho runs a TCP server that echoes everything back, standing in for a game server.
func startEcho(t *testing.T) string {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { listener.Close() })
	go func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			go func() {
				defer conn.Close()
				_, _ = io.Copy(conn, conn)
			}()
		}
	}()
	return listener.Addr().String()
}

func startBridge(t *testing.T, cfg Config) *httptest.Server {
	t.Helper()
	handler, err := New(cfg)
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.Handle("/ws", handler)
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	return server
}

func wsURL(server *httptest.Server, query string) string {
	return "ws" + strings.TrimPrefix(server.URL, "http") + "/ws?" + query
}

// errFull stands for either way the bridge says that it has no room: HTTP 503, or "try again later" after the handshake.
var errFull = errors.New("the bridge is full")

// echoed sends a byte through a session to the echo server and waits for it to come back.
func echoed(ctx context.Context, ws *websocket.Conn) error {
	if err := ws.Write(ctx, websocket.MessageBinary, []byte{0x64}); err != nil {
		return err
	}
	_, _, err := ws.Read(ctx)
	return err
}

func TestRelaysBytesBothWays(t *testing.T) {
	target := startEcho(t)
	server := startBridge(t, Config{Allow: []string{target}, Token: "secret"})

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, wsURL(server, "to="+target+"&token=secret"), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.CloseNow()

	// A login packet header, sent as one binary message, must come back byte for byte.
	packet := []byte{0x64, 0x00, 0x01, 0x02, 0x03}
	if err := ws.Write(ctx, websocket.MessageBinary, packet); err != nil {
		t.Fatal(err)
	}
	kind, reply, err := ws.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if kind != websocket.MessageBinary || string(reply) != string(packet) {
		t.Fatalf("got %v %v, want binary %v", kind, reply, packet)
	}
}

// A routed entry lets the client name the usual port while the bridge connects to where the game server
// really listens, as when Docker publishes a second game server's ports elsewhere on one computer.
func TestRoutesATargetToAnotherAddress(t *testing.T) {
	real := startEcho(t)
	server := startBridge(t, Config{Allow: []string{"127.0.0.1:6900=" + real}, Token: "secret"})

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, wsURL(server, "to=127.0.0.1:6900&token=secret"), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.CloseNow()
	if err := ws.Write(ctx, websocket.MessageBinary, []byte{1, 2, 3}); err != nil {
		t.Fatal(err)
	}
	if _, reply, err := ws.Read(ctx); err != nil || string(reply) != string([]byte{1, 2, 3}) {
		t.Fatalf("got %v %v through the route", reply, err)
	}

	// The address behind the route is not itself on the allowlist.
	_, response, err := websocket.Dial(context.Background(), wsURL(server, "to="+real+"&token=secret"), nil)
	if err == nil || response == nil || response.StatusCode != http.StatusForbidden {
		t.Fatalf("want 403 for the routed-to address, got %+v %v", response, err)
	}
}

func TestRejectsAMalformedRoute(t *testing.T) {
	if _, err := New(Config{Allow: []string{"127.0.0.1:6900=nowhere"}}); err == nil {
		t.Fatal("a route to something that is not host:port was accepted")
	}
}

func TestRefusesAWrongToken(t *testing.T) {
	target := startEcho(t)
	server := startBridge(t, Config{Allow: []string{target}, Token: "secret"})

	_, response, err := websocket.Dial(context.Background(), wsURL(server, "to="+target+"&token=nope"), nil)
	if err == nil {
		t.Fatal("dial succeeded with a wrong token")
	}
	if response == nil || response.StatusCode != http.StatusUnauthorized {
		t.Fatalf("want 401, got %+v", response)
	}
}

func TestRefusesTargetsOutsideTheAllowlist(t *testing.T) {
	target := startEcho(t)
	other := startEcho(t) // reachable on this machine, but not allowed
	server := startBridge(t, Config{Allow: []string{target}, Token: "secret"})

	_, response, err := websocket.Dial(context.Background(), wsURL(server, "to="+other+"&token=secret"), nil)
	if err == nil {
		t.Fatal("dial succeeded for a target that is not on the allowlist")
	}
	if response == nil || response.StatusCode != http.StatusForbidden {
		t.Fatalf("want 403, got %+v", response)
	}
}

func TestReportsAnUnreachableTargetAsBadGateway(t *testing.T) {
	// Grab a port and close it, so nothing is listening there.
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	dead := listener.Addr().String()
	listener.Close()

	server := startBridge(t, Config{Allow: []string{dead}, Token: "secret", DialTimeout: time.Second})
	_, response, err := websocket.Dial(context.Background(), wsURL(server, "to="+dead+"&token=secret"), nil)
	if err == nil {
		t.Fatal("dial succeeded against a dead target")
	}
	if response == nil || response.StatusCode != http.StatusBadGateway {
		t.Fatalf("want 502, got %+v", response)
	}
}

func TestCapsSimultaneousSessions(t *testing.T) {
	target := startEcho(t)
	server := startBridge(t, Config{Allow: []string{target}, Token: "secret", MaxSessions: 1})

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	first, _, err := websocket.Dial(ctx, wsURL(server, "to="+target+"&token=secret"), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer first.CloseNow()
	// The bridge counts a session just after its handshake, so the client can know of it first. An echo through the
	// first session shows that it is counted.
	if err := echoed(ctx, first); err != nil {
		t.Fatal(err)
	}

	_, response, err := websocket.Dial(ctx, wsURL(server, "to="+target+"&token=secret"), nil)
	if err == nil {
		t.Fatal("second session was accepted past the cap")
	}
	if response == nil || response.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("want 503, got %+v", response)
	}
}

// Connections that arrive together can all pass the first check, before any of them counts. The bridge then closes the ones
// past the cap with "try again later", so still only one of them reaches the game server.
func TestCapsSessionsThatArriveTogether(t *testing.T) {
	target := startEcho(t)
	server := startBridge(t, Config{Allow: []string{target}, Token: "secret", MaxSessions: 1})

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	const arrivals = 8
	results := make(chan error, arrivals)
	start := make(chan struct{})
	for range arrivals {
		go func() {
			<-start
			ws, response, err := websocket.Dial(ctx, wsURL(server, "to="+target+"&token=secret"), nil)
			if err != nil {
				if response != nil && response.StatusCode == http.StatusServiceUnavailable {
					err = errFull
				}
				results <- err
				return
			}
			// The session that got in stays open until the test ends, so that no other one can take its place.
			t.Cleanup(func() { ws.CloseNow() })
			_ = ws.Write(ctx, websocket.MessageBinary, []byte{0x64})
			_, _, err = ws.Read(ctx)
			if websocket.CloseStatus(err) == websocket.StatusTryAgainLater {
				err = errFull
			}
			results <- err
		}()
	}
	close(start)

	relayed := 0
	for range arrivals {
		switch err := <-results; err {
		case nil:
			relayed++
		case errFull:
		default:
			t.Errorf("want an echo or a refusal for being full, got %v", err)
		}
	}
	if relayed != 1 {
		t.Fatalf("want 1 session to reach the game server, got %d", relayed)
	}
}

func TestRejectsAnEmptyAllowlist(t *testing.T) {
	if _, err := New(Config{}); err == nil {
		t.Fatal("an empty allowlist should be a configuration error")
	}
	if _, err := New(Config{Allow: []string{"not-a-host-port"}}); err == nil {
		t.Fatal("a malformed allowlist entry should be a configuration error")
	}
}

// rAthena answers a bad login with one packet and then hangs up. The browser must still receive that
// packet before the WebSocket closes.
func TestServerReplyBeforeHangupReachesTheClient(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { listener.Close() })
	reply := make([]byte, 26)
	reply[0], reply[1] = 0x3e, 0x08
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		buffer := make([]byte, 64)
		_, _ = conn.Read(buffer)
		_, _ = conn.Write(reply)
		_ = conn.Close()
	}()
	target := listener.Addr().String()
	server := startBridge(t, Config{Allow: []string{target}, Token: "secret"})

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, wsURL(server, "to="+target+"&token=secret"), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.CloseNow()
	if err := ws.Write(ctx, websocket.MessageBinary, []byte{0x64, 0x00}); err != nil {
		t.Fatal(err)
	}
	_, got, err := ws.Read(ctx)
	if err != nil {
		t.Fatalf("the refusal was lost: %v", err)
	}
	if len(got) != len(reply) || got[0] != 0x3e {
		t.Fatalf("unexpected reply %v", got)
	}
	if _, _, err := ws.Read(ctx); err == nil {
		t.Fatal("the WebSocket should close after the server hangs up")
	}
}

func TestFailedDialDoesNotConsumeSessionSlot(t *testing.T) {
	// Listen briefly to obtain an unused local port, then close it so dials fail immediately.
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	dead := listener.Addr().String()
	_ = listener.Close()

	live := startEcho(t)
	handler, err := New(Config{Allow: []string{dead, live}, Token: "secret", MaxSessions: 1, DialTimeout: 500 * time.Millisecond})
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.Handle("/ws", handler)
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)

	// Dialing the dead target must fail with 502 and leave ActiveSessions at 0.
	resp, err := http.Get(server.URL + "/ws?to=" + dead + "&token=secret")
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusBadGateway {
		t.Fatalf("want 502, got %d", resp.StatusCode)
	}
	if got := handler.ActiveSessions(); got != 0 {
		t.Fatalf("ActiveSessions = %d after failed dial, want 0", got)
	}

	// The single slot must still be free for a healthy target.
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, wsURL(server, "to="+live+"&token=secret"), nil)
	if err != nil {
		t.Fatalf("live session rejected after failed dial: %v", err)
	}
	defer ws.CloseNow()
	// Wait for one echo round-trip so the server handler has completed Accept and incremented ActiveSessions.
	if err := ws.Write(ctx, websocket.MessageBinary, []byte{1}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := ws.Read(ctx); err != nil {
		t.Fatal(err)
	}
	if got := handler.ActiveSessions(); got != 1 {
		t.Fatalf("ActiveSessions = %d with live session, want 1", got)
	}
}
