# syntax=docker/dockerfile:1

# ============================================================
# Base — node + pnpm + turbo.
# ============================================================
FROM node:26.15.1-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS base

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME/bin:$PATH"
ENV TURBO_TELEMETRY_DISABLED=1
ENV NODE_OPTIONS=--max_old_space_size=4096

WORKDIR /app

# Single source of truth for the pnpm version is package.json's
# "packageManager" field — read it instead of hardcoding it here.
COPY package.json ./

RUN apt-get update \
  && apt-get install -y --no-install-recommends curl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && PNPM_VERSION="$(sed -n 's/.*"packageManager": *"pnpm@\([0-9][0-9.]*\).*/\1/p' package.json)" \
  && curl -fsSL https://get.pnpm.io/install.sh | env PNPM_VERSION="$PNPM_VERSION" SHELL=/bin/sh ENV="$HOME/.shrc" sh - \
  && npm install -g turbo

# ============================================================
# Pruner — extract only what @repo/web and its deps need
# ============================================================
FROM base AS pruner

COPY . .
RUN turbo prune @repo/web --docker

# ============================================================
# Builder — install deps then build
# ============================================================
FROM base AS builder

# Install deps from the pruned lockfile (cached layer)
COPY --from=pruner /app/out/json .
RUN --mount=type=cache,id=pnpm,target=/var/cache/pnpm pnpm install --frozen-lockfile --store-dir /var/cache/pnpm

# Copy source and build
COPY --from=pruner /app/out/full .
ARG APP_VERSION
ENV NODE_ENV=production
ENV VITE_APP_VERSION=$APP_VERSION
# The runner is Bun. node-server output only traces files for the "node"
# export condition, so packages with a "bun" export would be missing.
ENV NITRO_PRESET=bun
# postinstall ran `nuxt prepare` before app/ existed; nuxt build reuses those stale tsconfigs.
RUN rm -rf apps/web/.nuxt && pnpm turbo build --filter=@repo/web

# ============================================================
# Runner — Bun distroless runs Nitro's node-server output; only
# .output is needed. Numeric UID: distroless has no user 1001, but
# prod runs as 1001.
# ============================================================
FROM oven/bun:1.5.0-distroless@sha256:68cb4fac8a13b70a8f4921ef471fef7978959debf5b7381210665a873b354df2 AS runner

WORKDIR /app

COPY --from=builder --chown=1001:1001 /app/apps/web/.output ./.output
COPY --from=builder --chown=1001:1001 /app/apps/web/docker-entry.mjs ./.output/docker-entry.mjs

USER 1001:1001

ENV NODE_ENV=production
ENV NITRO_HOST=0.0.0.0
ENV NITRO_PORT=3000

EXPOSE 3000

# Exec form with a fetch: distroless has no shell and no wget.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["bun", "-e", "fetch(`http://localhost:${process.env.NITRO_PORT}/`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

ENTRYPOINT []
CMD ["bun", ".output/docker-entry.mjs"]
