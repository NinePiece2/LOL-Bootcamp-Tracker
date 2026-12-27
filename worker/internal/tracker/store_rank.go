package tracker

import (
	"context"
	"errors"
	"fmt"

	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/ranks"
	"github.com/jackc/pgx/v5"
)

func (s *Store) SaveRanks(ctx context.Context, player *Player, entries []ranks.Entry) error {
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

	var soloTier, soloRank, flexTier, flexRank *string
	var soloLP, flexLP *int
	err = tx.QueryRow(ctx, `
		SELECT peak_solo_tier, peak_solo_rank, peak_solo_lp,
		       peak_flex_tier, peak_flex_rank, peak_flex_lp
		FROM bootcampers WHERE id = $1 FOR UPDATE`, player.ID).Scan(
		&soloTier, &soloRank, &soloLP, &flexTier, &flexRank, &flexLP,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("fetch peak ranks: %w", err)
	}
	peakSolo, err := choosePeak(solo, soloTier, soloRank, soloLP)
	if err != nil {
		return err
	}
	peakFlex, err := choosePeak(flex, flexTier, flexRank, flexLP)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `
		UPDATE bootcampers SET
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
		  rank_updated_at = now(), peak_updated_at = now(), updated_at = now()
		WHERE id = $1 OR (linked_to_default_id = $1 AND NOT is_default)`,
		player.ID, entryTier(solo), entryRank(solo), entryLP(solo), entryWins(solo), entryLosses(solo),
		entryTier(flex), entryRank(flex), entryLP(flex), entryWins(flex), entryLosses(flex),
		entryTier(peakSolo), entryRank(peakSolo), entryLP(peakSolo),
		entryTier(peakFlex), entryRank(peakFlex), entryLP(peakFlex))
	if err != nil {
		return fmt.Errorf("update ranks: %w", err)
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
