package tracker

import (
	"context"
	"errors"
	"testing"

	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/store"
	bullmq "github.com/taskforcesh/bullmq-go"
)

type fakePlayers store.Schedule

func (f fakePlayers) ActivePlayers(context.Context) (store.Schedule, error) {
	return store.Schedule(f), nil
}

type fakeQueue struct {
	existing       []*bullmq.JobScheduler
	added, removed []string
	err            error
}

func (f *fakeQueue) JobSchedulers(context.Context, int64, int64, bool) ([]*bullmq.JobScheduler, error) {
	return f.existing, f.err
}
func (f *fakeQueue) UpsertJobScheduler(_ context.Context, id string, _ bullmq.RepeatOptions, _ *bullmq.JobTemplate) (*bullmq.Job, error) {
	f.added = append(f.added, id)
	return nil, nil
}
func (f *fakeQueue) RemoveJobScheduler(_ context.Context, id string) (bool, error) {
	f.removed = append(f.removed, id)
	return true, nil
}

func TestReconcileAddsMissingAndRemovesObsoleteSchedulers(t *testing.T) {
	queue := &fakeQueue{existing: []*bullmq.JobScheduler{
		{ID: "tracker-spectator-active", Name: "spectator", Every: 60000},
		{ID: "tracker-twitch-deleted", Name: "twitch", Every: 60000},
		{ID: "other-scheduler", Name: "unrelated"},
	}}
	scheduler := &Scheduler{players: fakePlayers{Accounts: []string{"active"}, Streamers: []string{"active"}}, queue: queue}
	if err := scheduler.Reconcile(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(queue.added) != 4 || len(queue.removed) != 1 || queue.removed[0] != "tracker-twitch-deleted" {
		t.Fatalf("added %v, removed %v", queue.added, queue.removed)
	}
	for _, id := range queue.added {
		if id == "tracker-spectator-active" {
			t.Fatal("existing matching scheduler was reset")
		}
	}
}

func TestReconcileSurfacesQueueFailure(t *testing.T) {
	queue := &fakeQueue{err: errors.New("unavailable")}
	scheduler := &Scheduler{players: fakePlayers{Accounts: []string{"active"}}, queue: queue}
	if err := scheduler.Reconcile(context.Background()); err == nil {
		t.Fatal("queue failure was ignored")
	}
}
