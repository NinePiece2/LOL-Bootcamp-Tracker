import { and, desc, eq, ne } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { bootcampers, riotAccounts, twitchStreams } from './schema';

export function createTrackingStore(db: NodePgDatabase) {
  const twitchPlayer = {
    id: bootcampers.id,
    twitchLogin: bootcampers.twitchLogin,
    twitchUserId: bootcampers.twitchUserId,
  };

  return {
    async findBootcamperById(id: string) {
      const [player] = await db.select(twitchPlayer).from(bootcampers)
        .where(eq(bootcampers.id, id)).limit(1);
      return player ?? null;
    },
    async findBootcamperByTwitchId(twitchUserId: string) {
      const [player] = await db.select(twitchPlayer).from(bootcampers)
        .where(eq(bootcampers.twitchUserId, twitchUserId)).limit(1);
      return player ?? null;
    },
    async findLatestStream(bootcamperId: string) {
      const [stream] = await db.select({ id: twitchStreams.id }).from(twitchStreams)
        .where(eq(twitchStreams.bootcamperId, bootcamperId))
        .orderBy(desc(twitchStreams.startedAt)).limit(1);
      return stream ?? null;
    },
    async updateStreamOnline(id: string, twitchUserId: string, streamUrl: string, startedAt: Date) {
      const [updated] = await db.update(twitchStreams)
        .set({ live: true, startedAt, endedAt: null, twitchUserId, streamUrl })
        .where(eq(twitchStreams.id, id)).returning({ id: twitchStreams.id });
      if (!updated) throw new Error(`Twitch stream ${id} not found`);
    },
    async createStream(bootcamperId: string, twitchUserId: string, streamUrl: string, startedAt: Date) {
      await db.insert(twitchStreams).values({ bootcamperId, twitchUserId, streamUrl, live: true, startedAt });
    },
    async markStreamsOffline(bootcamperId: string, endedAt: Date) {
      await db.update(twitchStreams).set({ live: false, endedAt })
        .where(and(eq(twitchStreams.bootcamperId, bootcamperId), eq(twitchStreams.live, true)));
    },
    async findPlayersWithPuuid() {
      return db.select({
        id: riotAccounts.id,
        puuid: riotAccounts.puuid,
        summonerName: riotAccounts.summonerName,
        riotId: riotAccounts.riotId,
        region: riotAccounts.region,
      }).from(riotAccounts).where(ne(riotAccounts.puuid, ''));
    },
    async updatePlayerName(accountId: string, summonerName: string, riotId: string) {
      const [updated] = await db.update(riotAccounts)
        .set({ summonerName, riotId, updatedAt: new Date() })
        .where(eq(riotAccounts.id, accountId)).returning({ id: riotAccounts.id });
      if (!updated) throw new Error(`Riot account ${accountId} not found`);
    },
  };
}
