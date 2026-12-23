# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Praetor is an AI-enhanced ERP application for time tracking, project management, CRM, and financial operations. React 19 + Vite frontend with Fastify + PostgreSQL (Drizzle ORM) backend.

## Development Commands

### Frontend (root directory)
```bash
bun run dev          # Start dev server (port 3000)
bun run build        # Production build
bun run lint         # i18n key check + typecheck + Oxlint + Oxfmt check
bun run lint:fix     # Auto-fix lint issues
bun run format       # Apply Oxfmt formatting and organize imports
bun run format:check # Check Oxfmt formatting
```

### Backend (server directory)
```bash
cd server
bun run dev          # Dev server with hot reload (port 3001)
bun run build        # TypeScript compilation
bun run start        # Serve the production SPA, docs, and API with Bun (port 8080)
```

## Architecture

### State Management
- No Redux/MobX. `App.tsx` is the central state hub: it owns shared state and passes it down via props.
- Components receive data through props, not global stores.

### API Layer
- The shared fetch wrapper lives in `services/api/client.ts`. Domain helpers live under `services/api/`.
- RESTful endpoints under `/api/*`
- Better Auth provides database-backed browser sessions. Praetor checks session policy and permissions in `server/middleware/auth.ts`.

### Database
- PostgreSQL via Drizzle ORM (`server/db/schema/`). All repositories go through the Drizzle helpers exported from `server/db/drizzle.ts` (db instance, executor type, transaction wrapper).
- Snake_case in DB → camelCase in API responses

### Database migrations
- New schema changes go through Drizzle Kit (`bun run db:generate` or `bun run db:generate:custom` from `server/`, then `bun run db:migrate`).
- Upgrades from v0.14.0 run automatically on the existing database before the backend listens. Append future migrations after `server/db/initial/0000_praetor_baseline.sql`. See `server/db/README.md` for the workflow.

### Authentication
- Better Auth handles interactive email sign-in, optional OIDC or SAML, and browser sessions. Identity providers manage MFA for SSO.
- Praetor permissions authorize application access. Personal access tokens and scoped MCP tokens remain available on eligible endpoints.

### Internationalization
- i18next; translation files under `locales/`

### Documentation Maintenance
- When changing application functionality, update the relevant user documentation under `docs-site/src/content/docs/` in both Italian root pages and English mirror pages.
- If the change affects API behavior or documentation routing, update the relevant OpenAPI sources or routing so `/docs/` and `/docs/api` remain accurate.
- Do not consider a feature or behavior change complete until documentation has been reviewed and either updated or explicitly deemed unchanged.

## Key Patterns

### Route Organization
Backend routes live in `server/routes/` and are registered with URL prefixes in `server/app.ts` — see that file for the current map.

Handler pattern: `fastify.get('/', { onRequest: [authenticateToken, requireRole('manager')] }, handler)`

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
- **Tests**: `bun run test` runs both backend (`server/test/`) and frontend (`test/`) suites via the Bun test runner; frontend tests use `@testing-library/react`. **New features and bug fixes must ship with unit tests** that exercise the new behavior — backend tests under `server/test/` mirroring the source layout, frontend under `test/` (e.g. `test/components/Foo.test.tsx`). For bug fixes, the test should fail on the old code and pass on the fix. Manual testing supplements automated tests; it does not replace them.
- **Ports**: Frontend 3000, Backend 3001, PostgreSQL 5432
- **Remote Testing**: The app itself runs on remote Docker containers. Do not run Docker commands locally, but Bun test commands such as `bun test` and `bun run test` may be run locally.
- **Docs**: Always use Context7 MCP for shadcn/ui and any library/API documentation, code generation, setup, configuration, or best-practice checks without me having to explicitly ask.
