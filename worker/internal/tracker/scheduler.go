package tracker

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/store"
	bullmq "github.com/taskforcesh/bullmq-go"
)

const QueueName = "bootcamp-tracker"
const schedulerPrefix = "tracker-"

type schedulerQueue interface {
	JobSchedulers(context.Context, int64, int64, bool) ([]*bullmq.JobScheduler, error)
	UpsertJobScheduler(context.Context, string, bullmq.RepeatOptions, *bullmq.JobTemplate) (*bullmq.Job, error)
	RemoveJobScheduler(context.Context, string) (bool, error)
}

type schedulerPlayers interface {
	ActivePlayers(context.Context) ([]store.ScheduledPlayer, error)
}

type Scheduler struct {
	players schedulerPlayers
	queue   schedulerQueue
}

func NewScheduler(store *store.Store, queue *bullmq.Queue) *Scheduler {
	return &Scheduler{players: store, queue: queue}
}

type jobSpec struct {
	id, name string
	every    time.Duration
	pattern  string
	data     any
}

func desiredJobs(players []store.ScheduledPlayer) map[string]jobSpec {
	jobs := map[string]jobSpec{}
	add := func(kind, id string, interval time.Duration) {
		key := schedulerPrefix + kind + "-" + id
		jobs[key] = jobSpec{id: key, name: kind, every: interval, data: map[string]string{"bootcamperId": id}}
	}
	for _, player := range players {
		add("spectator", player.ID, time.Minute)
		add("name", player.ID, time.Hour)
		add("rank", player.ID, 5*time.Minute)
		if player.HasTwitch {
			add("twitch", player.ID, time.Minute)
		}
	}
	key := schedulerPrefix + "playrates"
	jobs[key] = jobSpec{id: key, name: "playrates", pattern: "0 0 * * *", data: map[string]string{}}
	return jobs
}

func (s *Scheduler) Reconcile(ctx context.Context) error {
	players, err := s.players.ActivePlayers(ctx)
	if err != nil {
		return err
	}
	existing, err := s.queue.JobSchedulers(ctx, 0, -1, true)
	if err != nil {
		return fmt.Errorf("list job schedulers: %w", err)
	}
	desired := desiredJobs(players)
	added, removed := 0, 0
	for _, job := range existing {
		if !strings.HasPrefix(job.ID, schedulerPrefix) {
			continue
		}
		spec, ok := desired[job.ID]
		if !ok {
			if _, err := s.queue.RemoveJobScheduler(ctx, job.ID); err != nil {
				return fmt.Errorf("remove obsolete scheduler %s: %w", job.ID, err)
			}
			removed++
			continue
		}
		if job.Every == spec.every.Milliseconds() && job.Pattern == spec.pattern && job.Name == spec.name {
			delete(desired, job.ID)
		}
	}
	for _, spec := range desired {
		repeat := bullmq.RepeatOptions{Every: spec.every.Milliseconds(), Pattern: spec.pattern}
		if spec.pattern != "" {
			repeat.Tz = "UTC"
			repeat.Immediately = true
		}
		_, err := s.queue.UpsertJobScheduler(ctx, spec.id, repeat,
			&bullmq.JobTemplate{Name: spec.name, Data: spec.data})
		if err != nil {
			return fmt.Errorf("create scheduler %s: %w", spec.id, err)
		}
		added++
	}
	slog.Debug("worker schedulers reconciled", "active_players", len(players), "added", added, "removed", removed)
	return nil
}
