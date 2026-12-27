import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { join, sep } from 'node:path';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Pool } from 'pg';

test('migrations bootstrap only a new empty database and can be rerun', async () => {
  const adminURL = process.env.DISPOSABLE_DATABASE_ADMIN_URL;
  assert.ok(adminURL, 'DISPOSABLE_DATABASE_ADMIN_URL is required');
  const url = new URL(adminURL);
  url.searchParams.delete('schema');
  const admin = new Pool({ connectionString: url.toString() });
  const database = `worker_migration_test_${randomBytes(8).toString('hex')}`;
  let created = false;
  let pool: Pool | undefined;
  try {
    await admin.query(`CREATE DATABASE "${database}"`);
    created = true;
    url.pathname = `/${database}`;
    const databaseURL = url.toString();
    pool = new Pool({ connectionString: databaseURL });
    const run = (allow: boolean, connection = databaseURL) => spawnSync(process.execPath, ['scripts/migrate.mjs'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        DATABASE_URL: connection,
        ALLOW_INITIAL_SCHEMA_MIGRATION: allow ? 'true' : 'false',
      },
    });

    assert.notEqual(run(false).status, 0);
    await pool.query('CREATE TABLE public.existing_data (id integer)');
    const nonEmpty = run(true);
    assert.notEqual(nonEmpty.status, 0);
    assert.match(nonEmpty.stderr, /non-empty public schema/);
    await pool.query('DROP TABLE public.existing_data');
    await pool.query('CREATE SCHEMA shadow');
    const alternateSearchPath = new URL(databaseURL);
    alternateSearchPath.searchParams.set('options', '-c search_path=shadow');
    const first = run(true, alternateSearchPath.toString());
    assert.equal(first.status, 0, first.stderr);
    const result = await pool.query(`SELECT
      to_regclass('public.auth_accounts') AS auth,
      to_regclass('public.worker_outbox') AS outbox,
      to_regclass('drizzle.__drizzle_migrations') AS ledger,
      to_regclass('shadow.bootcampers') AS shadow`);
    assert.ok(result.rows[0].auth && result.rows[0].outbox && result.rows[0].ledger);
    assert.equal(result.rows[0].shadow, null);
    const second = run(false);
    assert.equal(second.status, 0, second.stderr);
    const queueMigration = spawnSync('go', ['run', `.${sep}cmd${sep}worker`, 'migrate-queue'], {
      cwd: 'worker',
      encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: databaseURL, BULLMQ_SCHEMA: 'worker_test_queue' },
      timeout: 120_000,
    });
    assert.equal(queueMigration.status, 0, queueMigration.stderr || queueMigration.stdout);
    const worker = spawnSync('go', ['test', `.${sep}internal${sep}tracker`, '-run', 'TestFreshApplicationSchema', '-count=1', '-v'], {
      cwd: 'worker',
      encoding: 'utf8',
      env: { ...process.env, WORKER_FRESH_DATABASE_URL: databaseURL },
      timeout: 120_000,
    });
    assert.equal(worker.status, 0, worker.stderr || worker.stdout);
    assert.match(worker.stdout, /--- PASS: TestFreshApplicationSchema/);
    const stores = spawnSync(process.execPath, [join('node_modules', 'tsx', 'dist', 'cli.mjs'),
      '--test', join('tests', 'drizzle.integration.test.ts')], {
      encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: databaseURL },
      timeout: 120_000,
    });
    assert.equal(stores.status, 0, stores.stderr || stores.stdout);
    const count = await pool.query('SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations');
    const journal = JSON.parse(await readFile('drizzle/meta/_journal.json', 'utf8')) as { entries: unknown[] };
    assert.equal(count.rows[0].count, journal.entries.length);
    await pool.query("UPDATE drizzle.__drizzle_migrations SET hash='wrong' WHERE id = (SELECT min(id) FROM drizzle.__drizzle_migrations)");
    const wrongHistory = run(false);
    assert.notEqual(wrongHistory.status, 0);
    assert.match(wrongHistory.stderr, /history does not match/);
  } finally {
    if (pool) await pool.end();
    if (created) await admin.query(`DROP DATABASE "${database}"`);
    await admin.end();
  }
});
