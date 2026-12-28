# syntax=docker/dockerfile:1

# ---- build: compile TypeScript with the full dependency set ---------------
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ---- runtime: production dependencies and compiled code only --------------
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist

# The image never runs as root.
USER node

EXPOSE 3000

# /health answers 200 when the database is reachable, 503 when it is not.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/health" >/dev/null 2>&1 || exit 1

# `node` directly, not `npm start`: signals reach the process, so a stop is graceful.
CMD ["node", "dist/server.js"]
