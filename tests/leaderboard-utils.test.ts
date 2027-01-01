import assert from 'node:assert/strict';
import test from 'node:test';
import type { LeaderboardEntry, RankData } from '../src/lib/app-types';
import { sortAndScoreLeaderboard } from '../src/lib/leaderboard-utils';

const rank = (tier: string, division = '', leaguePoints = 0): RankData => ({
  tier,
  rank: division,
  leaguePoints,
  ladderPosition: null,
  wins: 0,
  losses: 0,
  winRate: 0,
});

const entry = (id: string, soloQueue: RankData | null): LeaderboardEntry => ({
  id,
  bootcamperId: id,
  summonerName: id,
  region: 'KR',
  gamesPlayed: 0,
  status: 'active',
  soloQueue,
  flexQueue: null,
  peakRank: null,
});

test('sorts ranked entries by tier, division, and LP before unranked entries', () => {
  const entries = [
    entry('unranked', null),
    entry('diamond-iv', rank('DIAMOND', 'IV', 100)),
    entry('master-low-lp', rank('MASTER', '', 20)),
    entry('diamond-i', rank('DIAMOND', 'I', 0)),
    entry('master-high-lp', rank('MASTER', '', 80)),
  ];

  const sorted = sortAndScoreLeaderboard(entries);

  assert.deepEqual(sorted.map(({ id }) => id), [
    'master-high-lp',
    'master-low-lp',
    'diamond-i',
    'diamond-iv',
    'unranked',
  ]);
  assert.deepEqual(entries.map(({ id }) => id), [
    'unranked',
    'diamond-iv',
    'master-low-lp',
    'diamond-i',
    'master-high-lp',
  ]);
});

test('adds numeric and display values for current and peak ranks', () => {
  const current = entry('current', rank('DIAMOND', 'II', 42));
  current.peakRank = rank('CHALLENGER', '', 10);

  const [scored] = sortAndScoreLeaderboard([current]);

  assert.equal(scored.currentRankSort, 5_030_042);
  assert.equal(scored.currentRankString, 'Diamond II 42 LP');
  assert.equal(scored.peakRankSort, 8_000_010);
  assert.equal(scored.peakRankString, 'Challenger 10 LP');
});
