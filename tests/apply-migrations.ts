import { readFile } from 'node:fs/promises';
import type { Pool } from 'pg';

/** Runs the journaled migrations against an isolated schema. */
export async function applyMigrations(pool: Pool, schema: string) {
  const journal = JSON.parse(await readFile('drizzle/meta/_journal.json', 'utf8')) as { entries: { tag: string }[] };
  for (const { tag } of journal.entries) {
    const migration = await readFile(`drizzle/${tag}.sql`, 'utf8');
    await pool.query(migration.replaceAll('"public".', `"${schema}".`));
  }
}
