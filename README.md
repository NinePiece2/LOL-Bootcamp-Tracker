# League of Legends Bootcamp Tracker

A dashboard for tracking players' live games, ranks, and Twitch streams. A
Next.js app serves the UI and API; a separate Go worker polls Riot and Twitch
and processes background jobs using PostgreSQL.

## Getting started

You need Node.js 24, Go 1.26 or newer, PostgreSQL, a Riot API key, and a
Twitch developer application. Follow the [setup guide](docs/SETUP.md) to
configure the environment and a **new, empty** database, then run:

```bash
npm install
npm run dev
# In a separate terminal:
npm run workers
```

Open [localhost:3000](http://localhost:3000). The dashboard polls for updates;
Twitch EventSub also updates stream state when webhooks are configured.

## Documentation

- [Setup and environment variables](docs/SETUP.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Database migration and reset](docs/MIGRATION.md)
- [Authentication and administrator setup](docs/AUTH.md)
- [Worker operation](docs/START-WORKERS.md)
- [Twitch EventSub](docs/TWITCH-EVENTSUB-SETUP.md)
- [Testing and command reference](docs/QUICK-REFERENCE.md)
- [Implementation overview](docs/IMPLEMENTATION.md)

The web app is in `src/`, the Go worker in `worker/`, database migrations in
`drizzle/`, and deployment manifests in `Kubernetes/`.
