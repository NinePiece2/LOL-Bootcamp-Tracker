package store

import (
	"context"
	"fmt"
)

type ScheduledPlayer struct {
	ID        string
	HasTwitch bool
}

func (s *Store) ActivePlayers(ctx context.Context) ([]ScheduledPlayer, error) {
	rows, err := s.pool.Query(ctx, `
		WITH canonical AS MATERIALIZED (
		  SELECT DISTINCT ON (puuid) id, puuid, is_default,
		         twitch_user_id IS NOT NULL AND twitch_login IS NOT NULL AS has_twitch
		  FROM bootcampers
		  WHERE (start_date <= CURRENT_DATE
		    AND (planned_end_date >= CURRENT_DATE OR actual_end_date >= CURRENT_DATE))
		    OR (status = 'in_game' AND linked_to_default_id IS NULL)
		    OR EXISTS (
		      SELECT 1 FROM user_bootcampers AS ub WHERE ub.bootcamper_id = bootcampers.id
		      AND ub.start_date <= now() AND (ub.planned_end_date IS NULL OR ub.planned_end_date >= now())
		    )
		  ORDER BY puuid, is_default DESC, created_at, id
		), linked AS (
		  UPDATE bootcampers AS b SET
		    linked_to_default_id = CASE WHEN b.id = canonical.id THEN NULL ELSE canonical.id END,
		    updated_at = now()
		  FROM canonical
		  WHERE b.puuid = canonical.puuid AND NOT b.is_default
		    AND b.linked_to_default_id IS DISTINCT FROM
		      CASE WHEN b.id = canonical.id THEN NULL ELSE canonical.id END
		  RETURNING b.id
		)
		SELECT id, has_twitch FROM canonical`)
	if err != nil {
		return nil, fmt.Errorf("list active players: %w", err)
	}
	defer rows.Close()
	var players []ScheduledPlayer
	for rows.Next() {
		var player ScheduledPlayer
		if err := rows.Scan(&player.ID, &player.HasTwitch); err != nil {
			return nil, fmt.Errorf("read active player: %w", err)
		}
		players = append(players, player)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read active players: %w", err)
	}
	return players, nil
}
