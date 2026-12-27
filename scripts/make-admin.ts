// Usage: npx tsx scripts/make-admin.ts <email-or-username>
import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { createAdminStore } from '../src/lib/drizzle/admin';

async function main() {
  const identifier = process.argv[2];
  if (!identifier) throw new Error('Provide an email address or username');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const store = createAdminStore(drizzle(pool));
    const user = await store.findByIdentifier(identifier);
    if (!user) throw new Error('User not found');
    if (user.isAdmin) {
      console.log(`${user.username} is already an administrator`);
      return;
    }
    await store.grantAdmin(user.id);
    console.log(`Granted administrator privileges to ${user.username}`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error('Failed to grant administrator privileges:', error);
  process.exitCode = 1;
});
