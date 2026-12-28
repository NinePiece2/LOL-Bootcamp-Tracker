package store

import (
	"context"
	"errors"
	"fmt"

	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/spectator"
)

func (s *Store) Playrates(ctx context.Context) (map[int]spectator.Playrates, error) {
	rows, err := s.pool.Query(ctx, `SELECT champion_id, top_rate, jungle_rate, mid_rate, adc_rate, support_rate FROM champion_playrates`)
	if err != nil {
		return nil, fmt.Errorf("load champion playrates: %w", err)
	}
	defer rows.Close()
	rates := make(map[int]spectator.Playrates)
	for rows.Next() {
		var id int
		var rate spectator.Playrates
		if err := rows.Scan(&id, &rate.Top, &rate.Jungle, &rate.Middle, &rate.Bottom, &rate.Utility); err != nil {
			return nil, fmt.Errorf("read champion playrate: %w", err)
		}
		rates[id] = rate
	}
	return rates, rows.Err()
}

func (s *Store) SavePlayrates(ctx context.Context, rates map[int]spectator.Playrates, patch string) error {
	if len(rates) == 0 || patch == "" {
		return errors.New("playrates and patch must not be empty")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin playrate update: %w", err)
	}
	defer tx.Rollback(ctx)
	for id, rate := range rates {
		_, err := tx.Exec(ctx, `INSERT INTO champion_playrates
			(champion_id, top_rate, jungle_rate, mid_rate, adc_rate, support_rate, patch)
			VALUES ($1,$2,$3,$4,$5,$6,$7)
			ON CONFLICT (champion_id) DO UPDATE SET top_rate=EXCLUDED.top_rate,
			jungle_rate=EXCLUDED.jungle_rate, mid_rate=EXCLUDED.mid_rate, adc_rate=EXCLUDED.adc_rate,
			support_rate=EXCLUDED.support_rate, patch=EXCLUDED.patch, updated_at=now()`,
			id, rate.Top, rate.Jungle, rate.Middle, rate.Bottom, rate.Utility, patch)
		if err != nil {
			return fmt.Errorf("save champion %d playrates: %w", id, err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit playrates: %w", err)
	}
	return nil
}
