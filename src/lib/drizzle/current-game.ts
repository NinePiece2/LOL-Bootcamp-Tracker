import { and, desc, eq, inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { games, riotAccounts } from './schema';

export function createCurrentGameStore(db: NodePgDatabase) {
  return {
    /** Latest live game matching every given key, with the account playing it. */
    async findActiveGame(by: { accountId?: string | null; bootcamperId?: string | null; puuid?: string | null }) {
      if (!by.accountId && !by.bootcamperId && !by.puuid) return null;
      const [game] = await db.select({
        matchData: games.matchData,
        puuid: riotAccounts.puuid,
        summonerName: riotAccounts.summonerName,
      }).from(games)
        .innerJoin(riotAccounts, eq(games.accountId, riotAccounts.id))
        .where(and(
          by.accountId ? eq(games.accountId, by.accountId) : undefined,
          by.bootcamperId ? eq(games.bootcamperId, by.bootcamperId) : undefined,
          by.puuid ? eq(riotAccounts.puuid, by.puuid) : undefined,
          inArray(games.status, ['live', 'in_progress']),
        ))
        .orderBy(desc(games.startedAt))
        .limit(1);
      return game ?? null;
    },
  };
}
