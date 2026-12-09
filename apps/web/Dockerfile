# Production image for the Reiy Finance web app / BFF (Next.js standalone output).
#
# Build from the repository root (the build needs the whole npm workspace):
#
#   docker build -f apps/web/Dockerfile -t reiy-web .
#
# Behind a TLS-intercepting proxy, pass its CA bundle as a build secret. It is used only by the
# `npm ci` and `next build` steps and never lands in an image layer:
#
#   docker build -f apps/web/Dockerfile --secret id=extra_ca,src=/path/to/ca.pem -t reiy-web .
#
# The `deps` stage (full workspace node_modules, dev dependencies included) is also used by
# docker-compose.e2e.yml to run the end-to-end suite.

ARG NODE_IMAGE=node:22-alpine

# -----------------------------------------------------------------------------
# manifests: only package.json files and the lockfile, so `npm ci` stays cached
# until dependencies change (not on every source edit).
# -----------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS manifests
WORKDIR /src
COPY . .
RUN mkdir -p /out \
  && find . -name package.json -not -path '*/node_modules/*' \
    -exec sh -c 'mkdir -p "/out/$(dirname "$1")" && cp "$1" "/out/$1"' _ {} \; \
  && cp package-lock.json /out/package-lock.json

# -----------------------------------------------------------------------------
# deps: install every workspace from the lockfile.
# -----------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=manifests /out/ ./
RUN --mount=type=cache,target=/root/.npm \
  --mount=type=secret,id=extra_ca,required=false \
  if [ -s /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi \
  && npm ci --no-audit --no-fund

# -----------------------------------------------------------------------------
# build: compile the Next.js app into .next/standalone.
# -----------------------------------------------------------------------------
FROM deps AS build
COPY . .
# next/font downloads Google Fonts at build time, so the optional CA is needed here too.
# ESLint runs in CI (`npm run lint`); the image build still type-checks.
RUN --mount=type=secret,id=extra_ca,required=false \
  if [ -s /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi \
  && npm run build -w @reiy/web -- --no-lint

# -----------------------------------------------------------------------------
# runner: minimal production image, non-root.
# -----------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production \
  NEXT_TELEMETRY_DISABLED=1 \
  PORT=3000 \
  HOSTNAME=0.0.0.0

# outputFileTracingRoot is the repo root, so the standalone tree mirrors the monorepo layout and
# the server entry point is apps/web/server.js.
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /app/apps/web/public ./apps/web/public

USER node
EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/api/health" || exit 1

CMD ["node", "apps/web/server.js"]
