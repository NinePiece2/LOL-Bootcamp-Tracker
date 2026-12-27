import { and, desc, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { bootcampers, games, twitchStreams, userBootcampers } from './schema';

type BootcamperUpdate = Partial<typeof bootcampers.$inferInsert>;

export function isMissingAssociationTable(error: unknown) {
  if (!(error instanceof Error) || !(error.cause instanceof Error)) return false;
  const cause = error.cause;
  return 'code' in cause && cause.code === '42P01' && cause.message.includes('user_bootcampers');
}

export function serializeBootcamperImage<T extends { twitchProfileImage: Buffer | null }>(bootcamper: T) {
  return {
    ...bootcamper,
    twitchProfileImage: bootcamper.twitchProfileImage && Uint8Array.from(bootcamper.twitchProfileImage),
  };
}

export function createBootcamperStore(db: NodePgDatabase) {
  return {
    async find(id: string) {
      const [bootcamper] = await db.select().from(bootcampers)
        .where(eq(bootcampers.id, id)).limit(1);
      return bootcamper ?? null;
    },
    async findDefaultByPuuid(puuid: string) {
      const [bootcamper] = await db.select().from(bootcampers)
        .where(and(eq(bootcampers.puuid, puuid), eq(bootcampers.isDefault, true))).limit(1);
      return bootcamper ?? null;
    },
    async create(data: typeof bootcampers.$inferInsert) {
      const [bootcamper] = await db.insert(bootcampers)
        .values({ ...data, updatedAt: new Date() }).returning();
      if (!bootcamper) throw new Error('Failed to create bootcamper');
      return bootcamper;
    },
    async findAssociationByUserAndPlayer(userId: string, bootcamperId: string) {
      const [association] = await db.select().from(userBootcampers).where(and(
        eq(userBootcampers.userId, userId),
        eq(userBootcampers.bootcamperId, bootcamperId),
      )).limit(1);
      return association ?? null;
    },
    async createAssociation(data: typeof userBootcampers.$inferInsert) {
      const [association] = await db.insert(userBootcampers).values(data).returning();
      if (!association) throw new Error('Failed to create association');
      return association;
    },
    async findWithHistory(id: string) {
      const [bootcamper] = await db.select().from(bootcampers)
        .where(eq(bootcampers.id, id)).limit(1);
      if (!bootcamper) return null;

      const [recentGames, recentStreams] = await Promise.all([
        db.select().from(games).where(eq(games.bootcamperId, id))
          .orderBy(desc(games.startedAt)).limit(10),
        db.select().from(twitchStreams).where(eq(twitchStreams.bootcamperId, id))
          .orderBy(desc(twitchStreams.startedAt)).limit(10),
      ]);
      return { ...bootcamper, games: recentGames, twitchStreams: recentStreams };
    },
    async update(id: string, data: BootcamperUpdate) {
      if (Object.keys(data).length === 0) {
        const [existing] = await db.select().from(bootcampers)
          .where(eq(bootcampers.id, id)).limit(1);
        if (!existing) throw new Error(`Bootcamper ${id} not found`);
        return existing;
      }
      const [bootcamper] = await db.update(bootcampers).set(data)
        .where(eq(bootcampers.id, id)).returning();
      if (!bootcamper) throw new Error(`Bootcamper ${id} not found`);
      return bootcamper;
    },
    async delete(id: string) {
      const [bootcamper] = await db.delete(bootcampers)
        .where(eq(bootcampers.id, id)).returning({ id: bootcampers.id });
      if (!bootcamper) throw new Error(`Bootcamper ${id} not found`);
    },
    async findAssociation(id: string) {
      const [association] = await db.select({
        id: userBootcampers.id,
        userId: userBootcampers.userId,
        bootcamperId: userBootcampers.bootcamperId,
      }).from(userBootcampers).where(eq(userBootcampers.id, id)).limit(1);
      return association ?? null;
    },
    async deleteAssociation(id: string) {
      const [association] = await db.delete(userBootcampers)
        .where(eq(userBootcampers.id, id)).returning({ id: userBootcampers.id });
      if (!association) throw new Error(`Association ${id} not found`);
    },
  };
}
