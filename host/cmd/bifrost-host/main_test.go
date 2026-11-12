package main

import (
	"net/http"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"testing"
)

func TestSplitList(t *testing.T) {
	got := splitList(" 127.0.0.1:6900, ,127.0.0.1:6121 ")
	if len(got) != 2 || got[0] != "127.0.0.1:6900" || got[1] != "127.0.0.1:6121" {
		t.Fatalf("unexpected list %v", got)
	}
}

func TestWebUpstreamReceivesEveryRequestThatIsNotAGameSocket(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Seen-Path", r.URL.Path)
	}))
	defer upstream.Close()
	target, err := url.Parse(upstream.URL)
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/ws", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusTeapot) })
	mux.Handle("/", httputil.NewSingleHostReverseProxy(target))

	for path, want := range map[string]int{"/ws": http.StatusTeapot, "/assets/token/data/prontera.gat": http.StatusOK} {
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, httptest.NewRequest(http.MethodGet, path, nil))
		if response.Code != want {
			t.Errorf("%s returned %d, want %d", path, response.Code, want)
		}
	}
}
