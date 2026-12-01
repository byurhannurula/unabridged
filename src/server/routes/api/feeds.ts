import { Hono } from 'hono';
import { sql, type FeedRow, type FetchRow } from '../../db.ts';
import { buildOpml, parseOpml, rewriteOpml, type ImportCandidate } from '../../feed/opml.ts';
import { baseUrl, readerUrl } from '../../links.ts';
import { extractAndStore } from '../../service/articles.ts';
import { serveFeed } from '../../service/feeds.ts';
import { probeFeed } from '../../service/probe.ts';
import { normalizeFilters, type FeedFilters } from '../../service/filters.ts';
import { normalizeUrl, parseOptions, storedOptions, type FeedOptions } from '../../service/options.ts';
import { resolveSource } from '../../sources/resolve.ts';
import { failedArticleUrls } from '../../store/articles.ts';
import {
  createFeed,
  deleteFeed,
  feedHealth,
  getFeed,
  getFeedByUrl,
  listFeeds,
  updateFeed,
  type FeedHealth,
  type FeedPatch,
} from '../../store/feeds.ts';

export const feeds = new Hono();

type FeedSummary = Omit<FeedRow, 'snapshot' | 'etag' | 'last_modified' | 'options'> & {
  options: FeedOptions;
  displayName: string;
  readerUrl: string;
  recent: { status: string; started_at: number; items_failed: number }[];
  articles: { ok: number; failed: number };
  health: FeedHealth;
};

function summarize(row: FeedRow, base: string): FeedSummary {
  const { snapshot: _s, etag: _e, last_modified: _l, ...rest } = row;
  const recent = sql(
    'SELECT status, started_at, items_failed FROM fetches WHERE feed_id = ? ORDER BY started_at DESC LIMIT 24',
  ).all(row.id) as FeedSummary['recent'];
  const counts = sql(
    `SELECT SUM(status = 'ok') AS ok, SUM(status = 'failed') AS failed FROM articles WHERE feed_id = ?`,
  ).get(row.id) as { ok: number | null; failed: number | null };
  return {
    ...rest,
    options: storedOptions(row.options),
    displayName: row.name ?? row.title ?? row.url,
    readerUrl: readerUrl(row, base),
    recent: recent.toReversed(),
    articles: { ok: counts.ok ?? 0, failed: counts.failed ?? 0 },
    health: feedHealth(row.id),
  };
}

type OptionsBody = {
  max?: number;
  links?: string;
  exclude?: boolean;
  summary?: boolean;
  filters?: Partial<FeedFilters>;
};

function optionsFrom(body: OptionsBody): FeedOptions {
  const options = parseOptions({
    max: String(body.max ?? ''),
    links: body.links,
    exc: body.exclude ? '1' : '',
    summary: body.summary ? '1' : '',
  });
  return { ...options, filters: normalizeFilters(body.filters) };
}

function feedOr404(id: string): FeedRow {
  const feed = getFeed(Number(id));
  if (!feed) throw new NotFound('Feed not found');
  return feed;
}

export class NotFound extends Error {}

feeds.get('/', (c) => {
  const base = baseUrl(c.req.url);
  return c.json(listFeeds().map((row) => summarize(row, base)));
});

feeds.post('/', async (c) => {
  const body = (await c.req.json()) as OptionsBody & { url: string; name?: string; title?: string | null };
  const feed = createFeed(
    normalizeUrl(body.url),
    optionsFrom(body),
    body.name?.trim() || null,
    body.title?.trim() || null,
  );
  // Fetch once so the title, slug and first articles are ready; a failure still leaves the feed listed.
  await serveFeed(feed, feed.url, 'manual').catch(() => null);
  return c.json(summarize(getFeed(feed.id)!, baseUrl(c.req.url)), 201);
});

feeds.get('/:id{[0-9]+}', (c) => {
  const row = feedOr404(c.req.param('id'));
  const fetches = sql('SELECT * FROM fetches WHERE feed_id = ? ORDER BY started_at DESC LIMIT 100').all(
    row.id,
  ) as FetchRow[];
  const articles = sql(
    `SELECT url, title, author, published, method, rule_file, status, error, http_status, word_count, pages,
              fetched_at, duration_ms, attempts, next_retry_at
       FROM articles WHERE feed_id = ? ORDER BY fetched_at DESC LIMIT 200`,
  ).all(row.id);
  return c.json({ feed: summarize(row, baseUrl(c.req.url)), fetches, articles });
});

feeds.patch('/:id', async (c) => {
  const row = feedOr404(c.req.param('id'));
  const body = (await c.req.json()) as OptionsBody & { url?: string; slug?: string; name?: string | null };
  const patch: FeedPatch = {};
  if (body.url !== undefined) patch.url = normalizeUrl(body.url);
  if (body.slug !== undefined) patch.slug = body.slug.trim().toLowerCase();
  if (body.name !== undefined) patch.name = body.name;
  const optionKeys = ['max', 'links', 'exclude', 'summary', 'filters'] as const;
  if (optionKeys.some((key) => body[key] !== undefined)) {
    patch.options = optionsFrom({ ...storedOptions(row.options), ...body });
  }
  return c.json(summarize(updateFeed(row.id, patch), baseUrl(c.req.url)));
});

feeds.post('/:id/refresh', async (c) => {
  const row = feedOr404(c.req.param('id'));
  const output = await serveFeed(row, row.url, 'manual');
  return c.json({ items: output.items.length });
});

feeds.post('/:id/retry-failed', async (c) => {
  const row = feedOr404(c.req.param('id'));
  const results = await Promise.all(failedArticleUrls(row.id).map((url) => extractAndStore({ url, feedId: row.id })));
  return c.json({ retried: results.length, ok: results.filter((r) => r.status === 'ok').length });
});

feeds.delete('/:id', (c) => {
  deleteFeed(Number(c.req.param('id')));
  return c.json({ ok: true });
});

export type ImportResult = {
  title: string | null;
  source: string;
  /** full-text: the feed already carries whole articles, so the file keeps pointing at the source. */
  status: 'added' | 'exists' | 'skipped' | 'failed' | 'full-text';
  slug?: string;
  /** The address the rewritten OPML uses for this feed. */
  address?: string;
  error?: string;
};

type ImportBody = { opml: string; check?: boolean; keepFullText?: boolean };

type ImportContext = {
  base: string;
  own: URL;
  check: boolean;
  keepFullText: boolean;
  /** Address in the file -> address to write back. */
  replace: Map<string, string>;
};

async function importEntry(entry: ImportCandidate, ctx: ImportContext): Promise<ImportResult> {
  const result: ImportResult = { title: entry.title, source: entry.source, status: 'skipped' };
  const source = new URL(entry.source);
  if (source.host === ctx.own.host && source.pathname.startsWith('/f/')) return result;
  const existing = getFeedByUrl(entry.source);
  if (existing) {
    result.status = 'exists';
    result.slug = existing.slug;
    result.address = readerUrl(existing, ctx.base);
    ctx.replace.set(entry.original, result.address);
    return result;
  }
  if (ctx.check) {
    const probe = await probeFeed(entry.source);
    if (!probe.ok) {
      result.status = 'failed';
      result.error = probe.error;
      return result;
    }
    if (probe.fullText && ctx.keepFullText) {
      // An old full-text wrapper is no longer needed; point straight at the source.
      if (entry.original !== entry.source) ctx.replace.set(entry.original, entry.source);
      result.status = 'full-text';
      result.address = entry.source;
      return result;
    }
  }
  // Another entry for the same source may have added it while this one was being checked.
  const feed = getFeedByUrl(entry.source) ?? createFeed(entry.source, entry.options ?? parseOptions({}), entry.title);
  result.status = 'added';
  result.slug = feed.slug;
  result.address = readerUrl(feed, ctx.base);
  ctx.replace.set(entry.original, result.address);
  return result;
}

/**
 * Add the feeds of an OPML file and return the same file with each working feed pointing here. With `check`,
 * each new feed is loaded once first: one that fails is not added and keeps its old address in the file.
 */
feeds.post('/import', async (c) => {
  const { opml, check = true, keepFullText = true } = (await c.req.json()) as ImportBody;
  const base = baseUrl(c.req.url);
  const ctx: ImportContext = { base, own: new URL(base), check, keepFullText, replace: new Map() };
  const entries = parseOpml(opml);
  const results = await Promise.all(entries.map((entry) => importEntry(entry, ctx)));
  // Several outlines can share one source; the table lists it once.
  const unique = [...new Map(results.map((r) => [r.source, r])).values()];
  return c.json({ results: unique, opml: rewriteOpml(opml, ctx.replace) });
});

/** Every feed with its Unabridged address, to import into a reader in one step. */
feeds.get('/export.opml', (c) => {
  const base = baseUrl(c.req.url);
  const body = buildOpml(
    'Unabridged feeds',
    listFeeds().map((row) => ({
      title: row.name ?? row.title ?? row.url,
      xmlUrl: readerUrl(row, base),
      htmlUrl: row.site_url,
    })),
  );
  return c.body(body, 200, {
    'content-type': 'text/x-opml; charset=utf-8',
    'content-disposition': 'attachment; filename="unabridged.opml"',
  });
});

/** Find feeds behind whatever was pasted: a feed, a site, a YouTube channel, a GitHub repo… */
feeds.post('/resolve', async (c) => {
  const { url } = (await c.req.json()) as { url: string };
  return c.json(await resolveSource(url));
});
