package tracker

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"time"

	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/playrates"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/riot"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/spectator"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/store"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/twitch"
	bullmq "github.com/taskforcesh/bullmq-go"
)

type Processor struct {
	store     *store.Store
	riot      *riot.RiotClient
	twitch    *twitch.TwitchClient
	playrates *playrates.PlayrateClient
}

type jobData struct {
	BootcamperID string `json:"bootcamperId"`
	GameID       string `json:"gameId"`
}

func NewProcessor(store *store.Store, riot *riot.RiotClient, twitch *twitch.TwitchClient, playrates *playrates.PlayrateClient) *Processor {
	return &Processor{store: store, riot: riot, twitch: twitch, playrates: playrates}
}

func (p *Processor) Process(ctx context.Context, job *bullmq.Job) (result any, err error) {
	startedAt := time.Now()
	summary := slog.Default().With("job_name", job.Name)
	logger := summary.With("job_id", job.ID)
	if job.AttemptsStarted > 0 {
		logger = logger.With("attempt", job.AttemptsStarted)
	}
	logger.DebugContext(ctx, "worker job started")
	defer func() {
		logJobResult(ctx, summary, logger, time.Since(startedAt), err)
	}()

	var data jobData
	if job.Name != "playrates" {
		if err := job.DecodeData(&data); err != nil {
			return nil, bullmq.NewUnrecoverableError("invalid job payload: %v", err)
		}
		if data.BootcamperID != "" {
			summary = summary.With("bootcamper_id", data.BootcamperID)
			logger = logger.With("bootcamper_id", data.BootcamperID)
		}
		if data.GameID != "" {
			logger = logger.With("game_id", data.GameID)
		}
	}
	return p.process(ctx, job, data)
}

func logJobResult(ctx context.Context, summary, logger *slog.Logger, elapsed time.Duration, err error) {
	seconds := elapsed.Round(time.Microsecond).Seconds()
	if err != nil {
		logger.WarnContext(ctx, "worker job processing failed", "duration_seconds", seconds, "error", err)
	} else {
		logger.DebugContext(ctx, "worker job completed", "duration_seconds", seconds)
		summary.InfoContext(ctx, "worker job completed")
	}
}

func (p *Processor) process(ctx context.Context, job *bullmq.Job, data jobData) (any, error) {
	if job.Name == "playrates" {
		rates, patch, err := p.playrates.Fetch(ctx)
		if err != nil {
			return nil, err
		}
		return nil, p.store.SavePlayrates(ctx, rates, patch)
	}
	if data.BootcamperID == "" {
		return nil, bullmq.NewUnrecoverableError("job has no bootcamperId")
	}
	player, err := p.store.Player(ctx, data.BootcamperID)
	if err != nil || player == nil {
		return nil, err
	}
	switch job.Name {
	case "spectator":
		return nil, p.checkSpectator(ctx, player)
	case "name":
		account, err := p.riot.Account(ctx, player.Region, player.PUUID)
		if err != nil {
			return nil, err
		}
		return nil, p.store.UpdateName(ctx, player, account)
	case "rank":
		entries, err := p.riot.LeagueEntries(ctx, player.Region, player.PUUID)
		if err != nil {
			return nil, err
		}
		return nil, p.store.SaveRanks(ctx, player, entries)
	case "twitch":
		if player.TwitchUserID == nil || player.TwitchLogin == nil {
			return nil, nil
		}
		stream, err := p.twitch.Stream(ctx, *player.TwitchUserID)
		if err != nil {
			return nil, err
		}
		return nil, p.store.SaveStream(ctx, player, stream)
	case "match":
		if data.GameID == "" {
			return nil, bullmq.NewUnrecoverableError("match job has no gameId")
		}
		match, err := p.riot.Match(ctx, player.Region, data.GameID)
		if err != nil {
			return nil, err
		}
		return nil, p.store.SaveMatch(ctx, player.ID, data.GameID, match)
	default:
		return nil, bullmq.NewUnrecoverableError("unknown job name %q", job.Name)
	}
}

func (p *Processor) checkSpectator(ctx context.Context, player *store.Player) error {
	game, err := p.riot.ActiveGame(ctx, player.Region, player.PUUID)
	if err != nil {
		return err
	}
	if game == nil {
		return p.store.EndGame(ctx, player)
	}
	gameNumber := spectator.IntValue(game["gameId"])
	if gameNumber <= 0 {
		return errors.New("spectator response has no valid game ID")
	}
	gameID := strconv.Itoa(gameNumber)
	if player.Status == "in_game" && player.LastGameID != nil && *player.LastGameID == gameID {
		return nil
	}
	rawParticipants, ok := game["participants"].([]any)
	if !ok || len(rawParticipants) == 0 {
		return errors.New("spectator response has no participants")
	}
	participants := make([]map[string]any, 0, len(rawParticipants))
	for _, raw := range rawParticipants {
		participant, ok := raw.(map[string]any)
		if !ok {
			return errors.New("spectator response contains an invalid participant")
		}
		puuid, _ := participant["puuid"].(string)
		participant["rank"], participant["tier"], participant["division"], participant["leaguePoints"] = "Unranked", nil, nil, 0
		if puuid != "" && puuid != "null" {
			entries, err := p.riot.LeagueEntries(ctx, player.Region, puuid)
			if err != nil {
				return fmt.Errorf("fetch participant rank: %w", err)
			}
			for _, entry := range entries {
				if entry.QueueType == "RANKED_SOLO_5x5" {
					participant["rank"] = entry.Tier + " " + entry.Rank
					participant["tier"] = entry.Tier
					participant["division"] = entry.Rank
					participant["leaguePoints"] = entry.LeaguePoints
					break
				}
			}
		}
		participants = append(participants, participant)
	}
	rates, err := p.store.Playrates(ctx)
	if err != nil {
		return err
	}
	spectator.AssignRoles(participants, rates)
	game["participants"] = participants
	encoded, err := json.Marshal(game)
	if err != nil {
		return fmt.Errorf("encode spectator game: %w", err)
	}

	startedAt := time.Now()
	if millis := spectator.IntValue(game["gameStartTime"]); millis > 0 {
		startedAt = time.UnixMilli(int64(millis))
	}
	return p.store.StartGame(ctx, player, gameID, startedAt, encoded)
}
