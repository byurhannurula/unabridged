#!/bin/sh
# Usage: scripts/bench.sh <port>  -- hits a set of public feeds and prints memory.
PORT=${1:-8099}
for u in "sec://www.theregister.com/software/headlines.atom" "https://feeds.arstechnica.com/arstechnica/technology-lab" "https://www.bleepingcomputer.com/feed/" "https://rss.slashdot.org/Slashdot/slashdotMain" "https://thenextweb.com/feed" "https://lemmy.world/feeds/c/technology.xml?sort=Active" "https://blog.codinghorror.com/rss/" "https://addyosmani.com/rss.xml"; do
  e=$(node -e 'console.log(encodeURIComponent(process.argv[1]))' "$u")
  curl -s -o /dev/null -w "%{http_code} %{time_total}s  $u\n" -m 60 "http://localhost:$PORT/makefulltextfeed.php?url=$e&max=20"
done
curl -s "http://localhost:$PORT/api/stats" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.articles24h, "rss MB", Math.round(j.memory.rss/1e6), "heap MB", Math.round(j.memory.heapUsed/1e6))})'
