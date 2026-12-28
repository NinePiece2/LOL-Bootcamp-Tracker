# Database migration

The application and BullMQ use an external PostgreSQL database. Web startup
checks and applies pending application migrations before starting the server.
Worker startup initializes or updates the separate BullMQ queue schema.

**Do not run the baseline against an existing database.** When ready for
cutover, provision a new database with an empty `public` schema and set
`DATABASE_URL` to that database. Old accounts, sessions and application data
are not migrated. The application migrations include removal of legacy auth
tables and password hashes.

Start the web app first; it initializes an empty database automatically. Its
migration check refuses an initial baseline on a non-empty `public` schema,
validates the migration ledger, and takes an advisory lock. Migration errors
prevent the server from starting. The migrations currently target `public`;
omit the `schema` URL parameter or set it to `public`. `npm run db:migrate`
also runs this check without starting the web server.

`BULLMQ_SCHEMA` defaults to `bullmq` and may be set to another PostgreSQL
identifier. Use the same value for all worker instances. The database role
used by the web app needs application migration privileges, and the worker
role needs queue schema creation and migration privileges. The worker must
start after the application schema is ready; if it starts too early it exits
and must be restarted.

CI publishes web and worker images, including tags tied to the commit SHA.
Main-branch builds also publish the mutable `latest` and `worker` tags used by
the Helm chart; see the [Kubernetes deployment instructions](./DEPLOYMENT.md#kubernetes).
After both builds succeed, the deployment workflow restarts the web deployment
and waits for its rollout before restarting the worker. Both deployments must
use those mutable tags and `imagePullPolicy: Always`. Automatic deployments
reject builds that are no longer the head of `main`. Main image publishing is
serialized; GitHub may replace an older pending run with a newer one. Manual
deployment restarts the current tags, not a selected SHA, and must not run while
images are being published. The production environment reports deployment
status. An existing worker deployment must be updated to remove its old Node
command. During rolling updates, migrations must remain compatible with the
old web and worker versions until they have been replaced.

`npm run test:migrations` creates and drops a **new temporary database** using
`DISPOSABLE_DATABASE_ADMIN_URL` and verifies the baseline, queue migration and
worker against it. The account must have `CREATEDB` privileges. Do not point
`WORKER_FRESH_DATABASE_URL` at an existing database; it is reserved for that test.
