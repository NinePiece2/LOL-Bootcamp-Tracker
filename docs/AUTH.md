# Authentication

The application uses Better Auth with email/password and case-insensitive
username sign-in. Usernames are 3–20 letters, digits, or underscores. Passwords
must have at least six characters. Password changes revoke other sessions.
Administrator status is server-owned and cannot be set by registration or
profile updates.

Set `BETTER_AUTH_URL` to the public application origin and
`BETTER_AUTH_SECRET` to a unique, securely generated secret. In Kubernetes,
set `credentials.betterAuthSecret` in a private Helm values file; the chart
creates the `lol-bootcamp-auth` Secret.

After registering, promote an account by username from an environment with
access to the application database:

```bash
ADMIN_USERNAME=your-username npx tsx scripts/create-default-admin.ts
```

Existing NextAuth sessions and password hashes are not migrated; users must
register again after the reset. Do not apply the Drizzle baseline to an
existing database. See [Database migration](./MIGRATION.md) for a fresh database.

Run `npm run test:auth` with `DATABASE_URL` set to a development database.
The test creates and removes its own isolated schema and does not apply the
Drizzle baseline.
