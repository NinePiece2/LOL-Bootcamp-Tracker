import { headers } from 'next/headers';
import { drizzleDb } from './db';
import { createAuth } from './auth-config';

export const authServer = createAuth(drizzleDb);

export async function auth() {
  return authServer.api.getSession({ headers: await headers() });
}
