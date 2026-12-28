package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/signal"
	"strings"
	"syscall"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
	"github.com/taskforcesh/bullmq-go/postgresbackend"

	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/playrates"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/riot"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/store"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/twitch"
)

func main() {
	level, err := logLevel(os.Getenv("WORKER_LOG_LEVEL"))
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	slog.SetDefault(newLogger(os.Stdout, level))
	if err := run(); err != nil {
		slog.Error("worker stopped", "error", err)
		os.Exit(1)
	}
}

func newLogger(output io.Writer, level slog.Level) *slog.Logger {
	return slog.New(slog.NewJSONHandler(output, &slog.HandlerOptions{
		Level: level,
		ReplaceAttr: func(groups []string, attr slog.Attr) slog.Attr {
			if len(groups) == 0 && attr.Key == slog.TimeKey && attr.Value.Kind() == slog.KindTime {
				return slog.String(slog.TimeKey, attr.Value.Time().Format("2006-01-02T15:04:05.000Z07:00"))
			}
			return attr
		},
	}))
}

func logLevel(value string) (slog.Level, error) {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "", "info":
		return slog.LevelInfo, nil
	case "debug":
		return slog.LevelDebug, nil
	case "warn", "warning":
		return slog.LevelWarn, nil
	case "error":
		return slog.LevelError, nil
	default:
		return 0, fmt.Errorf("invalid WORKER_LOG_LEVEL %q (expected debug, info, warn, or error)", value)
	}
}

func run() error {
	for _, path := range []string{".env", "../.env"} {
		if _, err := os.Stat(path); err == nil {
			if err := godotenv.Load(path); err != nil {
				return fmt.Errorf("load environment file: %w", err)
			}
			break
		} else if !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("check environment file: %w", err)
		}
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	config, queueURL, err := store.DatabaseConfig(os.Getenv("DATABASE_URL"))
	if err != nil {
		return err
	}
	queueSchema := os.Getenv("BULLMQ_SCHEMA")
	if queueSchema == "" {
		queueSchema = "bullmq"
	}
	if len(os.Args) > 1 {
		if len(os.Args) != 2 || os.Args[1] != "migrate-queue" {
			return errors.New("usage: worker [migrate-queue]")
		}
		if err := postgresbackend.Migrate(ctx, postgresbackend.Options{ConnString: queueURL, Schema: queueSchema}); err != nil {
			return fmt.Errorf("migrate BullMQ queue schema: %w", err)
		}
		slog.Info("BullMQ queue schema is ready")
		return nil
	}
	riotClient, err := riot.NewRiotClient(os.Getenv("RIOT_API_KEY"))
	if err != nil {
		return err
	}
	twitchClient, err := twitch.NewTwitchClient(os.Getenv("TWITCH_CLIENT_ID"), os.Getenv("TWITCH_CLIENT_SECRET"))
	if err != nil {
		return err
	}
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		return fmt.Errorf("create application database pool: %w", err)
	}
	defer pool.Close()
	if err := pool.Ping(ctx); err != nil {
		return fmt.Errorf("connect application database: %w", err)
	}
	db := store.NewStore(pool)
	processor := tracker.NewProcessor(db, riotClient, twitchClient, playrates.NewPlayrateClient())
	slog.Info("starting PostgreSQL BullMQ worker", "queue", tracker.QueueName, "queue_schema", queueSchema)
	return tracker.Run(ctx, db, queueURL, queueSchema, processor)
}
