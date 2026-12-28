# Setup guide

Install Node.js 24, Go 1.26 or newer, and PostgreSQL 13 or newer. Obtain a
Riot API key and a Twitch developer application. Create `.env` in the
repository root:

```env
DATABASE_URL="postgresql://username:password@localhost:5432/lol_bootcamp_tracker"
RIOT_API_KEY="your-riot-api-key"
TWITCH_CLIENT_ID="your-twitch-client-id"
TWITCH_CLIENT_SECRET="your-twitch-client-secret"
TWITCH_EVENTSUB_SECRET="your-random-eventsub-secret"
TWITCH_CALLBACK_URL="https://your-domain.com/api/webhooks/twitch"
NEXT_PUBLIC_APP_URL="http://localhost:3000"
BETTER_AUTH_URL="http://localhost:3000"
BETTER_AUTH_SECRET="your-unique-random-auth-secret"
```

Use unique, securely generated secrets and an HTTPS Twitch callback URL in
production. Do not commit credentials.

Install the JavaScript dependencies:

```bash
npm install
```

Do not migrate an existing database. Create a new empty database; the web app
and worker initialize their schemas on startup. See
[Database migration](./MIGRATION.md).

Run the app first, then the worker in a separate terminal:

```bash
npm run dev
npm run workers
```

The dashboard is at `http://localhost:3000`, with the roster at `/roster`.
Register an account and follow [Authentication](./AUTH.md) to grant administrator
access if needed.

If the worker cannot start, verify that the web app initialized the database,
and check `DATABASE_URL`, database privileges, `RIOT_API_KEY`, and Twitch
credentials. Riot development keys expire daily.
For EventSub setup see [Twitch EventSub](./TWITCH-EVENTSUB-SETUP.md).
For deployment see [Deployment](./DEPLOYMENT.md).
