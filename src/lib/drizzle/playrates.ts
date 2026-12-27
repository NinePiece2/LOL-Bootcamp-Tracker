import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { championPlayrates } from './schema';

type PlayrateUpdate = {
  championId: number;
  topRate: number;
  jungleRate: number;
  midRate: number;
  adcRate: number;
  supportRate: number;
  patch: string;
};

export function createPlayrateStore(db: NodePgDatabase) {
  return {
    async save(rates: PlayrateUpdate) {
      const updatedAt = new Date();
      await db.insert(championPlayrates)
        .values({ ...rates, updatedAt })
        .onConflictDoUpdate({
          target: championPlayrates.championId,
          set: { ...rates, updatedAt },
        });
    },
    async getAll() {
      return db.select().from(championPlayrates);
    },
  };
}
