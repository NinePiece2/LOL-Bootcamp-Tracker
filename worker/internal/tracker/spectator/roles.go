package spectator

import "fmt"

type Playrates struct {
	Top, Jungle, Middle, Bottom, Utility float64
}

// AssignRoles retains the spectator payload while adding the fields used by the UI.
func AssignRoles(participants []map[string]any, rates map[int]Playrates) {
	type candidate struct {
		index int
		score map[string]float64
	}
	positions := []string{"TOP", "MIDDLE", "BOTTOM", "UTILITY"}
	for i, player := range participants {
		key, _ := player["puuid"].(string)
		if key == "" || key == "null" {
			key = fmt.Sprintf("anon_%d", i)
		}
		player["roleKey"] = key
		if hasSpell(player, 11) {
			player["inferredRole"] = "JUNGLE"
		}
	}
	for _, team := range []int{100, 200} {
		var candidates []candidate
		for i, player := range participants {
			if IntValue(player["teamId"]) != team || player["inferredRole"] != nil {
				continue
			}
			rate, ok := rates[IntValue(player["championId"])]
			score := map[string]float64{"TOP": 25, "MIDDLE": 25, "BOTTOM": 25, "UTILITY": 25}
			if ok {
				score = map[string]float64{"TOP": rate.Top, "MIDDLE": rate.Middle, "BOTTOM": rate.Bottom, "UTILITY": rate.Utility}
			}
			if hasSpell(player, 7) {
				score["BOTTOM"] *= 3
			}
			if hasSpell(player, 3) {
				score["UTILITY"] *= 2.5
			}
			if hasSpell(player, 12) || hasSpell(player, 14) {
				score["TOP"] *= 2
			}
			if hasSpell(player, 14) {
				score["MIDDLE"] *= 1.5
				score["UTILITY"] *= 1.3
			}
			candidates = append(candidates, candidate{i, score})
		}
		remaining := append([]string(nil), positions...)
		for len(candidates) > 0 && len(remaining) > 0 {
			bestCandidate, bestRole, bestScore := 0, 0, -1.0
			for i, candidate := range candidates {
				for j, role := range remaining {
					if candidate.score[role] > bestScore {
						bestCandidate, bestRole, bestScore = i, j, candidate.score[role]
					}
				}
			}
			participants[candidates[bestCandidate].index]["inferredRole"] = remaining[bestRole]
			candidates = append(candidates[:bestCandidate], candidates[bestCandidate+1:]...)
			remaining = append(remaining[:bestRole], remaining[bestRole+1:]...)
		}
	}
	for _, player := range participants {
		if player["inferredRole"] == nil {
			player["inferredRole"] = "MIDDLE"
		}
	}
}

// IntValue converts numeric spectator payload fields to integers.
func IntValue(value any) int {
	switch value := value.(type) {
	case float64:
		return int(value)
	case int:
		return value
	default:
		return 0
	}
}

func hasSpell(player map[string]any, spell int) bool {
	return IntValue(player["spell1Id"]) == spell || IntValue(player["spell2Id"]) == spell
}
