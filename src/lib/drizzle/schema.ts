import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import {
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

const id = () => text('id').primaryKey().default(sql`gen_random_uuid()::text`).$defaultFn(randomUUID);
const createdAt = () => timestamp('created_at', { precision: 3 }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { precision: 3 }).notNull().defaultNow().$onUpdate(() => new Date());
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

export const bootcamperRole = pgEnum('BootcamperRole', ['pro', 'streamer', 'rookie']);
export const bootcamperStatus = pgEnum('BootcamperStatus', ['idle', 'in_game']);
export const gameStatus = pgEnum('GameStatus', ['live', 'in_progress', 'completed']);

export const users = pgTable('users', {
  id: id(),
  email: text('email').notNull().unique(),
  name: text('name'),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  isAdmin: boolean('is_admin').notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  username: text('username').notNull().unique(),
  displayUsername: text('display_username'),
}, (table) => [
  uniqueIndex('users_username_ci_key').on(sql`lower(${table.username})`),
]);

export const authAccounts = pgTable('auth_accounts', {
  id: id(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { precision: 3 }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { precision: 3 }),
  scope: text('scope'),
  password: text('password'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex('auth_accounts_provider_account_key').on(table.providerId, table.accountId),
  index('auth_accounts_user_id_idx').on(table.userId),
]);

export const authSessions = pgTable('auth_sessions', {
  id: id(),
  expiresAt: timestamp('expires_at', { precision: 3 }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
}, (table) => [
  index('auth_sessions_user_id_idx').on(table.userId),
]);

export const authVerifications = pgTable('auth_verifications', {
  id: id(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { precision: 3 }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  index('auth_verifications_identifier_idx').on(table.identifier),
]);

export const bootcampers = pgTable('bootcampers', {
  id: id(),
  twitchLogin: text('twitch_login'),
  twitchUserId: text('twitch_user_id'),
  twitchProfileImage: bytea('twitch_profile_image'),
  role: bootcamperRole('role'),
  startDate: date('start_date', { mode: 'date' }).notNull(),
  plannedEndDate: date('planned_end_date', { mode: 'date' }),
  actualEndDate: date('actual_end_date', { mode: 'date' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  name: text('name'),
  isDefault: boolean('is_default').notNull().default(false),
  userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
});

// A bootcamper can play on several Riot accounts, potentially on different servers.
export const riotAccounts = pgTable('riot_accounts', {
  id: id(),
  bootcamperId: text('bootcamper_id').notNull().references(() => bootcampers.id, { onDelete: 'cascade' }),
  puuid: text('puuid').notNull(),
  region: text('region').notNull(),
  riotId: text('riot_id'),
  summonerName: text('summoner_name').notNull(),
  summonerId: text('summoner_id'),
  isPrimary: boolean('is_primary').notNull().default(false),
  status: bootcamperStatus('status').notNull().default('idle'),
  lastGameId: text('last_game_id'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  peakSoloTier: text('peak_solo_tier'),
  peakSoloRank: text('peak_solo_rank'),
  peakSoloLP: integer('peak_solo_lp'),
  peakFlexTier: text('peak_flex_tier'),
  peakFlexRank: text('peak_flex_rank'),
  peakFlexLP: integer('peak_flex_lp'),
  peakUpdatedAt: timestamp('peak_updated_at', { precision: 3 }),
  currentSoloTier: text('current_solo_tier'),
  currentSoloRank: text('current_solo_rank'),
  currentSoloLP: integer('current_solo_lp'),
  currentSoloWins: integer('current_solo_wins'),
  currentSoloLosses: integer('current_solo_losses'),
  currentFlexTier: text('current_flex_tier'),
  currentFlexRank: text('current_flex_rank'),
  currentFlexLP: integer('current_flex_lp'),
  currentFlexWins: integer('current_flex_wins'),
  currentFlexLosses: integer('current_flex_losses'),
  rankUpdatedAt: timestamp('rank_updated_at', { precision: 3 }),
  // Position on the server's Challenger ladder; null outside Challenger. Peak is the best seen.
  currentSoloLadderPosition: integer('current_solo_ladder_position'),
  currentFlexLadderPosition: integer('current_flex_ladder_position'),
  peakSoloLadderPosition: integer('peak_solo_ladder_position'),
  peakFlexLadderPosition: integer('peak_flex_ladder_position'),
}, (table) => [
  uniqueIndex('riot_accounts_bootcamper_id_puuid_key').on(table.bootcamperId, table.puuid),
  index('riot_accounts_puuid_idx').on(table.puuid),
]);

export const games = pgTable('games', {
  id: id(),
  riotGameId: text('riot_game_id').notNull(),
  bootcamperId: text('bootcamper_id').notNull().references(() => bootcampers.id, { onDelete: 'cascade' }),
  accountId: text('account_id').notNull().references(() => riotAccounts.id, { onDelete: 'cascade' }),
  startedAt: timestamp('started_at', { precision: 3 }).notNull(),
  endedAt: timestamp('ended_at', { precision: 3 }),
  status: gameStatus('status').notNull(),
  matchData: jsonb('match_data'),
}, (table) => [
  // Game IDs are only unique per server, so scope them to the account.
  uniqueIndex('games_riot_game_id_account_id_key').on(table.riotGameId, table.accountId),
  index('games_bootcamper_id_idx').on(table.bootcamperId),
]);

export const twitchStreams = pgTable('twitch_streams', {
  id: id(),
  bootcamperId: text('bootcamper_id').notNull().references(() => bootcampers.id, { onDelete: 'cascade' }),
  twitchUserId: text('twitch_user_id').notNull(),
  streamUrl: text('stream_url').notNull(),
  live: boolean('live').notNull().default(false),
  title: text('title'),
  startedAt: timestamp('started_at', { precision: 3 }),
  endedAt: timestamp('ended_at', { precision: 3 }),
  lastChecked: timestamp('last_checked', { precision: 3 }).notNull().defaultNow(),
});

export const teams = pgTable('teams', {
  id: id(),
  name: text('name').notNull(),
  createdAt: createdAt(),
});

export const teamMembers = pgTable('team_members', {
  teamId: text('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  bootcamperId: text('bootcamper_id').notNull().references(() => bootcampers.id, { onDelete: 'cascade' }),
}, (table) => [
  primaryKey({ columns: [table.teamId, table.bootcamperId] }),
]);

export const userLayouts = pgTable('user_layouts', {
  id: id(),
  userId: text('user_id').notNull().unique().references(() => users.id, { onDelete: 'cascade' }),
  layout: jsonb('layout').notNull(),
  updatedAt: updatedAt(),
});

export const championPlayrates = pgTable('champion_playrates', {
  id: id(),
  championId: integer('champion_id').notNull().unique(),
  championName: text('champion_name'),
  topRate: doublePrecision('top_rate').notNull().default(0),
  jungleRate: doublePrecision('jungle_rate').notNull().default(0),
  midRate: doublePrecision('mid_rate').notNull().default(0),
  adcRate: doublePrecision('adc_rate').notNull().default(0),
  supportRate: doublePrecision('support_rate').notNull().default(0),
  patch: text('patch').notNull(),
  updatedAt: updatedAt(),
  createdAt: createdAt(),
}, (table) => [
  index('champion_playrates_champion_id_idx').on(table.championId),
]);

export const userBootcampers = pgTable('user_bootcampers', {
  id: id(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  bootcamperId: text('bootcamper_id').notNull().references(() => bootcampers.id, { onDelete: 'cascade' }),
  nameOverride: text('name_override'),
  startDate: timestamp('start_date', { precision: 3 }).notNull(),
  plannedEndDate: timestamp('planned_end_date', { precision: 3 }),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('user_bootcampers_user_id_bootcamper_id_key').on(table.userId, table.bootcamperId),
]);

export const workerOutbox = pgTable('worker_outbox', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  data: jsonb('data').notNull(),
  runAfter: timestamp('run_after', { precision: 3, withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { precision: 3, withTimezone: true }).notNull().defaultNow(),
});
