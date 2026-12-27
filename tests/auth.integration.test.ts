import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { createAuth } from '../src/lib/auth-config';
import { createAdminStore } from '../src/lib/drizzle/admin';

test('Better Auth handles credentials, administrator privileges and session revocation', async () => {
  const connectionString = process.env.DATABASE_URL;
  assert.ok(connectionString, 'DATABASE_URL is required for the integration test');
  const schema = `auth_test_${randomBytes(8).toString('hex')}`;
  const admin = new Pool({ connectionString });
  let created = false;
  let pool: Pool | undefined;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    pool = new Pool({ connectionString, options: `-c search_path=${schema}` });
    await pool.query(`
      CREATE TABLE users (
        id text PRIMARY KEY, email text NOT NULL UNIQUE, password text, name text,
        email_verified boolean NOT NULL DEFAULT false, image text,
        is_admin boolean NOT NULL DEFAULT false, created_at timestamp(3) NOT NULL DEFAULT now(),
        updated_at timestamp(3) NOT NULL DEFAULT now(), username text NOT NULL UNIQUE,
        display_username text
      );
      CREATE UNIQUE INDEX users_username_ci_key ON users (lower(username));
      CREATE TABLE auth_accounts (
        id text PRIMARY KEY, account_id text NOT NULL, provider_id text NOT NULL,
        user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        access_token text, refresh_token text, id_token text,
        access_token_expires_at timestamp(3), refresh_token_expires_at timestamp(3),
        scope text, password text, created_at timestamp(3) NOT NULL DEFAULT now(),
        updated_at timestamp(3) NOT NULL DEFAULT now(), UNIQUE(provider_id, account_id)
      );
      CREATE TABLE auth_sessions (
        id text PRIMARY KEY, expires_at timestamp(3) NOT NULL, token text NOT NULL UNIQUE,
        created_at timestamp(3) NOT NULL DEFAULT now(), updated_at timestamp(3) NOT NULL DEFAULT now(),
        ip_address text, user_agent text, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE TABLE auth_verifications (
        id text PRIMARY KEY, identifier text NOT NULL, value text NOT NULL,
        expires_at timestamp(3) NOT NULL, created_at timestamp(3) NOT NULL DEFAULT now(),
        updated_at timestamp(3) NOT NULL DEFAULT now()
      )
    `);
    const baseURL = 'http://localhost:3000';
    const auth = createAuth(drizzle(pool), {
      baseURL,
      secret: 'test-only-secret-that-is-long-enough-for-better-auth',
    });
    const request = (path: string, body?: object, cookie?: string) => auth.handler(new Request(
      `${baseURL}/api/auth${path}`,
      {
        method: body ? 'POST' : 'GET',
        headers: {
          origin: baseURL,
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(cookie ? { cookie } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      },
    ));
    const cookieFrom = (response: Response) => {
      const cookie = response.headers.getSetCookie().find((value) => value.includes('session_token='));
      assert.ok(cookie, 'expected a session cookie');
      return cookie.split(';')[0];
    };

    const invalid = await request('/sign-up/email', {
      email: 'invalid@example.test', password: 'password123', name: 'Invalid',
    });
    assert.equal(invalid.status, 400);
    const invalidUsername = await request('/sign-up/email', {
      email: 'invalid@example.test', username: 'bad.name', password: 'password123', name: 'Invalid',
    });
    assert.equal(invalidUsername.status, 400);

    const signup = await request('/sign-up/email', {
      email: 'alpha@example.test', username: 'Alpha', password: 'password123',
      name: 'Alpha', isAdmin: true,
    });
    assert.equal(signup.status, 200, await signup.clone().text());
    const firstCookie = cookieFrom(signup);
    const stored = await pool.query("SELECT username, is_admin FROM users WHERE email = 'alpha@example.test'");
    assert.equal(stored.rows[0].username, 'alpha');
    assert.equal(stored.rows[0].is_admin, false);

    const duplicate = await request('/sign-up/email', {
      email: 'another@example.test', username: 'ALPHA', password: 'password123', name: 'Another',
    });
    assert.equal(duplicate.ok, false);
    const wrongPassword = await request('/sign-in/username', { username: 'ALPHA', password: 'wrong-password' });
    assert.equal(wrongPassword.ok, false);
    const usernameLogin = await request('/sign-in/username', { username: 'ALPHA', password: 'password123' });
    assert.equal(usernameLogin.status, 200);
    const secondCookie = cookieFrom(usernameLogin);
    const emailLogin = await request('/sign-in/email', { email: 'alpha@example.test', password: 'password123' });
    assert.equal(emailLogin.status, 200);
    const thirdCookie = cookieFrom(emailLogin);

    const updateUser = await request('/update-user', { isAdmin: true }, secondCookie);
    assert.ok(updateUser.status < 500);
    const currentUser = await request('/get-session', undefined, secondCookie);
    assert.equal((await currentUser.json()).user.isAdmin, false);
    const adminStore = createAdminStore(drizzle(pool));
    const account = await adminStore.findByIdentifier('ALPHA');
    assert.ok(account);
    assert.equal((await adminStore.findByUsername('AlPhA'))?.id, account.id);
    assert.equal((await adminStore.findByIdentifier('alpha@example.test'))?.id, account.id);
    await adminStore.grantAdmin(account.id);
    const promoted = await request('/get-session', undefined, secondCookie);
    assert.equal((await promoted.json()).user.isAdmin, true);

    const wrongCurrentPassword = await request('/change-password', {
      currentPassword: 'wrong-password', newPassword: 'replacement123', revokeOtherSessions: true,
    }, secondCookie);
    assert.equal(wrongCurrentPassword.ok, false);
    const changed = await request('/change-password', {
      currentPassword: 'password123', newPassword: 'replacement123', revokeOtherSessions: true,
    }, secondCookie);
    assert.equal(changed.status, 200, await changed.clone().text());
    const firstSession = await request('/get-session', undefined, firstCookie);
    const thirdSession = await request('/get-session', undefined, thirdCookie);
    assert.equal(await firstSession.json(), null);
    assert.equal(await thirdSession.json(), null);
    const oldPassword = await request('/sign-in/email', { email: 'alpha@example.test', password: 'password123' });
    assert.equal(oldPassword.ok, false);
    const newPassword = await request('/sign-in/email', { email: 'alpha@example.test', password: 'replacement123' });
    assert.equal(newPassword.status, 200);
  } finally {
    if (pool) await pool.end();
    if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  }
});
