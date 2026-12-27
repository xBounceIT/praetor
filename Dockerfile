# syntax=docker/dockerfile:1.29

# Install frontend and documentation dependencies from the manifests only.
FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS frontend-deps
WORKDIR /temp
COPY package.json bun.lock ./
RUN --mount=type=cache,id=praetor-spa-deps,target=/var/cache/bun,sharing=locked \
    BUN_INSTALL_CACHE_DIR=/var/cache/bun HUSKY=0 bun install --frozen-lockfile \
    && mkdir -p node_modules/.vite node_modules/.vite-temp

# User docs have no dependency on application source or Vite build arguments.
FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS docs-builder
WORKDIR /app
COPY package.json ./
COPY docs-site/ ./docs-site/
ENV NODE_ENV=production
# Astro keeps its generated files under the docs root.
RUN --mount=type=bind,from=frontend-deps,source=/temp/node_modules,target=/app/node_modules \
    bun run docs:user

# Build and smoke-test the SPA without rebuilding the user docs.
FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS builder
WORKDIR /app
COPY --exclude=docs-site --exclude=server --exclude=docker-compose.yml . .
COPY server/package.json ./server/package.json
COPY server/utils/supplierDetails.ts ./server/utils/
COPY server/utils/actionCatalog.ts ./server/utils/actionCatalog.ts
COPY server/utils/billing.ts server/utils/client-line-pricing.ts server/utils/cost-unit.ts server/utils/invoice-math.ts server/utils/duration-unit.ts server/utils/pricing-semantics.ts server/utils/parse.ts server/utils/packageGroup.ts server/utils/catalogLimits.ts server/utils/clientLimits.ts server/utils/client-address.ts ./server/utils/

ARG RELEASE_TAG
ENV VITE_API_URL=/api
ENV NODE_ENV=production
# Vite writes its bundled config and build lock to these temporary directories.
RUN --mount=type=bind,from=frontend-deps,source=/temp/node_modules,target=/app/node_modules \
    --mount=type=tmpfs,target=/app/node_modules/.vite \
    --mount=type=tmpfs,target=/app/node_modules/.vite-temp \
    bun scripts/stamp-release-version.mjs && bun run vite build && bun scripts/verify-production-build.mjs dist

# Install the API dependencies independently of the SPA and docs.
FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS server-deps
WORKDIR /temp
COPY server/package.json server/bun.lock ./
RUN --mount=type=cache,id=praetor-server-deps,target=/var/cache/bun,sharing=locked \
    BUN_INSTALL_CACHE_DIR=/var/cache/bun bun install --frozen-lockfile

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS release
WORKDIR /app/server
ENV NODE_ENV=production UPLOAD_PATH=/app/uploads

# New volumes inherit the ownership and permissions of their mount directories.
RUN mkdir -p /app/uploads && chown bun:bun /app/uploads \
    && install -d -m 0700 -o bun -g bun /app/server/.development-secrets

COPY --link --from=server-deps /temp/node_modules node_modules
# Server sources and public assets can retain the checkout's restrictive modes.
COPY --link --exclude=package.json --chmod=u=rwX,go=rX server/ ./
COPY --link --from=builder --chmod=644 /app/server/package.json ./
COPY --link --from=builder --chmod=u=rwX,go=rX /app/dist/ /app/dist/
COPY --link --from=docs-builder --chmod=u=rwX,go=rX /app/docs-site/dist/ /app/dist/docs/

USER bun
EXPOSE 8080
CMD ["bun", "run", "start"]
