package tracker

import (
	"strings"
	"testing"
)

func TestDatabaseConfig(t *testing.T) {
	config, queueURL, err := DatabaseConfig("postgresql://test:test@localhost:5432/test?schema=tenant&sslmode=require")
	if err != nil {
		t.Fatal(err)
	}
	if config.ConnConfig.RuntimeParams["search_path"] != `"tenant"` {
		t.Fatalf("unexpected search path: %q", config.ConnConfig.RuntimeParams["search_path"])
	}
	if strings.Contains(queueURL, "schema=") || !strings.Contains(queueURL, "sslmode=require") {
		t.Fatal("queue URL did not preserve connection options")
	}
	if _, _, err := DatabaseConfig("not-a-postgres-url"); err == nil {
		t.Fatal("invalid DATABASE_URL accepted")
	}
}
