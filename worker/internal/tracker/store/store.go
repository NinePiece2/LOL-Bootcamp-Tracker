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

// Account is one Riot account of a bootcamper.
type Account struct {
	ID, BootcamperID, PUUID, Region, SummonerName, Status string
	RiotID, LastGameID                                    *string
}

type Streamer struct {
	BootcamperID              string
	TwitchUserID, TwitchLogin *string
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
		AND to_regclass('riot_accounts') IS NOT NULL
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

func (s *Store) Account(ctx context.Context, id string) (*Account, error) {
	var account Account
	err := s.pool.QueryRow(ctx, `
		SELECT id, bootcamper_id, puuid, region, summoner_name, status, riot_id, last_game_id
		FROM riot_accounts WHERE id = $1`, id).Scan(
		&account.ID, &account.BootcamperID, &account.PUUID, &account.Region,
		&account.SummonerName, &account.Status, &account.RiotID, &account.LastGameID,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("fetch account: %w", err)
	}
	return &account, nil
}

func (s *Store) Streamer(ctx context.Context, bootcamperID string) (*Streamer, error) {
	var streamer Streamer
	err := s.pool.QueryRow(ctx, `SELECT id, twitch_user_id, twitch_login FROM bootcampers WHERE id = $1`,
		bootcamperID).Scan(&streamer.BootcamperID, &streamer.TwitchUserID, &streamer.TwitchLogin)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("fetch streamer: %w", err)
	}
	return &streamer, nil
}

func (s *Store) UpdateName(ctx context.Context, account *Account, riotAccount riot.RiotAccount) error {
	if riotAccount.GameName == "" || riotAccount.TagLine == "" {
		return errors.New("Riot account response has no game name or tag")
	}
	_, err := s.pool.Exec(ctx, `
		UPDATE riot_accounts SET summoner_name = $3, riot_id = $4, updated_at = now()
		WHERE puuid = $1 AND region = $2`,
		account.PUUID, account.Region, riotAccount.GameName, riotAccount.GameName+"#"+riotAccount.TagLine)
	if err != nil {
		return fmt.Errorf("update player name: %w", err)
	}
	return nil
}

func (s *Store) SaveMatch(ctx context.Context, account *Account, gameID string, match []byte) error {
	_, err := s.pool.Exec(ctx, `UPDATE games SET match_data = $4::jsonb
		WHERE riot_game_id = $3
		AND account_id IN (SELECT id FROM riot_accounts WHERE puuid = $1 AND region = $2)`,
		account.PUUID, account.Region, gameID, string(match))
	if err != nil {
		return fmt.Errorf("save match data: %w", err)
	}
	return nil
}
