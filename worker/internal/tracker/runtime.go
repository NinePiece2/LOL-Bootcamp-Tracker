package tracker

import (
	"context"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/store"
	bullmq "github.com/taskforcesh/bullmq-go"
	"github.com/taskforcesh/bullmq-go/postgresbackend"
)

func Run(ctx context.Context, store *store.Store, queueURL, queueSchema string, processor *Processor) error {
	if err := store.CheckSchema(ctx); err != nil {
		return err
	}
	if err := postgresbackend.Migrate(ctx, postgresbackend.Options{ConnString: queueURL, Schema: queueSchema}); err != nil {
		return fmt.Errorf("migrate BullMQ queue schema: %w", err)
	}
	backend := postgresbackend.New(postgresbackend.Options{
		ConnString: queueURL, Schema: queueSchema, SkipMigrations: true,
	})
	queue, err := bullmq.NewQueue(QueueName, &bullmq.QueueOptions{
		Backend: backend,
		DefaultJobOptions: &bullmq.JobOptions{
			Attempts: bullmq.Int64(8), Backoff: &bullmq.Backoff{Type: bullmq.BackoffExponential, Delay: 10000},
			RemoveOnComplete: bullmq.KeepAge(30 * 24 * 60 * 60), RemoveOnFail: bullmq.KeepAge(30 * 24 * 60 * 60),
		},
	})
	if err != nil {
		return fmt.Errorf("create queue: %w", err)
	}
	defer queue.Close()
	if _, err := queue.JobSchedulers(ctx, 0, 0, true); err != nil {
		return fmt.Errorf("check BullMQ queue schema: %w", err)
	}
	scheduler := NewScheduler(store, queue)
	if err := scheduler.Reconcile(ctx); err != nil {
		return fmt.Errorf("initial scheduler reconciliation: %w", err)
	}
	worker, err := bullmq.NewWorker(QueueName, processor.Process, &bullmq.WorkerOptions{
		Backend: backend, Concurrency: 5,
	})
	if err != nil {
		return fmt.Errorf("create worker: %w", err)
	}
	defer worker.Close()
	go func() {
		for event := range worker.Events() {
			if event.Type == bullmq.EventError || event.Type == bullmq.EventFailed {
				if event.Job != nil {
					log.Printf("worker job %s (%s) failed: %v", event.Job.ID, event.Job.Name, event.Err)
				} else {
					log.Printf("worker error: %v", event.Err)
				}
			}
		}
	}()
	runErr := make(chan error, 1)
	go func() { runErr <- worker.Run(context.Background()) }()
	reconcile := time.NewTicker(2 * time.Minute)
	defer reconcile.Stop()
	outbox := time.NewTicker(2 * time.Second)
	defer outbox.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil
		case err := <-runErr:
			if err == nil {
				return errors.New("worker stopped unexpectedly")
			}
			return fmt.Errorf("worker stopped: %w", err)
		case <-reconcile.C:
			if err := scheduler.Reconcile(ctx); err != nil {
				log.Printf("scheduler reconciliation failed: %v", err)
			}
		case <-outbox.C:
			for i := 0; i < 100; i++ {
				delivered, err := store.DeliverOutbox(ctx, queue)
				if err != nil {
					log.Printf("outbox delivery failed: %v", err)
					break
				}
				if !delivered {
					break
				}
			}
		}
	}
}
