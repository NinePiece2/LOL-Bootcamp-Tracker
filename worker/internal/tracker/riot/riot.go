package riot

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/ranks"
)

var regionRoutes = map[string]string{
	"kr": "asia", "jp1": "asia", "na1": "americas", "br1": "americas",
	"la1": "americas", "la2": "americas", "euw1": "europe", "eun1": "europe",
	"tr1": "europe", "ru": "europe", "oc1": "sea",
}

type APIError struct {
	Status     int
	RetryAfter time.Duration
}

func (e *APIError) Error() string { return fmt.Sprintf("Riot API returned HTTP %d", e.Status) }

type RiotClient struct {
	key      string
	http     *http.Client
	baseURL  func(string) string
	interval time.Duration
	mu       sync.Mutex
	next     time.Time

	ladderMu sync.Mutex
	ladders  map[string]ladder
}

type ladder struct {
	points    []int
	fetchedAt time.Time
}

const ladderTTL = 5 * time.Minute

// ChallengerPosition returns the 1-based Challenger ladder placement for lp.
func (c *RiotClient) ChallengerPosition(ctx context.Context, region, queue string, lp int) (int, error) {
	if _, ok := regionRoutes[region]; !ok {
		return 0, fmt.Errorf("unsupported Riot region %q", region)
	}
	key := region + "/" + queue
	c.ladderMu.Lock()
	cached, ok := c.ladders[key]
	c.ladderMu.Unlock()
	if !ok || time.Since(cached.fetchedAt) > ladderTTL {
		var league struct {
			Entries []ranks.Entry `json:"entries"`
		}
		path := "/lol/league/v4/challengerleagues/by-queue/" + url.PathEscape(queue)
		if err := c.request(ctx, region, path, &league); err != nil {
			return 0, err
		}
		cached = ladder{fetchedAt: time.Now()}
		for _, entry := range league.Entries {
			cached.points = append(cached.points, entry.LeaguePoints)
		}
		c.ladderMu.Lock()
		if c.ladders == nil {
			c.ladders = map[string]ladder{}
		}
		c.ladders[key] = cached
		c.ladderMu.Unlock()
	}
	position := 1
	for _, points := range cached.points {
		if points > lp {
			position++
		}
	}
	return position, nil
}

func NewRiotClient(key string) (*RiotClient, error) {
	if strings.TrimSpace(key) == "" {
		return nil, errors.New("RIOT_API_KEY is required")
	}
	return &RiotClient{
		key: key, http: &http.Client{Timeout: 10 * time.Second},
		baseURL:  func(region string) string { return "https://" + region + ".api.riotgames.com" },
		interval: 1200 * time.Millisecond,
	}, nil
}

func (c *RiotClient) request(ctx context.Context, route, path string, target any) error {
	for {
		c.mu.Lock()
		wait := time.Until(c.next)
		if wait <= 0 {
			c.next = time.Now().Add(c.interval)
			c.mu.Unlock()
			break
		}
		c.mu.Unlock()
		timer := time.NewTimer(wait)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-timer.C:
		}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL(route)+path, nil)
	if err != nil {
		return err
	}
	req.Header.Set("X-Riot-Token", c.key)
	response, err := c.http.Do(req)
	if err != nil {
		return fmt.Errorf("Riot API request failed: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		seconds, _ := strconv.Atoi(response.Header.Get("Retry-After"))
		if response.StatusCode == http.StatusTooManyRequests && seconds > 0 {
			c.mu.Lock()
			until := time.Now().Add(time.Duration(seconds) * time.Second)
			if until.After(c.next) {
				c.next = until
			}
			c.mu.Unlock()
		}
		return &APIError{Status: response.StatusCode, RetryAfter: time.Duration(seconds) * time.Second}
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 16<<20)).Decode(target); err != nil {
		return fmt.Errorf("decode Riot API response: %w", err)
	}
	return nil
}

func (c *RiotClient) ActiveGame(ctx context.Context, region, puuid string) (map[string]any, error) {
	if _, ok := regionRoutes[region]; !ok {
		return nil, fmt.Errorf("unsupported Riot region %q", region)
	}
	var game map[string]any
	err := c.request(ctx, region, "/lol/spectator/v5/active-games/by-summoner/"+url.PathEscape(puuid), &game)
	var apiError *APIError
	if errors.As(err, &apiError) && apiError.Status == http.StatusNotFound {
		return nil, nil
	}
	return game, err
}

func (c *RiotClient) LeagueEntries(ctx context.Context, region, puuid string) ([]ranks.Entry, error) {
	if _, ok := regionRoutes[region]; !ok {
		return nil, fmt.Errorf("unsupported Riot region %q", region)
	}
	var entries []ranks.Entry
	err := c.request(ctx, region, "/lol/league/v4/entries/by-puuid/"+url.PathEscape(puuid), &entries)
	var apiError *APIError
	if errors.As(err, &apiError) && apiError.Status == http.StatusNotFound {
		return []ranks.Entry{}, nil
	}
	return entries, err
}

type RiotAccount struct {
	GameName string `json:"gameName"`
	TagLine  string `json:"tagLine"`
}

func (c *RiotClient) Account(ctx context.Context, region, puuid string) (RiotAccount, error) {
	route, ok := regionRoutes[region]
	if !ok {
		return RiotAccount{}, fmt.Errorf("unsupported Riot region %q", region)
	}
	// account-v1 is not served from the sea route.
	if route == "sea" {
		route = "asia"
	}
	var account RiotAccount
	err := c.request(ctx, route, "/riot/account/v1/accounts/by-puuid/"+url.PathEscape(puuid), &account)
	return account, err
}

func (c *RiotClient) Match(ctx context.Context, region, gameID string) (json.RawMessage, error) {
	route, ok := regionRoutes[region]
	if !ok {
		return nil, fmt.Errorf("unsupported Riot region %q", region)
	}
	var match json.RawMessage
	matchID := strings.ToUpper(region) + "_" + gameID
	err := c.request(ctx, route, "/lol/match/v5/matches/"+url.PathEscape(matchID), &match)
	return match, err
}
