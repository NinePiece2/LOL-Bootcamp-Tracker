import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { userLayouts } from './schema';

export function createUserLayoutStore(db: NodePgDatabase) {
  return {
    async get(userId: string) {
      const [record] = await db.select({ layout: userLayouts.layout })
        .from(userLayouts)
        .where(eq(userLayouts.userId, userId))
        .limit(1);
      return record?.layout ?? null;
    },
    async save(userId: string, layout: unknown) {
      const updatedAt = new Date();
      await db.insert(userLayouts)
        .values({ userId, layout, updatedAt })
        .onConflictDoUpdate({
          target: userLayouts.userId,
          set: { layout, updatedAt },
        });
    },
  };
}
