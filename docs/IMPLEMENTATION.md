# Implementation overview

- Next.js provides the dashboard, roster, API routes and Better Auth endpoints.
- Drizzle stores application data in external PostgreSQL.
- A separate Go process uses the official BullMQ PostgreSQL backend for
  spectator, match, rank, name, Twitch and champion-playrate jobs.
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
