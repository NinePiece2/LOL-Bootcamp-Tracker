import type { RankData } from './app-types';

export const ROLE_IMAGE_FILES: Record<string, string> = {
  TOP: 'top.png',
  JUNGLE: 'jungle.png',
  MIDDLE: 'middle.png',
  BOTTOM: 'bottom.png',
  UTILITY: 'support.png',
};

export const RANK_TIER_COLORS: Record<string, string> = {
  CHALLENGER: 'text-cyan-400 font-bold',
  GRANDMASTER: 'text-red-500 font-bold',
  MASTER: 'text-purple-500 font-bold',
  DIAMOND: 'text-blue-400',
  EMERALD: 'text-emerald-500',
  PLATINUM: 'text-teal-400',
  GOLD: 'text-yellow-500',
  SILVER: 'text-gray-400',
  BRONZE: 'text-amber-700',
  IRON: 'text-stone-500',
};

export function roleImagePath(role?: string | null) {
  return `/positions/${ROLE_IMAGE_FILES[role || ''] || 'unknown.png'}`;
}

export function rankEmblemPath(tier?: string | null) {
  return `/rank-images/${tier ? tier.toLowerCase() : 'unranked'}.png`;
}

export function formatTier(rank: Pick<RankData, 'tier' | 'rank' | 'ladderPosition'>) {
  const name = rank.tier.charAt(0) + rank.tier.slice(1).toLowerCase();
  if (rank.tier === 'CHALLENGER') return rank.ladderPosition ? `${name} #${rank.ladderPosition}` : name;
  if (rank.tier === 'MASTER' || rank.tier === 'GRANDMASTER') return name;
  return `${name} ${rank.rank}`;
}
