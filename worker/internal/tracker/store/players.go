package store

import (
	"context"
	"fmt"
)

// Schedule lists what needs polling: Riot accounts, and bootcampers with a Twitch channel.
type Schedule struct {
	Accounts  []string
	Streamers []string
}

// ActivePlayers returns one account per (puuid, region) so a Riot account shared
// between bootcampers is only polled once.
func (s *Store) ActivePlayers(ctx context.Context) (Schedule, error) {
	var schedule Schedule
	rows, err := s.pool.Query(ctx, `
		WITH active AS MATERIALIZED (
		  SELECT b.id, b.is_default,
		         b.twitch_user_id IS NOT NULL AND b.twitch_login IS NOT NULL AS has_twitch
		  FROM bootcampers AS b
		  WHERE (b.start_date <= CURRENT_DATE
		    AND ((b.planned_end_date IS NULL AND b.actual_end_date IS NULL)
		      OR b.planned_end_date >= CURRENT_DATE OR b.actual_end_date >= CURRENT_DATE))
		    OR EXISTS (
		      SELECT 1 FROM riot_accounts AS a WHERE a.bootcamper_id = b.id AND a.status = 'in_game'
		    )
		    OR EXISTS (
		      SELECT 1 FROM user_bootcampers AS ub WHERE ub.bootcamper_id = b.id
		      AND ub.start_date <= now() AND (ub.planned_end_date IS NULL OR ub.planned_end_date >= now())
		    )
		), accounts AS (
		  SELECT DISTINCT ON (a.puuid, a.region) a.id
		  FROM riot_accounts AS a JOIN active AS b ON b.id = a.bootcamper_id
		  ORDER BY a.puuid, a.region, (a.status = 'in_game') DESC, b.is_default DESC, a.created_at, a.id
		)
		SELECT id, false AS twitch FROM accounts
		UNION ALL
		SELECT id, true FROM active WHERE has_twitch`)
	if err != nil {
		return schedule, fmt.Errorf("list active players: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var twitch bool
		if err := rows.Scan(&id, &twitch); err != nil {
			return schedule, fmt.Errorf("read active player: %w", err)
		}
		if twitch {
			schedule.Streamers = append(schedule.Streamers, id)
		} else {
			schedule.Accounts = append(schedule.Accounts, id)
		}
	}
	if err := rows.Err(); err != nil {
		return schedule, fmt.Errorf("read active players: %w", err)
	}
	return schedule, nil
}
