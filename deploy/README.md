# Customer deployment

Praetor runs as one Bun application that serves the SPA, documentation, and API on HTTP port
`8080` in the container. Compose also starts PostgreSQL 18. For an upgrade from
v0.14.0 to v0.14.1, follow the [upgrade and recovery procedure](../server/db/README.md#upgrading-from-v0140-to-v0141).
Keep the existing Compose project, database, volumes, configuration and secrets.
After draining writers and verifying the backup, update `PRAETOR_VERSION` in the
existing environment file to the approved image version and start the stack.
The backend applies pending migrations automatically before accepting requests.

## First installation

Use a fresh PostgreSQL database. Praetor initializes the schema and bootstrap account
before accepting HTTP requests. Use a separate Compose project and free host port
if running another stack alongside it.

1. Copy `deploy/.env.customer.example` to an operator-controlled environment file. Set
   `PRAETOR_VERSION` to the approved version of `ghcr.io/xbounceit/praetor` and set the database values.
2. Set `BETTER_AUTH_URL` to the public HTTPS origin. Generate independent random values for
   `BETTER_AUTH_SECRET` and `ENCRYPTION_KEY`. Keep both stable across restarts and use the same
   values on each replica.
3. Set `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` for first startup. Use a unique
   password of up to 128 characters. Generate one with `openssl rand -base64 24` in a private
   terminal. Blank values and published defaults are rejected. Remove both values after successful bootstrap.
4. Configure your TLS ingress and start the stack.

```sh
docker compose --env-file .env -f deploy/docker-compose.customer.yml up -d --wait
```

Check `/api/health` through the public origin and sign in as the bootstrap administrator.
Configure SSO using `BETTER_AUTH_SSO_PROVIDERS`. To start SSO on anonymous visits, set
`BETTER_AUTH_SSO_AUTO_REDIRECT=true` and `BETTER_AUTH_SSO_AUTO_REDIRECT_PROVIDER_ID` to an
existing provider ID. Recreate the app container after changing the environment. Leave the switch
off (default) or clear the ID to restore manual sign-in. Test local admin access at `/#/login`.
See the
[administration guide](../docs-site/src/content/docs/en/administration.md#identity-providers).
For an external PostgreSQL service, use `DB_SSL=verify-full` with `DB_SSL_CA` or `DB_SSL_CA_FILE`.

## External TLS ingress

Terminate HTTPS at your ingress and forward the full public origin, including `/docs/` and
`/api/`, to the same Praetor HTTP listener. The host binding defaults to `127.0.0.1:3000` and
can be set with `APP_BIND_ADDRESS` and `APP_PORT`. An ingress on the same container network
can reach `app:8080` directly. Keep the upstream HTTP port private.

Preserve the public `Host`, forward `X-Forwarded-Proto: https`, and allow streaming responses
without buffering. If Praetor should use forwarded client IPs, configure the ingress to replace
incoming forwarding headers and set `TRUST_PROXY` to a comma-separated list of the proxy peer
IPs or narrow CIDRs as seen by Praetor. The default `TRUST_PROXY=false` uses the peer address.
