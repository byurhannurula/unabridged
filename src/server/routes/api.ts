import { Hono } from 'hono';
import { db, type FeedRow, type FetchRow } from '../db.ts';
import { extractArticle } from '../extract/extractor.ts';
import { parseSiteConfig } from '../siteconfig/parse.ts';
import {
  deleteCustomConfig,
  listConfigs,
  readConfig,
  resolveConfig,
  siteConfigStatus,
  updateSiteConfigs,
  writeCustomConfig,
} from '../siteconfig/store.ts';
import { keyMatches } from '../auth.ts';
import { extractAndStore } from '../service/articles.ts';
import { buildFullTextFeed } from '../service/feeds.ts';
import { normalizeUrl, parseOptions, RequestError, storedOptions, type FeedOptions } from '../service/options.ts';
import { failedArticleUrls, getArticle } from '../store/articles.ts';
import { getFeed, setFeedOptions } from '../store/feeds.ts';

export const api = new Hono();

const startedAt = Date.now();

api.use('*', async (c, next) => {
  if (!keyMatches(c.req.header('x-api-key'))) return c.json({ error: 'Invalid API key' }, 401);
  await next();
});

api.onError((error, c) =>
  c.json({ error: error.message }, error instanceof RequestError ? (error.status as 400) : 500),
);

type FeedSummary = Omit<FeedRow, 'snapshot' | 'etag' | 'last_modified' | 'options'> & {
  options: FeedOptions;
  recent: { status: string; started_at: number; items_failed: number }[];
  articles: { ok: number; failed: number };
};

function summarize(row: FeedRow): FeedSummary {
  const { snapshot: _s, etag: _e, last_modified: _l, ...rest } = row;
  const recent = db
    .prepare('SELECT status, started_at, items_failed FROM fetches WHERE feed_id = ? ORDER BY started_at DESC LIMIT 24')
    .all(row.id) as FeedSummary['recent'];
  const counts = db
    .prepare(`SELECT SUM(status = 'ok') AS ok, SUM(status = 'failed') AS failed FROM articles WHERE feed_id = ?`)
    .get(row.id) as { ok: number | null; failed: number | null };
  return {
    ...rest,
    options: storedOptions(row.options),
    recent: recent.toReversed(),
    articles: { ok: counts.ok ?? 0, failed: counts.failed ?? 0 },
  };
}

api.get('/stats', (c) => {
  const dayAgo = Date.now() - 86_400_000;
  const fetches = db
    .prepare(
      `SELECT COUNT(*) AS total, SUM(status IN ('ok','not_modified')) AS ok, SUM(status = 'stale') AS stale, SUM(status = 'error') AS error FROM fetches WHERE started_at > ?`,
    )
    .get(dayAgo) as Record<string, number | null>;
  const articles = db
    .prepare(
      `SELECT COUNT(*) AS total, SUM(status = 'ok') AS ok, SUM(status = 'failed') AS failed, SUM(method = 'siteconfig') AS siteconfig, SUM(method = 'readability') AS readability, SUM(method = 'feed') AS feed FROM articles WHERE fetched_at > ?`,
    )
    .get(dayAgo) as Record<string, number | null>;
  const feeds = db
    .prepare(
      `SELECT COUNT(*) AS total, SUM(last_status = 'ok') AS ok, SUM(last_status = 'stale') AS stale, SUM(last_status = 'error') AS error FROM feeds`,
    )
    .get() as Record<string, number | null>;
  const memory = process.memoryUsage();
  return c.json({
    feeds,
    fetches24h: fetches,
    articles24h: articles,
    memory: { rss: memory.rss, heapUsed: memory.heapUsed },
    uptimeMs: Date.now() - startedAt,
    rules: siteConfigStatus(),
    version: process.env.npm_package_version ?? '0.1.0',
  });
});

api.get('/feeds', (c) => {
  const rows = db.prepare('SELECT * FROM feeds ORDER BY COALESCE(title, url) COLLATE NOCASE').all() as FeedRow[];
  return c.json(rows.map(summarize));
});

api.post('/feeds', async (c) => {
  const body = (await c.req.json()) as {
    url: string;
    max?: number;
    links?: string;
    exclude?: boolean;
    summary?: boolean;
  };
  const options = parseOptions({
    max: String(body.max ?? ''),
    links: body.links,
    exc: body.exclude ? '1' : '',
    summary: body.summary ? '1' : '',
  });
  const url = normalizeUrl(body.url);
  await buildFullTextFeed(url, options, url, 'manual');
  const row = db.prepare('SELECT * FROM feeds WHERE url = ?').get(url) as FeedRow;
  setFeedOptions(row.id, options);
  return c.json(summarize({ ...row, options: JSON.stringify(options) }));
});

function feedById(id: string): FeedRow | undefined {
  return getFeed(Number(id));
}

api.get('/feeds/:id', (c) => {
  const row = feedById(c.req.param('id'));
  if (!row) return c.json({ error: 'Feed not found' }, 404);
  const fetches = db
    .prepare('SELECT * FROM fetches WHERE feed_id = ? ORDER BY started_at DESC LIMIT 100')
    .all(row.id) as FetchRow[];
  const articles = db
    .prepare(
      `SELECT url, title, author, published, method, rule_file, status, error, http_status, word_count, pages, fetched_at, duration_ms, attempts, next_retry_at
       FROM articles WHERE feed_id = ? ORDER BY fetched_at DESC LIMIT 200`,
    )
    .all(row.id);
  return c.json({ feed: summarize(row), fetches, articles });
});

api.post('/feeds/:id/refresh', async (c) => {
  const row = feedById(c.req.param('id'));
  if (!row) return c.json({ error: 'Feed not found' }, 404);
  const output = await buildFullTextFeed(row.url, storedOptions(row.options), row.url, 'manual');
  return c.json({ items: output.items.length });
});

api.post('/feeds/:id/retry-failed', async (c) => {
  const row = feedById(c.req.param('id'));
  if (!row) return c.json({ error: 'Feed not found' }, 404);
  const results = await Promise.all(failedArticleUrls(row.id).map((url) => extractAndStore({ url, feedId: row.id })));
  return c.json({ retried: results.length, ok: results.filter((r) => r.status === 'ok').length });
});

api.delete('/feeds/:id', (c) => {
  db.prepare('DELETE FROM feeds WHERE id = ?').run(Number(c.req.param('id')));
  return c.json({ ok: true });
});

api.get('/fetches', (c) => {
  const rows = db
    .prepare(
      `SELECT f.*, feeds.title AS feed_title, feeds.url AS feed_url FROM fetches f JOIN feeds ON feeds.id = f.feed_id
       ORDER BY f.started_at DESC LIMIT 200`,
    )
    .all();
  return c.json(rows);
});

api.get('/article', (c) => {
  const row = getArticle(c.req.query('url') ?? '');
  if (!row) return c.json({ error: 'Article not found' }, 404);
  return c.json(row);
});

api.post('/article/retry', async (c) => {
  const { url } = (await c.req.json()) as { url: string };
  const existing = getArticle(url);
  return c.json(await extractAndStore({ url, feedId: existing?.feed_id ?? null, feedTitle: existing?.title ?? null }));
});

api.post('/extract', async (c) => {
  const body = (await c.req.json()) as { url: string; rules?: string };
  const url = normalizeUrl(body.url);
  const ruleOverride = body.rules?.trim() ? parseSiteConfig(body.rules) : undefined;
  return c.json(await extractArticle({ url, ruleOverride }));
});

api.get('/rules', (c) => {
  const q = c.req.query('q') ?? '';
  const custom = listConfigs('custom', q);
  const standard = listConfigs('standard', q).slice(0, 300);
  return c.json({ custom, standard, status: siteConfigStatus() });
});

api.get('/rules/match', (c) => {
  const url = c.req.query('url') ?? '';
  const resolved = resolveConfig(normalizeUrl(url));
  return c.json({ files: resolved?.files ?? [] });
});

api.get('/rules/:source/:name', (c) => {
  const source = c.req.param('source') === 'custom' ? 'custom' : 'standard';
  const body = readConfig(source, c.req.param('name'));
  if (body === null) return c.json({ error: 'Rule file not found' }, 404);
  return c.json({ source, name: c.req.param('name'), body });
});

api.put('/rules/custom/:name', async (c) => {
  const { body } = (await c.req.json()) as { body: string };
  writeCustomConfig(c.req.param('name'), body);
  return c.json({ ok: true });
});

api.delete('/rules/custom/:name', (c) => {
  deleteCustomConfig(c.req.param('name'));
  return c.json({ ok: true });
});

api.post('/rules/update', async (c) => {
  return c.json(await updateSiteConfigs());
});
