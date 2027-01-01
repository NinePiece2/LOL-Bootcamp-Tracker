package tracker

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"sync/atomic"
	"testing"
	"time"

	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/ranks"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/riot"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/spectator"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/store"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/twitch"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	bullmq "github.com/taskforcesh/bullmq-go"
	"github.com/taskforcesh/bullmq-go/postgresbackend"
)

type failingJobQueue struct{}

func (failingJobQueue) Add(context.Context, string, any, *bullmq.JobOptions) (*bullmq.Job, error) {
	return nil, errors.New("queue unavailable")
}

func TestPostgresStoreAndQueue(t *testing.T) {
	rawURL := os.Getenv("DATABASE_URL")
	if rawURL == "" {
		t.Skip("DATABASE_URL is required for PostgreSQL integration tests")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	config, cleanURL, err := store.DatabaseConfig(rawURL)
	if err != nil {
		t.Fatal(err)
	}
	admin, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	suffix := make([]byte, 8)
	if _, err := rand.Read(suffix); err != nil {
		t.Fatal(err)
	}
	appSchema := "worker_test_" + hex.EncodeToString(suffix)
	queueSchema := "worker_queue_test_" + hex.EncodeToString(suffix)
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+pgx.Identifier{appSchema}.Sanitize()); err != nil {
		t.Fatal(err)
	}
	defer func() {
		_, err := admin.Exec(context.Background(), "DROP SCHEMA "+pgx.Identifier{appSchema}.Sanitize()+" CASCADE")
		if err != nil {
			t.Errorf("remove test schema: %v", err)
		}
	}()
	appConfig := config.Copy()
	appConfig.ConnConfig.RuntimeParams["search_path"] = pgx.Identifier{appSchema}.Sanitize()
	pool, err := pgxpool.NewWithConfig(ctx, appConfig)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	_, err = pool.Exec(ctx, `
		CREATE TABLE bootcampers (
			id text PRIMARY KEY, twitch_user_id text, twitch_login text, is_default boolean NOT NULL DEFAULT false,
			start_date date NOT NULL DEFAULT current_date, planned_end_date date DEFAULT current_date,
			actual_end_date date
		);
		CREATE TABLE riot_accounts (
			id text PRIMARY KEY, bootcamper_id text NOT NULL, puuid text NOT NULL, region text NOT NULL,
			summoner_name text NOT NULL, status text NOT NULL DEFAULT 'idle', riot_id text, last_game_id text,
			created_at timestamp NOT NULL DEFAULT now(), updated_at timestamp NOT NULL DEFAULT now(),
			current_solo_tier text, current_solo_rank text, current_solo_lp int, current_solo_wins int, current_solo_losses int,
			current_flex_tier text, current_flex_rank text, current_flex_lp int, current_flex_wins int, current_flex_losses int,
			peak_solo_tier text, peak_solo_rank text, peak_solo_lp int,
			peak_flex_tier text, peak_flex_rank text, peak_flex_lp int, rank_updated_at timestamp, peak_updated_at timestamp,
			current_solo_ladder_position int, current_flex_ladder_position int,
			peak_solo_ladder_position int, peak_flex_ladder_position int
		);
		CREATE TABLE games (
			id text PRIMARY KEY DEFAULT gen_random_uuid()::text, bootcamper_id text NOT NULL,
			account_id text NOT NULL, riot_game_id text NOT NULL, started_at timestamp NOT NULL DEFAULT now(),
			ended_at timestamp, status text NOT NULL DEFAULT 'completed', match_data jsonb,
			UNIQUE (riot_game_id, account_id)
		);
		CREATE TABLE worker_outbox (
			id text PRIMARY KEY, name text NOT NULL, data jsonb NOT NULL,
			run_after timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
		);
		CREATE TABLE champion_playrates (
			id text PRIMARY KEY DEFAULT gen_random_uuid()::text, champion_id integer NOT NULL UNIQUE,
			top_rate float8 NOT NULL, jungle_rate float8 NOT NULL, mid_rate float8 NOT NULL,
			adc_rate float8 NOT NULL, support_rate float8 NOT NULL, patch text NOT NULL,
			updated_at timestamp NOT NULL DEFAULT now()
		);
		CREATE TABLE twitch_streams (
			id text PRIMARY KEY DEFAULT gen_random_uuid()::text, bootcamper_id text NOT NULL,
			twitch_user_id text NOT NULL, stream_url text NOT NULL, live boolean NOT NULL DEFAULT false,
			title text, started_at timestamp, ended_at timestamp, last_checked timestamp NOT NULL DEFAULT now()
		);
		CREATE TABLE user_bootcampers (bootcamper_id text NOT NULL, start_date timestamp NOT NULL, planned_end_date timestamp);
		INSERT INTO bootcampers (id, is_default, twitch_user_id, twitch_login)
		VALUES ('canonical', true, 't1', 'player');
		INSERT INTO bootcampers (id) VALUES ('linked'), ('unrelated');
		INSERT INTO riot_accounts (id, bootcamper_id, puuid, region, summoner_name)
		VALUES ('canonical', 'canonical', 'same', 'kr', 'Original'),
		       ('canonical-euw', 'canonical', 'euw-puuid', 'euw1', 'Europe'),
		       ('linked', 'linked', 'same', 'kr', 'Original'),
		       ('unrelated', 'unrelated', 'other', 'kr', 'Other');
		INSERT INTO games (id, bootcamper_id, account_id, riot_game_id) VALUES ('game', 'canonical', 'canonical', '123')
	`)
	if err != nil {
		t.Fatal(err)
	}
	store := store.NewStore(pool)
	if err := store.CheckSchema(ctx); err == nil {
		t.Fatal("incomplete application schema was accepted")
	}
	if err := store.SavePlayrates(ctx, map[int]spectator.Playrates{1: {Top: 40}}, "16.1"); err != nil {
		t.Fatal(err)
	}
	rates, err := store.Playrates(ctx)
	if err != nil || rates[1].Top != 40 {
		t.Fatalf("saved playrates = %v, %v", rates, err)
	}
	schedule, err := store.ActivePlayers(ctx)
	if err != nil || len(schedule.Accounts) != 3 || len(schedule.Streamers) != 1 {
		t.Fatalf("active players = %v, %v", schedule, err)
	}
	// The shared KR account is polled once, through the default bootcamper.
	if !slices.Contains(schedule.Accounts, "canonical") || slices.Contains(schedule.Accounts, "linked") {
		t.Fatalf("shared account not deduplicated: %v", schedule.Accounts)
	}
	player, err := store.Account(ctx, "canonical")
	if err != nil || player == nil {
		t.Fatalf("fetch canonical account: %v", err)
	}
	streamer, err := store.Streamer(ctx, "canonical")
	if err != nil || streamer == nil {
		t.Fatalf("fetch streamer: %v", err)
	}
	if err := store.UpdateName(ctx, player, riot.RiotAccount{GameName: "Updated", TagLine: "KR"}); err != nil {
		t.Fatal(err)
	}
	entries := []ranks.Entry{{QueueType: "RANKED_SOLO_5x5", Tier: "IRON", Rank: "IV", LeaguePoints: 50, Wins: 4, Losses: 2}}
	position := 5
	if err := store.SaveRanks(ctx, player, entries, map[string]*int{"RANKED_SOLO_5x5": &position}); err != nil {
		t.Fatal(err)
	}
	entries[0].LeaguePoints = 20
	if err := store.SaveRanks(ctx, player, entries, map[string]*int{"RANKED_SOLO_5x5": nil}); err != nil {
		t.Fatal(err)
	}
	var name, tier string
	var currentLP, peakLP, peakPosition int
	var currentPosition *int
	if err := pool.QueryRow(ctx, `SELECT summoner_name, peak_solo_tier, current_solo_lp, peak_solo_lp,
		current_solo_ladder_position, peak_solo_ladder_position
		FROM riot_accounts WHERE id = 'linked'`).Scan(&name, &tier, &currentLP, &peakLP, &currentPosition, &peakPosition); err != nil {
		t.Fatal(err)
	}
	if name != "Updated" || tier != "IRON" || currentLP != 20 || peakLP != 50 || currentPosition != nil || peakPosition != 5 {
		t.Fatalf("linked account has wrong name/ranks: %s %s %d %d %v %d", name, tier, currentLP, peakLP, currentPosition, peakPosition)
	}
	if err := pool.QueryRow(ctx, `SELECT summoner_name FROM riot_accounts WHERE id = 'canonical-euw'`).Scan(&name); err != nil || name != "Europe" {
		t.Fatalf("other server account was changed: %q, %v", name, err)
	}
	if err := store.SaveMatch(ctx, player, "123", []byte(`{"matchId":"KR_123"}`)); err != nil {
		t.Fatal(err)
	}
	var matchID string
	if err := pool.QueryRow(ctx, `SELECT match_data->>'matchId' FROM games WHERE id='game'`).Scan(&matchID); err != nil || matchID != "KR_123" {
		t.Fatalf("saved match = %q, %v", matchID, err)
	}
	if err := store.SaveStream(ctx, streamer, &twitch.TwitchStream{StartedAt: time.Now(), Title: "Live"}); err != nil {
		t.Fatal(err)
	}
	if err := store.SaveStream(ctx, streamer, nil); err != nil {
		t.Fatal(err)
	}
	var live bool
	if err := pool.QueryRow(ctx, `SELECT live FROM twitch_streams WHERE bootcamper_id='canonical'`).Scan(&live); err != nil || live {
		t.Fatalf("stream should be offline: %v, %v", live, err)
	}
	var offline atomic.Bool
	riotServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/lol/match/v5/matches/KR_123" {
			w.Write([]byte(`{"metadata":{"matchId":"KR_123","processed":true}}`))
			return
		}
		if offline.Load() {
			http.NotFound(w, r)
			return
		}
		w.Write([]byte(`{"gameId":124,"gameStartTime":1700000000000,"participants":[{"teamId":100,"spell1Id":11,"championId":1}]}`))
	}))
	defer riotServer.Close()
	transport := http.DefaultTransport
	http.DefaultTransport = testAPITransport{base: transport, host: riotServer.Listener.Addr().String()}
	defer func() { http.DefaultTransport = transport }()
	riotClient, err := riot.NewRiotClient("test-key")
	if err != nil {
		t.Fatal(err)
	}
	processor := NewProcessor(store, riotClient, nil, nil)
	if err := processor.checkSpectator(ctx, player); err != nil {
		t.Fatal(err)
	}
	var role string
	if err := pool.QueryRow(ctx, `SELECT match_data->'participants'->0->>'inferredRole'
		FROM games WHERE riot_game_id = '124'`).Scan(&role); err != nil || role != "JUNGLE" {
		t.Fatalf("spectator role = %q, %v", role, err)
	}
	offline.Store(true)
	if err := processor.checkSpectator(ctx, player); err != nil {
		t.Fatal(err)
	}
	if err := store.EndGame(ctx, player); err != nil {
		t.Fatal(err)
	}
	var status string
	var pending int
	if err := pool.QueryRow(ctx, `SELECT status FROM riot_accounts WHERE id = 'linked'`).Scan(&status); err != nil || status != "idle" {
		t.Fatalf("linked game status = %q, %v", status, err)
	}
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM worker_outbox`).Scan(&pending); err != nil || pending != 2 {
		t.Fatalf("pending follow-up jobs = %d, %v", pending, err)
	}
	if _, err := store.DeliverOutbox(ctx, failingJobQueue{}); err == nil {
		t.Fatal("outbox delivery failure was ignored")
	}
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM worker_outbox`).Scan(&pending); err != nil || pending != 2 {
		t.Fatalf("failed delivery lost outbox rows: %d, %v", pending, err)
	}

	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+pgx.Identifier{queueSchema}.Sanitize()); err != nil {
		t.Fatal(err)
	}
	defer func() {
		_, err := admin.Exec(context.Background(), "DROP SCHEMA "+pgx.Identifier{queueSchema}.Sanitize()+" CASCADE")
		if err != nil {
			t.Errorf("remove test queue schema: %v", err)
		}
	}()
	queueOptions := postgresbackend.Options{ConnString: cleanURL, Schema: queueSchema}
	if err := postgresbackend.Migrate(ctx, queueOptions); err != nil {
		t.Fatalf("migrate isolated queue schema: %v", err)
	}
	queueOptions.SkipMigrations = true
	backend := postgresbackend.New(queueOptions)
	queue, err := bullmq.NewQueue(QueueName, &bullmq.QueueOptions{Backend: backend})
	if err != nil {
		t.Fatal(err)
	}
	defer queue.Close()
	for range 2 {
		delivered, err := store.DeliverOutbox(ctx, queue)
		if err != nil || !delivered {
			t.Fatalf("deliver outbox = %v, %v", delivered, err)
		}
	}
	if delivered, err := store.DeliverOutbox(ctx, queue); err != nil || delivered {
		t.Fatalf("expected empty outbox: %v, %v", delivered, err)
	}
	if state, err := queue.JobState(ctx, "match-canonical-124"); err != nil || state != bullmq.StateDelayed {
		t.Fatalf("match job state = %s, %v", state, err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO worker_outbox (id, name, data, run_after)
		VALUES ('match-canonical-124', 'match', '{"bootcamperId":"canonical","gameId":"124"}', now())`); err != nil {
		t.Fatal(err)
	}
	if delivered, err := store.DeliverOutbox(ctx, queue); err != nil || !delivered {
		t.Fatalf("redeliver published outbox job = %v, %v", delivered, err)
	}
	scheduler := NewScheduler(store, queue)
	if err := scheduler.Reconcile(ctx); err != nil {
		t.Fatal(err)
	}
	first, err := queue.JobSchedulers(ctx, 0, -1, true)
	if err != nil || len(first) != 11 {
		t.Fatalf("initial schedulers = %d, %v", len(first), err)
	}
	if _, err := pool.Exec(ctx, `UPDATE bootcampers SET planned_end_date = current_date - 1 WHERE id IN ('canonical', 'linked')`); err != nil {
		t.Fatal(err)
	}
	if err := scheduler.Reconcile(ctx); err != nil {
		t.Fatal(err)
	}
	second, err := queue.JobSchedulers(ctx, 0, -1, true)
	if err != nil || len(second) != 4 {
		t.Fatal(fmt.Sprintf("remaining schedulers = %d, %v", len(second), err))
	}
	if _, err := pool.Exec(ctx, `INSERT INTO user_bootcampers (bootcamper_id, start_date, planned_end_date)
		VALUES ('canonical', now() - interval '1 day', now() + interval '1 day')`); err != nil {
		t.Fatal(err)
	}
	if err := scheduler.Reconcile(ctx); err != nil {
		t.Fatal(err)
	}
	if schedulers, err := queue.JobSchedulers(ctx, 0, -1, true); err != nil || len(schedulers) != 11 {
		t.Fatalf("associated player schedulers = %d, %v", len(schedulers), err)
	}

	workQueue, err := bullmq.NewQueue("worker-integration", &bullmq.QueueOptions{Backend: backend})
	if err != nil {
		t.Fatal(err)
	}
	defer workQueue.Close()
	work, err := bullmq.NewWorker("worker-integration", processor.Process, &bullmq.WorkerOptions{Backend: backend})
	if err != nil {
		t.Fatal(err)
	}
	runDone := make(chan error, 1)
	go func() { runDone <- work.Run(context.Background()) }()
	defer func() {
		if err := work.Close(); err != nil {
			t.Errorf("close worker: %v", err)
		}
		<-runDone
	}()
	job, err := workQueue.Add(ctx, "match", map[string]string{"bootcamperId": "canonical", "gameId": "123"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	for {
		state, err := workQueue.JobState(ctx, job.ID)
		if err != nil {
			t.Fatal(err)
		}
		if state == bullmq.StateCompleted {
			break
		}
		if state == bullmq.StateFailed {
			t.Fatal("match job failed")
		}
		select {
		case <-ctx.Done():
			t.Fatal("worker did not complete match job")
		case <-time.After(50 * time.Millisecond):
		}
	}
	var processed bool
	if err := pool.QueryRow(ctx, `SELECT (match_data->'metadata'->>'processed')::boolean FROM games WHERE id='game'`).Scan(&processed); err != nil || !processed {
		t.Fatalf("match job result = %v, %v", processed, err)
	}
}
