package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	bullmq "github.com/taskforcesh/bullmq-go"
)

// lockAccounts locks every row for this Riot account, in a stable order.
func lockAccounts(ctx context.Context, tx pgx.Tx, account *Account) error {
	_, err := tx.Exec(ctx, `SELECT id FROM riot_accounts WHERE puuid = $1 AND region = $2
		ORDER BY id FOR UPDATE`, account.PUUID, account.Region)
	if err != nil {
		return fmt.Errorf("lock accounts: %w", err)
	}
	return nil
}

func (s *Store) StartGame(ctx context.Context, account *Account, gameID string, startedAt time.Time, data []byte) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin game update: %w", err)
	}
	defer tx.Rollback(ctx)
	if err := lockAccounts(ctx, tx, account); err != nil {
		return err
	}
	var status string
	var currentID *string
	err = tx.QueryRow(ctx, `SELECT status, last_game_id FROM riot_accounts WHERE id = $1`, account.ID).
		Scan(&status, &currentID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("read account for game update: %w", err)
	}
	if status == "in_game" && currentID != nil && *currentID == gameID {
		return nil
	}
	_, err = tx.Exec(ctx, `
		UPDATE riot_accounts SET status = 'in_game', last_game_id = $3, updated_at = now()
		WHERE puuid = $1 AND region = $2`,
		account.PUUID, account.Region, gameID)
	if err != nil {
		return fmt.Errorf("update live account: %w", err)
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO games (bootcamper_id, account_id, riot_game_id, started_at, status, match_data)
		SELECT bootcamper_id, id, $3, $4, 'in_progress', $5::jsonb
		FROM riot_accounts WHERE puuid = $1 AND region = $2
		ON CONFLICT (riot_game_id, account_id) DO UPDATE SET status = 'in_progress', match_data = EXCLUDED.match_data`,
		account.PUUID, account.Region, gameID, startedAt, string(data))
	if err != nil {
		return fmt.Errorf("save live game: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit live game: %w", err)
	}
	return nil
}

func (s *Store) EndGame(ctx context.Context, account *Account) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin game completion: %w", err)
	}
	defer tx.Rollback(ctx)
	if err := lockAccounts(ctx, tx, account); err != nil {
		return err
	}
	var status string
	var gameID *string
	err = tx.QueryRow(ctx, `SELECT status, last_game_id FROM riot_accounts WHERE id = $1`, account.ID).
		Scan(&status, &gameID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("read account for game completion: %w", err)
	}
	if status != "in_game" || gameID == nil || *gameID == "" {
		return nil
	}
	_, err = tx.Exec(ctx, `UPDATE riot_accounts SET status='idle', updated_at=now()
		WHERE puuid = $1 AND region = $2`, account.PUUID, account.Region)
	if err != nil {
		return fmt.Errorf("mark account idle: %w", err)
	}
	_, err = tx.Exec(ctx, `UPDATE games SET status='completed', ended_at=now()
		WHERE riot_game_id = $3 AND status IN ('live', 'in_progress')
		AND account_id IN (SELECT id FROM riot_accounts WHERE puuid = $1 AND region = $2)`,
		account.PUUID, account.Region, *gameID)
	if err != nil {
		return fmt.Errorf("complete game: %w", err)
	}
	data, err := json.Marshal(map[string]string{"accountId": account.ID, "gameId": *gameID})
	if err != nil {
		return fmt.Errorf("encode follow-up job: %w", err)
	}
	for _, task := range []struct {
		name  string
		delay time.Duration
	}{{"match", time.Minute}, {"rank", 95 * time.Second}} {
		id := task.name + "-" + account.ID + "-" + *gameID
		_, err = tx.Exec(ctx, `INSERT INTO worker_outbox (id, name, data, run_after)
			VALUES ($1, $2, $3::jsonb, now() + $4 * interval '1 second') ON CONFLICT (id) DO NOTHING`,
			id, task.name, string(data), int(task.delay.Seconds()))
		if err != nil {
			return fmt.Errorf("save %s follow-up: %w", task.name, err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit game completion: %w", err)
	}
	return nil
}

type jobQueue interface {
	Add(context.Context, string, any, *bullmq.JobOptions) (*bullmq.Job, error)
}

// DeliverOutbox uses a database row lock and stable job ID to tolerate crashes
// between publishing a job and deleting its outbox row.
func (s *Store) DeliverOutbox(ctx context.Context, queue jobQueue) (bool, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return false, fmt.Errorf("begin outbox delivery: %w", err)
	}
	defer tx.Rollback(ctx)
	var id, name string
	var data json.RawMessage
	var runAfter time.Time
	err = tx.QueryRow(ctx, `SELECT id, name, data, run_after FROM worker_outbox
		ORDER BY created_at, id FOR UPDATE SKIP LOCKED LIMIT 1`).Scan(&id, &name, &data, &runAfter)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("read worker outbox: %w", err)
	}
	delay := time.Until(runAfter).Milliseconds()
	if delay < 0 {
		delay = 0
	}
	_, err = queue.Add(ctx, name, data, &bullmq.JobOptions{
		JobID: id, Delay: bullmq.Int64(delay),
		Attempts: bullmq.Int64(8), Backoff: &bullmq.Backoff{Type: bullmq.BackoffExponential, Delay: 10000},
		RemoveOnComplete: bullmq.KeepAge(30 * 24 * 60 * 60), RemoveOnFail: bullmq.KeepAge(30 * 24 * 60 * 60),
	})
	if err != nil {
		return false, fmt.Errorf("publish outbox job %s: %w", id, err)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM worker_outbox WHERE id=$1`, id); err != nil {
		return false, fmt.Errorf("remove delivered outbox job: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return false, fmt.Errorf("commit outbox delivery: %w", err)
	}
	slog.Debug("outbox job delivered", "job_id", id, "job_name", name, "delay_ms", delay)
	return true, nil
}
