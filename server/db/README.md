# Database initialization

The active schema is defined in `db/schema/`. Drizzle Kit generates the initial schema and subsequent schema changes in `db/initial/`. This baseline is for an empty PostgreSQL database. The backend applies it automatically before listening. The migration runner refuses databases initialized by a different baseline or populated databases without a Praetor migration ledger.

Use `bun run db:migrate` to initialize a database separately, `bun run db:ready` to verify the ledger and tables, and `bun run db:check` to verify the Drizzle files. Generate schema or reference-data changes with `bun run db:generate` or `bun run db:generate:custom`. Preserve the hash of each published SQL file.

The active baseline seeds built-in roles and business defaults. On first startup, Praetor also creates one administrator using `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`. A PostgreSQL transaction and a permanent bootstrap record make startup safe to repeat across replicas. Demo refresh is optional and available in development for disposable databases.

The source files under `db/migrations/`, the historical `db/schema.sql`, and the old scripts are retained as historical artifacts for business-data migration tests. Application startup only reads `db/initial/`.

## Internal inventory upgrade

Take and verify a restorable database backup, then apply `0003_internal_inventory` and `0004_inventory_history_and_permissions` with the new backend before exposing the new client. The tables are additive and existing business records need no backfill. The release adds editable asset types, placement triggers and seven permissions for the built-in manager and top manager roles. Review role grants and run `bun run db:ready`. Check access with a manager and an unprivileged account and verify an assignment and its history.

Existing clients may continue using the old endpoints during the switch. Avoid restarting older servers after the upgrade because their ledger checks reject the new migration hashes. Prefer rolling forward if an issue arises. To return to the previous image, stop writes, preserve any post-upgrade changes for reconciliation and restore the pre-upgrade backup before restarting it.
