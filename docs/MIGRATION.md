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
For Kubernetes, supply the credentials to the Helm chart and install it with
the web and worker image tags set to the same built SHA; see the
[Kubernetes deployment instructions](./DEPLOYMENT.md#kubernetes).
After both builds succeed, the deployment workflow updates the web image and
waits for its rollout before updating the worker. It can also be run manually
with a full built commit SHA. Automatic deployments reject builds that are no
longer the head of `main`. Deployments are serialized, although GitHub may
replace an older pending run with a newer one. The production environment
reports deployment status. The workflow does not update Helm's stored values.
Supply the current tags on Helm upgrades to avoid reverting the images. In
particular, an existing worker deployment must be updated to remove its old
Node command. During rolling updates, migrations must remain compatible with
the old web and worker versions until they have been replaced.

`npm run test:migrations` creates and drops a **new temporary database** using
`DISPOSABLE_DATABASE_ADMIN_URL` and verifies the baseline, queue migration and
worker against it. The account must have `CREATEDB` privileges. Do not point
`WORKER_FRESH_DATABASE_URL` at an existing database; it is reserved for that test.
