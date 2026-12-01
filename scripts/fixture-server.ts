/**
 * Local stand-in for real sites, so benchmarks and screenshots put no load on anyone.
 * Serves /feeds/<n>.xml (summary-only RSS) and the article pages it links to.
 * Usage: node scripts/fixture-server.ts [port]
 */
import { createServer } from 'node:http';

const port = Number(process.argv[2] ?? 8098);
const base = `http://127.0.0.1:${port}`;
const ITEMS = 20;

const WORDS =
  'reader feed article server sqlite memory extract page rule site content paragraph source update cache fetch queue network image summary text'.split(
    ' ',
  );

// Deterministic, so two runs fetch identical pages and results compare.
function sentence(seed: number): string {
  const n = 8 + (seed % 9);
  const words = Array.from({ length: n }, (_, i) => WORDS[(seed * 7 + i * 13) % WORDS.length]);
  return `${words[0][0].toUpperCase()}${words.join(' ').slice(1)}.`;
}

function paragraph(seed: number): string {
  return Array.from({ length: 5 }, (_, i) => sentence(seed * 5 + i)).join(' ');
}

function article(site: number, item: number): string {
  const seed = site * 100 + item;
  const body = Array.from({ length: 12 }, (_, i) => `<p>${paragraph(seed + i)}</p>`).join('\n');
  return `<!doctype html><html lang="en"><head><title>Article ${item} of site ${site}</title></head><body>
<header><nav><a href="/">Home</a> <a href="/about">About</a> <a href="/archive">Archive</a></nav></header>
<main><article><h1>Article ${item} of site ${site}</h1><p class="byline">By Test Author</p>
${body}
</article></main>
<aside><h2>Related</h2><ul><li><a href="/x">Other post</a></li><li><a href="/y">Another post</a></li></ul></aside>
<footer>Fixture site ${site}</footer></body></html>`;
}

function feed(n: number): string {
  const items = Array.from({ length: ITEMS }, (_, i) => {
    const date = new Date(Date.UTC(2026, 0, 1) - i * 3_600_000).toUTCString();
    return `<item><title>Article ${i} of site ${n}</title><link>${base}/sites/${n}/articles/${i}</link>
<guid>${base}/sites/${n}/articles/${i}</guid><pubDate>${date}</pubDate><description>${sentence(n * 100 + i)}</description></item>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Fixture site ${n}</title>
<link>${base}/sites/${n}/</link><description>Summary-only test feed</description>
${items}
</channel></rss>`;
}

createServer((req, res) => {
  const path = new URL(req.url ?? '/', base).pathname;
  const feedMatch = /^\/feeds\/(\d+)\.xml$/.exec(path);
  const articleMatch = /^\/sites\/(\d+)\/articles\/(\d+)$/.exec(path);
  if (feedMatch) {
    res.writeHead(200, { 'content-type': 'application/rss+xml; charset=utf-8' }).end(feed(Number(feedMatch[1])));
  } else if (articleMatch) {
    res
      .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      .end(article(Number(articleMatch[1]), Number(articleMatch[2])));
  } else {
    res.writeHead(404).end('not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`fixtures on ${base}`));
