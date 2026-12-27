package ranks

import "fmt"

type Entry struct {
	QueueType    string `json:"queueType"`
	Tier         string `json:"tier"`
	Rank         string `json:"rank"`
	LeaguePoints int    `json:"leaguePoints"`
	Wins         int    `json:"wins"`
	Losses       int    `json:"losses"`
}

var tierOrder = map[string]int{
	"IRON": 0, "BRONZE": 1, "SILVER": 2, "GOLD": 3, "PLATINUM": 4,
	"EMERALD": 5, "DIAMOND": 6, "MASTER": 7, "GRANDMASTER": 8, "CHALLENGER": 9,
}

var divisionOrder = map[string]int{"IV": 0, "III": 1, "II": 2, "I": 3}

// HigherPeak compares tiers and divisions before LP, including the first Iron rank.
func HigherPeak(current, peak Entry) (bool, error) {
	currentTier, ok := tierOrder[current.Tier]
	if !ok {
		return false, fmt.Errorf("unknown rank tier %q", current.Tier)
	}
	if currentTier < tierOrder["MASTER"] {
		if _, ok := divisionOrder[current.Rank]; !ok {
			return false, fmt.Errorf("unknown rank division %q", current.Rank)
		}
	}
	if peak.Tier == "" {
		return true, nil
	}
	peakTier, ok := tierOrder[peak.Tier]
	if !ok {
		return false, fmt.Errorf("unknown peak tier %q", peak.Tier)
	}
	if currentTier != peakTier {
		return currentTier > peakTier, nil
	}
	if currentTier < tierOrder["MASTER"] {
		currentDivision, ok := divisionOrder[current.Rank]
		if !ok {
			return false, fmt.Errorf("unknown rank division %q", current.Rank)
		}
		peakDivision, ok := divisionOrder[peak.Rank]
		if !ok {
			return false, fmt.Errorf("unknown peak division %q", peak.Rank)
		}
		if currentDivision != peakDivision {
			return currentDivision > peakDivision, nil
		}
	}
	return current.LeaguePoints > peak.LeaguePoints, nil
}
