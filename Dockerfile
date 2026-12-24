# syntax=docker/dockerfile:1.7
# ---- build ----
FROM oven/bun:1.5.0-alpine AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY web/package.json web/
RUN bun install --frozen-lockfile
COPY . .
ARG APP_VERSION=dev
ENV APP_VERSION=${APP_VERSION}
RUN bun run build

# ---- runtime ----
FROM oven/bun:1.5.0-alpine AS runtime
ARG APP_VERSION=dev
ARG GIT_SHA=local
ARG BUILD_TIME
LABEL org.opencontainers.image.title="bahtech-clientes" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${GIT_SHA}" \
      org.opencontainers.image.created="${BUILD_TIME}"
# A imagem base atrasa os patches do Alpine (openssl, busybox): aplica antes de rodar.
RUN apk upgrade --no-cache
ENV NODE_ENV=production APP_VERSION=${APP_VERSION} GIT_SHA=${GIT_SHA} BUILD_TIME=${BUILD_TIME} PORT=8080
WORKDIR /app
# Só o bundle, as migrações e os assets: sem node_modules, sem código-fonte.
COPY --from=build --chown=bun:bun /app/dist ./dist
COPY --from=build --chown=bun:bun /app/web/dist ./web/dist
COPY --from=build --chown=bun:bun /app/db ./db
USER bun
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/health >/dev/null || exit 1
CMD ["bun", "dist/index.js"]
