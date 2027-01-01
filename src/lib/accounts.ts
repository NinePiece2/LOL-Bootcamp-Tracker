import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from './auth';
import { bootcamperStore } from './db';
import { accountRouting, regionLabel, RIOT_REGIONS } from './regions';
import { getRiotClient } from './riot-api';
import type { RiotRegion } from './types';

export const accountInputSchema = z.object({
  riotId: z.string().trim().min(1),
  region: z.enum(RIOT_REGIONS),
});

/** Resolve a Riot ID on a server. Returns null if it cannot be found there. */
export async function lookupRiotAccount({ riotId, region }: { riotId: string; region: RiotRegion }) {
  const [gameName, tag] = riotId.split('#');
  const tagLine = tag || region.toUpperCase();
  const client = getRiotClient();
  try {
    const account = await client.getAccountByRiotId(accountRouting(region), gameName, tagLine);
    // account-v1 is global, so also check the account actually plays on this server.
    const summoner = await client.getSummonerByPuuid(region, account.puuid);
    return {
      puuid: account.puuid,
      region,
      riotId: `${account.gameName}#${account.tagLine}`,
      summonerName: account.gameName,
      summonerId: summoner.id || null,
    };
  } catch (error) {
    console.error(`Failed to find Riot account ${gameName}#${tagLine} on ${region}:`, error);
    return null;
  }
}

export const accountNotFound = (input: { riotId: string; region: string }) => NextResponse.json(
  { error: `Could not find ${input.riotId} on ${regionLabel(input.region)}. Use the format gameName#tagLine.` },
  { status: 400 },
);

export async function authorizeAdmin() {
  const session = await auth();
  if (!session?.user) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  if (!session.user.isAdmin) {
    return { error: NextResponse.json({ error: 'Forbidden - admin only' }, { status: 403 }) };
  }
  return { session };
}

/** Default bootcampers are admin-only; others can be edited by their owner or an admin. */
export async function authorizeBootcamperEdit(id: string) {
  const session = await auth();
  if (!session?.user) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  const bootcamper = await bootcamperStore.find(id);
  if (!bootcamper) {
    return { error: NextResponse.json({ error: 'Bootcamper not found' }, { status: 404 }) };
  }
  if (!session.user.isAdmin && (bootcamper.isDefault || bootcamper.userId !== session.user.id)) {
    return { error: NextResponse.json({ error: 'Forbidden - you can only edit your own bootcampers' }, { status: 403 }) };
  }
  return { session, bootcamper };
}
