package tracker

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"time"

	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/ranks"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/riot"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/spectator"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/store"
	"github.com/NinePiece2/LOL-Bootcamp-Tracker/worker/internal/tracker/twitch"
	bullmq "github.com/taskforcesh/bullmq-go"
)

type Processor struct {
	store     processorStore
	riot      processorRiotClient
	twitch    processorTwitchClient
	playrates processorPlayrateClient
}

type processorStore interface {
	Account(context.Context, string) (*store.Account, error)
	Streamer(context.Context, string) (*store.Streamer, error)
	UpdateName(context.Context, *store.Account, riot.RiotAccount) error
	SaveMatch(context.Context, *store.Account, string, []byte) error
	SaveRanks(context.Context, *store.Account, []ranks.Entry, map[string]*int) error
	Playrates(context.Context) (map[int]spectator.Playrates, error)
	SavePlayrates(context.Context, map[int]spectator.Playrates, string) error
	SaveStream(context.Context, *store.Streamer, *twitch.TwitchStream) error
	StartGame(context.Context, *store.Account, string, time.Time, []byte) error
	EndGame(context.Context, *store.Account) error
}

type processorRiotClient interface {
	ChallengerPosition(context.Context, string, string, int) (int, error)
	ActiveGame(context.Context, string, string) (map[string]any, error)
	LeagueEntries(context.Context, string, string) ([]ranks.Entry, error)
	Account(context.Context, string, string) (riot.RiotAccount, error)
	Match(context.Context, string, string) (json.RawMessage, error)
}

type processorTwitchClient interface {
	Stream(context.Context, string) (*twitch.TwitchStream, error)
}

type processorPlayrateClient interface {
	Fetch(context.Context) (map[int]spectator.Playrates, string, error)
}

type jobData struct {
	AccountID    string `json:"accountId"`
	BootcamperID string `json:"bootcamperId"`
	GameID       string `json:"gameId"`
}

func NewProcessor(store processorStore, riot processorRiotClient, twitch processorTwitchClient, playrates processorPlayrateClient) *Processor {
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
		if data.AccountID != "" {
			summary = summary.With("account_id", data.AccountID)
			logger = logger.With("account_id", data.AccountID)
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
	if job.Name == "twitch" {
		return p.checkStream(ctx, data)
	}
	// Jobs queued before accounts existed only carry bootcamperId, which the
	// migration reused as the ID of that bootcamper's first account.
	accountID := data.AccountID
	if accountID == "" {
		accountID = data.BootcamperID
	}
	if accountID == "" {
		return nil, bullmq.NewUnrecoverableError("job has no accountId")
	}
	account, err := p.store.Account(ctx, accountID)
	if err != nil || account == nil {
		return nil, err
	}
	switch job.Name {
	case "spectator":
		return nil, p.checkSpectator(ctx, account)
	case "name":
		riotAccount, err := p.riot.Account(ctx, account.Region, account.PUUID)
		if err != nil {
			return nil, err
		}
		return nil, p.store.UpdateName(ctx, account, riotAccount)
	case "rank":
		entries, err := p.riot.LeagueEntries(ctx, account.Region, account.PUUID)
		if err != nil {
			return nil, err
		}
		return nil, p.store.SaveRanks(ctx, account, entries, p.ladderPositions(ctx, account.Region, entries))
	case "match":
		if data.GameID == "" {
			return nil, bullmq.NewUnrecoverableError("match job has no gameId")
		}
		match, err := p.riot.Match(ctx, account.Region, data.GameID)
		if err != nil {
			return nil, err
		}
		return nil, p.store.SaveMatch(ctx, account, data.GameID, match)
	default:
		return nil, bullmq.NewUnrecoverableError("unknown job name %q", job.Name)
	}
}

func (p *Processor) checkStream(ctx context.Context, data jobData) (any, error) {
	if data.BootcamperID == "" {
		return nil, bullmq.NewUnrecoverableError("twitch job has no bootcamperId")
	}
	streamer, err := p.store.Streamer(ctx, data.BootcamperID)
	if err != nil || streamer == nil || streamer.TwitchUserID == nil || streamer.TwitchLogin == nil {
		return nil, err
	}
	stream, err := p.twitch.Stream(ctx, *streamer.TwitchUserID)
	if err != nil {
		return nil, err
	}
	return nil, p.store.SaveStream(ctx, streamer, stream)
}

// ladderPositions looks up Challenger placements. A queue whose lookup fails is
// left out so the stored position is kept.
func (p *Processor) ladderPositions(ctx context.Context, region string, entries []ranks.Entry) map[string]*int {
	positions := map[string]*int{"RANKED_SOLO_5x5": nil, "RANKED_FLEX_SR": nil}
	for _, entry := range entries {
		if _, tracked := positions[entry.QueueType]; !tracked || entry.Tier != "CHALLENGER" {
			continue
		}
		position, err := p.riot.ChallengerPosition(ctx, region, entry.QueueType, entry.LeaguePoints)
		if err != nil {
			slog.WarnContext(ctx, "challenger ladder lookup failed", "region", region, "queue", entry.QueueType, "error", err)
			delete(positions, entry.QueueType)
			continue
		}
		positions[entry.QueueType] = &position
	}
	return positions
}

func (p *Processor) checkSpectator(ctx context.Context, player *store.Account) error {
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
