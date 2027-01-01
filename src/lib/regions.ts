import type { RiotPlatformRegion, RiotRegion } from './types';
import { REGION_TO_PLATFORM } from './types';

// `label` is what people see; the key is the Riot backend routing value.
export const REGIONS: Record<RiotRegion, { label: string; name: string; opgg: string }> = {
  kr: { label: 'KR', name: 'Korea', opgg: 'kr' },
  na1: { label: 'NA', name: 'North America', opgg: 'na' },
  euw1: { label: 'EUW', name: 'Europe West', opgg: 'euw' },
  eun1: { label: 'EUNE', name: 'Europe Nordic & East', opgg: 'eune' },
  br1: { label: 'BR', name: 'Brazil', opgg: 'br' },
  jp1: { label: 'JP', name: 'Japan', opgg: 'jp' },
  la1: { label: 'LAN', name: 'Latin America North', opgg: 'lan' },
  la2: { label: 'LAS', name: 'Latin America South', opgg: 'las' },
  oc1: { label: 'OCE', name: 'Oceania', opgg: 'oce' },
  tr1: { label: 'TR', name: 'Turkey', opgg: 'tr' },
  ru: { label: 'RU', name: 'Russia', opgg: 'ru' },
};

export const RIOT_REGIONS = Object.keys(REGIONS) as [RiotRegion, ...RiotRegion[]];

const regionInfo = (region: string) => REGIONS[region.toLowerCase() as RiotRegion];

export const regionLabel = (region: string) => regionInfo(region)?.label ?? region.toUpperCase();

export const opggRegion = (region: string) => regionInfo(region)?.opgg ?? region.toLowerCase();

/** Routing value for account-v1, which is not served from the SEA cluster. */
export function accountRouting(region: RiotRegion): RiotPlatformRegion {
  const platform = REGION_TO_PLATFORM[region];
  return platform === 'sea' ? 'asia' : platform;
}
