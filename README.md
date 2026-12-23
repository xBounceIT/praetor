
# Praetor

Praetor is a modern, AI-enhanced ERP application inspired by the simplicity of tools like Anuko Time Tracker.

## Features

- **Robust Reporting**:
  - **Dashboard**: High-level overview with bar charts for weekly activity and pie charts for project distribution.
  - **Detailed Reports**: Filter by Date Range, Client, Project, Task, and User. 
  - **Visualizations**: Interactive charts built with Recharts.
  - **AI Reporting**: Chat to generate insights from business data you have access to (admin-controlled).
- **Role-Based Access Control (RBAC)**:
  - **Admin**: Full system access, user management, authentication settings.
  - **Manager**: Access to all user reports and project/client management.
  - **User**: Personal time tracking and reporting.
- **Hierarchical Management**: Manage Clients, Projects, and Tasks with dependency filtering.
- **Recurring Tasks**: Automate time entry placeholders for daily, weekly, or monthly tasks.
- **Authentication**: Self-hosted Better Auth with email sign-in and configured OIDC or SAML providers. Identity providers manage their own MFA for SSO.

## Tech Stack

- **Frontend**: React 19, TypeScript
- **Production server**: Bun and Fastify serve the SPA, documentation, and API on one origin
- **Database**: PostgreSQL with Drizzle ORM
- **Styling**: Tailwind CSS
- **Charts**: Recharts
- **AI Integration**: Gemini, OpenRouter, or Anthropic via server-side provider calls (AI Reporting).
- **Icons**: FontAwesome

## Setup & Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/xBounceIT/praetor
   cd praetor
   ```

2. **Install dependencies**
   ```bash
   bun install
   ```

3. **Environment Configuration**
   AI Reporting is optional. If you enable it, configure the provider + API key + model in Administration -> General Settings.

4. **Run Locally**
   ```bash
   bun run dev
   ```

## Deployment

When upgrading from v0.14.0 to v0.14.1, keep the same PostgreSQL database, Compose
project, volumes and secrets. Stop writers and verify a restorable backup first.
The new backend migrates the database automatically before listening. See the
[upgrade and recovery procedure](server/db/README.md#upgrading-from-v0140-to-v0141)
for compatibility limits and checks. The fresh installation steps below apply to new stacks.

### Developer Compose (builds from source)

Build and run Praetor from source on loopback with a fresh PostgreSQL 18 database.

```bash
cp .env.example .env
docker compose up -d --build --wait
```

Open `http://localhost:3000` and sign in with `admin@praetor.test` and
`praetor-local-dev-only`. The sample password works only with `NODE_ENV=development`, a
loopback bind address, and a loopback auth origin. You can set your own `BOOTSTRAP_ADMIN_EMAIL`
and `BOOTSTRAP_ADMIN_PASSWORD` before the first startup. Both variables can be cleared after
bootstrap. To change an existing administrator password, use Praetor's password-change screen.

The source template binds the app to `127.0.0.1` and supplies a local `POSTGRES_PASSWORD`.
If you change the port, update `APP_PORT` and `BETTER_AUTH_URL` together.

#### Development on another host

Use HTTP only on a trusted, isolated network. Passwords and session cookies travel in clear
text. Production requires HTTPS. Tests allow HTTP only on loopback.

For a **fresh database**, copy `.env.example` to `.env` and make these changes **before**
starting Compose. If the sample password already stopped startup, edit the existing `.env`
and keep the same volumes.

1. Keep `NODE_ENV=development`. Set `BETTER_AUTH_URL` to the exact browser origin serving
   both app and API, for example `http://praetor.example.test:3000`. Keep the loopback bind
   for a local proxy or set `APP_BIND_ADDRESS` to the host's private development IP for direct access.
2. Run `openssl rand -base64 24` in a private terminal. Save the result securely and replace
   the value of `BOOTSTRAP_ADMIN_PASSWORD` in `.env`. Keep `BOOTSTRAP_ADMIN_EMAIL=admin@praetor.test`
   or set your own sign-in email.
3. Run `docker compose up -d --build --wait`. Open the configured origin and sign in with
   that email and the generated password. Clear both bootstrap values in `.env` and run
   `docker compose up -d --force-recreate --wait app` to remove them from the container.

For an **existing administrator**, changing `.env` never resets the password. If you still
use the sample, sign in on loopback and change it under **Settings → Security** first.
Clear both bootstrap values, update the origin and bind address, then recreate the app
with the command above.

#### Development secrets and demo data

In development, Praetor generates `BETTER_AUTH_SECRET` if the supplied value is blank or
fails its secret policy. It generates `ENCRYPTION_KEY` if the value is blank or a shipped
placeholder. The `development_secrets` volume preserves these values when Compose recreates
the app. Retain the volume with the development database. Losing the secrets invalidates
existing sessions and tokens and prevents decryption of stored credentials.

For production, use the customer template and configure HTTPS ingress and deployment credentials.
See the [deployment guide](deploy/README.md) for setup, forwarding, and proxy trust.

Compose initializes a fresh PostgreSQL 18 database using the official container layout.

Set `DEMO_SEEDING=true`, a unique `DEMO_USER_PASSWORD`, and `NODE_ENV` to a non-production
value (for example `development`) in `.env` when you want the stack to provision the
canonical demo users and demo business data. The Praetor image defaults to
`NODE_ENV=production`; demo seeding is refused in that mode. The demo refresh also fails
before cleaning or reseeding demo data when the password is blank or matches the published
legacy default.
That refresh flow is intended for demo and test stacks, owns the canonical demo namespace,
refreshes compatibility clients/projects/tasks, deletes financial documents and dependent
resales backed by demo products, and resets the seeded demo users' assignments, notifications, and time entries so
reused Docker volumes return to the curated demo state. Compatibility clients such as Acme
Corp and Global Tech are not blanket financial-document owners; their documents are removed
only when they use demo data such as demo products or seeded document IDs.
The demo users include HR profile data such as employee codes, departments, contract status, work locations, emergency contacts, and sample internal/external employee records.

To rerun the same refresh manually against an existing backend database:

For this direct-server command, export `DEMO_USER_PASSWORD` in the shell or copy
`server/.env.example` to `server/.env` and set it there. The root `.env` above is read by
Compose, not by a process whose working directory is `server`.

```bash
cd server
bun run seed:demo
```

### Customer Compose (pulls the prebuilt image)

Use the prebuilt `praetor` image from GHCR or your registry. Download the customer Compose
file and environment template from the selected release's source tree.

```bash
cp deploy/.env.customer.example .env
# edit .env and set PRAETOR_VERSION + secrets

docker compose --env-file .env -f deploy/docker-compose.customer.yml pull
docker compose --env-file .env -f deploy/docker-compose.customer.yml up -d
```

The stack starts Praetor and PostgreSQL. See the [customer deployment guide](deploy/README.md)
for first startup and external TLS ingress.

### Build cache

The Dockerfile builds the SPA and user guide in independent stages and uses separate frozen
installs for frontend and server dependencies. CI checks the cache boundaries on Docker build
changes.

### Publishing the release image

The `create-release.yml` workflow publishes `ghcr.io/<owner>/praetor` with the version and `latest` tags.

The workflow runs on `v*` git tags and can also be run manually. The resolved version must use
`vMAJOR.MINOR.PATCH` with an optional `-prerelease` suffix and cannot exceed 128 characters; invalid
values stop the workflow before release creation or registry authentication.

## Testing

Use `bun run test:rules` for quick rule checks or `bun run test` for the offline suite.
See the [testing guide](docs/testing.md) for PostgreSQL, authentication providers and
container smoke checks.

## First startup

Use a new empty PostgreSQL database. Set `BETTER_AUTH_URL` to the origin that serves the application and its API, and generate independent random values for `BETTER_AUTH_SECRET` and `ENCRYPTION_KEY`. Set `BOOTSTRAP_ADMIN_EMAIL` and a unique, nonblank `BOOTSTRAP_ADMIN_PASSWORD` of up to 128 characters before starting the backend. After the first successful startup, both bootstrap values can be unset. Restarting cannot recreate, promote or change the administrator.

For local development, set `NODE_ENV=development` and use the Vite `/api` proxy at the loopback origin configured in `BETTER_AUTH_URL` (defaults to `http://localhost:3000`). Set `DB_PASSWORD` to match your local database. The backend stores any generated development secrets in `server/.development-secrets/`. Preserve that directory with the corresponding database. See [the deployment guide](deploy/README.md) for deployment configuration.

## Usage Guide

- **Login**:
  - Demo Manager: `manager@example.com` / the configured `DEMO_USER_PASSWORD` when `DEMO_SEEDING=true`
  - Demo User: `user@example.com` / the configured `DEMO_USER_PASSWORD` when `DEMO_SEEDING=true`
  
- **Tracking Time**: Navigate to the "Time Tracker" view and log time entries.

- **Reports**: Go to the "Reports" view. Use the animated tabs to switch between the graphical Dashboard and the Detailed List view. Managers can filter by specific users.

- **Settings**: Click your avatar in the top right to access user profile settings, daily goals, and UI preferences.
