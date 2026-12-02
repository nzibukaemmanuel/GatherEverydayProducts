# syntax=docker/dockerfile:1

# ---- 1. Build the Angular client ----
FROM node:24-bookworm-slim AS client
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY angular.json tsconfig.json tsconfig.app.json ./
COPY src ./src
RUN npx ng build

# ---- 2. Build the API ----
FROM node:24-bookworm-slim AS server
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
# --ignore-scripts: the only native module is better-sqlite3, a dev-only dependency used by the
# one-off SQLite migration script, so there is nothing to compile here.
RUN npm ci --ignore-scripts
COPY server/tsconfig.json ./
COPY server/src ./src
RUN npm run build && npm prune --omit=dev

# ---- 3. Small runtime image ----
FROM node:24-bookworm-slim
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY --from=server /app/server/node_modules ./server/node_modules
COPY --from=server /app/server/dist ./server/dist
COPY server/package.json ./server/package.json
COPY --from=client /app/dist/gather-ecommerce ./dist/gather-ecommerce
USER node
EXPOSE 3000
# The image is stateless: data lives in Postgres (DATABASE_URL) and photos in S3 (S3_*).
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/dist/index.js"]
