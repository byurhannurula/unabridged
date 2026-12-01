#!/bin/sh
# Usage: scripts/bench.sh [feeds]  -- run the built server against local fixture sites and print memory.
# Nothing leaves this machine: the feeds and pages come from scripts/fixture-server.ts. Run `pnpm build` first.
set -eu
FEEDS=${1:-8}
APP_PORT=8099
FIXTURE_PORT=8098
DATA=$(mktemp -d)

node scripts/fixture-server.ts "$FIXTURE_PORT" >/dev/null &
FIXTURE_PID=$!
PORT=$APP_PORT DATA_DIR=$DATA ALLOW_PRIVATE_HOSTS=127.0.0.1 SITE_CONFIG_UPDATE_HOURS=0 PER_HOST_DELAY_MS=0 node dist/server/index.js >/dev/null &
APP_PID=$!
trap 'kill $FIXTURE_PID $APP_PID 2>/dev/null; wait 2>/dev/null; rm -rf "$DATA"' EXIT

until curl -fs "http://127.0.0.1:$APP_PORT/api/stats" >/dev/null 2>&1; do sleep 0.2; done

i=1
while [ "$i" -le "$FEEDS" ]; do
  u="http://127.0.0.1:$FIXTURE_PORT/feeds/$i.xml"
  e=$(node -e 'console.log(encodeURIComponent(process.argv[1]))' "$u")
  curl -s -o /dev/null -w "%{http_code} %{time_total}s  $u\n" -m 120 "http://127.0.0.1:$APP_PORT/makefulltextfeed.php?url=$e&max=20"
  i=$((i + 1))
done

curl -s "http://127.0.0.1:$APP_PORT/api/stats" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.articles24h, "rss MB", Math.round(j.memory.rss/1e6), "heap MB", Math.round(j.memory.heapUsed/1e6))})'
