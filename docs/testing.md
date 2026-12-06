# Praetor test stack

Run with Bun 1.4.5 and the two checked-in lockfiles:

```sh
bun install --frozen-lockfile
bun install --cwd server --frozen-lockfile
```

Run `bun run lint` for the same i18n, TypeScript, Oxlint, and Oxfmt checks as CI.
`bun run lint:fix` applies safe lint fixes and formatting. Use `bun run format` to apply
formatting and import ordering, or `bun run format:check` to check them.

| Command | What runs | External services |
| --- | --- | --- |
| `bun run test:rules` | Fast iteration on backend and frontend utility contracts: pricing, date/range rules, permissions, recurrence, normalization and similar deterministic logic. This is a subset, not a release gate. | None |
| `bun run test` | Full offline gate, including routes with controlled dependencies, repositories with fake SQL executors, UI interactions, production bundle verifier fixtures, and deployment configuration contracts. | None |
| `bun run test:ci` | Runs both offline CI test groups locally in parallel. GitHub Actions runs `test:frontend:shared` and `test:ci:server-and-isolated` on separate runners and reports their combined result in **Tests**. | None |
| `bun run test:postgres` | Clean Better Auth schema and Fastify HTTP contracts for stored credentials, roles, browser sessions, assignments, tracker entries and cost data. Historical business-only migration fixtures also run in private schemas. | A freshly migrated disposable PostgreSQL database |
| `bun run build` | Build user docs and production frontend and run the bundle boot smoke. | None after dependencies are installed |

Frontend and backend are run in different Bun processes because their preloads differ. The full
frontend run keeps the two suites with incompatible global fetch/module mocks in the existing
isolated batch. The shared suite and both separately run client quote suites allow 15 seconds per
test. The quote suites run in separate processes so a slow React update cannot leave unrelated
component tests with an unfinished `act` scope. Use scoped mocks or fixtures in new tests and
assert observable outputs. Run the PostgreSQL tests separately using a disposable loopback database.

The docs build pins Astro 7.4.12, its compatible compiler and Vite plugin, and Pagefind 1.5.2.
The newer Linux x64 compiler and Pagefind binaries terminate with an illegal instruction on the
tested host without AVX2. Before removing these pins, run `bun run build` on such a host and confirm that
Starlight completes its search index.

## Real PostgreSQL checks

CI uses PostgreSQL 16 for compatibility, the same Bun version as the offline job, and a
fresh service database. For local runs, start a **new disposable database**, never point
these tests at an application instance or a clone with customer data. The tests require
a loopback host and a database name ending in `_test`.

```sh
export DB_HOST=127.0.0.1 DB_PORT=5432 DB_NAME=praetor_test DB_USER=praetor
export DB_PASSWORD=local-disposable-database-password
bun run --cwd server db:migrate
bun run --cwd server db:ready
bun run test:postgres
```

The command runs every `*.postgres.test.ts` migration spec, then the application scenarios
in a separate process so no repository mocks can leak into the live HTTP tests. The migration
fixtures prove behavior with old data, including duplicate-key reconciliation without ledger
loss, case-insensitive names, new statuses and revision fields, and permission/token backfills.
The concurrent time-entry index fixtures use private schemas and leave the migrated public
indexes alone. The application test covers login/session/audit, persisted tracker entries,
access to other users' entries, visibility of cost fields, role-based writes, and optimistic
locking. Tests remove their own synthetic rows and schemas; the database itself remains
disposable.

CI also checks Drizzle file drift and demo-seed readiness, and builds and smoke-tests the Praetor image in **Docker Stack Deploy &
Health**. If branch protection still requires the old standalone **Frontend Build** check,
replace it with **Docker Stack Deploy & Health** before merging the CI change.

When removing a regression test, name the stronger check that still proves the contract.
For example, the employee assignment behavior test checks independent pagination, selection
preservation and search resets without asserting a React reducer or JSX class string. The
revision-title PostgreSQL fixture checks column type, size, nullability and preserved legacy
snapshots through the real migration rather than reading SQL strings. Retain intentional
configuration guardrails (such as pinned action SHAs) that cannot be proved by a unit run.
