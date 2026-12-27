# Setup guide

Install Node.js 24, Go 1.26 or newer, and PostgreSQL 13 or newer. Obtain a
Riot API key and a Twitch developer application. Create `.env` in the
repository root using the variables in the [README](../README.md#2-configure-environment-variables).
Use a unique Better Auth secret and an HTTPS Twitch callback URL in production.

Install the JavaScript dependencies:

```bash
npm install
```

Do not migrate an existing database. When ready, create a new empty database
and follow the explicit application and queue migration steps in
[Database migration](./MIGRATION.md).

Run the app and worker in separate terminals:

```bash
npm run dev
npm run workers
```

Register an account, then use `npx tsx scripts/make-admin.ts <username-or-email>`
to promote it if needed. The dashboard is at `http://localhost:3000`, with the
roster at `/roster`.

If the worker cannot start, verify `DATABASE_URL`, the queue migration,
`RIOT_API_KEY`, and Twitch credentials. Riot development keys expire daily.
For EventSub setup see [Twitch EventSub](./TWITCH-EVENTSUB-SETUP.md).
For deployment see [README](../README.md#deployment).
