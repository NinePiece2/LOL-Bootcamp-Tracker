package tracker

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/spectator"
)

type PlayrateClient struct {
	http    *http.Client
	baseURL string
}

func NewPlayrateClient() *PlayrateClient {
	return &PlayrateClient{
		http:    &http.Client{Timeout: 30 * time.Second},
		baseURL: "https://raw.communitydragon.org/latest",
	}
}

func (c *PlayrateClient) fetch(ctx context.Context, path string, limit int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+path, nil)
	if err != nil {
		return nil, err
	}
	response, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("fetch champion data: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("champion data returned HTTP %d", response.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil {
		return nil, fmt.Errorf("read champion data: %w", err)
	}
	if int64(len(data)) > limit {
		return nil, errors.New("champion data exceeded size limit")
	}
	return data, nil
}

func (c *PlayrateClient) Fetch(ctx context.Context) (map[int]spectator.Playrates, string, error) {
	championsJSON, err := c.fetch(ctx, "/plugins/rcp-be-lol-game-data/global/default/v1/champion-summary.json", 4<<20)
	if err != nil {
		return nil, "", err
	}
	var champions []struct {
		ID int `json:"id"`
	}
	if err := json.Unmarshal(championsJSON, &champions); err != nil {
		return nil, "", fmt.Errorf("decode champion list: %w", err)
	}
	rates := make(map[int]spectator.Playrates, len(champions))
	for _, champion := range champions {
		if champion.ID > 0 {
			rates[champion.ID] = spectator.Playrates{}
		}
	}
	if len(rates) == 0 {
		return nil, "", errors.New("champion list is empty")
	}
	script, err := c.fetch(ctx, "/plugins/rcp-fe-lol-champion-statistics/global/default/rcp-fe-lol-champion-statistics.js", 16<<20)
	if err != nil {
		return nil, "", err
	}
	for _, role := range []string{"TOP", "JUNGLE", "MIDDLE", "BOTTOM", "SUPPORT"} {
		pattern := regexp.MustCompile(`"` + role + `"\s*:\s*(\{[^}]*\})`)
		match := pattern.FindSubmatch(script)
		if len(match) != 2 {
			return nil, "", fmt.Errorf("champion data is missing %s playrates", role)
		}
		var values map[string]float64
		if err := json.Unmarshal(match[1], &values); err != nil {
			return nil, "", fmt.Errorf("decode %s playrates: %w", role, err)
		}
		matched := 0
		for key, value := range values {
			id, err := strconv.Atoi(key)
			if err != nil {
				return nil, "", fmt.Errorf("invalid champion ID in %s playrates", role)
			}
			rate, ok := rates[id]
			if !ok {
				continue
			}
			matched++
			switch role {
			case "TOP":
				rate.Top = value * 100
			case "JUNGLE":
				rate.Jungle = value * 100
			case "MIDDLE":
				rate.Middle = value * 100
			case "BOTTOM":
				rate.Bottom = value * 100
			case "SUPPORT":
				rate.Utility = value * 100
			}
			rates[id] = rate
		}
		if matched == 0 {
			return nil, "", fmt.Errorf("champion data has no matching %s playrates", role)
		}
	}
	metadata, err := c.fetch(ctx, "/content-metadata.json", 1<<20)
	if err != nil {
		return nil, "", err
	}
	var version struct {
		Version string `json:"version"`
	}
	if err := json.Unmarshal(metadata, &version); err != nil {
		return nil, "", fmt.Errorf("decode champion version: %w", err)
	}
	parts := strings.Split(version.Version, ".")
	if len(parts) < 2 || parts[0] == "" || parts[1] == "" {
		return nil, "", errors.New("champion version is invalid")
	}
	return rates, parts[0] + "." + parts[1], nil
}

func (s *Store) Playrates(ctx context.Context) (map[int]spectator.Playrates, error) {
	rows, err := s.pool.Query(ctx, `SELECT champion_id, top_rate, jungle_rate, mid_rate, adc_rate, support_rate FROM champion_playrates`)
	if err != nil {
		return nil, fmt.Errorf("load champion playrates: %w", err)
	}
	defer rows.Close()
	rates := make(map[int]spectator.Playrates)
	for rows.Next() {
		var id int
		var rate spectator.Playrates
		if err := rows.Scan(&id, &rate.Top, &rate.Jungle, &rate.Middle, &rate.Bottom, &rate.Utility); err != nil {
			return nil, fmt.Errorf("read champion playrate: %w", err)
		}
		rates[id] = rate
	}
	return rates, rows.Err()
}

func (s *Store) SavePlayrates(ctx context.Context, rates map[int]spectator.Playrates, patch string) error {
	if len(rates) == 0 || patch == "" {
		return errors.New("playrates and patch must not be empty")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin playrate update: %w", err)
	}
	defer tx.Rollback(ctx)
	for id, rate := range rates {
		_, err := tx.Exec(ctx, `INSERT INTO champion_playrates
			(champion_id, top_rate, jungle_rate, mid_rate, adc_rate, support_rate, patch)
			VALUES ($1,$2,$3,$4,$5,$6,$7)
			ON CONFLICT (champion_id) DO UPDATE SET top_rate=EXCLUDED.top_rate,
			jungle_rate=EXCLUDED.jungle_rate, mid_rate=EXCLUDED.mid_rate, adc_rate=EXCLUDED.adc_rate,
			support_rate=EXCLUDED.support_rate, patch=EXCLUDED.patch, updated_at=now()`,
			id, rate.Top, rate.Jungle, rate.Middle, rate.Bottom, rate.Utility, patch)
		if err != nil {
			return fmt.Errorf("save champion %d playrates: %w", id, err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit playrates: %w", err)
	}
	return nil
}
