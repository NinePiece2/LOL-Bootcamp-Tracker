import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { createRankStore } from '../src/lib/drizzle/ranks';
import { createBootcamperStore, serializeBootcamperImage } from '../src/lib/drizzle/bootcamper';
import { createRosterStore } from '../src/lib/drizzle/roster';
import { createAdminStore } from '../src/lib/drizzle/admin';
import { applyMigrations } from './apply-migrations';

test('roster queries omit profile images', async () => {
  const pool = new Pool();
  const queries: string[] = [];
  Object.defineProperty(pool, 'query', {
    value: async (config: { text: string }) => {
      queries.push(config.text);
      return { rows: [] };
    },
  });
  try {
    const roster = createRosterStore(drizzle(pool));
    await roster.findDefaults({ status: null, role: null, region: null });
    await roster.findForUser('user');
    assert.equal(queries.length, 2);
    for (const query of queries) {
      assert.doesNotMatch(query, /"twitch_profile_image"/);
    }
  } finally {
    await pool.end();
  }
});

test('rank queries isolate user lists and count completed games', async () => {
  const connectionString = process.env.DATABASE_URL;
  assert.ok(connectionString, 'DATABASE_URL is required for the integration test');
  const schema = `rank_test_${randomBytes(8).toString('hex')}`;
  const admin = new Pool({ connectionString });
  let created = false;
  let pool: Pool | undefined;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    pool = new Pool({ connectionString, options: `-c search_path=${schema}` });
    await applyMigrations(pool, schema);
    await pool.query(`
      INSERT INTO users (id, email, username)
      VALUES ('user-a', 'a@example.test', 'a'), ('user-b', 'b@example.test', 'b');
      INSERT INTO bootcampers (id, start_date, planned_end_date, actual_end_date, is_default, user_id)
      VALUES ('active', '2026-03-01', '2026-03-31', NULL, true, NULL),
             ('extended', '2026-03-01', '2026-03-05', '2026-03-20', true, NULL),
             ('open', '2026-03-01', NULL, NULL, true, NULL),
             ('left', '2026-03-01', NULL, '2026-03-10', true, NULL),
             ('expired', '2026-01-01', '2026-02-01', NULL, true, NULL),
             ('future', '2026-04-01', '2026-05-01', NULL, true, NULL),
             ('private', '2026-03-01', '2026-03-31', NULL, false, 'user-b');
      INSERT INTO riot_accounts (id, bootcamper_id, puuid, summoner_name, region, is_primary)
      SELECT id, id, CASE id WHEN 'active' THEN 'a' WHEN 'private' THEN 'e' ELSE id END, id, 'kr', true
      FROM bootcampers;
      INSERT INTO riot_accounts (id, bootcamper_id, puuid, summoner_name, region)
      VALUES ('active-euw', 'active', 'a2', 'Euw', 'euw1');
      INSERT INTO user_bootcampers (id, user_id, bootcamper_id, name_override, start_date)
      VALUES ('assoc-a', 'user-a', 'active', 'Alias', '2026-03-01'),
             ('assoc-b', 'user-b', 'private', NULL, '2026-03-01');
      INSERT INTO games (id, riot_game_id, bootcamper_id, account_id, status, started_at)
      VALUES ('g1', 'r1', 'active', 'active', 'completed', '2026-03-01'),
             ('g2', 'r2', 'active', 'active', 'completed', '2026-03-02'),
             ('g3', 'r3', 'active', 'active', 'in_progress', '2026-03-03'),
             ('g4', 'r4', 'private', 'private', 'completed', '2026-03-04'),
             ('g5', 'r5', 'active', 'active', 'live', '2026-03-05');
      INSERT INTO twitch_streams (id, bootcamper_id, twitch_user_id, stream_url, live, started_at)
      VALUES ('t1', 'active', 'twitch-a', 'url', true, '2026-03-01'),
             ('t2', 'private', 'twitch-b', 'url', false, '2026-03-02'),
             ('t3', 'active', 'twitch-a', 'url', true, '2026-03-03')
    `);
    const store = createRankStore(drizzle(pool));
    const defaults = await store.findDefaults(new Date('2026-03-15T12:00:00Z'));
    assert.deepEqual(defaults.map((row) => row.id).sort(), ['active', 'active-euw', 'extended', 'open']);
    assert.equal(defaults.find((row) => row.id === 'active')?.gamesPlayed, 2);
    assert.equal(defaults.find((row) => row.id === 'active-euw')?.gamesPlayed, 0);
    const personal = await store.findForUser('user-a');
    assert.deepEqual(personal.map((row) => [row.id, row.bootcamperId, row.name, row.gamesPlayed]).sort(), [
      ['active', 'active', 'Alias', 2], ['active-euw', 'active', 'Alias', 0],
    ]);
    assert.equal((await store.findForUser('user-b'))[0].id, 'private');
    assert.equal((await store.findForUser('nobody')).length, 0);
    assert.deepEqual(await store.findLiveStreamerIds(), new Set(['active']));

    const players = createBootcamperStore(drizzle(pool));
    assert.equal((await players.findDefaultByPuuids(['a2']))?.id, 'active');
    assert.equal(await players.findDefaultByPuuids(['a'], 'active'), null);
    assert.equal(await players.findDefaultByPuuids(['e']), null);
    assert.equal((await players.findAssociationByUserAndPlayer('user-a', 'active'))?.id, 'assoc-a');
    assert.equal(await players.findAssociationByUserAndPlayer('user-b', 'active'), null);
    const createdPlayer = await players.create({
      startDate: new Date('2026-03-01'), userId: 'user-a', twitchProfileImage: Buffer.from([1, 2]),
    }, [
      { summonerName: 'New', puuid: 'new', region: 'kr' },
      { summonerName: 'New NA', puuid: 'new-na', region: 'na1' },
    ]);
    assert.ok(createdPlayer.id);
    assert.equal(createdPlayer.plannedEndDate, null);
    assert.equal(JSON.stringify(serializeBootcamperImage(createdPlayer).twitchProfileImage), '{"0":1,"1":2}');
    const association = await players.createAssociation({
      userId: 'user-a', bootcamperId: createdPlayer.id, startDate: new Date('2026-03-01'),
    });
    assert.equal((await players.findAssociationByUserAndPlayer('user-a', createdPlayer.id))?.id, association.id);
    await assert.rejects(
      players.createAssociation({
        userId: 'user-a', bootcamperId: createdPlayer.id, startDate: new Date('2026-03-01'),
      }),
      (error: unknown) => error instanceof Error && error.cause instanceof Error
        && 'code' in error.cause && error.cause.code === '23505'
        && 'constraint' in error.cause
        && error.cause.constraint === 'user_bootcampers_user_id_bootcamper_id_key',
    );

    const roster = createRosterStore(drizzle(pool));
    const rosterDefaults = await roster.findDefaults({ status: 'idle', role: null, region: 'euw1' });
    assert.deepEqual(rosterDefaults.map((player) => player.id), ['active']);
    const [active] = rosterDefaults;
    assert.deepEqual(active.accounts.map((account) => account.id), ['active', 'active-euw']);
    assert.deepEqual(active.games.map((game) => game.id), ['g5']);
    assert.deepEqual(active.twitchStreams.map((stream) => stream.id), ['t3']);
    assert.equal('twitchProfileImage' in active, false);
    assert.deepEqual(await roster.findDefaults({ status: null, role: null, region: 'na1' }), []);
    const associated = (await roster.findForUser('user-a')).find((player) => player.id === 'active');
    assert.equal(associated?.name, 'Alias');
    assert.equal(associated?.userAssociationId, 'assoc-a');
    assert.equal(associated?.linkedToDefaultId, 'active');
    assert.deepEqual(await roster.findForUser('nobody'), []);

    // A second account in game takes over as the featured account
    await pool.query("UPDATE riot_accounts SET status = 'in_game' WHERE id = 'active-euw'");
    const [inGame] = await roster.findDefaults({ status: 'in_game', role: null, region: null });
    assert.deepEqual([inGame.accountId, inGame.region, inGame.status], ['active-euw', 'euw1', 'in_game']);
    assert.deepEqual(inGame.games, []);

    // Removing a personal bootcamper from the only list deletes it; default ones stay
    await players.deleteAssociation(association.id);
    assert.equal(await players.find(createdPlayer.id), null);
    await players.deleteAssociation('assoc-a');
    assert.ok(await players.find('active'));

    const adminStore = createAdminStore(drizzle(pool));
    await pool.query(`
      UPDATE riot_accounts SET peak_solo_tier = 'GOLD', peak_solo_lp = 10, peak_solo_ladder_position = 5,
        current_solo_tier = 'SILVER', peak_updated_at = now() WHERE id = 'active';
      UPDATE riot_accounts SET peak_flex_tier = 'IRON' WHERE id = 'private'
    `);
    assert.equal(await adminStore.wipePeakRanks(), 2);
    const wiped = await pool.query(`
      SELECT current_solo_tier, num_nonnulls(peak_solo_tier, peak_solo_lp, peak_solo_ladder_position,
        peak_flex_tier, peak_updated_at) AS peaks
      FROM riot_accounts WHERE id IN ('active', 'private') ORDER BY id
    `);
    assert.deepEqual(wiped.rows, [
      { current_solo_tier: 'SILVER', peaks: 0 }, { current_solo_tier: null, peaks: 0 },
    ]);
    assert.deepEqual((await adminStore.listUsers()).map((user) => user.username), ['a', 'b']);
  } finally {
    if (pool) await pool.end();
    if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  }
});
