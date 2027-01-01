package store

import (
	"context"
	"errors"
	"fmt"
	"net/url"

	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/twitch"
	"github.com/jackc/pgx/v5"
)

func (s *Store) SaveStream(ctx context.Context, streamer *Streamer, stream *twitch.TwitchStream) error {
	if streamer.TwitchUserID == nil || streamer.TwitchLogin == nil {
		return errors.New("player has no Twitch user ID or login")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin Twitch update: %w", err)
	}
	defer tx.Rollback(ctx)
	var id string
	err = tx.QueryRow(ctx, `SELECT id FROM bootcampers WHERE id = $1 FOR UPDATE`, streamer.BootcamperID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("lock player for Twitch update: %w", err)
	}
	if stream == nil {
		_, err = tx.Exec(ctx, `UPDATE twitch_streams SET live = false, ended_at = now(), last_checked = now()
			WHERE bootcamper_id = $1 AND live`, streamer.BootcamperID)
	} else {
		err = tx.QueryRow(ctx, `SELECT id FROM twitch_streams WHERE bootcamper_id = $1
			ORDER BY started_at DESC LIMIT 1`, streamer.BootcamperID).Scan(&id)
		streamURL := "https://www.twitch.tv/" + url.PathEscape(*streamer.TwitchLogin)
		if errors.Is(err, pgx.ErrNoRows) {
			_, err = tx.Exec(ctx, `INSERT INTO twitch_streams
				(bootcamper_id, twitch_user_id, stream_url, live, title, started_at, last_checked)
				VALUES ($1, $2, $3, true, $4, $5, now())`,
				streamer.BootcamperID, *streamer.TwitchUserID, streamURL, stream.Title, stream.StartedAt)
		} else if err == nil {
			_, err = tx.Exec(ctx, `UPDATE twitch_streams SET twitch_user_id=$2, stream_url=$3,
				live=true, title=$4, started_at=$5, ended_at=NULL, last_checked=now() WHERE id=$1`,
				id, *streamer.TwitchUserID, streamURL, stream.Title, stream.StartedAt)
		}
	}
	if err != nil {
		return fmt.Errorf("save Twitch stream: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit Twitch update: %w", err)
	}
	return nil
}
