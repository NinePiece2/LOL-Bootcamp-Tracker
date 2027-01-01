import type { GameParticipant } from './app-types';

type Position = 'TOP' | 'JUNGLE' | 'MIDDLE' | 'BOTTOM' | 'UTILITY';
type RoleScores = Record<Position, number>;

export interface ChampionPlayrates {
  top: number;
  jungle: number;
  mid: number;
  adc: number;
  support: number;
}

export type RoleParticipant = Pick<
  GameParticipant,
  'championId' | 'championName' | 'spell1Id' | 'spell2Id' | 'teamId' | 'puuid' | 'roleKey'
>;

const roleOrder: Position[] = ['TOP', 'MIDDLE', 'BOTTOM', 'UTILITY'];
const roleKey = (participant: RoleParticipant, index: number) =>
  participant.puuid && participant.puuid !== 'null' ? participant.puuid : `anon_${index}`;

function scoresFor(participant: RoleParticipant, playrates?: ChampionPlayrates) {
  const scores = playrates
    ? { TOP: playrates.top, MIDDLE: playrates.mid, BOTTOM: playrates.adc, UTILITY: playrates.support }
    : { TOP: 25, MIDDLE: 25, BOTTOM: 25, UTILITY: 25 };
  const allScores: RoleScores = { ...scores, JUNGLE: 0 };
  const spells = [participant.spell1Id, participant.spell2Id];
  if (spells.includes(7)) allScores.BOTTOM *= 3;
  if (spells.includes(3)) allScores.UTILITY *= 2.5;
  if (spells.includes(12) || spells.includes(14)) allScores.TOP *= 2;
  if (spells.includes(14)) {
    allScores.MIDDLE *= 1.5;
    allScores.UTILITY *= 1.3;
  }
  return allScores;
}

export function assignRoles(
  participants: RoleParticipant[],
  playrates: Map<number, ChampionPlayrates>,
): Map<string, Position> {
  const assignments = new Map<string, Position>();
  const keyed = participants.map((participant, index) => {
    const key = roleKey(participant, index);
    participant.roleKey = key;
    return { participant, key, index };
  });

  for (const { participant, key } of keyed) {
    if (participant.spell1Id === 11 || participant.spell2Id === 11) {
      assignments.set(key, 'JUNGLE');
    }
  }

  for (const teamId of [100, 200]) {
    const candidates = keyed
      .filter(({ participant, key }) => participant.teamId === teamId && !assignments.has(key))
      .map((candidate) => ({
        ...candidate,
        scores: scoresFor(
          candidate.participant,
          candidate.participant.championId
            ? playrates.get(candidate.participant.championId)
            : undefined,
        ),
      }));
    const remaining = [...roleOrder];

    while (candidates.length > 0 && remaining.length > 0) {
      let bestCandidate = 0;
      let bestRole = 0;
      let bestScore = -1;
      for (let candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
        for (let roleIndex = 0; roleIndex < remaining.length; roleIndex++) {
          const score = candidates[candidateIndex].scores[remaining[roleIndex]];
          if (score > bestScore) {
            bestCandidate = candidateIndex;
            bestRole = roleIndex;
            bestScore = score;
          }
        }
      }

      assignments.set(candidates[bestCandidate].key, remaining[bestRole]);
      candidates.splice(bestCandidate, 1);
      remaining.splice(bestRole, 1);
    }
  }

  for (const { key } of keyed) {
    if (!assignments.has(key)) assignments.set(key, 'MIDDLE');
  }
  return assignments;
}

export type { Position };
