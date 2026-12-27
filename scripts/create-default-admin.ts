import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { createAdminStore } from '../src/lib/drizzle/admin';

async function main() {
  const username = process.env.ADMIN_USERNAME;
  if (!username) {
    console.log('ADMIN_USERNAME is not set; skipping administrator setup');
    return;
  }
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const store = createAdminStore(drizzle(pool));
    const user = await store.findByUsername(username);
    if (!user) {
      console.log('Configured administrator user has not registered yet');
      return;
    }
    if (!user.isAdmin) await store.grantAdmin(user.id);
    console.log(`${user.username} has administrator privileges`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error('Failed to configure administrator:', error);
  process.exitCode = 1;
});
