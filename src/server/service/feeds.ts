import { config } from '../config.ts';
import { db, type ArticleRow, type FeedRow } from '../db.ts';
import { extractArticle, type ExtractResult } from '../extract/extractor.ts';
import { applyLinkMode, type LinkMode } from '../extract/clean.ts';
import { httpGet, HttpError } from '../http.ts';
import { parseFeed, type FeedItem, type ParsedFeed } from '../feed/parse.ts';
import type { OutputFeed, OutputItem } from '../feed/render.ts';

export type FeedOptions = {
  max: number;
  links: LinkMode;
  exclude: boolean;
};

export class FeedError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

// Minutes to wait before re-trying a failed article, indexed by attempt count.
const RETRY_MINUTES = [10, 60, 360, 1440];

/** Accept the URL forms Full-Text RSS accepted: sec:// for https, and bare hosts. */
export function normalizeFeedUrl(raw: string): string {
  let url = raw.trim();
  if (url.startsWith('sec://')) url = `https://${url.slice(6)}`;
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new FeedError('Only http and https URLs are supported', 400);
  return parsed.href;
}

export function parseOptions(params: URLSearchParams | Record<string, string | undefined>): FeedOptions {
  const get = (key: string) => (params instanceof URLSearchParams ? params.get(key) : params[key]) ?? undefined;
  const max = Number.parseInt(get('max') ?? '', 10);
  const links = get('links');
  return {
    max: Math.min(Number.isFinite(max) && max > 0 ? max : config.defaultMaxItems, config.maxItemsLimit),
    links: links === 'remove' || links === 'footnotes' ? links : 'preserve',
    exclude: ['1', 'true', 'yes', 'on'].includes((get('exc') ?? '').toLowerCase()),
  };
}

function upsertFeed(url: string, options: FeedOptions, trigger: string): FeedRow {
  const now = Date.now();
  const counts = trigger === 'request' ? 1 : 0;
  db.prepare(
    `INSERT INTO feeds(url, options, created_at, last_request_at, request_count) VALUES(?, ?, ?, ?, ?)
     ON CONFLICT(url) DO UPDATE SET
       options = CASE WHEN ? = 1 THEN excluded.options ELSE options END,
       last_request_at = CASE WHEN ? = 1 THEN excluded.last_request_at ELSE last_request_at END,
       request_count = request_count + ?`,
  ).run(url, JSON.stringify(options), now, counts ? now : null, counts, counts, counts, counts);
  return db.prepare('SELECT * FROM feeds WHERE url = ?').get(url) as FeedRow;
}

function getArticle(url: string): ArticleRow | undefined {
  return db.prepare('SELECT * FROM articles WHERE url = ?').get(url) as ArticleRow | undefined;
}

function saveArticle(feedId: number | null, result: ExtractResult, previous: ArticleRow | undefined, feedTitle: string | null): ArticleRow {
  const ok = !result.error && Boolean(result.content);
  const attempts = ok ? 1 : (previous && previous.status === 'failed' ? previous.attempts + 1 : 1);
  const retryAt = ok ? null : Date.now() + RETRY_MINUTES[Math.min(attempts - 1, RETRY_MINUTES.length - 1)] * 60_000;
  const method = result.method === 'jsonld' ? 'readability' : result.method;
  db.prepare(
    `INSERT INTO articles(url, feed_id, title, author, published, content, method, rule_file, status, error, http_status, word_count, pages, fetched_at, duration_ms, attempts, next_retry_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(url) DO UPDATE SET
       feed_id = COALESCE(excluded.feed_id, feed_id), title = excluded.title, author = excluded.author,
       published = excluded.published, content = excluded.content, method = excluded.method,
       rule_file = excluded.rule_file, status = excluded.status, error = excluded.error,
       http_status = excluded.http_status, word_count = excluded.word_count, pages = excluded.pages,
       fetched_at = excluded.fetched_at, duration_ms = excluded.duration_ms, attempts = excluded.attempts,
       next_retry_at = excluded.next_retry_at`,
  ).run(
    result.url,
    feedId,
    result.title ?? feedTitle ?? previous?.title ?? null,
    result.author,
    result.published,
    result.content,
    method,
    result.ruleFiles.join(', ') || null,
    ok ? 'ok' : 'failed',
    result.error,
    result.httpStatus,
    result.wordCount,
    result.pages,
    Date.now(),
    result.durationMs,
    attempts,
    retryAt,
  );
  return getArticle(result.url)!;
}

const inflight = new Map<string, Promise<ArticleRow>>();

export function extractAndStore(url: string, feedId: number | null, feedContent: string | null, feedTitle: string | null = null): Promise<ArticleRow> {
  let task = inflight.get(url);
  if (!task) {
    const previous = getArticle(url);
    task = extractArticle({ url, feedContent })
      .then((result) => saveArticle(feedId, result, previous, feedTitle))
      .finally(() => inflight.delete(url));
    inflight.set(url, task);
  }
  return task;
}

type Snapshot = Pick<ParsedFeed, 'title' | 'siteUrl' | 'description' | 'items'>;

function itemOutput(item: FeedItem, article: ArticleRow | undefined, options: FeedOptions): OutputItem | null {
  const feedBody = item.content ?? item.summary;
  if (article?.status === 'ok' && article.content) {
    return { ...item, fullContent: applyLinkMode(article.content, options.links), extraction: article.method };
  }
  if (options.exclude && article?.status === 'failed') return null;
  return {
    ...item,
    fullContent: feedBody ? applyLinkMode(feedBody, options.links) : null,
    extraction: article ? 'feed' : 'pending',
  };
}

const refreshing = new Map<number, Promise<OutputFeed>>();

export async function buildFullTextFeed(rawUrl: string, options: FeedOptions, selfUrl: string, trigger = 'request'): Promise<OutputFeed> {
  const url = normalizeFeedUrl(rawUrl);
  const feed = upsertFeed(url, options, trigger);
  const running = refreshing.get(feed.id);
  if (running) return running;
  const task = refresh(feed, options, selfUrl, trigger).finally(() => refreshing.delete(feed.id));
  refreshing.set(feed.id, task);
  return task;
}

async function refresh(feed: FeedRow, options: FeedOptions, selfUrl: string, trigger: string): Promise<OutputFeed> {
  const started = Date.now();
  const previous: Snapshot | null = feed.snapshot ? (JSON.parse(feed.snapshot) as Snapshot) : null;
  let parsed: Snapshot;
  let status: 'ok' | 'stale' | 'not_modified' = 'ok';
  let httpStatus: number | null = null;
  let error: string | null = null;

  try {
    const response = await httpGet(feed.url, {
      accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5',
      etag: previous ? feed.etag : null,
      lastModified: previous ? feed.last_modified : null,
      retries: 2,
    });
    httpStatus = response.status;
    if (response.notModified && previous) {
      parsed = previous;
      status = 'not_modified';
    } else {
      parsed = parseFeed(response.body, response.url);
      db.prepare('UPDATE feeds SET etag = ?, last_modified = ? WHERE id = ?').run(
        response.headers.get('etag'),
        response.headers.get('last-modified'),
        feed.id,
      );
    }
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
    httpStatus = caught instanceof HttpError ? caught.status : null;
    logFetch(feed.id, started, previous && config.serveStale ? 'stale' : 'error', httpStatus, error, 0, 0, 0, 0, trigger);
    db.prepare('UPDATE feeds SET last_fetch_at = ?, last_status = ?, last_error = ? WHERE id = ?').run(
      Date.now(),
      previous && config.serveStale ? 'stale' : 'error',
      error,
      feed.id,
    );
    if (previous && config.serveStale) {
      return assemble(previous, feed.id, options, selfUrl);
    }
    throw new FeedError(`Could not load source feed: ${error}`, httpStatus && httpStatus < 500 ? 502 : 504);
  }

  const items = parsed.items.filter((item) => item.url).slice(0, options.max);
  const now = Date.now();
  let cached = 0;
  const jobs: Promise<ArticleRow>[] = [];
  for (const item of items) {
    const article = getArticle(item.url);
    const due = !article || (article.status === 'failed' && (article.next_retry_at ?? 0) <= now);
    if (due) jobs.push(extractAndStore(item.url, feed.id, item.content ?? item.summary, item.title || null));
    else cached++;
  }

  const all = Promise.allSettled(jobs);
  const budget = Math.max(1000, config.responseBudgetMs - (Date.now() - started));
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([all, new Promise((resolve) => (timer = setTimeout(resolve, budget)))]);
  clearTimeout(timer);

  const snapshot: Snapshot = { title: parsed.title, siteUrl: parsed.siteUrl, description: parsed.description, items };
  const output = assemble(snapshot, feed.id, options, selfUrl);
  const failed = items.filter((i) => getArticle(i.url)?.status === 'failed').length;

  db.prepare(
    `UPDATE feeds SET title = ?, site_url = ?, snapshot = ?, last_fetch_at = ?, last_success_at = ?, last_status = 'ok', last_error = NULL WHERE id = ?`,
  ).run(parsed.title, parsed.siteUrl, JSON.stringify(snapshot), Date.now(), Date.now(), feed.id);
  const fetchId = logFetch(feed.id, started, status, httpStatus, null, items.length, jobs.length, failed, cached, trigger);

  // Jobs still running past the budget finish in the background; record their final failures once done.
  void all.then(() => {
    const finalFailed = items.filter((i) => getArticle(i.url)?.status === 'failed').length;
    db.prepare('UPDATE fetches SET items_failed = ? WHERE id = ?').run(finalFailed, fetchId);
  });
  return output;
}

function assemble(snapshot: Snapshot, feedId: number, options: FeedOptions, selfUrl: string): OutputFeed {
  const items: OutputItem[] = [];
  for (const item of snapshot.items.slice(0, options.max)) {
    const out = itemOutput(item, getArticle(item.url), options);
    if (out) items.push(out);
  }
  void feedId;
  return { title: snapshot.title, siteUrl: snapshot.siteUrl, description: snapshot.description, selfUrl, items };
}

function logFetch(
  feedId: number,
  started: number,
  status: string,
  httpStatus: number | null,
  error: string | null,
  total: number,
  fresh: number,
  failed: number,
  cached: number,
  trigger: string,
): number {
  const result = db
    .prepare(
      `INSERT INTO fetches(feed_id, started_at, duration_ms, status, http_status, error, items_total, items_new, items_failed, items_cached, trigger)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(feedId, started, Date.now() - started, status, httpStatus, error, total, fresh, failed, cached, trigger);
  return Number(result.lastInsertRowid);
}
