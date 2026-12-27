package tracker

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestTwitchTokenCachingAndOffline(t *testing.T) {
	var tokens atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/token":
			tokens.Add(1)
			if err := r.ParseForm(); err != nil || r.Form.Get("client_secret") != "secret" {
				t.Error("invalid token form")
			}
			w.Write([]byte(`{"access_token":"token","expires_in":3600}`))
		case "/streams":
			if r.Header.Get("Authorization") != "Bearer token" || r.URL.Query().Get("user_id") != "123" {
				t.Error("invalid stream request")
			}
			w.Write([]byte(`{"data":[]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	client, err := NewTwitchClient("client", "secret")
	if err != nil {
		t.Fatal(err)
	}
	client.tokenURL, client.apiURL = server.URL+"/token", server.URL
	for range 2 {
		stream, err := client.Stream(context.Background(), "123")
		if stream != nil || err != nil {
			t.Fatalf("offline stream = %v, %v", stream, err)
		}
	}
	if tokens.Load() != 1 {
		t.Fatalf("expected one token request, got %d", tokens.Load())
	}
}
