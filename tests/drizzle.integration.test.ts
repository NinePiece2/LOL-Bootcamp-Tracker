import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { createCurrentGameStore } from '../src/lib/drizzle/current-game';
import { createPlayrateStore } from '../src/lib/drizzle/playrates';
import { createUserLayoutStore } from '../src/lib/drizzle/user-layout';
import { createTrackingStore } from '../src/lib/drizzle/tracking';
import { createBootcamperStore } from '../src/lib/drizzle/bootcamper';

test('applies the Drizzle baseline and exercises stores in an isolated PostgreSQL schema', async () => {
  const connectionString = process.env.DATABASE_URL;
  assert.ok(connectionString, 'DATABASE_URL is required for the integration test');

  const schema = `layout_test_${randomBytes(8).toString('hex')}`;
  const admin = new Pool({ connectionString });
  let created = false;
  let testPool: Pool | undefined;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    testPool = new Pool({ connectionString, options: `-c search_path=${schema}` });
    const migration = await readFile('drizzle/0000_initial.sql', 'utf8');
    await testPool.query(migration.replaceAll('"public".', `"${schema}".`));
    // Prisma's existing tables do not have these database-side defaults.
    await testPool.query(`
      ALTER TABLE user_layouts ALTER COLUMN id DROP DEFAULT, ALTER COLUMN updated_at DROP DEFAULT;
      ALTER TABLE champion_playrates ALTER COLUMN id DROP DEFAULT, ALTER COLUMN updated_at DROP DEFAULT;
      ALTER TABLE twitch_streams ALTER COLUMN id DROP DEFAULT;
    `);
    await testPool.query(`
      INSERT INTO users (id, email, password, username)
      VALUES ('user-a', 'a@example.test', 'hash', 'Alpha'),
             ('user-b', 'b@example.test', 'hash', 'Bravo')
    `);
    await assert.rejects(
      testPool.query("INSERT INTO users (email, password, username) VALUES ('c@example.test', 'hash', 'alpha')"),
      { code: '23505' },
    );
    const store = createUserLayoutStore(drizzle(testPool));

    assert.equal(await store.get('user-a'), null);
    await store.save('user-a', { selectedStreamers: ['alpha'] });
    await store.save('user-b', { selectedStreamers: ['bravo'] });
    await store.save('user-a', { selectedStreamers: ['charlie'] });

    assert.deepEqual(await store.get('user-a'), { selectedStreamers: ['charlie'] });
    assert.deepEqual(await store.get('user-b'), { selectedStreamers: ['bravo'] });
    const result = await testPool.query('SELECT count(*)::int AS count FROM user_layouts');
    assert.equal(result.rows[0].count, 2);

    const playrates = createPlayrateStore(drizzle(testPool));
    const first = {
      championId: 99, topRate: 1.5, jungleRate: 2, midRate: 3,
      adcRate: 4, supportRate: 5, patch: '1.0',
    };
    await playrates.save(first);
    await testPool.query("UPDATE champion_playrates SET champion_name = 'Example' WHERE champion_id = 99");
    await playrates.save({ ...first, midRate: 7, patch: '1.1' });
    const allPlayrates = await playrates.getAll();
    assert.equal(allPlayrates.length, 1);
    assert.equal(allPlayrates[0].championName, 'Example');
    assert.equal(allPlayrates[0].midRate, 7);
    assert.equal(allPlayrates[0].patch, '1.1');

    await testPool.query(`
      INSERT INTO bootcampers (id, puuid, summoner_name, region, start_date, planned_end_date, linked_to_default_id)
      VALUES ('canonical', 'puuid-1', 'Player', 'KR', '2026-01-01', '2026-02-01', NULL),
             ('reference', 'puuid-1', 'Player', 'KR', '2026-01-01', '2026-02-01', 'canonical')
    `);
    await testPool.query(`
      INSERT INTO games (id, riot_game_id, bootcamper_id, started_at, status, match_data)
      VALUES ('old', 'riot-old', 'canonical', '2026-01-01', 'live', '{"game": "old"}'),
             ('active', 'riot-active', 'canonical', '2026-01-02', 'in_progress', '{"game": "active"}'),
             ('finished', 'riot-finished', 'canonical', '2026-01-03', 'completed', '{"game": "finished"}')
    `);
    const currentGames = createCurrentGameStore(drizzle(testPool));
    assert.equal((await currentGames.findBootcamperById('reference'))?.linkedToDefaultId, 'canonical');
    assert.equal((await currentGames.findBootcamperByPuuid('puuid-1'))?.puuid, 'puuid-1');
    assert.equal(await currentGames.findActiveGame('reference'), null);
    assert.deepEqual((await currentGames.findActiveGame('canonical'))?.matchData, { game: 'active' });

    const tracking = createTrackingStore(drizzle(testPool));
    await testPool.query("UPDATE bootcampers SET twitch_user_id = 'twitch-1', twitch_login = 'player', updated_at = '2020-01-01' WHERE id = 'canonical'");
    assert.equal((await tracking.findBootcamperByTwitchId('twitch-1'))?.id, 'canonical');
    assert.equal((await tracking.findBootcamperById('canonical'))?.twitchLogin, 'player');
    assert.equal(await tracking.findBootcamperByTwitchId('missing'), null);
    await tracking.updatePlayerName('canonical', 'Renamed', 'Renamed#KR1');
    const renamed = await testPool.query("SELECT summoner_name, riot_id, updated_at FROM bootcampers WHERE id = 'canonical'");
    assert.equal(renamed.rows[0].summoner_name, 'Renamed');
    assert.equal(renamed.rows[0].riot_id, 'Renamed#KR1');
    assert.ok(renamed.rows[0].updated_at > new Date('2020-01-01'));
    assert.equal((await tracking.findPlayersWithPuuid()).length, 2);
    await assert.rejects(tracking.updatePlayerName('missing', 'Nobody', 'Nobody#KR1'));
    await assert.rejects(tracking.updateStreamOnline('missing', 'twitch-1', 'https://www.twitch.tv/player', new Date()));

    await tracking.createStream('canonical', 'twitch-1', 'https://www.twitch.tv/player', new Date('2026-01-01'));
    await tracking.createStream('reference', 'twitch-2', 'https://www.twitch.tv/other', new Date('2026-01-01'));
    const stream = await tracking.findLatestStream('canonical');
    assert.ok(stream);
    await tracking.markStreamsOffline('canonical', new Date('2026-01-02'));
    await tracking.updateStreamOnline(stream.id, 'twitch-1', 'https://www.twitch.tv/player', new Date('2026-01-03'));
    let streams = await testPool.query("SELECT live, ended_at, started_at::text AS started_at FROM twitch_streams WHERE id = $1", [stream.id]);
    assert.equal(streams.rows[0].live, true);
    assert.equal(streams.rows[0].ended_at, null);
    assert.equal(streams.rows[0].started_at, '2026-01-03 00:00:00');
    await tracking.markStreamsOffline('canonical', new Date('2026-01-04'));
    streams = await testPool.query('SELECT bootcamper_id, live FROM twitch_streams ORDER BY bootcamper_id');
    assert.deepEqual(streams.rows, [
      { bootcamper_id: 'canonical', live: false },
      { bootcamper_id: 'reference', live: true },
    ]);

    const players = createBootcamperStore(drizzle(testPool));
    assert.equal(await players.find('missing'), null);
    assert.equal(await players.findWithHistory('missing'), null);
    await testPool.query(`
      INSERT INTO games (id, riot_game_id, bootcamper_id, started_at, status)
      SELECT 'extra-' || n, 'riot-extra-' || n, 'canonical',
             timestamp '2026-02-01' + n * interval '1 day', 'completed'
      FROM generate_series(1, 12) n
    `);
    const history = await players.findWithHistory('canonical');
    assert.ok(history);
    assert.equal(history.games.length, 10);
    assert.equal(history.games[0].id, 'extra-12');
    assert.equal(history.games[9].id, 'extra-3');
    assert.equal(history.twitchStreams.length, 1);
    const before = await players.update('canonical', {});
    assert.equal(before.updatedAt.getTime(), history.updatedAt.getTime());
    const changed = await players.update('canonical', {
      name: 'Updated',
      startDate: new Date('2026-03-01T00:00:00.000Z'),
      twitchProfileImage: Buffer.from([1, 2, 255]),
    });
    assert.equal(changed.name, 'Updated');
    assert.equal(changed.startDate.toISOString(), '2026-03-01T00:00:00.000Z');
    assert.deepEqual(changed.twitchProfileImage, Buffer.from([1, 2, 255]));
    await assert.rejects(players.update('missing', {}));
    await assert.rejects(players.update('missing', { name: 'Missing' }));

    await testPool.query(`
      INSERT INTO user_bootcampers (id, user_id, bootcamper_id, start_date)
      VALUES ('assoc-a', 'user-a', 'canonical', '2026-01-01'),
             ('assoc-b', 'user-b', 'canonical', '2026-01-01')
    `);
    assert.deepEqual(await players.findAssociation('assoc-a'), {
      id: 'assoc-a', userId: 'user-a', bootcamperId: 'canonical',
    });
    await players.deleteAssociation('assoc-a');
    assert.equal(await players.findAssociation('assoc-a'), null);
    assert.ok(await players.findAssociation('assoc-b'));
    await assert.rejects(players.deleteAssociation('assoc-a'));
    await players.delete('canonical');
    assert.equal(await players.find('canonical'), null);
    assert.equal(await players.find('reference'), null);
    assert.equal(await players.findAssociation('assoc-b'), null);
    await assert.rejects(players.delete('canonical'));

    await testPool.query("DELETE FROM users WHERE id = 'user-a'");
    assert.equal(await store.get('user-a'), null);
    assert.deepEqual(await store.get('user-b'), { selectedStreamers: ['bravo'] });
  } finally {
    if (testPool) await testPool.end();
    if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  }
});
