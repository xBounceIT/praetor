# syntax=docker/dockerfile:1.29

# Install frontend and documentation dependencies from the manifests only.
FROM oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18 AS install
WORKDIR /temp
COPY package.json bun.lock ./
RUN --mount=type=cache,id=praetor-frontend-bun,target=/var/cache/bun,sharing=locked \
    BUN_INSTALL_CACHE_DIR=/var/cache/bun HUSKY=0 bun install --frozen-lockfile

# User docs have no dependency on application source or Vite build arguments.
FROM oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18 AS docs-builder
WORKDIR /app
COPY --from=install /temp/node_modules node_modules
COPY package.json ./
COPY docs-site/ ./docs-site/
ENV NODE_ENV=production
RUN bun run docs:user

# Build and smoke-test the SPA without rebuilding the user docs.
FROM oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18 AS builder
WORKDIR /app
COPY --from=install /temp/node_modules node_modules
COPY --exclude=docs-site --exclude=Caddyfile --exclude=docker-entrypoint.sh --exclude=docker-compose.yml . .

ARG VITE_API_URL=http://localhost:3001/api
ENV VITE_API_URL=$VITE_API_URL

ARG APP_VERSION
ENV VITE_APP_VERSION=$APP_VERSION

ENV NODE_ENV=production
RUN bun run vite build && bun scripts/verify-production-build.mjs dist

# STAGE 3: Production with Caddy
FROM caddy:alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0

RUN addgroup -S -g 10001 praetor \
    && adduser -S -D -H -u 10001 -G praetor praetor

COPY Caddyfile /etc/caddy/Caddyfile
COPY docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod 0555 /docker-entrypoint.sh \
    && chown -R praetor:praetor /data /config \
    && chmod -R u=rwX,go= /data /config \
    && setcap -r /usr/bin/caddy

COPY --link --from=builder /app/dist/ /srv/
COPY --link --from=docs-builder /app/docs-site/dist/ /srv/docs/

USER praetor:praetor

EXPOSE 8080

ENTRYPOINT ["/docker-entrypoint.sh"]
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile"]
