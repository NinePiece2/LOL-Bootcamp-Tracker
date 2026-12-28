package playrates

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestFetchPlayrates(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "champion-summary.json"):
			w.Write([]byte(`[{"id":-1},{"id":1},{"id":2}]`))
		case strings.HasSuffix(r.URL.Path, ".js"):
			w.Write([]byte(`"TOP":{"1":0.5},"JUNGLE":{"1":0.1},"MIDDLE":{"1":0.2},"BOTTOM":{"1":0.1},"SUPPORT":{"1":0.1}`))
		case strings.HasSuffix(r.URL.Path, "content-metadata.json"):
			w.Write([]byte(`{"version":"16.1.12"}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	client := NewPlayrateClient()
	client.baseURL = server.URL
	rates, patch, err := client.Fetch(context.Background())
	if err != nil || patch != "16.1" || len(rates) != 2 || rates[1].Top != 50 || rates[1].Utility != 10 {
		t.Fatalf("playrates = %v, patch %q, err %v", rates, patch, err)
	}
}
func TestFetchPlayratesRejectsIncompleteData(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "champion-summary.json") {
			w.Write([]byte(`[{"id":1}]`))
		} else {
			w.Write([]byte(`"TOP":{"1":0.5}`))
		}

	}))
	defer server.Close()
	client := NewPlayrateClient()
	client.baseURL = server.URL
	if _, _, err := client.Fetch(context.Background()); err == nil {
		t.Fatal("incomplete playrates accepted")
	}
}

func TestFetchPlayratesRejectsEmptyRoleData(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "champion-summary.json") {
			w.Write([]byte(`[{"id":1}]`))
		} else {
			w.Write([]byte(`"TOP":{},"JUNGLE":{"1":0.1},"MIDDLE":{"1":0.2},"BOTTOM":{"1":0.1},"SUPPORT":{"1":0.1}`))
		}
	}))
	defer server.Close()
	client := NewPlayrateClient()
	client.baseURL = server.URL
	if _, _, err := client.Fetch(context.Background()); err == nil {
		t.Fatal("empty role playrates accepted")
	}
}
