FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/provider/package.json apps/provider/package.json
COPY packages/provisioning/ packages/provisioning/
RUN npm ci --workspace @gaia/backend --workspace @gaia/web
COPY apps/backend/ apps/backend/
COPY apps/web/ apps/web/
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build --workspace @gaia/backend && npm run build --workspace @gaia/web

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/apps/backend/package.json apps/backend/package.json
COPY --from=build /app/apps/web/package.json apps/web/package.json
COPY --from=build /app/apps/provider/package.json apps/provider/package.json
COPY --from=build /app/packages/provisioning/ packages/provisioning/
RUN npm ci --omit=dev --workspace @gaia/backend --workspace @gaia/web && npm cache clean --force
COPY --chown=node:node --from=build /app/apps/backend/dist apps/backend/dist
COPY --chown=node:node --from=build /app/apps/web/.next apps/web/.next
COPY --chown=node:node --from=build /app/apps/web/public apps/web/public
USER node
