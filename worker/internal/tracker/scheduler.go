package tracker

import (
	"context"
	"fmt"
	"strings"
	"time"

	bullmq "github.com/taskforcesh/bullmq-go"
)

const QueueName = "bootcamp-tracker"
const schedulerPrefix = "tracker-"

type scheduledPlayer struct {
	ID        string
	HasTwitch bool
}

type schedulerQueue interface {
	JobSchedulers(context.Context, int64, int64, bool) ([]*bullmq.JobScheduler, error)
	UpsertJobScheduler(context.Context, string, bullmq.RepeatOptions, *bullmq.JobTemplate) (*bullmq.Job, error)
	RemoveJobScheduler(context.Context, string) (bool, error)
}

type schedulerPlayers interface {
	ActivePlayers(context.Context) ([]scheduledPlayer, error)
}

type Scheduler struct {
	players schedulerPlayers
	queue   schedulerQueue
}

func NewScheduler(store *Store, queue *bullmq.Queue) *Scheduler {
	return &Scheduler{players: store, queue: queue}
}

func (s *Store) ActivePlayers(ctx context.Context) ([]scheduledPlayer, error) {
	rows, err := s.pool.Query(ctx, `
		WITH canonical AS MATERIALIZED (
		  SELECT DISTINCT ON (puuid) id, puuid, is_default,
		         twitch_user_id IS NOT NULL AND twitch_login IS NOT NULL AS has_twitch
		  FROM bootcampers
		  WHERE (start_date <= CURRENT_DATE
		    AND (planned_end_date >= CURRENT_DATE OR actual_end_date >= CURRENT_DATE))
		    OR (status = 'in_game' AND linked_to_default_id IS NULL)
		    OR EXISTS (
		      SELECT 1 FROM user_bootcampers AS ub WHERE ub.bootcamper_id = bootcampers.id
		      AND ub.start_date <= now() AND (ub.planned_end_date IS NULL OR ub.planned_end_date >= now())
		    )
		  ORDER BY puuid, is_default DESC, created_at, id
		), linked AS (
		  UPDATE bootcampers AS b SET
		    linked_to_default_id = CASE WHEN b.id = canonical.id THEN NULL ELSE canonical.id END,
		    updated_at = now()
		  FROM canonical
		  WHERE b.puuid = canonical.puuid AND NOT b.is_default
		    AND b.linked_to_default_id IS DISTINCT FROM
		      CASE WHEN b.id = canonical.id THEN NULL ELSE canonical.id END
		  RETURNING b.id
		)
		SELECT id, has_twitch FROM canonical`)
	if err != nil {
		return nil, fmt.Errorf("list active players: %w", err)
	}
	defer rows.Close()
	var players []scheduledPlayer
	for rows.Next() {
		var player scheduledPlayer
		if err := rows.Scan(&player.ID, &player.HasTwitch); err != nil {
			return nil, fmt.Errorf("read active player: %w", err)
		}
		players = append(players, player)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read active players: %w", err)
	}
	return players, nil
}

type jobSpec struct {
	id, name string
	every    time.Duration
	pattern  string
	data     any
}

func desiredJobs(players []scheduledPlayer) map[string]jobSpec {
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
	for _, job := range existing {
		if !strings.HasPrefix(job.ID, schedulerPrefix) {
			continue
		}
		spec, ok := desired[job.ID]
		if !ok {
			if _, err := s.queue.RemoveJobScheduler(ctx, job.ID); err != nil {
				return fmt.Errorf("remove obsolete scheduler %s: %w", job.ID, err)
			}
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
	}
	return nil
}
