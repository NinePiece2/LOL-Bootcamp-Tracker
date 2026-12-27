package spectator

import "testing"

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
