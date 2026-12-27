package tracker

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

type TwitchClient struct {
	clientID, clientSecret, token string
	expires                       time.Time
	http                          *http.Client
	tokenURL, apiURL              string
	mu                            sync.Mutex
}

type TwitchStream struct {
	ID        string    `json:"id"`
	Title     string    `json:"title"`
	StartedAt time.Time `json:"started_at"`
}

func NewTwitchClient(clientID, clientSecret string) (*TwitchClient, error) {
	if strings.TrimSpace(clientID) == "" || strings.TrimSpace(clientSecret) == "" {
		return nil, errors.New("TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET are required")
	}
	return &TwitchClient{
		clientID: clientID, clientSecret: clientSecret,
		http:     &http.Client{Timeout: 10 * time.Second},
		tokenURL: "https://id.twitch.tv/oauth2/token", apiURL: "https://api.twitch.tv/helix",
	}, nil
}

func (c *TwitchClient) accessToken(ctx context.Context) (string, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.token != "" && time.Now().Before(c.expires) {
		return c.token, nil
	}
	form := url.Values{
		"client_id": {c.clientID}, "client_secret": {c.clientSecret}, "grant_type": {"client_credentials"},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.tokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	response, err := c.http.Do(req)
	if err != nil {
		return "", fmt.Errorf("Twitch token request: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return "", fmt.Errorf("Twitch token request returned HTTP %d", response.StatusCode)
	}
	var result struct {
		Token     string `json:"access_token"`
		ExpiresIn int    `json:"expires_in"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&result); err != nil {
		return "", fmt.Errorf("decode Twitch token: %w", err)
	}
	if result.Token == "" || result.ExpiresIn <= 0 {
		return "", errors.New("invalid Twitch token response")
	}
	margin := 5 * time.Minute
	lifetime := time.Duration(result.ExpiresIn) * time.Second
	if lifetime <= margin {
		margin = lifetime / 10
	}
	c.token, c.expires = result.Token, time.Now().Add(lifetime-margin)
	return c.token, nil
}

func (c *TwitchClient) Stream(ctx context.Context, userID string) (*TwitchStream, error) {
	if userID == "" {
		return nil, errors.New("Twitch user ID is required")
	}
	token, err := c.accessToken(ctx)
	if err != nil {
		return nil, err
	}
	params := url.Values{"user_id": {userID}}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.apiURL+"/streams?"+params.Encode(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Client-Id", c.clientID)
	response, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("Twitch streams request: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusUnauthorized {
		c.mu.Lock()
		if c.token == token {
			c.token = ""
		}
		c.mu.Unlock()
	}
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("Twitch streams request returned HTTP %d", response.StatusCode)
	}
	var result struct {
		Data []TwitchStream `json:"data"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&result); err != nil {
		return nil, fmt.Errorf("decode Twitch streams: %w", err)
	}
	if len(result.Data) == 0 {
		return nil, nil
	}
	if result.Data[0].StartedAt.IsZero() {
		return nil, errors.New("Twitch stream has no start time")
	}
	return &result.Data[0], nil
}
