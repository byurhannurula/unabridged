# syntax=docker/dockerfile:1

FROM node:24-alpine AS build
WORKDIR /app
# pnpm version comes from the packageManager field; LEFTHOOK=0 skips git hook setup.
ENV LEFTHOOK=0
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile
COPY . .
RUN pnpm run build

# The server is bundled into one file, so the runtime image needs no node_modules.
FROM node:24-alpine
LABEL org.opencontainers.image.title="Unabridged" \
      org.opencontainers.image.description="Self-hosted full-text RSS for any feed reader" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.source="https://github.com/byurhannurula/unabridged"
ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data \
    WEB_DIR=/app/web
WORKDIR /app
# Starts as root only to fix /data ownership, then runs the app as PUID:PGID (default 1000, the node user).
RUN apk add --no-cache su-exec && mkdir -p /data && chown node:node /data
COPY --from=build /app/dist/server/index.js ./server.js
COPY --from=build /app/dist/web ./web
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/entrypoint.sh
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=5s --start-period=10s \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-8080}/healthz" || exit 1
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["node", "--max-old-space-size=192", "server.js"]
