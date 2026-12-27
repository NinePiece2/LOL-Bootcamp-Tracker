import { and, eq, gte, lte, or, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { bootcampers, twitchStreams, userBootcampers } from './schema';

export function createRankStore(db: NodePgDatabase) {
  const playerColumns = {
    id: bootcampers.id,
    riotId: bootcampers.riotId,
    summonerName: bootcampers.summonerName,
    name: bootcampers.name,
    summonerId: bootcampers.summonerId,
    puuid: bootcampers.puuid,
    region: bootcampers.region,
    twitchLogin: bootcampers.twitchLogin,
    twitchUserId: bootcampers.twitchUserId,
    twitchProfileImage: bootcampers.twitchProfileImage,
    role: bootcampers.role,
    startDate: bootcampers.startDate,
    plannedEndDate: bootcampers.plannedEndDate,
    actualEndDate: bootcampers.actualEndDate,
    status: bootcampers.status,
    peakSoloTier: bootcampers.peakSoloTier,
    peakSoloRank: bootcampers.peakSoloRank,
    peakSoloLP: bootcampers.peakSoloLP,
    peakFlexTier: bootcampers.peakFlexTier,
    peakFlexRank: bootcampers.peakFlexRank,
    peakFlexLP: bootcampers.peakFlexLP,
    peakUpdatedAt: bootcampers.peakUpdatedAt,
    currentSoloTier: bootcampers.currentSoloTier,
    currentSoloRank: bootcampers.currentSoloRank,
    currentSoloLP: bootcampers.currentSoloLP,
    currentSoloWins: bootcampers.currentSoloWins,
    currentSoloLosses: bootcampers.currentSoloLosses,
    currentFlexTier: bootcampers.currentFlexTier,
    currentFlexRank: bootcampers.currentFlexRank,
    currentFlexLP: bootcampers.currentFlexLP,
    currentFlexWins: bootcampers.currentFlexWins,
    currentFlexLosses: bootcampers.currentFlexLosses,
    rankUpdatedAt: bootcampers.rankUpdatedAt,
    linkedToDefaultId: bootcampers.linkedToDefaultId,
  };
  // Keep the outer reference qualified in Drizzle's single-table selects.
  const completedGames = sql<number>`(
    select count(*)::int from "games"
    where "games"."bootcamper_id" = "bootcampers"."id" and "games"."status" = 'completed'
  )`.mapWith(Number);

  return {
    async findForUser(userId: string) {
      const rows = await db.select({
        association: userBootcampers,
        bootcamper: playerColumns,
        completedGames,
      }).from(userBootcampers)
        .innerJoin(bootcampers, eq(userBootcampers.bootcamperId, bootcampers.id))
        .where(eq(userBootcampers.userId, userId));
      return rows.map(({ association, bootcamper, completedGames: count }) => ({
        ...association,
        bootcamper: { ...bootcamper, _count: { games: count } },
      }));
    },
    async findDefaults(now: Date) {
      const rows = await db.select({ bootcamper: playerColumns, completedGames })
        .from(bootcampers)
        .where(and(
          eq(bootcampers.isDefault, true),
          lte(bootcampers.startDate, now),
          or(gte(bootcampers.plannedEndDate, now), gte(bootcampers.actualEndDate, now)),
        ));
      return rows.map(({ bootcamper, completedGames: count }) => ({
        ...bootcamper,
        _count: { games: count },
      }));
    },
    async findCompletedCount(id: string) {
      const [row] = await db.select({ completedGames }).from(bootcampers)
        .where(eq(bootcampers.id, id)).limit(1);
      return row ? { _count: { games: row.completedGames } } : null;
    },
    async isLive(bootcamperId: string) {
      const [row] = await db.select({ id: twitchStreams.id }).from(twitchStreams)
        .where(and(eq(twitchStreams.bootcamperId, bootcamperId), eq(twitchStreams.live, true)))
        .limit(1);
      return !!row;
    },
  };
}
