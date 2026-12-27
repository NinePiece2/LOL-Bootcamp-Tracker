# Database migration

The application and BullMQ use an external PostgreSQL database. Migrations are
never run automatically at application or worker startup.

**Do not run the baseline against an existing database.** When ready for
cutover, provision a new database with an empty `public` schema and set
`DATABASE_URL` to that database. Old accounts, sessions and application data
are not migrated. The application migrations include removal of legacy auth
tables and password hashes.

From the repository root, initialize the application schema once:

```bash
ALLOW_INITIAL_SCHEMA_MIGRATION=true npm run db:migrate
```

The command refuses an initial baseline on a non-empty `public` schema. It
checks the migration ledger and takes an advisory lock. Later updates use
`npm run db:migrate` without the initial-migration flag. The migrations
currently target `public`; omit the `schema` URL parameter or set it to `public`.

Initialize the separate BullMQ schema explicitly:

```bash
cd worker
go run ./cmd/worker migrate-queue
```

`BULLMQ_SCHEMA` defaults to `bullmq` and may be set to another PostgreSQL
identifier. Use the same value for migration and worker startup. The database
role running these commands needs schema creation and migration privileges.
The worker does not create or alter queue schemas automatically.

For Docker Compose, configure `docker/.env` to point to a new empty database,
then run these commands from `docker`:

```bash
docker compose --profile tools run --rm -e ALLOW_INITIAL_SCHEMA_MIGRATION=true migrate
docker compose --profile tools run --rm queue-migrate
docker compose up -d
```

CI publishes separate web, migration and worker images, including tags tied to
the commit SHA. For the Kubernetes sample, perform both migration steps and
provision secrets first. Set the web and worker image tags in the updated
manifests to the same built SHA and apply those manifests before using the
manual deployment workflow. The workflow updates images only; it does not
apply deployment configuration or run database migrations. In particular,
an existing worker deployment must be updated to remove its old Node command.

`npm run test:migrations` creates and drops a **new temporary database** using
`DISPOSABLE_DATABASE_ADMIN_URL` and verifies the baseline, queue migration and
worker against it. The account must have `CREATEDB` privileges. Do not point
`WORKER_FRESH_DATABASE_URL` at an existing database; it is reserved for that test.
