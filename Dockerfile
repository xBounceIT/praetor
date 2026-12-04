# syntax=docker/dockerfile:1.19

# Install frontend and documentation dependencies from the manifests only.
FROM oven/bun:1.3.14@sha256:e10577f0db68676a7024391c6e5cb4b879ebd17188ab750cf10024a6d700e5c4 AS install
WORKDIR /temp
COPY package.json bun.lock ./
RUN --mount=type=cache,id=praetor-frontend-bun,target=/var/cache/bun,sharing=locked \
    BUN_INSTALL_CACHE_DIR=/var/cache/bun HUSKY=0 bun install --frozen-lockfile

# User docs have no dependency on application source or Vite build arguments.
FROM oven/bun:1.3.14@sha256:e10577f0db68676a7024391c6e5cb4b879ebd17188ab750cf10024a6d700e5c4 AS docs-builder
WORKDIR /app
COPY --from=install /temp/node_modules node_modules
COPY package.json ./
COPY docs-site/ ./docs-site/
ENV NODE_ENV=production
RUN bun run docs:user

# Build and smoke-test the SPA without rebuilding the user docs.
FROM oven/bun:1.3.14@sha256:e10577f0db68676a7024391c6e5cb4b879ebd17188ab750cf10024a6d700e5c4 AS builder
WORKDIR /app
COPY --from=install /temp/node_modules node_modules
COPY --exclude=docs-site --exclude=Caddyfile --exclude=docker-entrypoint.sh --exclude=docker-compose.yml . .

ARG VITE_API_URL=http://localhost:3001/api
ENV VITE_API_URL=$VITE_API_URL

ARG APP_VERSION
ENV VITE_APP_VERSION=$APP_VERSION

ENV NODE_ENV=production
RUN bun run vite build && bun scripts/verify-production-build.mjs dist

# The bun-app target takes the backend image from the same source revision as a named context.
FROM scratch AS praetor-backend-base

# bun-app: Serve the production SPA, docs, and API with the existing Bun backend.
FROM praetor-backend-base AS bun-app
RUN test -r /app/index.ts && bun --version
ENV PRAETOR_STATIC_ROOT=/srv PORT=8080
COPY --link --from=builder /app/dist/ /srv/
COPY --link --from=docs-builder /app/docs-site/dist/ /srv/docs/
EXPOSE 8080

# STAGE 3: Production with Caddy
FROM caddy:alpine@sha256:5f5c8640aae01df9654968d946d8f1a56c497f1dd5c5cda4cf95ab7c14d58648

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
