package tracker

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/playrates"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/riot"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/store"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/twitch"
	"github.com/jackc/pgx/v5/pgxpool"
	bullmq "github.com/taskforcesh/bullmq-go"
	"github.com/taskforcesh/bullmq-go/postgresbackend"
)

type testAPITransport struct {
	base http.RoundTripper
	host string
}

func (t testAPITransport) RoundTrip(req *http.Request) (*http.Response, error) {
	if req.URL.Host == "id.twitch.tv" || req.URL.Host == "api.twitch.tv" ||
		req.URL.Host == "raw.communitydragon.org" || strings.HasSuffix(req.URL.Host, ".api.riotgames.com") {
		req = req.Clone(req.Context())
		req.URL.Scheme = "http"
		req.URL.Host = t.host
		if strings.HasPrefix(req.URL.Path, "/helix/") {
			req.URL.Path = strings.TrimPrefix(req.URL.Path, "/helix")
		} else if req.URL.Path == "/oauth2/token" {
			req.URL.Path = "/token"
		} else {
			req.URL.Path = strings.TrimPrefix(req.URL.Path, "/latest")
		}
	}
	return t.base.RoundTrip(req)
}

func TestFreshSchemaAPITransport(t *testing.T) {
	paths := make(chan string, 4)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths <- r.URL.Path
	}))
	defer server.Close()
	client := &http.Client{Transport: testAPITransport{base: http.DefaultTransport, host: server.Listener.Addr().String()}}
	for _, test := range []struct {
		url, path string
	}{
		{"https://id.twitch.tv/oauth2/token", "/token"},
		{"https://api.twitch.tv/helix/streams", "/streams"},
		{"https://raw.communitydragon.org/latest/content-metadata.json", "/content-metadata.json"},
		{"https://kr.api.riotgames.com/lol/spectator/v5/test", "/lol/spectator/v5/test"},
	} {
		resp, err := client.Get(test.url)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if got := <-paths; got != test.path {
			t.Errorf("%s reached %s, want %s", test.url, got, test.path)
		}
	}
}

// This test is run only against a database created and destroyed by the
// migration integration test, never against the development database.
func TestFreshApplicationSchema(t *testing.T) {
	rawURL := os.Getenv("WORKER_FRESH_DATABASE_URL")
	if rawURL == "" {
		t.Skip("WORKER_FRESH_DATABASE_URL requires a disposable migrated database")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	config, queueURL, err := store.DatabaseConfig(rawURL)
	if err != nil {
		t.Fatal(err)
	}
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	var count int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM bootcampers").Scan(&count); err != nil || count != 0 {
		t.Fatalf("test requires an empty migrated database: count=%d, err=%v", count, err)
	}
	_, err = pool.Exec(ctx, `
		INSERT INTO bootcampers (id, start_date, planned_end_date, is_default, twitch_login, twitch_user_id)
		VALUES ('canonical-test', current_date, NULL, true, 'login', 'user');
		INSERT INTO bootcampers (id, start_date, planned_end_date)
		VALUES ('reference-test', current_date, current_date);
		INSERT INTO riot_accounts (id, bootcamper_id, puuid, region, summoner_name, is_primary)
		VALUES ('canonical-test', 'canonical-test', 'puuid-test', 'kr', 'Before', true),
		       ('reference-account', 'reference-test', 'puuid-test', 'kr', 'Before', true)
	`)
	if err != nil {
		t.Fatal(err)
	}
	var offline atomic.Bool
	var spectatorCalls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.Contains(r.URL.Path, "/spectator/"):
			spectatorCalls.Add(1)
			if offline.Load() {
				http.NotFound(w, r)
			} else {
				w.Write([]byte(`{"gameId":123,"gameStartTime":1700000000000,"participants":[{"puuid":"participant","teamId":100,"spell1Id":11,"championId":1}]}`))
			}
		case strings.Contains(r.URL.Path, "/league/"):
			w.Write([]byte(`[{"queueType":"RANKED_SOLO_5x5","tier":"GOLD","rank":"I","leaguePoints":21,"wins":3,"losses":2}]`))
		case strings.Contains(r.URL.Path, "/account/"):
			w.Write([]byte(`{"gameName":"After","tagLine":"KR"}`))
		case strings.Contains(r.URL.Path, "/matches/"):
			w.Write([]byte(`{"metadata":{"matchId":"KR_123"}}`))
		case r.URL.Path == "/token":
			w.Write([]byte(`{"access_token":"token","expires_in":3600}`))
		case r.URL.Path == "/streams":
			w.Write([]byte(`{"data":[{"id":"stream","title":"Live","started_at":"2026-01-01T00:00:00Z"}]}`))
		case strings.HasSuffix(r.URL.Path, "champion-summary.json"):
			w.Write([]byte(`[{"id":1}]`))
		case strings.HasSuffix(r.URL.Path, ".js"):
			w.Write([]byte(`"TOP":{"1":0.5},"JUNGLE":{"1":0.1},"MIDDLE":{"1":0.2},"BOTTOM":{"1":0.1},"SUPPORT":{"1":0.1}`))
		case strings.HasSuffix(r.URL.Path, "content-metadata.json"):
			w.Write([]byte(`{"version":"16.1.1"}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	transport := http.DefaultTransport
	http.DefaultTransport = testAPITransport{base: transport, host: server.Listener.Addr().String()}
	defer func() { http.DefaultTransport = transport }()
	riotClient, err := riot.NewRiotClient("test")
	if err != nil {
		t.Fatal(err)
	}
	twitchClient, err := twitch.NewTwitchClient("client", "secret")
	if err != nil {
		t.Fatal(err)
	}
	playrateClient := playrates.NewPlayrateClient()
	db := store.NewStore(pool)
	processor := NewProcessor(db, riotClient, twitchClient, playrateClient)
	for _, name := range []string{"playrates", "spectator", "name", "rank", "twitch"} {
		job := &bullmq.Job{Name: name, Data: json.RawMessage(`{"bootcamperId":"canonical-test"}`)}
		if _, err := processor.Process(ctx, job); err != nil {
			t.Fatalf("%s job: %v", name, err)
		}
	}
	var name, tier, status, role string
	if err := pool.QueryRow(ctx, `SELECT summoner_name, current_solo_tier, status FROM riot_accounts WHERE id='reference-account'`).
		Scan(&name, &tier, &status); err != nil || name != "After" || tier != "GOLD" || status != "in_game" {
		t.Fatalf("reference update = %q %q %q, %v", name, tier, status, err)
	}
	if err := pool.QueryRow(ctx, `SELECT match_data->'participants'->0->>'inferredRole' FROM games
		WHERE bootcamper_id='canonical-test' AND riot_game_id='123'`).Scan(&role); err != nil || role != "JUNGLE" {
		t.Fatalf("spectator role = %q, %v", role, err)
	}
	offline.Store(true)
	job := &bullmq.Job{Name: "spectator", Data: json.RawMessage(`{"bootcamperId":"canonical-test"}`)}
	if _, err := processor.Process(ctx, job); err != nil {
		t.Fatal(err)
	}
	if err := postgresbackend.Migrate(ctx, postgresbackend.Options{ConnString: queueURL, Schema: "worker_test_queue"}); err != nil {
		t.Fatal(err)
	}
	backend := postgresbackend.New(postgresbackend.Options{ConnString: queueURL, Schema: "worker_test_queue", SkipMigrations: true})
	queue, err := bullmq.NewQueue(QueueName, &bullmq.QueueOptions{Backend: backend})
	if err != nil {
		t.Fatal(err)
	}
	defer queue.Close()
	for range 2 {
		delivered, err := db.DeliverOutbox(ctx, queue)
		if err != nil || !delivered {
			t.Fatalf("deliver outbox = %v, %v", delivered, err)
		}
	}
	if state, err := queue.JobState(ctx, "match-canonical-test-123"); err != nil || state != bullmq.StateDelayed {
		t.Fatalf("match job state = %s, %v", state, err)
	}
	var queueExists bool
	if err := pool.QueryRow(ctx, "SELECT to_regclass('worker_startup_queue.migration') IS NOT NULL").Scan(&queueExists); err != nil || queueExists {
		t.Fatalf("startup queue schema should not exist yet: exists=%v, err=%v", queueExists, err)
	}
	before := spectatorCalls.Load()
	runCtx, stop := context.WithCancel(ctx)
	runDone := make(chan error, 1)
	go func() { runDone <- Run(runCtx, db, queueURL, "worker_startup_queue", processor) }()
	deadline := time.NewTimer(15 * time.Second)
	defer deadline.Stop()
	for spectatorCalls.Load() <= before {
		select {
		case err := <-runDone:
			stop()
			t.Fatalf("worker stopped before processing a scheduled job: %v", err)
		case <-deadline.C:
			stop()
			<-runDone
			t.Fatal("worker did not process a scheduled spectator job")
		case <-time.After(50 * time.Millisecond):
		}
	}
	stop()
	if err := <-runDone; err != nil {
		t.Fatalf("shut down worker: %v", err)
	}
	if err := pool.QueryRow(ctx, "SELECT to_regclass('worker_startup_queue.migration') IS NOT NULL").Scan(&queueExists); err != nil || !queueExists {
		t.Fatalf("worker did not initialize queue schema: exists=%v, err=%v", queueExists, err)
	}
}
