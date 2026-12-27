# Quick reference

```bash
npm run dev                    # Web application
npm run workers                # Go worker, in a separate terminal
npm run build                  # Production web build
npm run test:ui                # UI tests
npm run test:auth              # Isolated auth schema tests
npm run test:ranks             # Isolated roster/rank schema tests
npm run db:generate:drizzle    # Generate a migration, without applying it
npm run db:studio              # Inspect the database
```

For Go tests, use `cd worker && go test ./...`. Setting `DATABASE_URL`
enables temporary-schema integration tests.

Before creating or migrating any database, read
[Database migration](./MIGRATION.md). The initial baseline is only for a
new empty database; existing accounts and sessions are not migrated.
