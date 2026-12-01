FROM node:22-alpine AS workspace
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/provisioning/ packages/provisioning/
COPY packages/ui/package.json packages/ui/package.json
RUN corepack enable && corepack install

FROM workspace AS build
RUN pnpm --filter '@gaia/backend...' --filter '@gaia/web...' install --frozen-lockfile
COPY apps/backend/ apps/backend/
COPY apps/web/ apps/web/
COPY packages/ui/ packages/ui/
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @gaia/backend build && pnpm --filter @gaia/web build

FROM workspace AS tenant-dev
RUN pnpm --filter '@gaia/backend...' --filter '@gaia/web...' install --frozen-lockfile
COPY apps/backend/ apps/backend/
COPY apps/web/ apps/web/
COPY packages/ui/ packages/ui/

FROM workspace AS production-deps
RUN pnpm --filter '@gaia/backend...' --filter '@gaia/web...' install --prod --frozen-lockfile

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=production-deps /app/ ./
COPY --chown=node:node --from=build /app/apps/backend/dist apps/backend/dist
COPY --chown=node:node --from=build /app/apps/web/.next apps/web/.next
COPY --chown=node:node --from=build /app/apps/web/public apps/web/public
COPY --chown=node:node --from=build /app/packages/ui/public packages/ui/public
USER node
