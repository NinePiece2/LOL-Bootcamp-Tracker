import { and, asc, desc, eq, inArray, ne, notExists } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { bootcampers, games, riotAccounts, twitchStreams, userBootcampers } from './schema';

type BootcamperUpdate = Partial<typeof bootcampers.$inferInsert>;
type NewAccount = Omit<typeof riotAccounts.$inferInsert, 'id' | 'bootcamperId' | 'isPrimary'>;

export function serializeBootcamperImage<T extends { twitchProfileImage: Buffer | null }>(bootcamper: T) {
  return {
    ...bootcamper,
    twitchProfileImage: bootcamper.twitchProfileImage && Uint8Array.from(bootcamper.twitchProfileImage),
  };
}

export function createBootcamperStore(db: NodePgDatabase) {
  type Transaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

  // Serialize account changes per bootcamper so exactly one account stays primary.
  async function lockAccounts(tx: Transaction, bootcamperId: string) {
    await tx.select({ id: bootcampers.id }).from(bootcampers)
      .where(eq(bootcampers.id, bootcamperId)).for('update');
    return tx.select().from(riotAccounts)
      .where(eq(riotAccounts.bootcamperId, bootcamperId))
      .orderBy(desc(riotAccounts.isPrimary), asc(riotAccounts.createdAt), asc(riotAccounts.id));
  }

  return {
    async find(id: string) {
      const [bootcamper] = await db.select().from(bootcampers)
        .where(eq(bootcampers.id, id)).limit(1);
      return bootcamper ?? null;
    },
    /** The default bootcamper owning any of these accounts, optionally ignoring one bootcamper. */
    async findDefaultByPuuids(puuids: string[], excludeId?: string) {
      const [row] = await db.select({ bootcamper: bootcampers }).from(riotAccounts)
        .innerJoin(bootcampers, eq(riotAccounts.bootcamperId, bootcampers.id))
        .where(and(
          inArray(riotAccounts.puuid, puuids),
          eq(bootcampers.isDefault, true),
          excludeId ? ne(bootcampers.id, excludeId) : undefined,
        )).limit(1);
      return row?.bootcamper ?? null;
    },
    /** Creates a bootcamper with its accounts; the first account is primary. */
    async create(data: typeof bootcampers.$inferInsert, accounts: NewAccount[]) {
      return db.transaction(async (tx) => {
        const [bootcamper] = await tx.insert(bootcampers)
          .values({ ...data, updatedAt: new Date() }).returning();
        if (!bootcamper) throw new Error('Failed to create bootcamper');
        if (accounts.length > 0) {
          await tx.insert(riotAccounts).values(accounts.map((account, index) => (
            { ...account, bootcamperId: bootcamper.id, isPrimary: index === 0 }
          )));
        }
        return bootcamper;
      });
    },
    /** Returns null if the bootcamper already has this account. */
    async addAccount(bootcamperId: string, account: NewAccount) {
      return db.transaction(async (tx) => {
        const existing = await lockAccounts(tx, bootcamperId);
        if (existing.some((other) => other.puuid === account.puuid)) return null;
        const [created] = await tx.insert(riotAccounts)
          .values({ ...account, bootcamperId, isPrimary: existing.length === 0 }).returning();
        return created;
      });
    },
    async updateAccount(
      bootcamperId: string,
      accountId: string,
      data: { account?: NewAccount; makePrimary?: boolean },
    ) {
      return db.transaction(async (tx) => {
        const existing = await lockAccounts(tx, bootcamperId);
        const current = existing.find((account) => account.id === accountId);
        if (!current) return { error: 'not_found' as const };
        const { account, makePrimary } = data;
        const replaced = account && (account.puuid !== current.puuid || account.region !== current.region);
        if (account && existing.some((other) => other.id !== accountId && other.puuid === account.puuid)) {
          return { error: 'duplicate' as const };
        }
        if (makePrimary) {
          await tx.update(riotAccounts).set({ isPrimary: false })
            .where(eq(riotAccounts.bootcamperId, bootcamperId));
        }
        // A different Riot account must not inherit the previous one's ranks or history.
        if (replaced) {
          await tx.delete(riotAccounts).where(eq(riotAccounts.id, accountId));
        }
        const [updated] = replaced
          ? await tx.insert(riotAccounts).values({
              ...account, bootcamperId, isPrimary: current.isPrimary || !!makePrimary,
              createdAt: current.createdAt,
            }).returning()
          : await tx.update(riotAccounts)
              .set({ ...account, ...(makePrimary && { isPrimary: true }), updatedAt: new Date() })
              .where(eq(riotAccounts.id, accountId)).returning();
        return { account: updated };
      });
    },
    async deleteAccount(bootcamperId: string, accountId: string) {
      return db.transaction(async (tx) => {
        const existing = await lockAccounts(tx, bootcamperId);
        const current = existing.find((account) => account.id === accountId);
        if (!current) return 'not_found' as const;
        if (existing.length === 1) return 'last_account' as const;
        await tx.delete(riotAccounts).where(eq(riotAccounts.id, accountId));
        if (current.isPrimary) {
          const next = existing.find((account) => account.id !== accountId)!;
          await tx.update(riotAccounts).set({ isPrimary: true }).where(eq(riotAccounts.id, next.id));
        }
        return 'deleted' as const;
      });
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

      const [accounts, recentGames, recentStreams] = await Promise.all([
        db.select().from(riotAccounts).where(eq(riotAccounts.bootcamperId, id))
          .orderBy(desc(riotAccounts.isPrimary), asc(riotAccounts.createdAt), asc(riotAccounts.id)),
        db.select().from(games).where(eq(games.bootcamperId, id))
          .orderBy(desc(games.startedAt)).limit(10),
        db.select().from(twitchStreams).where(eq(twitchStreams.bootcamperId, id))
          .orderBy(desc(twitchStreams.startedAt)).limit(10),
      ]);
      return { ...bootcamper, accounts, games: recentGames, twitchStreams: recentStreams };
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
    async updateAssociation(
      userId: string,
      bootcamperId: string,
      data: Partial<typeof userBootcampers.$inferInsert>,
    ) {
      if (Object.keys(data).length === 0) return;
      await db.update(userBootcampers).set(data).where(and(
        eq(userBootcampers.userId, userId),
        eq(userBootcampers.bootcamperId, bootcamperId),
      ));
    },
    async deleteAssociation(id: string) {
      await db.transaction(async (tx) => {
        const [association] = await tx.delete(userBootcampers)
          .where(eq(userBootcampers.id, id)).returning();
        if (!association) throw new Error(`Association ${id} not found`);
        // A personal bootcamper nobody lists any more should stop being tracked.
        await tx.delete(bootcampers).where(and(
          eq(bootcampers.id, association.bootcamperId),
          eq(bootcampers.userId, association.userId),
          eq(bootcampers.isDefault, false),
          notExists(tx.select().from(userBootcampers)
            .where(eq(userBootcampers.bootcamperId, association.bootcamperId))),
        ));
      });
    },
  };
}
