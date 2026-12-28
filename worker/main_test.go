package main

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"testing"
	"time"
)

func TestLogLevel(t *testing.T) {
	tests := []struct {
		value   string
		level   slog.Level
		wantErr bool
	}{
		{value: "", level: slog.LevelInfo},
		{value: "DEBUG", level: slog.LevelDebug},
		{value: "warn", level: slog.LevelWarn},
		{value: "error", level: slog.LevelError},
		{value: "verbose", wantErr: true},
	}

	for _, test := range tests {
		t.Run(test.value, func(t *testing.T) {
			got, err := logLevel(test.value)
			if (err != nil) != test.wantErr {
				t.Fatalf("logLevel(%q) error = %v, wantErr %v", test.value, err, test.wantErr)
			}
			if err == nil && got != test.level {
				t.Errorf("logLevel(%q) = %v, want %v", test.value, got, test.level)
			}
		})
	}
}

func TestLoggerFormatsTimestamp(t *testing.T) {
	var output bytes.Buffer
	logger := newLogger(&output, slog.LevelInfo)
	when := time.Date(2026, 12, 28, 5, 38, 30, 122654000, time.FixedZone("EST", -5*60*60))
	record := slog.NewRecord(when, slog.LevelInfo, "ready", 0)
	if err := logger.Handler().Handle(context.Background(), record); err != nil {
		t.Fatal(err)
	}
	var entry map[string]any
	if err := json.Unmarshal(output.Bytes(), &entry); err != nil {
		t.Fatal(err)
	}
	if got, want := entry["time"], "2026-12-28T05:38:30.122-05:00"; got != want {
		t.Errorf("timestamp = %v, want %s", got, want)
	}
}
