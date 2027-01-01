package store

import (
	"context"
	"fmt"

	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/ranks"
	"github.com/jackc/pgx/v5"
)

// SaveRanks stores the league entries on every row for this Riot account.
// positions holds Challenger ladder positions by queue type: a nil value means
// the player is not in Challenger, a missing key keeps the stored position.
func (s *Store) SaveRanks(ctx context.Context, account *Account, entries []ranks.Entry, positions map[string]*int) error {
	var solo, flex *ranks.Entry
	for i := range entries {
		switch entries[i].QueueType {
		case "RANKED_SOLO_5x5":
			solo = &entries[i]
		case "RANKED_FLEX_SR":
			flex = &entries[i]
		}
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin rank update: %w", err)
	}
	defer tx.Rollback(ctx)

	type peaks struct {
		id                                     string
		soloTier, soloRank, flexTier, flexRank *string
		soloLP, flexLP                         *int
	}
	rows, err := tx.Query(ctx, `
		SELECT id, peak_solo_tier, peak_solo_rank, peak_solo_lp,
		       peak_flex_tier, peak_flex_rank, peak_flex_lp
		FROM riot_accounts WHERE puuid = $1 AND region = $2 ORDER BY id FOR UPDATE`,
		account.PUUID, account.Region)
	if err != nil {
		return fmt.Errorf("fetch peak ranks: %w", err)
	}
	stored, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (peaks, error) {
		var p peaks
		err := row.Scan(&p.id, &p.soloTier, &p.soloRank, &p.soloLP, &p.flexTier, &p.flexRank, &p.flexLP)
		return p, err
	})
	if err != nil {
		return fmt.Errorf("read peak ranks: %w", err)
	}
	soloPosition, soloKnown := positions["RANKED_SOLO_5x5"]
	flexPosition, flexKnown := positions["RANKED_FLEX_SR"]
	for _, previous := range stored {
		peakSolo, err := choosePeak(solo, previous.soloTier, previous.soloRank, previous.soloLP)
		if err != nil {
			return err
		}
		peakFlex, err := choosePeak(flex, previous.flexTier, previous.flexRank, previous.flexLP)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			UPDATE riot_accounts SET
			  current_solo_tier = COALESCE($2, current_solo_tier),
			  current_solo_rank = COALESCE($3, current_solo_rank),
			  current_solo_lp = COALESCE($4, current_solo_lp),
			  current_solo_wins = COALESCE($5, current_solo_wins),
			  current_solo_losses = COALESCE($6, current_solo_losses),
			  current_flex_tier = COALESCE($7, current_flex_tier),
			  current_flex_rank = COALESCE($8, current_flex_rank),
			  current_flex_lp = COALESCE($9, current_flex_lp),
			  current_flex_wins = COALESCE($10, current_flex_wins),
			  current_flex_losses = COALESCE($11, current_flex_losses),
			  peak_solo_tier = COALESCE($12, peak_solo_tier),
			  peak_solo_rank = COALESCE($13, peak_solo_rank),
			  peak_solo_lp = COALESCE($14, peak_solo_lp),
			  peak_flex_tier = COALESCE($15, peak_flex_tier),
			  peak_flex_rank = COALESCE($16, peak_flex_rank),
			  peak_flex_lp = COALESCE($17, peak_flex_lp),
			  current_solo_ladder_position = CASE WHEN $18::boolean THEN $19::integer ELSE current_solo_ladder_position END,
			  current_flex_ladder_position = CASE WHEN $20::boolean THEN $21::integer ELSE current_flex_ladder_position END,
			  peak_solo_ladder_position = LEAST(peak_solo_ladder_position, $19::integer),
			  peak_flex_ladder_position = LEAST(peak_flex_ladder_position, $21::integer),
			  rank_updated_at = now(), peak_updated_at = now(), updated_at = now()
			WHERE id = $1`,
			previous.id, entryTier(solo), entryRank(solo), entryLP(solo), entryWins(solo), entryLosses(solo),
			entryTier(flex), entryRank(flex), entryLP(flex), entryWins(flex), entryLosses(flex),
			entryTier(peakSolo), entryRank(peakSolo), entryLP(peakSolo),
			entryTier(peakFlex), entryRank(peakFlex), entryLP(peakFlex),
			soloKnown, soloPosition, flexKnown, flexPosition)
		if err != nil {
			return fmt.Errorf("update ranks: %w", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit ranks: %w", err)
	}
	return nil
}

func choosePeak(current *ranks.Entry, tier, rank *string, lp *int) (*ranks.Entry, error) {
	if current == nil {
		return nil, nil
	}
	var peak ranks.Entry
	if tier != nil {
		peak.Tier = *tier
	}
	if rank != nil {
		peak.Rank = *rank
	}
	if lp != nil {
		peak.LeaguePoints = *lp
	}
	higher, err := ranks.HigherPeak(*current, peak)
	if err != nil {
		return nil, err
	}
	if higher {
		return current, nil
	}
	return nil, nil
}

func entryTier(entry *ranks.Entry) any {
	if entry == nil {
		return nil
	}
	return entry.Tier
}
func entryRank(entry *ranks.Entry) any {
	if entry == nil {
		return nil
	}
	return entry.Rank
}
func entryLP(entry *ranks.Entry) any {
	if entry == nil {
		return nil
	}
	return entry.LeaguePoints
}
func entryWins(entry *ranks.Entry) any {
	if entry == nil {
		return nil
	}
	return entry.Wins
}
func entryLosses(entry *ranks.Entry) any {
	if entry == nil {
		return nil
	}
	return entry.Losses
}
