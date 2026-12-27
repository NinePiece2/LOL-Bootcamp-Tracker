package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/signal"
	"syscall"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
	"github.com/taskforcesh/bullmq-go/postgresbackend"

	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker"
)

func main() {
	if err := run(); err != nil {
		log.Printf("worker stopped: %v", err)
		os.Exit(1)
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
	config, queueURL, err := tracker.DatabaseConfig(os.Getenv("DATABASE_URL"))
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
		log.Print("BullMQ queue schema is ready")
		return nil
	}
	riot, err := tracker.NewRiotClient(os.Getenv("RIOT_API_KEY"))
	if err != nil {
		return err
	}
	twitch, err := tracker.NewTwitchClient(os.Getenv("TWITCH_CLIENT_ID"), os.Getenv("TWITCH_CLIENT_SECRET"))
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
	store := tracker.NewStore(pool)
	processor := tracker.NewProcessor(store, riot, twitch, tracker.NewPlayrateClient())
	log.Print("starting PostgreSQL BullMQ worker")
	return tracker.Run(ctx, store, queueURL, queueSchema, processor)
}
