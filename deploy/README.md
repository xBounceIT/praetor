# Customer deployment

Use a new empty PostgreSQL database for this release. Praetor initializes its schema during backend startup and requires the database to be ready before it listens.

1. Copy `deploy/.env.customer.example` to an operator-controlled environment file. Set `PRAETOR_VERSION` to the approved release and set the database values.
2. Set `BETTER_AUTH_URL` to the public HTTPS origin that serves the application and `/api`. Generate independently random values for `BETTER_AUTH_SECRET` and `ENCRYPTION_KEY`. Keep both stable across restarts and use the same values on each replica.
3. Set `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`. Use a unique password of 12 to 128 characters. Pass both values on first startup. Remove both after successful bootstrap.
4. Start the stack using the approved prebuilt images.

```sh
docker compose --env-file .env -f deploy/docker-compose.customer.yml up -d
```

Check `/api/health` through the public frontend origin. Sign in as the bootstrap administrator and create individually assigned users. The operator can optionally configure first-party SSO later through `BETTER_AUTH_SSO_PROVIDERS`. See the [administration guide](../docs-site/src/content/docs/en/administration.md#identity-providers).

With `TRUST_PROXY=1`, the backend accepts forwarded connection details from the bundled `frontend` service on the Compose network. Set `TRUST_PROXY` to the trusted proxy IP addresses or CIDRs for a custom topology. For an external PostgreSQL service, use `DB_SSL=verify-full` with `DB_SSL_CA` or `DB_SSL_CA_FILE`.

Rolling back a first installation means restoring its matching database backup and image together. Keep the initialized PostgreSQL data and encryption keys in the backup plan.
