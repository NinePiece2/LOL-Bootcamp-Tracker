# Starting the worker

The Go worker runs separately from Next.js and uses BullMQ's PostgreSQL
backend. It checks spectator games, Riot names and ranks, Twitch streams and
champion playrates. Finished games enqueue delayed match and rank updates
through a transactional outbox.

After starting the web app against a new database as described in
[Database migration](./MIGRATION.md), run:

```bash
npm run workers
```

The worker reads `.env` from the repository root when run locally. It requires
`DATABASE_URL`, `RIOT_API_KEY`, `TWITCH_CLIENT_ID`, and
`TWITCH_CLIENT_SECRET`. Set `BULLMQ_SCHEMA` if the queue does not use the
default `bullmq` schema. Run one worker replica per Riot API key: its rate
limiter is process-local and is not shared with the web application.
The worker initializes its queue schema automatically on startup.

For tests, run `cd worker && go test ./...`. Setting `DATABASE_URL` enables
integration tests that create and remove isolated temporary schemas without
applying the application baseline. The PR workflow also checks Go formatting,
vet, race-enabled tests, and the worker build.
