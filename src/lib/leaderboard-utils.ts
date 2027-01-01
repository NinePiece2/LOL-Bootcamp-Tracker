import type { LeaderboardEntry, RankData } from './app-types';

const RANK_ORDER: Record<string, number> = {
  CHALLENGER: 8,
  GRANDMASTER: 7,
  MASTER: 6,
  DIAMOND: 5,
  EMERALD: 4,
  PLATINUM: 3,
  GOLD: 2,
  SILVER: 1,
  BRONZE: 0,
  IRON: -1,
};

const DIVISION_ORDER: Record<string, number> = {
  I: 4,
  II: 3,
  III: 2,
  IV: 1,
};

function rankScore(rank?: RankData | null) {
  if (!rank?.tier) return { score: 0, display: '' };
  const tierIndex = RANK_ORDER[rank.tier] ?? 0;
  const divisionIndex = rank.rank ? (DIVISION_ORDER[rank.rank] || 0) : 0;
  const score = tierIndex * 1_000_000 + divisionIndex * 10_000 + (rank.leaguePoints || 0);
  const tierDisplay = rank.tier.charAt(0) + rank.tier.slice(1).toLowerCase();
  const division = rank.rank ? ` ${rank.rank}` : '';
  return { score, display: `${tierDisplay}${division} ${rank.leaguePoints} LP`.trim() };
}

function compareEntries(a: LeaderboardEntry, b: LeaderboardEntry) {
  const aRank = a.soloQueue || a.flexQueue;
  const bRank = b.soloQueue || b.flexQueue;

  if (!aRank && !bRank) return 0;
  if (!aRank) return 1;
  if (!bRank) return -1;

  const aTier = RANK_ORDER[aRank.tier] || 0;
  const bTier = RANK_ORDER[bRank.tier] || 0;
  if (aTier !== bTier) return bTier - aTier;

  if (aTier >= RANK_ORDER.MASTER) {
    return bRank.leaguePoints - aRank.leaguePoints;
  }

  const aDivision = DIVISION_ORDER[aRank.rank] || 0;
  const bDivision = DIVISION_ORDER[bRank.rank] || 0;
  if (aDivision !== bDivision) return bDivision - aDivision;
  return bRank.leaguePoints - aRank.leaguePoints;
}

export function sortAndScoreLeaderboard(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  return entries
    .map((entry) => {
      const current = entry.soloQueue || entry.flexQueue;
      const currentInfo = rankScore(current);
      const peakInfo = rankScore(entry.peakRank);
      return {
        ...entry,
        currentRankSort: currentInfo.score,
        currentRankString: currentInfo.display,
        peakRankSort: peakInfo.score,
        peakRankString: peakInfo.display,
      };
    })
    .sort(compareEntries);
}
