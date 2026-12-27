import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import pg from 'pg';

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const url = new URL(process.env.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('DATABASE_URL must be a PostgreSQL URL');
  const schema = url.searchParams.get('schema');
  if (schema && schema !== 'public') throw new Error('Application migrations currently require the public schema');
  url.searchParams.delete('schema');
  const pool = new pg.Pool({ connectionString: url.toString(), max: 1 });
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(hashtext('lol-bootcamp-drizzle-migrations'))");
    await client.query('SET search_path TO public');
    const ledger = await client.query("SELECT to_regclass('drizzle.__drizzle_migrations') AS name");
    let applied = [];
    if (ledger.rows[0].name) {
      applied = (await client.query('SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at, id')).rows;
      const migrations = readMigrationFiles({ migrationsFolder: './drizzle' });
      if (applied.some((row, index) => !migrations[index]
        || row.hash !== migrations[index].hash
        || Number(row.created_at) !== migrations[index].folderMillis)) {
        throw new Error('Existing Drizzle migration history does not match this application');
      }
    }
    if (applied.length === 0) {
      if (process.env.ALLOW_INITIAL_SCHEMA_MIGRATION !== 'true') {
        throw new Error('Initial migration requires ALLOW_INITIAL_SCHEMA_MIGRATION=true and an empty public schema');
      }
      const existing = await client.query(`
        SELECT EXISTS (
          SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S','f')
        ) OR EXISTS (
          SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
          WHERE n.nspname='public' AND t.typtype='e'
        ) AS occupied
      `);
      if (existing.rows[0].occupied) throw new Error('Refusing to apply the initial baseline to a non-empty public schema');
    }
    await migrate(drizzle(client), { migrationsFolder: './drizzle' });
    console.log('Application migrations completed');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Application migration failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
