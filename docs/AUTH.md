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

That script is only needed for the first administrator. Administrators can open
**Admin** from the user menu (`/admin`) to list users and make others
administrators.

The same page has **Wipe all peak ranks** for a new season. It permanently
clears the peak rank of every tracked account and keeps current ranks and match
history. Run it after the new season has started: the worker records a new peak
from whatever rank Riot reports on its next refresh.

Existing NextAuth sessions and password hashes are not migrated; users must
register again after the reset. Do not apply the Drizzle baseline to an
existing database. See [Database migration](./MIGRATION.md) for a fresh database.

Run `npm run test:auth` with `DATABASE_URL` set to a development database.
The test creates and removes its own isolated schema and does not apply the
Drizzle baseline.
