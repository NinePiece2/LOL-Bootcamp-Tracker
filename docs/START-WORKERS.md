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
Worker logs are structured JSON and default to `info`. Set `WORKER_LOG_LEVEL`
to `debug`, `warn`, or `error` to change verbosity. INFO completion logs include
the job name and bootcamper ID when available; playrate jobs have no bootcamper.
DEBUG adds job starts, detailed completions, scheduler reconciliation and
outbox delivery. Detailed completion and failure logs include job ID, attempt,
player or game IDs when available, and `duration_seconds` rounded to
microseconds. Timestamps use RFC 3339 with millisecond precision.

## Debugging BullMQ

Start the worker with detailed logs from the repository root:

```bash
WORKER_LOG_LEVEL=debug npm run workers
```

Look for job IDs in DEBUG completion or WARN failure logs to correlate attempts.
The worker reconciles schedulers every two minutes. Failed jobs can be retried
up to eight attempts with exponential backoff; inspect the error and job state
before retrying manually. A game ending creates delayed match and rank jobs
through the outbox, so a delayed job is not necessarily stuck.

### Inspect queues with Bull Board

The worker uses PostgreSQL, not Redis. With Node.js 20 or newer, `npx` can
download and run the [Bull Board CLI](https://felixmosh.github.io/bull-board/guide/cli#postgresql)
without adding it to this project:

1. Start the worker first so it migrates the queue schema. Set
   `BULL_BOARD_POSTGRES_URL` in your shell using your usual secure secret
   mechanism, to a PostgreSQL connection URL for the same database as
   `DATABASE_URL`. Remove the Prisma-specific `schema` URL parameter if present;
   the queue schema is selected separately below.
2. Run the dashboard locally, replacing `bullmq` if `BULLMQ_SCHEMA` is set to
   another value for the worker:

   ```bash
   npx --yes @bull-board/cli@9.15.1 --pg-schema bullmq --port 3001 --read-only --no-open
   ```

3. Open http://127.0.0.1:3001, select `bootcamp-tracker`, and inspect waiting,
   delayed, active, completed and failed jobs or the schedulers view. Stop the
   dashboard with Ctrl+C.

The dashboard binds to localhost and `--read-only` disables UI changes; it is
not an authentication mechanism. Use a database role with only `USAGE` on the
queue schema and `SELECT` on its tables where possible. Do not expose the
dashboard publicly or share connection URLs and job payloads. If it cannot
connect or the queue is missing, check the database URL, schema, permissions
and worker startup logs. Bull Board does not migrate the schema itself.

For tests, run `cd worker && go test ./...`. Setting `DATABASE_URL` enables
integration tests that create and remove isolated temporary schemas without
applying the application baseline. The PR workflow also checks Go formatting,
vet, race-enabled tests, and the worker build.
