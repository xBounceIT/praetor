# AGENTS.md

This file provides guidance to coding agents working in this repository. Treat the repository itself (`package.json`, `server/package.json`, source, and configuration) as the source of truth; update this file when a change makes any guidance below stale.

## Project Overview

Praetor is an AI-enhanced ERP application for time tracking, project management, CRM, and financial operations. React 19 + Vite frontend with Fastify + PostgreSQL (Drizzle ORM) backend.

## Development Commands

### Frontend (root directory)
```bash
bun run dev          # Start dev server (port 3000)
bun run build        # Build user docs and the production frontend, then smoke-test login boot
bun run preview      # Preview the production frontend build
bun run typecheck    # Type-check backend and frontend
bun run test         # Run the full offline suite
bun run test:rules   # Run the fast backend and frontend utility subset
bun run test:postgres # Run real DB and HTTP contracts on a migrated disposable local DB
bun run lint         # i18n key check + typecheck + Oxlint + Oxfmt check
bun run lint:fix     # Auto-fix lint issues
bun run format       # Apply Oxfmt formatting and organize imports
bun run format:check # Check Oxfmt formatting
bun run docs         # Generate OpenAPI and user docs
```

### Backend (server directory)
```bash
cd server
bun run dev          # Dev server with hot reload (port 3001)
bun run build        # Type-check backend (tsconfig has noEmit)
bun run start        # Serve the production SPA, docs, and API with Bun (port 8080)
bun run db:check     # Check Drizzle schema/migration consistency
bun run db:ready     # Verify applied migrations and schema readiness
```

## Architecture

### State Management
- No Redux/MobX or application-wide store. `App.tsx` remains the main module/navigation state hub and uses reducers plus prop passing.
- Authentication state lives in `hooks/useAuth.ts`; the small current-user context under `contexts/` avoids deep prop threading. Prefer local state, existing hooks/reducers, and props over introducing a new global store.

### API Layer
- The shared client fetch wrapper lives in `services/api.ts`; domain helpers live under `services/api/`.
- RESTful endpoints live under `/api/*`.
- Better Auth supplies database-backed browser sessions on the app origin. Praetor enforces idle policy and permissions in `server/middleware/auth.ts`.

### Database and Production Upgrades

- For QA, CI, and upgrade tests, use only the PostgreSQL version specified by `services.postgres.image` in [docker-compose.yml](docker-compose.yml). Match the full image tag for containerized tests. Do not add other PostgreSQL versions to the test matrix.
- PostgreSQL uses Drizzle ORM. `server/db/schema/*.ts` is the live schema source; repositories use `server/db/drizzle.ts` and return camelCase domain data from snake_case rows.
- **Praetor is in production.** Every change to the schema, persisted data, reference data, roles, or permissions must include a non-destructive migration. Use the existing startup path in `server/db/startup.ts` to upgrade the existing PostgreSQL database automatically and verify readiness before serving traffic. Normal upgrades must never require a new database, a reset, reseeding, manual SQL, or any other manual migration step.
- Generate migrations with Drizzle Kit (`bun run db:generate` or `bun run db:generate:custom` in `server/`). Append new SQL, snapshots, and journal entries under `server/db/initial/` and commit them with any schema changes and tests. See [Schema changes](server/db/README.md#schema-changes).
- Migration history is append-only. The runner tracks applied SQL by hash and applies pending migrations in journal order. Never clear the ledger or edit, remove, or reorder merged or applied migrations, including `0000_praetor_baseline.sql`.
- Review persisted data, API/webhook contracts, permissions/reference data, files, jobs, integrations, and configuration.
- Use expand/migrate/contract for incompatible changes: add the replacement, keep old and new versions compatible, backfill, switch usage, then remove the old shape in a later release. Backfill invalid/null/duplicate rows before tightening constraints; never silently discard data.
- Migrations and backfills must be retry-safe and production-scale: avoid long locks, unbounded rewrites, and one-shot in-memory work; use set-based SQL or resumable batches as appropriate.
- Preserve compatibility for routes, fields, permission IDs, persisted snapshots, config, and encrypted values. Required config needs a safe default or documented pre-deploy step; key/format changes need dual-read or rotation support.
- Seed/reference-data changes, including roles and permissions, require an idempotent production migration. Fresh-install seeds do not upgrade production.
- Every DB schema change must keep demo seeding current. Update `server/db/seed.sql`, `server/db/demoSeed.ts`, `server/db/demoSeedManifest.ts`, and relevant seed fixtures/tests wherever affected. Run the seed-related tests and `bun run seed:demo` against a disposable migrated database. The schema change is incomplete if the canonical demo refresh fails. Add drift coverage under `server/test/db/` for changed seeded columns or relationships.
- Add upgrade tests in `server/test/db/*.postgres.test.ts`. Start with a disposable PostgreSQL database on the previous supported release, populate it with synthetic data, and exercise the automatic upgrade. Verify backfills and preservation of data, relationships, and effective permissions, including custom role grants. Also test a fresh install, retry after interruption, and restart without duplicate effects. Verify that migration or readiness failure prevents the backend from listening.
- From `server/`, run `bun run db:check` for Drizzle metadata, then `bun run db:migrate`, `bun run db:ready`, and `bun run test:postgres` on a disposable loopback database ending in `_test`. Never access or modify production for testing. See [PostgreSQL checks](docs/testing.md#real-postgresql-checks).
- PRs with upgrade impact must document deployment order, compatibility window, backfill, checks, risks, and rollback/roll-forward. If the previous image cannot run after migration, document a verified pre-upgrade backup, how to restore the matching database and image, and how to roll forward after writes resume.

### Authentication
- Interactive sign-in uses self-hosted Better Auth with email/password or configured OIDC or SAML. The identity provider manages any MFA during SSO. See `server/auth/`. Personal access tokens and scoped MCP tokens are also supported for eligible endpoints.
- Authorization is permission-based and supports multiple/custom roles. Built-in system roles include `admin`, `top_manager`, `manager`, and `user`; do not infer access from a role name when a permission guard is appropriate.

### Internationalization
- i18next; translation files under `locales/`

### Documentation Maintenance
- When changing application functionality, update the relevant user documentation under `docs-site/src/content/docs/` in both Italian root pages and English mirror pages.
- If the change affects API behavior or documentation routing, update the relevant OpenAPI sources or routing so `/docs/` and `/docs/api` remain accurate.
- Do not consider a feature or behavior change complete until documentation has been reviewed and either updated or explicitly deemed unchanged.

## Key Patterns

### Route Organization
Backend routes live in `server/routes/` and are registered with URL prefixes in `server/app.ts` — see that file for the current map.

Handler pattern: `fastify.get('/', { onRequest: [authenticateToken, requireScopedPermission('projects.manage', 'view')] }, handler)`. Use `requireRole` only when behavior is intentionally limited to specific system roles rather than capabilities.

### Repositories (data access)
SQL belongs in `/server/repositories/<domain>Repo.ts`, not inline in route handlers.

- Each function takes an optional `DbExecutor` parameter (default `db`) so it works both standalone and inside `withDbTransaction(async (tx) => repo.fn(args, tx))`. Type imported from `../db/drizzle.ts`.
- Row types and any `mapXxxRow` helpers live in the repo file alongside the SQL they belong to.
- Routes import the repo as a namespace: `import * as <domain>Repo from '../repositories/<domain>Repo.ts'`.
- Repos return domain shapes (camelCase, parsed numbers, mapped enums); they do not touch `request`, `reply`, validation, or HTTP status codes.

### Component Naming
- Views: PascalCase `*View.tsx`
- Utilities: camelCase
- Route files: kebab-case

### Frontend UI
- Always use shadcn/ui components and primitives for frontend UI work. Prefer existing components under `components/ui/*` and shadcn composition/props over bespoke controls or custom widget implementations.
- If a needed shadcn/ui component is missing, add it with `bunx --bun shadcn@latest add <component>` and adapt behavior through the component API instead of rebuilding the same behavior manually.
- Keep shadcn theme tokens (`bg-background`, `text-foreground`, `border-border`, `text-muted-foreground`, etc.) in new UI so the user's selected theme is respected.

## Important Notes

- **Path aliases**: `@/` maps to project root (Vite + TypeScript config)
- **CDN-pinned deps**: see the importmap in `index.html`
- **Tests**: `bun run test` runs the offline backend and frontend suites; use `bun run test:rules` for quick iteration. Run `bun run test:postgres` after migrations on a disposable loopback PostgreSQL database whose name ends in `_test`; the HTTP contracts exercise Better Auth on loopback. See [docs/testing.md](docs/testing.md). Prefer behavior and failure contracts over source strings or mock call order. A bug regression must fail before the fix; manual testing does not replace automation.
- **QA artifacts**: Keep screenshots and other test artifacts for Daniel outside the repository. Never stage or commit them. Share them only in chat or through the Library.
- **Ports**: Frontend 3000, Backend 3001, PostgreSQL 5432
- **Remote Testing**: The app itself runs on remote Docker containers. Do not run Docker commands locally, but Bun test commands such as `bun test` and `bun run test` may be run locally.
- **Commit and PR titles**: Always format commit messages and pull request titles as `scope(category): description`.
- **Docs**: Always use Context7 MCP for shadcn/ui and any library/API documentation, code generation, setup, configuration, or best-practice checks without me having to explicitly ask.

### Concurrent mutations

- See [mutation ownership and verification](docs/mutations.md). Inventory every entry point, including UI, imports, dedicated MCP tools, jobs and webhooks. Update the matrix with test evidence when opting in.
- A UI intent owns one `createBrowserUuid()` across double clicks and uncertain retries. A new intent gets a fresh UUID even for identical input. Send `Idempotency-Key` on documented REST routes or `idempotencyKey` per MCP item. JSON-RPC IDs and `requestId` correlate requests only. Omitted keys preserve legacy behavior without retry protection.
- Use `mutationHeaders` and `runMutation({ userId, key, action, input, execute, replay })` from `server/services/mutation.ts`. Authenticate and authorize before every invocation, including replays. Use the authenticated account, stable domain action and validated non-secret JSON including target, parameters, version and relevant scope. Object key order is normalized, array order matters. Malformed keys return 400, conflicting reuse returns 409. Never fingerprint passwords, tokens or other secrets.
- `execute(tx)` returns `{ value, resourceId? }` on success. Use that transaction for **all** writes and database effects. Throw to roll back. `replay(tx, resourceId)` must check current row access and return a safe acknowledgment or freshly authorized value. A deleted or inaccessible target must never trigger re-execution. Only a public stable identifier may be retained. No response cache. Use the returned `replayed` flag to suppress repeated nontransactional effects. No external I/O inside a transaction.
- Receipt key is account plus UUID v4, valid 24 hours from recording. Expired keys can execute again. New receipts sweep up to 32 expired rows. Migration 0018 adds an empty table and index via startup. No backfill or seed rows. Upgrade every writer before relying on replay. Older writers ignore the key. Roll forward with the table intact.
- Independently guard edits, deletes and transitions with a row or aggregate version checked in the write, or lock and recheck all predicates. Increment on relevant changes only. Test stale and unrelated edits, same and distinct simultaneous intents, rollback, lost responses, revoked access, account isolation, expiry and populated upgrades. Use local synthetic fixtures.
