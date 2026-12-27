import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

for (const [mode, migrationStatus] of [['dev', 0], ['start', 0], ['start', 1]]) {
  test(`web ${mode} ${migrationStatus === 0 ? 'starts after migration' : 'stops on migration failure'}`, async () => {
    const directory = await mkdtemp(join(tmpdir(), 'web-start-'));
    try {
      const log = join(directory, 'calls');
      await writeFile(join(directory, 'node'), '#!/bin/sh\nprintf "node %s\\n" "$*" >> "$CALLS"\nexit "$MIGRATION_STATUS"\n');
      await writeFile(join(directory, 'next'), '#!/bin/sh\nprintf "next %s\\n" "$*" >> "$CALLS"\n');
      await chmod(join(directory, 'node'), 0o755);
      await chmod(join(directory, 'next'), 0o755);
      const result = spawnSync('sh', ['scripts/start-web.sh', 'next', mode], {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${directory}:${process.env.PATH}`,
          CALLS: log,
          MIGRATION_STATUS: String(migrationStatus),
        },
      });

      assert.equal(result.status, migrationStatus, result.stderr);
      assert.equal(await readFile(log, 'utf8'), migrationStatus === 0
        ? `node scripts/migrate.mjs\nnext ${mode}\n`
        : 'node scripts/migrate.mjs\n');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
}

for (const mode of ['dev', 'start']) {
  test(`npm ${mode} stops when database initialization fails`, () => {
    const result = spawnSync('npm', ['run', mode], {
      encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: 'invalid' },
      timeout: 15_000,
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Application migration failed/);
  });
}
