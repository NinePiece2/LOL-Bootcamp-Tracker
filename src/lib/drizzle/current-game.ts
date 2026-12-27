import { and, desc, eq, inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { bootcampers, games } from './schema';

export function createCurrentGameStore(db: NodePgDatabase) {
  const playerColumns = {
    id: bootcampers.id,
    puuid: bootcampers.puuid,
    summonerName: bootcampers.summonerName,
    linkedToDefaultId: bootcampers.linkedToDefaultId,
  };

  return {
    async findActiveGame(bootcamperId: string) {
      const [game] = await db.select({ matchData: games.matchData })
        .from(games)
        .where(and(
          eq(games.bootcamperId, bootcamperId),
          inArray(games.status, ['live', 'in_progress']),
        ))
        .orderBy(desc(games.startedAt))
        .limit(1);
      return game ?? null;
    },
    async findBootcamperById(id: string) {
      const [bootcamper] = await db.select(playerColumns)
        .from(bootcampers)
        .where(eq(bootcampers.id, id))
        .limit(1);
      return bootcamper ?? null;
    },
    async findBootcamperByPuuid(puuid: string) {
      const [bootcamper] = await db.select(playerColumns)
        .from(bootcampers)
        .where(eq(bootcampers.puuid, puuid))
        .limit(1);
      return bootcamper ?? null;
    },
  };
}
