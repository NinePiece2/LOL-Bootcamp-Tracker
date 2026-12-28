package store

import (
	"context"
	"errors"
	"fmt"
	"net/url"

	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/riot"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Store struct {
	pool *pgxpool.Pool
}

type Player struct {
	ID, PUUID, Region, SummonerName, Status       string
	RiotID, LastGameID, TwitchUserID, TwitchLogin *string
	IsDefault                                     bool
}

// DatabaseConfig translates Prisma's schema URL parameter to pgx search_path.
func DatabaseConfig(rawURL string) (*pgxpool.Config, string, error) {
	u, err := url.Parse(rawURL)
	if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") || u.Host == "" {
		return nil, "", errors.New("DATABASE_URL must be a PostgreSQL connection URL")
	}
	query := u.Query()
	schema := query.Get("schema")
	if schema == "" {
		schema = "public"
	}
	query.Del("schema")
	u.RawQuery = query.Encode()
	cleanURL := u.String()
	config, err := pgxpool.ParseConfig(cleanURL)
	if err != nil {
		return nil, "", fmt.Errorf("invalid DATABASE_URL: %w", err)
	}
	config.ConnConfig.RuntimeParams["search_path"] = pgx.Identifier{schema}.Sanitize()
	return config, cleanURL, nil
}

func NewStore(pool *pgxpool.Pool) *Store { return &Store{pool: pool} }

func (s *Store) CheckSchema(ctx context.Context) error {
	var ready bool
	err := s.pool.QueryRow(ctx, `SELECT
		to_regclass('bootcampers') IS NOT NULL AND to_regclass('games') IS NOT NULL
		AND to_regclass('auth_sessions') IS NOT NULL AND to_regclass('worker_outbox') IS NOT NULL
		AND to_regclass('drizzle.__drizzle_migrations') IS NOT NULL`).Scan(&ready)
	if err != nil {
		return fmt.Errorf("check application schema: %w", err)
	}
	if !ready {
		return errors.New("application schema is not migrated; prepare a new database before starting the worker")
	}
	return nil
}

func (s *Store) Player(ctx context.Context, id string) (*Player, error) {
	var player Player
	err := s.pool.QueryRow(ctx, `
		SELECT id, puuid, region, summoner_name, status, riot_id, last_game_id,
		       twitch_user_id, twitch_login, is_default
		FROM bootcampers WHERE id = $1`, id).Scan(
		&player.ID, &player.PUUID, &player.Region, &player.SummonerName, &player.Status,
		&player.RiotID, &player.LastGameID, &player.TwitchUserID, &player.TwitchLogin, &player.IsDefault,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("fetch player: %w", err)
	}
	return &player, nil
}

func (s *Store) UpdateName(ctx context.Context, player *Player, account riot.RiotAccount) error {
	if account.GameName == "" || account.TagLine == "" {
		return errors.New("Riot account response has no game name or tag")
	}
	_, err := s.pool.Exec(ctx, `
		UPDATE bootcampers SET summoner_name = $2, riot_id = $3, updated_at = now()
		WHERE id = $1 OR (linked_to_default_id = $1 AND NOT is_default)`,
		player.ID, account.GameName, account.GameName+"#"+account.TagLine)
	if err != nil {
		return fmt.Errorf("update player name: %w", err)
	}
	return nil
}

func (s *Store) SaveMatch(ctx context.Context, playerID, gameID string, match []byte) error {
	_, err := s.pool.Exec(ctx, `UPDATE games SET match_data = $3::jsonb
		WHERE bootcamper_id = $1 AND riot_game_id = $2`, playerID, gameID, string(match))
	if err != nil {
		return fmt.Errorf("save match data: %w", err)
	}
	return nil
}
