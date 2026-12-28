package tracker

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"testing"
	"time"

	bullmq "github.com/taskforcesh/bullmq-go"
)

func TestProcessLogsFailureWithJobContext(t *testing.T) {
	var output bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&output, nil)))
	t.Cleanup(func() { slog.SetDefault(previous) })

	job := &bullmq.Job{
		ID: "job-1", Name: "match", AttemptsStarted: 2,
		Data: json.RawMessage(`{"gameId":"123"}`),
	}
	if _, err := (&Processor{}).Process(context.Background(), job); err == nil {
		t.Fatal("expected missing bootcamper ID error")
	}
	var entry map[string]any
	if err := json.Unmarshal(output.Bytes(), &entry); err != nil {
		t.Fatal(err)
	}
	for key, want := range map[string]any{
		"level": "WARN", "job_name": "match", "job_id": "job-1",
		"attempt": float64(2), "game_id": "123",
	} {
		if got := entry[key]; got != want {
			t.Errorf("%s = %v, want %v", key, got, want)
		}
	}
	duration, ok := entry["duration_seconds"].(float64)
	if !ok || duration < 0 {
		t.Errorf("duration_seconds = %v, want a non-negative number", entry["duration_seconds"])
	}

	if _, exists := entry["duration"]; exists {
		t.Error("unexpected nanosecond duration field")
	}
}

func TestLogJobResultUsesSeconds(t *testing.T) {
	for _, test := range []struct {
		name  string
		err   error
		level string
	}{
		{name: "completed", level: "DEBUG"},
		{name: "failed", err: errors.New("failed"), level: "WARN"},
	} {
		t.Run(test.name, func(t *testing.T) {
			var output bytes.Buffer
			logger := slog.New(slog.NewJSONHandler(&output, &slog.HandlerOptions{Level: slog.LevelDebug}))
			summary := logger.With("job_name", "match", "bootcamper_id", "player-1")
			detail := summary.With("job_id", "job-1", "attempt", 2, "game_id", "123")
			logJobResult(context.Background(), summary, detail, 1350676000*time.Nanosecond, test.err)
			decoder := json.NewDecoder(&output)
			var entry map[string]any
			if err := decoder.Decode(&entry); err != nil {
				t.Fatal(err)
			}
			if got := entry["duration_seconds"]; got != 1.350676 {
				t.Errorf("duration_seconds = %v, want 1.350676", got)
			}
			if got := entry["level"]; got != test.level {
				t.Errorf("level = %v, want %s", got, test.level)
			}
			if test.err == nil {
				var info map[string]any
				if err := decoder.Decode(&info); err != nil {
					t.Fatal(err)
				}
				for key, want := range map[string]any{
					"level": "INFO", "job_name": "match", "bootcamper_id": "player-1",
				} {
					if got := info[key]; got != want {
						t.Errorf("%s = %v, want %v", key, got, want)
					}
				}
				for _, key := range []string{"duration_seconds", "job_id", "attempt", "game_id"} {
					if _, exists := info[key]; exists {
						t.Errorf("unexpected %s in INFO log", key)
					}
				}
			}
		})
	}
}
