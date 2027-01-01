package spectator

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"testing"
)

func TestAssignRolesPerTeamAndAnonymousPlayers(t *testing.T) {
	players := []map[string]any{
		{"teamId": 100, "championId": 1, "spell1Id": 11},
		{"teamId": 100, "championId": 2, "puuid": "top"},
		{"teamId": 100, "championId": 3, "puuid": "mid"},
		{"teamId": 100, "championId": 4, "puuid": "adc", "spell1Id": 7},
		{"teamId": 100, "championId": 5, "puuid": "support", "spell1Id": 3},
		{"teamId": 200, "championId": 6, "puuid": "opponent", "spell1Id": 11},
	}
	rates := map[int]Playrates{
		2: {Top: 80}, 3: {Middle: 80}, 4: {Bottom: 80}, 5: {Utility: 80},
	}
	AssignRoles(players, rates)
	want := []string{"JUNGLE", "TOP", "MIDDLE", "BOTTOM", "UTILITY", "JUNGLE"}
	for i, role := range want {
		if players[i]["inferredRole"] != role {
			t.Errorf("player %d role = %v, want %s", i, players[i]["inferredRole"], role)
		}
	}
	if players[0]["roleKey"] != "anon_0" || players[1]["roleKey"] != "top" {
		t.Fatal("role keys did not preserve player identity")
	}
}

func TestAssignRolesMatchesSharedFixtures(t *testing.T) {
	_, currentFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("could not locate role test file")
	}
	data, err := os.ReadFile(filepath.Join(filepath.Dir(currentFile), "../../../../tests/role-inference.fixture.json"))
	if err != nil {
		t.Fatal(err)
	}
	var fixture struct {
		Cases []struct {
			Name         string               `json:"name"`
			Participants []map[string]any     `json:"participants"`
			Playrates    map[string]Playrates `json:"playrates"`
			Expected     map[string]string    `json:"expected"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(data, &fixture); err != nil {
		t.Fatal(err)
	}

	for _, testCase := range fixture.Cases {
		t.Run(testCase.Name, func(t *testing.T) {
			rates := make(map[int]Playrates, len(testCase.Playrates))
			for championID, rate := range testCase.Playrates {
				id, err := strconv.Atoi(championID)
				if err != nil {
					t.Fatal(err)
				}
				rates[id] = rate
			}
			AssignRoles(testCase.Participants, rates)
			for index, participant := range testCase.Participants {
				key, _ := participant["puuid"].(string)
				if key == "" || key == "null" {
					key = "anon_" + strconv.Itoa(index)
				}
				if got, want := participant["inferredRole"], testCase.Expected[key]; got != want {
					t.Errorf("%s role = %v, want %s", key, got, want)
				}
			}
		})
	}
}
