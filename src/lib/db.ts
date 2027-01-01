import { Pool } from 'pg';
import { config } from 'dotenv';
import { drizzle } from 'drizzle-orm/node-postgres';
import { createUserLayoutStore } from './drizzle/user-layout';
import { createPlayrateStore } from './drizzle/playrates';
import { createCurrentGameStore } from './drizzle/current-game';
import { createTrackingStore } from './drizzle/tracking';
import { createBootcamperStore } from './drizzle/bootcamper';
import { createRankStore } from './drizzle/ranks';
import { createRosterStore } from './drizzle/roster';
import { createAdminStore } from './drizzle/admin';

// Load environment variables if not already loaded
if (!process.env.DATABASE_URL) {
  config();
}

const globalForDb = globalThis as typeof globalThis & { pool?: Pool };

let connectionString = process.env.DATABASE_URL;
if (connectionString) {
  const url = new URL(connectionString);
  const schema = url.searchParams.get('schema');
  if (schema && schema !== 'public') throw new Error('DATABASE_URL must use the public application schema');
  url.searchParams.delete('schema');
  connectionString = url.toString();
}
const pool = globalForDb.pool ?? new Pool({ connectionString, options: '-c search_path=public' });
export const drizzleDb = drizzle(pool);
export const userLayoutStore = createUserLayoutStore(drizzleDb);
export const playrateStore = createPlayrateStore(drizzleDb);
export const currentGameStore = createCurrentGameStore(drizzleDb);
export const trackingStore = createTrackingStore(drizzleDb);
export const bootcamperStore = createBootcamperStore(drizzleDb);
export const rankStore = createRankStore(drizzleDb);
export const rosterStore = createRosterStore(drizzleDb);
export const adminStore = createAdminStore(drizzleDb);

if (process.env.NODE_ENV !== 'production') {
  globalForDb.pool = pool;
}
