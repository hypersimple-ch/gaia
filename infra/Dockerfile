FROM node:22-alpine AS workspace
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/provisioning/package.json packages/provisioning/package.json
COPY packages/ui/package.json packages/ui/package.json
RUN corepack enable && corepack install

FROM workspace AS dev-deps
RUN pnpm --filter '@gaia/backend...' --filter '@gaia/web...' install --frozen-lockfile

FROM dev-deps AS sources
COPY packages/provisioning/src/ packages/provisioning/src/

FROM sources AS backend-build
COPY apps/backend/ apps/backend/
RUN pnpm --filter @gaia/backend build

FROM sources AS web-build
COPY apps/web/ apps/web/
COPY packages/ui/ packages/ui/
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @gaia/web build

FROM sources AS tenant-dev
COPY apps/backend/ apps/backend/
COPY apps/web/ apps/web/
COPY packages/ui/ packages/ui/

FROM workspace AS production-deps
RUN pnpm --filter '@gaia/backend...' --filter '@gaia/web...' install --prod --frozen-lockfile

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=production-deps /app/ ./
COPY --from=sources /app/packages/provisioning/src packages/provisioning/src
COPY --chown=node:node --from=backend-build /app/apps/backend/dist apps/backend/dist
COPY --chown=node:node --from=web-build /app/apps/web/.next apps/web/.next
COPY --chown=node:node --from=web-build /app/apps/web/public apps/web/public
COPY --chown=node:node --from=web-build /app/packages/ui/public packages/ui/public
USER node
