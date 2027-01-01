import { eq, isNotNull, or, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { riotAccounts, users } from './schema';

export function createAdminStore(db: NodePgDatabase) {
  const columns = { id: users.id, email: users.email, username: users.username, isAdmin: users.isAdmin };
  return {
    async findByIdentifier(identifier: string) {
      const [user] = await db.select(columns).from(users).where(or(
        eq(users.email, identifier),
        sql`lower(${users.username}) = lower(${identifier})`,
      )).limit(1);
      return user ?? null;
    },
    async findByUsername(username: string) {
      const [user] = await db.select(columns).from(users)
        .where(sql`lower(${users.username}) = lower(${username})`).limit(1);
      return user ?? null;
    },
    async findById(id: string) {
      const [user] = await db.select(columns).from(users).where(eq(users.id, id)).limit(1);
      return user ?? null;
    },
    async listUsers() {
      return db.select({ ...columns, name: users.name, createdAt: users.createdAt })
        .from(users).orderBy(users.username);
    },
    /** Clears every account's peak ranks; the worker records new peaks on its next rank refresh. */
    async wipePeakRanks() {
      const wiped = await db.update(riotAccounts).set({
        peakSoloTier: null,
        peakSoloRank: null,
        peakSoloLP: null,
        peakSoloLadderPosition: null,
        peakFlexTier: null,
        peakFlexRank: null,
        peakFlexLP: null,
        peakFlexLadderPosition: null,
        peakUpdatedAt: null,
      }).where(or(isNotNull(riotAccounts.peakSoloTier), isNotNull(riotAccounts.peakFlexTier)))
        .returning({ id: riotAccounts.id });
      return wiped.length;
    },
    async grantAdmin(id: string) {
      const [user] = await db.update(users).set({ isAdmin: true })
        .where(eq(users.id, id)).returning(columns);
      if (!user) throw new Error(`User ${id} not found`);
      return user;
    },
  };
}
