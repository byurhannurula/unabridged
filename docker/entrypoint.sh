#!/bin/sh
# Docker creates a missing bind-mount folder (like ./unabridged-data) as root, which the app user
# cannot write. As root, hand DATA_DIR to PUID:PGID, then drop to that user.
set -eu

if [ "$(id -u)" = "0" ]; then
  PUID=${PUID:-1000}
  PGID=${PGID:-1000}
  mkdir -p "$DATA_DIR"
  # Only on a mismatch, so a large data folder is not walked on every start.
  if [ "$(stat -c %u:%g "$DATA_DIR")" != "$PUID:$PGID" ]; then
    chown -R "$PUID:$PGID" "$DATA_DIR"
  fi
  exec su-exec "$PUID:$PGID" "$@"
fi

exec "$@"
