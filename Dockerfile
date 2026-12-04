# syntax=docker/dockerfile:1
# ------------------------------------------------------------------------------
# Stage 1: install production dependencies
# ------------------------------------------------------------------------------
FROM node:26-alpine AS deps
WORKDIR /app

COPY package.json package-lock.json ./

RUN npm ci --omit=dev

# ------------------------------------------------------------------------------
# Stage 2: generate the test data
# ------------------------------------------------------------------------------
FROM node:26-alpine AS data
WORKDIR /app

# Number of orders to generate. Override at build time:
#   docker build --build-arg ORDER_COUNT=5000000 ...
# 1,000,000 rows is ~147 MB; 5,000,000 rows is ~733 MB (and so is the image layer).
ARG ORDER_COUNT=1000000

COPY package.json ./
COPY data/generate.ts ./data/
RUN node data/generate.ts ${ORDER_COUNT}

# ------------------------------------------------------------------------------
# Stage 3: the image we actually run
# ------------------------------------------------------------------------------
FROM node:26-alpine

ENV NODE_ENV=production \
    PORT=3000 \
    PM2_INSTANCES=4 \
    AUTH_WORKER_POOL_SIZE=2 \
    PM2_LOG_FILES=false \
    PATH=/app/node_modules/.bin:$PATH

WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=data /app/data/orders.ndjson ./data/orders.ndjson

COPY package.json ecosystem.config.cjs server.ts serverConfig.ts ./
COPY src ./src

# Don't run as root. The official Node images ship a "node" user (uid 1000).
# The app only reads its files, so they can stay owned by root. PM2 writes its state
# to /home/node/.pm2, which the node user owns.
USER node

EXPOSE 3000

# Docker runs this command every 10 s inside the container and marks the container
# "healthy" or "unhealthy" (see "docker ps"). /healthz returns 200 normally and 503
# while shutting down. wget is the small BusyBox version that comes with Alpine.
# --start-period gives PM2 time to start all instances before failures count.
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/healthz" || exit 1

CMD ["pm2-runtime", "ecosystem.config.cjs"]
