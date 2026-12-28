# Quick reference

```bash
npm run dev                    # Web application
npm run workers                # Go worker, in a separate terminal
npm run build                  # Production web build
npm run lint                   # ESLint
npm run test:ui                # UI tests
npm run test:auth              # Isolated auth schema tests
npm run test:ranks             # Isolated roster/rank schema tests
npm run test:db                # Baseline tests; use a disposable database
npm run test:migrations        # Creates and drops a temporary database
npm run db:generate:drizzle    # Generate a migration, without applying it
npm run db:studio              # Inspect the database
```

For Go tests, use `cd worker && go test ./...`. Setting `DATABASE_URL`
enables temporary-schema integration tests.

`test:auth` and `test:ranks` use `DATABASE_URL` to create and remove
temporary schemas without applying the application baseline. `test:db`
applies the baseline in an isolated schema and should only be run against a
disposable database. `test:migrations` requires
`DISPOSABLE_DATABASE_ADMIN_URL` with permission to create a temporary database.

Before creating or migrating any database, read
[Database migration](./MIGRATION.md). The initial baseline is only for a
new empty database; existing accounts and sessions are not migrated.
