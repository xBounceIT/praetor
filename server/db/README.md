# Database initialization

The next deployment starts on a **new, empty PostgreSQL database**. The application has no
upgrade path from earlier migration histories. Keep the previous database, uploads, secrets
and a verified backup together. For Compose, choose a new project name to obtain separate
volumes. Never clear the ledger or reuse an older data volume to force initialization.

## First startup and restart

1. Configure the database and administrator credentials as described in the
   [deployment guide](../../deploy/README.md). Ensure the application role can create a schema
   and objects in `public`. Leave demo seeding off in production.
2. Start the new image. Before listening, the backend takes a PostgreSQL advisory lock and
   applies `initial/0000_praetor_baseline.sql`. A transaction creates the Drizzle ledger,
   schema, functions, triggers, roles, grants and business defaults. The backend verifies
   the ledger and probes the tables. A separate transactional bootstrap creates the first
   administrator once, even when multiple replicas start.
3. Check `bun run db:ready` in the server directory, `/api/health` and administrator sign-in
   before switching traffic. Remove both bootstrap variables after successful initialization.
   Restarts reuse the same database and skip recorded SQL by hash.

A populated database without a matching baseline stops startup. Check the connection target
and image version. Nothing resets the database or imports earlier data. If initial SQL fails,
fix the cause and retry. If administrator creation fails after schema initialization, correct
the credentials and restart. For rollback, stop writes, preserve any new data for reconciliation
and return traffic to the previous image with its original database and matching files and secrets.

## Schema changes

`db/schema/` contains the Drizzle ORM definitions. From `server/`, use `bun run db:generate --name <name>`
for the next schema change or `bun run db:generate:custom --name <name>` for data, functions or triggers.
Commit new SQL, snapshots and journal entries under `db/initial/` with tests. Published SQL is
hash-tracked. Always append a migration and keep the baseline unchanged.

Use `bun run db:check` to check Drizzle metadata and `bun run db:migrate` for a standalone
migration run. Test both fresh initialization and incremental changes on disposable databases.
See [testing](../../docs/testing.md) for PostgreSQL, HTTP and demo data checks.
