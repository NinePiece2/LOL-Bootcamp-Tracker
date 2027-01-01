package riot

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRiotEndpointsAndNotFound(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Riot-Token") != "test-key" {
			t.Error("missing Riot token")
		}
		switch {
		case strings.Contains(r.URL.Path, "/spectator/"):
			http.NotFound(w, r)
		case strings.Contains(r.URL.Path, "/league/"):
			w.Write([]byte(`[{"queueType":"RANKED_SOLO_5x5","tier":"GOLD","rank":"I","leaguePoints":21}]`))
		case strings.Contains(r.URL.Path, "/account/"):
			w.Write([]byte(`{"gameName":"Player","tagLine":"KR"}`))
		case strings.Contains(r.URL.Path, "/matches/KR_123"):
			w.Write([]byte(`{"metadata":{"matchId":"KR_123"}}`))
		default:
			http.Error(w, "unexpected", http.StatusBadRequest)
		}
	}))
	defer server.Close()
	client, err := NewRiotClient("test-key")
	if err != nil {
		t.Fatal(err)
	}
	client.baseURL = func(string) string { return server.URL }
	client.interval = 0
	ctx := context.Background()
	game, err := client.ActiveGame(ctx, "kr", "puuid")
	if err != nil || game != nil {
		t.Fatalf("spectator 404 = %v, %v", game, err)
	}
	entries, err := client.LeagueEntries(ctx, "kr", "puuid")
	if err != nil || len(entries) != 1 || entries[0].LeaguePoints != 21 {
		t.Fatalf("league entries = %v, %v", entries, err)
	}
	account, err := client.Account(ctx, "kr", "puuid")
	if err != nil || account.GameName != "Player" || account.TagLine != "KR" {
		t.Fatalf("account = %v, %v", account, err)
	}
	match, err := client.Match(ctx, "kr", "123")
	if err != nil || !strings.Contains(string(match), "KR_123") {
		t.Fatalf("match = %s, %v", match, err)
	}
	if _, err := client.ActiveGame(ctx, "invalid", "puuid"); err == nil {
		t.Fatal("invalid region accepted")
	}
}

func TestChallengerPositionAndSeaAccountRoute(t *testing.T) {
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		if strings.Contains(r.URL.Path, "/challengerleagues/") {
			w.Write([]byte(`{"entries":[{"leaguePoints":900},{"leaguePoints":1500},{"leaguePoints":1200}]}`))
			return
		}
		w.Write([]byte(`{"gameName":"Player","tagLine":"OCE"}`))
	}))
	defer server.Close()
	client, err := NewRiotClient("test-key")
	if err != nil {
		t.Fatal(err)
	}
	var routes []string
	client.baseURL = func(route string) string { routes = append(routes, route); return server.URL }
	client.interval = 0
	ctx := context.Background()
	for lp, want := range map[int]int{1500: 1, 1200: 2, 900: 3} {
		position, err := client.ChallengerPosition(ctx, "kr", "RANKED_SOLO_5x5", lp)
		if err != nil || position != want {
			t.Fatalf("position for %d LP = %d, %v", lp, position, err)
		}
	}
	if requests != 1 {
		t.Fatalf("ladder was not cached: %d requests", requests)
	}
	if _, err := client.Account(ctx, "oc1", "puuid"); err != nil || routes[len(routes)-1] != "asia" {
		t.Fatalf("OCE account routes = %v, %v", routes, err)
	}
}

func TestRiotRateLimitErrorIsNotReportedAsOffline(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Retry-After", "1")
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer server.Close()
	client, _ := NewRiotClient("test-key")
	client.baseURL = func(string) string { return server.URL }
	_, err := client.ActiveGame(context.Background(), "kr", "puuid")
	var apiError *APIError
	if !errors.As(err, &apiError) || apiError.Status != http.StatusTooManyRequests || apiError.RetryAfter.Seconds() != 1 {
		t.Fatalf("expected rate-limit error, got %v", err)
	}
}
