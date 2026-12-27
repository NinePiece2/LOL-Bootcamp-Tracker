package ranks

import "testing"

func TestHigherPeak(t *testing.T) {
	tests := []struct {
		name          string
		current, peak Entry
		want          bool
	}{
		{"first iron", Entry{Tier: "IRON", Rank: "IV"}, Entry{}, true},
		{"higher tier", Entry{Tier: "GOLD", Rank: "IV"}, Entry{Tier: "SILVER", Rank: "I", LeaguePoints: 99}, true},
		{"higher division", Entry{Tier: "GOLD", Rank: "II"}, Entry{Tier: "GOLD", Rank: "III", LeaguePoints: 99}, true},
		{"lower division", Entry{Tier: "GOLD", Rank: "III", LeaguePoints: 99}, Entry{Tier: "GOLD", Rank: "II"}, false},
		{"same rank higher lp", Entry{Tier: "MASTER", LeaguePoints: 300}, Entry{Tier: "MASTER", LeaguePoints: 200}, true},
		{"same rank lower lp", Entry{Tier: "DIAMOND", Rank: "I", LeaguePoints: 40}, Entry{Tier: "DIAMOND", Rank: "I", LeaguePoints: 50}, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := HigherPeak(tt.current, tt.peak)
			if err != nil || got != tt.want {
				t.Fatalf("HigherPeak = %v, %v; want %v", got, err, tt.want)
			}
		})
	}
	if _, err := HigherPeak(Entry{Tier: "UNKNOWN"}, Entry{}); err == nil {
		t.Fatal("unknown rank accepted")
	}
}
