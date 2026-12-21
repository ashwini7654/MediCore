FROM node:22-alpine AS base
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
COPY services/api/package.json ./services/api/package.json
COPY apps/web/package.json ./apps/web/package.json
RUN npm ci --workspace=@medicore/api --include-workspace-root

FROM deps AS builder
COPY services/api ./services/api
RUN npm run build --workspace=@medicore/api

FROM deps AS prod-deps
RUN npm prune --omit=dev --workspace=@medicore/api

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV API_PORT=4000
ENV API_HOST=0.0.0.0

RUN addgroup --system --gid 1001 medicore \
  && adduser --system --uid 1001 medicore

COPY --from=prod-deps --chown=medicore:medicore /app/node_modules ./node_modules
COPY --from=builder --chown=medicore:medicore /app/services/api/package.json ./package.json
COPY --from=builder --chown=medicore:medicore /app/services/api/dist ./dist
COPY --from=builder --chown=medicore:medicore /app/services/api/src/db/migrations ./dist/db/migrations

USER medicore
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server.js"]
