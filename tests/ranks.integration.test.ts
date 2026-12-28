import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { createRankStore } from '../src/lib/drizzle/ranks';
import { createBootcamperStore, isMissingAssociationTable, serializeBootcamperImage } from '../src/lib/drizzle/bootcamper';
import { createRosterStore } from '../src/lib/drizzle/roster';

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
    await roster.findLegacyForUser('user');
    assert.equal(queries.length, 3);
    for (const query of queries) {
      assert.match(query, /"summoner_name"/);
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
    await pool.query(`
      CREATE TABLE bootcampers (
        id text PRIMARY KEY, riot_id text, summoner_name text NOT NULL, name text,
        summoner_id text, puuid text NOT NULL, region text NOT NULL, twitch_login text,
        twitch_user_id text, twitch_profile_image bytea, role text,
        start_date date NOT NULL, planned_end_date date NOT NULL, actual_end_date date,
        status text NOT NULL DEFAULT 'idle', is_default boolean NOT NULL DEFAULT false,
        last_game_id text, linked_to_default_id text, user_id text,
        created_at timestamp(3) NOT NULL DEFAULT now(), updated_at timestamp(3) NOT NULL,
        peak_solo_tier text, peak_solo_rank text, peak_solo_lp integer,
        peak_flex_tier text, peak_flex_rank text, peak_flex_lp integer,
        peak_updated_at timestamp(3), current_solo_tier text, current_solo_rank text,
        current_solo_lp integer, current_solo_wins integer, current_solo_losses integer,
        current_flex_tier text, current_flex_rank text, current_flex_lp integer,
        current_flex_wins integer, current_flex_losses integer, rank_updated_at timestamp(3)
      );
      CREATE TABLE user_bootcampers (
        id text PRIMARY KEY, user_id text NOT NULL, bootcamper_id text NOT NULL,
        name_override text, start_date timestamp(3) NOT NULL,
        planned_end_date timestamp(3), created_at timestamp(3) NOT NULL DEFAULT now(),
        UNIQUE (user_id, bootcamper_id)
      );
      CREATE TABLE games (
        id text PRIMARY KEY, riot_game_id text NOT NULL, bootcamper_id text NOT NULL,
        status text NOT NULL, started_at timestamp(3) NOT NULL, ended_at timestamp(3), match_data jsonb
      );
      CREATE TABLE twitch_streams (
        id text PRIMARY KEY, bootcamper_id text NOT NULL, twitch_user_id text NOT NULL,
        stream_url text NOT NULL, live boolean NOT NULL, title text, started_at timestamp(3),
        ended_at timestamp(3), last_checked timestamp(3) NOT NULL DEFAULT now()
      );
      INSERT INTO bootcampers (id, summoner_name, puuid, region, start_date, planned_end_date, actual_end_date, status, is_default, updated_at)
      VALUES ('active', 'Active', 'a', 'kr', '2026-03-01', '2026-03-31', NULL, 'idle', true, now()),
             ('extended', 'Extended', 'b', 'kr', '2026-03-01', '2026-03-05', '2026-03-20', 'idle', true, now()),
             ('expired', 'Expired', 'c', 'kr', '2026-01-01', '2026-02-01', NULL, 'idle', true, now()),
             ('future', 'Future', 'd', 'kr', '2026-04-01', '2026-05-01', NULL, 'idle', true, now()),
             ('private', 'Private', 'e', 'kr', '2026-03-01', '2026-03-31', NULL, 'idle', false, now());
      INSERT INTO user_bootcampers (id, user_id, bootcamper_id, name_override, start_date)
      VALUES ('assoc-a', 'user-a', 'active', 'Alias', '2026-03-01'),
             ('assoc-b', 'user-b', 'private', NULL, '2026-03-01');
      INSERT INTO games (id, riot_game_id, bootcamper_id, status, started_at)
      VALUES ('g1', 'r1', 'active', 'completed', '2026-03-01'),
             ('g2', 'r2', 'active', 'completed', '2026-03-02'),
             ('g3', 'r3', 'active', 'in_progress', '2026-03-03'),
             ('g4', 'r4', 'private', 'completed', '2026-03-04'),
             ('g5', 'r5', 'active', 'live', '2026-03-05');
      INSERT INTO twitch_streams (id, bootcamper_id, twitch_user_id, stream_url, live, started_at)
      VALUES ('t1', 'active', 'twitch-a', 'url', true, '2026-03-01'),
             ('t2', 'private', 'twitch-b', 'url', false, '2026-03-02'),
             ('t3', 'active', 'twitch-a', 'url', true, '2026-03-03')
    `);
    const store = createRankStore(drizzle(pool));
    const defaults = await store.findDefaults(new Date('2026-03-15T12:00:00Z'));
    assert.deepEqual(defaults.map((player) => player.id).sort(), ['active', 'extended']);
    assert.equal(defaults.find((player) => player.id === 'active')?._count.games, 2);
    const personal = await store.findForUser('user-a');
    assert.equal(personal.length, 1);
    assert.equal(personal[0].nameOverride, 'Alias');
    assert.equal(personal[0].bootcamper.id, 'active');
    assert.equal(personal[0].bootcamper._count.games, 2);
    assert.equal((await store.findForUser('user-b'))[0].bootcamper.id, 'private');
    assert.equal((await store.findForUser('nobody')).length, 0);
    assert.deepEqual(await store.findCompletedCount('private'), { _count: { games: 1 } });
    assert.equal(await store.findCompletedCount('missing'), null);
    assert.equal(await store.isLive('active'), true);
    assert.equal(await store.isLive('private'), false);

    const players = createBootcamperStore(drizzle(pool));
    assert.equal((await players.findDefaultByPuuid('a'))?.id, 'active');
    assert.equal(await players.findDefaultByPuuid('e'), null);
    assert.equal((await players.findAssociationByUserAndPlayer('user-a', 'active'))?.id, 'assoc-a');
    assert.equal(await players.findAssociationByUserAndPlayer('user-b', 'active'), null);
    const createdPlayer = await players.create({
      summonerName: 'New', puuid: 'new', region: 'kr',
      startDate: new Date('2026-03-01'), plannedEndDate: new Date('2026-03-31'),
      userId: 'user-a', twitchProfileImage: Buffer.from([1, 2]),
    });
    assert.ok(createdPlayer.id);
    assert.ok(createdPlayer.updatedAt);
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
    const rosterDefaults = await roster.findDefaults({ status: 'idle', role: null, region: 'kr' });
    const active = rosterDefaults.find((player) => player.id === 'active');
    assert.ok(active);
    assert.deepEqual(active.games.map((game) => game.id), ['g5']);
    assert.deepEqual(active.twitchStreams.map((stream) => stream.id), ['t3']);
    assert.equal('twitchProfileImage' in active, false);
    assert.equal(rosterDefaults.some((player) => player.id === 'private'), false);
    assert.deepEqual(await roster.findDefaults({ status: null, role: null, region: 'na' }), []);
    const rosterPersonal = await roster.findForUser('user-a');
    const associated = rosterPersonal.find((player) => player.id === 'active');
    assert.equal(associated?.name, 'Alias');
    assert.equal(associated?.userAssociationId, 'assoc-a');
    assert.equal(associated?.linkedToDefaultId, 'active');
    assert.deepEqual(associated?.games.map((game) => game.id), ['g5']);
    assert.deepEqual(await roster.findForUser('nobody'), []);
    assert.deepEqual((await roster.findLegacyForUser('user-a')).map((player) => player.id), [createdPlayer.id]);

    await pool.query(`
      UPDATE bootcampers SET status = 'in_game', last_game_id = 'r5' WHERE id = 'active';
      INSERT INTO bootcampers (id, summoner_name, puuid, region, start_date, planned_end_date,
                               is_default, linked_to_default_id, updated_at)
      VALUES ('linked', 'Linked', 'linked', 'kr', '2026-03-01', '2026-03-31', true, 'active', now())
    `);
    const linked = (await roster.findDefaults({ status: null, role: null, region: null }))
      .find((player) => player.id === 'linked');
    assert.equal(linked?.status, 'in_game');
    assert.equal(linked?.lastGameId, 'r5');
    assert.deepEqual(linked?.games.map((game) => game.id), ['g5']);
    assert.deepEqual(linked?.twitchStreams.map((stream) => stream.id), ['t3']);

    await pool.query('DROP TABLE user_bootcampers');
    await assert.rejects(roster.findForUser('user-a'), isMissingAssociationTable);
    assert.equal(isMissingAssociationTable(new Error('user_bootcampers')), false);
  } finally {
    if (pool) await pool.end();
    if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  }
});
