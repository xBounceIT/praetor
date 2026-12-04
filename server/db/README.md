# Database initialization

The active schema is defined in `db/schema/`. Drizzle Kit generates the initial schema and subsequent schema changes in `db/initial/`. This baseline is for an empty PostgreSQL database. The backend applies it automatically before listening. The migration runner refuses databases initialized by a different baseline or populated databases without a Praetor migration ledger.

Use `bun run db:migrate` to initialize a database separately, `bun run db:ready` to verify the ledger and tables, and `bun run db:check` to verify the Drizzle files. Generate schema or reference-data changes with `bun run db:generate` or `bun run db:generate:custom`. Preserve the hash of each published SQL file.

The active baseline seeds built-in roles and business defaults. On first startup, Praetor also creates one administrator using `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`. A PostgreSQL transaction and a permanent bootstrap record make startup safe to repeat across replicas. Demo refresh is optional and available in development for disposable databases.

The source files under `db/migrations/`, the historical `db/schema.sql`, and the old scripts are retained as historical artifacts for business-data migration tests. Application startup only reads `db/initial/`.
