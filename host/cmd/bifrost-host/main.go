// Command bifrost-host is the host side of Bifrost.
//
// It runs the game WebSocket bridge and forwards every other request to the web server that serves the
// browser client and the game resources.
package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"time"

	"github.com/LemonMantis5571/Bifrost-RO/host/internal/bridge"
)

// The rAthena defaults for the login, char and map servers.
const defaultAllow = "127.0.0.1:6900,127.0.0.1:6121,127.0.0.1:5121"

func main() {
	listen := flag.String("listen", "127.0.0.1:8099", "address the bridge listens on (the tunnel points here)")
	allow := flag.String("allow", defaultAllow, "comma separated host:port targets clients may reach; host:port=host:port routes one to another address")
	token := flag.String("token", "", "invite token clients must present (generated when empty)")
	origins := flag.String("origin", "", "comma separated extra origins allowed to connect, e.g. play.example.com")
	maxSessions := flag.Int("max-sessions", 1024, "maximum simultaneous sessions")
	webUpstream := flag.String("web-upstream", "", "loopback address of the playable client HTTP server")
	flag.Parse()

	logger := slog.New(slog.NewTextHandler(os.Stderr, nil))

	if *token == "" {
		generated, err := randomToken()
		if err != nil {
			logger.Error("cannot generate a token", "error", err)
			os.Exit(1)
		}
		*token = generated
	}

	handler, err := bridge.New(bridge.Config{
		Allow:          splitList(*allow),
		Token:          *token,
		MaxSessions:    *maxSessions,
		OriginPatterns: splitList(*origins),
		Logger:         logger,
	})
	if err != nil {
		logger.Error("invalid configuration", "error", err)
		os.Exit(1)
	}

	mux := http.NewServeMux()
	mux.Handle("/ws", handler)
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) { fmt.Fprintln(w, "ok") })
	if *webUpstream != "" {
		host, port, err := net.SplitHostPort(*webUpstream)
		if err != nil || host != "127.0.0.1" || port == "" {
			logger.Error("-web-upstream must be a loopback address such as 127.0.0.1:8080")
			os.Exit(1)
		}
		mux.Handle("/", httputil.NewSingleHostReverseProxy(&url.URL{Scheme: "http", Host: *webUpstream}))
	}

	listener, err := net.Listen("tcp", *listen)
	if err != nil {
		logger.Error("cannot listen", "address", *listen, "error", err)
		os.Exit(1)
	}

	// One stable line on stdout, so scripts and tests can find the port and the token.
	fmt.Printf("listening %s token %s\n", listener.Addr(), *token)

	server := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdown)
	}()

	if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
		logger.Error("server stopped", "error", err)
		os.Exit(1)
	}
}

func randomToken() (string, error) {
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return hex.EncodeToString(raw), nil
}

func splitList(value string) []string {
	var items []string
	for _, item := range strings.Split(value, ",") {
		if item = strings.TrimSpace(item); item != "" {
			items = append(items, item)
		}
	}
	return items
}
