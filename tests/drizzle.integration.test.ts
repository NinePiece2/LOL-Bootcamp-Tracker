import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { createCurrentGameStore } from '../src/lib/drizzle/current-game';
import { createPlayrateStore } from '../src/lib/drizzle/playrates';
import { createUserLayoutStore } from '../src/lib/drizzle/user-layout';
import { createTrackingStore } from '../src/lib/drizzle/tracking';
import { createBootcamperStore } from '../src/lib/drizzle/bootcamper';
import { applyMigrations } from './apply-migrations';

test('applies the Drizzle migrations and exercises stores in an isolated PostgreSQL schema', async () => {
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
    await applyMigrations(testPool, schema);
    // Prisma's existing tables do not have these database-side defaults.
    await testPool.query(`
      ALTER TABLE user_layouts ALTER COLUMN id DROP DEFAULT, ALTER COLUMN updated_at DROP DEFAULT;
      ALTER TABLE champion_playrates ALTER COLUMN id DROP DEFAULT, ALTER COLUMN updated_at DROP DEFAULT;
      ALTER TABLE twitch_streams ALTER COLUMN id DROP DEFAULT;
    `);
    await testPool.query(`
      INSERT INTO users (id, email, username)
      VALUES ('user-a', 'a@example.test', 'Alpha'),
             ('user-b', 'b@example.test', 'Bravo')
    `);
    await assert.rejects(
      testPool.query("INSERT INTO users (email, username) VALUES ('c@example.test', 'alpha')"),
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
      INSERT INTO bootcampers (id, start_date, planned_end_date)
      VALUES ('canonical', '2026-01-01', '2026-02-01'), ('other', '2026-01-01', NULL);
      INSERT INTO riot_accounts (id, bootcamper_id, puuid, summoner_name, region, is_primary)
      VALUES ('main', 'canonical', 'puuid-1', 'Player', 'kr', true),
             ('smurf', 'canonical', 'puuid-2', 'Smurf', 'euw1', false),
             ('other-main', 'other', 'puuid-3', 'Other', 'kr', true)
    `);
    await testPool.query(`
      INSERT INTO games (id, riot_game_id, bootcamper_id, account_id, started_at, status, match_data)
      VALUES ('old', 'riot-old', 'canonical', 'main', '2026-01-01', 'live', '{"game": "old"}'),
             ('active', 'riot-active', 'canonical', 'main', '2026-01-02', 'in_progress', '{"game": "active"}'),
             ('finished', 'riot-finished', 'canonical', 'main', '2026-01-03', 'completed', '{"game": "finished"}')
    `);
    const currentGames = createCurrentGameStore(drizzle(testPool));
    assert.equal(await currentGames.findActiveGame({}), null);
    assert.equal(await currentGames.findActiveGame({ accountId: 'smurf' }), null);
    assert.equal(await currentGames.findActiveGame({ bootcamperId: 'other' }), null);
    assert.deepEqual(await currentGames.findActiveGame({ bootcamperId: 'canonical' }), {
      matchData: { game: 'active' }, puuid: 'puuid-1', summonerName: 'Player',
    });
    assert.deepEqual((await currentGames.findActiveGame({ puuid: 'puuid-1' }))?.matchData, { game: 'active' });

    const tracking = createTrackingStore(drizzle(testPool));
    await testPool.query("UPDATE bootcampers SET twitch_user_id = 'twitch-1', twitch_login = 'player', updated_at = '2020-01-01' WHERE id = 'canonical'");
    await testPool.query("UPDATE riot_accounts SET updated_at = '2020-01-01' WHERE id = 'main'");
    assert.equal((await tracking.findBootcamperByTwitchId('twitch-1'))?.id, 'canonical');
    assert.equal((await tracking.findBootcamperById('canonical'))?.twitchLogin, 'player');
    assert.equal(await tracking.findBootcamperByTwitchId('missing'), null);
    await tracking.updatePlayerName('main', 'Renamed', 'Renamed#KR1');
    const renamed = await testPool.query("SELECT summoner_name, riot_id, updated_at FROM riot_accounts WHERE id = 'main'");
    assert.equal(renamed.rows[0].summoner_name, 'Renamed');
    assert.equal(renamed.rows[0].riot_id, 'Renamed#KR1');
    assert.ok(renamed.rows[0].updated_at > new Date('2020-01-01'));
    assert.equal((await tracking.findPlayersWithPuuid()).length, 3);
    await assert.rejects(tracking.updatePlayerName('missing', 'Nobody', 'Nobody#KR1'));
    await assert.rejects(tracking.updateStreamOnline('missing', 'twitch-1', 'https://www.twitch.tv/player', new Date()));

    await tracking.createStream('canonical', 'twitch-1', 'https://www.twitch.tv/player', new Date('2026-01-01'));
    await tracking.createStream('other', 'twitch-2', 'https://www.twitch.tv/other', new Date('2026-01-01'));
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
      { bootcamper_id: 'other', live: true },
    ]);

    const players = createBootcamperStore(drizzle(testPool));
    assert.equal(await players.find('missing'), null);
    assert.equal(await players.findWithHistory('missing'), null);
    await testPool.query(`
      INSERT INTO games (id, riot_game_id, bootcamper_id, account_id, started_at, status)
      SELECT 'extra-' || n, 'riot-extra-' || n, 'canonical', 'main',
             timestamp '2026-02-01' + n * interval '1 day', 'completed'
      FROM generate_series(1, 12) n
    `);
    const history = await players.findWithHistory('canonical');
    assert.ok(history);
    assert.equal(history.games.length, 10);
    assert.equal(history.games[0].id, 'extra-12');
    assert.equal(history.games[9].id, 'extra-3');
    assert.equal(history.twitchStreams.length, 1);
    assert.deepEqual(history.accounts.map((account) => account.id), ['main', 'smurf']);

    const extra = { puuid: 'puuid-4', region: 'na1', summonerName: 'Third' };
    const added = await players.addAccount('canonical', extra);
    assert.equal(added?.isPrimary, false);
    assert.equal(await players.addAccount('canonical', extra), null);
    assert.equal((await players.updateAccount('canonical', 'smurf', { account: extra })).error, 'duplicate');
    assert.equal((await players.updateAccount('other', 'smurf', { makePrimary: true })).error, 'not_found');
    await players.updateAccount('canonical', 'smurf', { makePrimary: true });
    const primaries = () => testPool!.query(
      "SELECT id FROM riot_accounts WHERE bootcamper_id = 'canonical' AND is_primary",
    );
    assert.deepEqual((await primaries()).rows, [{ id: 'smurf' }]);
    // Pointing an account at a different Riot account drops its ranks and keeps it primary
    await testPool.query("UPDATE riot_accounts SET current_solo_tier = 'GOLD' WHERE id = 'smurf'");
    const replaced = await players.updateAccount('canonical', 'smurf', {
      account: { puuid: 'puuid-5', region: 'euw1', summonerName: 'New' },
    });
    assert.equal(replaced.account?.currentSoloTier, null);
    assert.equal(replaced.account?.isPrimary, true);
    assert.equal(await players.deleteAccount('canonical', replaced.account!.id), 'deleted');
    assert.deepEqual((await primaries()).rows, [{ id: 'main' }]);
    assert.equal(await players.deleteAccount('other', 'other-main'), 'last_account');
    assert.equal(await players.deleteAccount('other', 'main'), 'not_found');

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
    assert.deepEqual((await testPool.query('SELECT id FROM riot_accounts')).rows, [{ id: 'other-main' }]);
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
