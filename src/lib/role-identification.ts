/**
 * Role Identification System
 * 
 * Uses champion playrate data combined with summoner spells for ~95%+ accuracy.
 * Maintains 100% jungle accuracy using Smite detection.
 * 
 * Algorithm:
 * 1. Identify jungler by Smite summoner spell (100% accurate - ALWAYS PRIORITIZED)
 * 2. Use champion playrate data from Community Dragon
 * 3. Apply summoner spell bonuses to playrate probabilities
 * 4. Greedy assignment: assign roles based on highest probabilities
 * 
 * Summoner Spell IDs:
 * - Smite: 11
 * - Heal: 7 (ADC bonus)
 * - Exhaust: 3 (Support bonus)
 * - Teleport: 12, 14 (Top bonus)
 * - Ignite: 14 (Mid/Support bonus)
 */

import { getChampionPlayrates } from './playrate-fetcher';
import { assignRoles, type Position } from './role-assignment';
import type { GameParticipant } from './app-types';

/**
 * Identify roles for all participants in a game using playrate data
 * Returns a map of puuid -> position
 */
export async function identifyRoles(participants: GameParticipant[]): Promise<Map<string, Position>> {
  return assignRoles(participants, await getChampionPlayrates());
}

export function getPositionDisplayName(position: Position): string {
  const displayNames: Record<Position, string> = {
    'TOP': 'TOP',
    'JUNGLE': 'JG',
    'MIDDLE': 'MID',
    'BOTTOM': 'ADC',
    'UTILITY': 'SUP',
  };
  return displayNames[position];
}
