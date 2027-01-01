import { and, eq, gte, isNull, lte, or, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { bootcampers, riotAccounts, twitchStreams, userBootcampers } from './schema';

export function createRankStore(db: NodePgDatabase) {
  // Leaderboards rank accounts, so each row is one account of a bootcamper.
  const playerColumns = {
    id: riotAccounts.id,
    bootcamperId: bootcampers.id,
    riotId: riotAccounts.riotId,
    summonerName: riotAccounts.summonerName,
    name: bootcampers.name,
    region: riotAccounts.region,
    twitchLogin: bootcampers.twitchLogin,
    twitchProfileImage: bootcampers.twitchProfileImage,
    role: bootcampers.role,
    status: riotAccounts.status,
    peakSoloTier: riotAccounts.peakSoloTier,
    peakSoloRank: riotAccounts.peakSoloRank,
    peakSoloLP: riotAccounts.peakSoloLP,
    peakSoloLadderPosition: riotAccounts.peakSoloLadderPosition,
    peakFlexTier: riotAccounts.peakFlexTier,
    peakFlexRank: riotAccounts.peakFlexRank,
    peakFlexLP: riotAccounts.peakFlexLP,
    peakFlexLadderPosition: riotAccounts.peakFlexLadderPosition,
    currentSoloTier: riotAccounts.currentSoloTier,
    currentSoloRank: riotAccounts.currentSoloRank,
    currentSoloLP: riotAccounts.currentSoloLP,
    currentSoloWins: riotAccounts.currentSoloWins,
    currentSoloLosses: riotAccounts.currentSoloLosses,
    currentSoloLadderPosition: riotAccounts.currentSoloLadderPosition,
    currentFlexTier: riotAccounts.currentFlexTier,
    currentFlexRank: riotAccounts.currentFlexRank,
    currentFlexLP: riotAccounts.currentFlexLP,
    currentFlexWins: riotAccounts.currentFlexWins,
    currentFlexLosses: riotAccounts.currentFlexLosses,
    currentFlexLadderPosition: riotAccounts.currentFlexLadderPosition,
  };
  // Keep the outer reference qualified in Drizzle's selects.
  const completedGames = sql<number>`(
    select count(*)::int from "games"
    where "games"."account_id" = "riot_accounts"."id" and "games"."status" = 'completed'
  )`.mapWith(Number);

  return {
    async findForUser(userId: string) {
      const rows = await db.select({
        nameOverride: userBootcampers.nameOverride,
        account: playerColumns,
        completedGames,
      }).from(userBootcampers)
        .innerJoin(bootcampers, eq(userBootcampers.bootcamperId, bootcampers.id))
        .innerJoin(riotAccounts, eq(riotAccounts.bootcamperId, bootcampers.id))
        .where(eq(userBootcampers.userId, userId));
      return rows.map(({ nameOverride, account, completedGames: gamesPlayed }) => ({
        ...account,
        name: nameOverride || account.name,
        gamesPlayed,
      }));
    },
    async findDefaults(now: Date) {
      const rows = await db.select({ account: playerColumns, completedGames })
        .from(bootcampers)
        .innerJoin(riotAccounts, eq(riotAccounts.bootcamperId, bootcampers.id))
        .where(and(
          eq(bootcampers.isDefault, true),
          lte(bootcampers.startDate, now),
          or(
            // No planned end means the bootcamp is open-ended.
            and(isNull(bootcampers.plannedEndDate), isNull(bootcampers.actualEndDate)),
            gte(bootcampers.plannedEndDate, now),
            gte(bootcampers.actualEndDate, now),
          ),
        ));
      return rows.map(({ account, completedGames: gamesPlayed }) => ({ ...account, gamesPlayed }));
    },
    async findLiveStreamerIds() {
      const rows = await db.selectDistinct({ bootcamperId: twitchStreams.bootcamperId })
        .from(twitchStreams).where(eq(twitchStreams.live, true));
      return new Set(rows.map((row) => row.bootcamperId));
    },
  };
}
