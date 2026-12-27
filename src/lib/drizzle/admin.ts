import { eq, or, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { users } from './schema';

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
    async grantAdmin(id: string) {
      const [user] = await db.update(users).set({ isAdmin: true })
        .where(eq(users.id, id)).returning(columns);
      if (!user) throw new Error(`User ${id} not found`);
      return user;
    },
  };
}
