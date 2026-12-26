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
| `bun run test:postgres` | Clean Better Auth schema and Fastify HTTP contracts for stored credentials, roles, browser sessions, assignments, tracker entries and cost data. Baseline checks exercise constraints, default grants and triggers on the installed schema. | A freshly migrated disposable PostgreSQL database |
| `bun run build` | Build user docs and production frontend and run the bundle boot smoke. | None after dependencies are installed |

Frontend and backend are run in different Bun processes because their preloads differ. The full
frontend run keeps the suites with incompatible global fetch/module mocks in a separate
batch. This includes project analytics because shared API stubs can omit task and entry methods.
Inventory runs in its own process so the sales panels' process-wide modal stubs cannot replace
the real deletion dialog. The frontend suites allow 15 seconds per test. The quote suites run
in separate processes so a slow React update cannot leave unrelated
component tests with an unfinished `act` scope. Use scoped mocks or fixtures in new tests and
assert observable outputs. Run the PostgreSQL tests separately using a disposable loopback database.

The docs build pins Astro 7.4.12, its compatible compiler and Vite plugin, and Pagefind 1.5.2.
The newer Linux x64 compiler and Pagefind binaries terminate with an illegal instruction on the
tested host without AVX2. Before removing these pins, run `bun run build` on such a host and confirm that
Starlight completes its search index.

## Real PostgreSQL checks

Use only the PostgreSQL version specified by `services.postgres.image` in
[docker-compose.yml](../docker-compose.yml) for QA, CI and upgrade tests.
CI runs the suite once on a fresh database. The [workflow test](../test/workflows/ci.test.ts)
checks that the CI service and [customer Compose](../deploy/docker-compose.customer.yml)
use the exact same image tag as the root Compose file.

For local runs, start a **new disposable database**, never point
these tests at an application instance or a clone with customer data. The tests require
a loopback host and a database name ending in `_test`. The startup upgrade tests also
require `CREATEDB` on this disposable local instance. They create and remove isolated
test databases with random names. The application does not require this privilege.

```sh
export DB_HOST=127.0.0.1 DB_PORT=5432 DB_NAME=praetor_test DB_USER=praetor
export DB_PASSWORD=local-disposable-database-password
bun run --cwd server db:migrate
bun run --cwd server db:ready
bun run test:postgres
```

The command runs every `*.postgres.test.ts` database spec, then application scenarios in
a separate process so repository mocks cannot leak into the live HTTP tests.
The baseline specs exercise the actual schema, including case-insensitive uniqueness,
duplicate time entries, quote candidates, cost periods, project rule versioning, inventory
history and permissions. They roll back synthetic writes. The application test covers
login, sessions, audit events, tracker entries, access to other users' entries, visibility
of cost fields, role-based writes and optimistic locking. Keep the database disposable.

### Upgrade regression

CI checks out v0.14.0 at `949c597e7bc067c5390ad00ab9b78667515c72ee`. To include
the same test locally, install the released server's frozen dependencies in a
separate checkout and set `PRAETOR_V0140_SERVER` to its absolute `server/` path
before running `bun run test:postgres`. Use a disposable loopback test cluster
where the test role can create databases. The tests create and remove their own
randomly named UTF-8 and LATIN9 databases with the C locale. Each starts both
backends without static files,
interrupts the asset index build, checks that startup exits before listening,
then retries and compares data, grants, index validity and the ledger after restart.

For supplier upgrades, set `PRAETOR_V0150_SERVER` and `PRAETOR_BASE_SERVER` to equivalent
server paths for v0.15.0 and the pre-change main revision. These UTF-8 checks hold a read
lock on suppliers to interrupt migration, then verify data and grants on retry and restart.

CI also checks Drizzle file drift and demo-seed readiness, and builds and smoke-tests the Praetor image in **Docker Stack Deploy &
Health**. If branch protection still requires the old standalone **Frontend Build** check,
replace it with **Docker Stack Deploy & Health** before merging the CI change.

When removing a regression test, name the stronger check that still proves the contract.
For example, the employee assignment behavior test checks independent pagination, selection
preservation and search resets without asserting a React reducer or JSX class string. The
revision-title PostgreSQL check reads the installed column types, lengths and nullability.
Retain intentional configuration guardrails (such as pinned action SHAs) that cannot be
proved by a unit run.
