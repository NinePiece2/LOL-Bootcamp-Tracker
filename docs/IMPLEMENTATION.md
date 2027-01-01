# Implementation overview

- Next.js provides the dashboard, roster, API routes and Better Auth endpoints.
- Drizzle stores application data in external PostgreSQL.
- A separate Go process uses the official BullMQ PostgreSQL backend for
  spectator, match, rank, name, Twitch and champion-playrate jobs.
- A bootcamper has one or more rows in `riot_accounts`, each with its own
  server, ranks, status and games. One is the primary account. Replacing an
  account's Riot ID or server with a different account resets its ranks and game
  history, and removing an account deletes its games.
- A transactional outbox persists delayed post-game jobs alongside game state.
- The worker reconciles player schedulers, preferring default players when
  several records share a PUUID.
- Twitch EventSub webhooks update stream state; the worker also polls Twitch.
- Tailwind, shadcn/ui and TanStack Table provide the UI.

The worker's Riot limiter is process-local. Run one worker replica per API key;
the web application's limiter is separate. The dashboard polls rather than
using WebSockets.

See [Setup](./SETUP.md), [Database migration](./MIGRATION.md), and
[Starting the worker](./START-WORKERS.md) for operational instructions.
