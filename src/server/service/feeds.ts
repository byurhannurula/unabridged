import { config } from '../config.ts';
import type { FeedRow } from '../db.ts';
import { applyLinkMode, sanitizeHtml } from '../extract/clean.ts';
import { FeedParseError, parseFeed, type FeedItem, type ParsedFeed } from '../feed/parse.ts';
import type { OutputFeed, OutputItem } from '../feed/render.ts';
import { httpGet, HttpError, type FetchResult } from '../http.ts';
import { checkFeedAlert } from '../notify.ts';
import { getArticle, getArticleState, isDue } from '../store/articles.ts';
import {
  logFetch,
  markFeedFailure,
  markFeedSuccess,
  createFeed,
  feedExists,
  getFeed,
  getFeedByUrl,
  recordRequest,
  wasRemoved,
  saveValidators,
  setFetchFailedCount,
  type Trigger,
} from '../store/feeds.ts';
import { adapterFor, type ItemAdapter } from '../sources/adapters.ts';
import { extractAndStore, type ExtractJob } from './articles.ts';
import { itemPasses } from './filters.ts';
import { normalizeUrl, RequestError, storedOptions, type FeedOptions } from './options.ts';

type Snapshot = Pick<ParsedFeed, 'title' | 'siteUrl' | 'description' | 'items'> & {
  /** Set once the item HTML went through the sanitizer; older stored snapshots lack it. */
  clean?: true;
};

type Refreshed = { snapshot: Snapshot; name: string | null };

export const FEED_ACCEPT =
  'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5';
const refreshing = new Map<number, Promise<Refreshed>>();

/**
 * Build the full-text version of a stored feed. Concurrent requests for one feed share one refresh, and each
 * builds its own output, so every caller gets its own options and self link.
 */
export async function serveFeed(feed: FeedRow, selfUrl: string, trigger: Trigger = 'request'): Promise<OutputFeed> {
  const options = storedOptions(feed.options);
  let task = refreshing.get(feed.id);
  if (!task) {
    task = refresh(feed, options, trigger).finally(() => refreshing.delete(feed.id));
    refreshing.set(feed.id, task);
  }
  const { snapshot, name } = await task;
  return assemble(snapshot, options, selfUrl, name, adapterFor(feed.url));
}

/** Feed HTML goes to readers as is, and some readers run what they get, so clean it like extracted pages. */
function sanitizeSnapshot(snapshot: Snapshot): Snapshot {
  if (snapshot.clean) return snapshot;
  const items = snapshot.items.map((item) => ({
    ...item,
    content: item.content ? sanitizeHtml(item.content, item.url) : item.content,
    summary: item.summary ? sanitizeHtml(item.summary, item.url) : item.summary,
  }));
  return { ...snapshot, items, clean: true };
}

/**
 * Serve a Full-Text RSS style request, where the query string carries the source URL and options.
 * Unknown sources are registered, so they show up in the dashboard and get a stable /f/ address.
 */
export async function serveByQuery(rawUrl: string, options: FeedOptions, selfUrl: string): Promise<OutputFeed> {
  const url = normalizeUrl(rawUrl);
  let existing = getFeedByUrl(url);
  if (!existing) {
    if (wasRemoved(url)) {
      throw new RequestError('This feed was removed in the Unabridged dashboard. Add it there again to use it.', 410);
    }
    existing = createFeed(url, options);
  }
  recordRequest(existing.id, options);
  return serveFeed(getFeed(existing.id)!, selfUrl);
}

function titleOf(html: string, fallback: string): string {
  const match = /<title[^>]*>([^<]*)<\/title>/i.exec(html);
  return match?.[1]?.replace(/\s+/g, ' ').trim() || fallback;
}

/** A plain web page becomes a one-item feed, like Full-Text RSS did for article URLs. */
function pageAsFeed(response: FetchResult): { snapshot: Snapshot; html: string } {
  const title = titleOf(response.body, response.url);
  const item: FeedItem = {
    guid: response.url,
    url: response.url,
    title,
    published: null,
    author: null,
    summary: null,
    content: null,
    categories: [],
    enclosures: [],
  };
  return { snapshot: { title, siteUrl: response.url, description: null, items: [item] }, html: response.body };
}

async function waitUpTo(task: Promise<unknown>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([task, new Promise((resolve) => (timer = setTimeout(resolve, ms)))]);
  clearTimeout(timer);
}

function countFailed(items: FeedItem[]): number {
  return items.filter((item) => getArticleState(item.url)?.status === 'failed').length;
}

async function refresh(feed: FeedRow, options: FeedOptions, trigger: Trigger): Promise<Refreshed> {
  const started = Date.now();
  const stored = feed.snapshot ? (JSON.parse(feed.snapshot) as Snapshot) : null;
  const previous = stored ? sanitizeSnapshot(stored) : null;
  let snapshot: Snapshot;
  let pageHtml: string | undefined;
  let status: 'ok' | 'not_modified' = 'ok';
  let httpStatus: number | null = null;

  try {
    const response = await httpGet(feed.url, {
      accept: FEED_ACCEPT,
      etag: previous ? feed.etag : null,
      lastModified: previous ? feed.last_modified : null,
      retries: 2,
    });
    httpStatus = response.status;
    if (response.notModified && previous) {
      snapshot = previous;
      status = 'not_modified';
    } else {
      try {
        snapshot = parseFeed(response.body, response.url);
      } catch (error) {
        if (!(error instanceof FeedParseError) || !/html/i.test(response.contentType)) throw error;
        ({ snapshot, html: pageHtml } = pageAsFeed(response));
      }
      snapshot = sanitizeSnapshot(snapshot);
      saveValidators(feed.id, response.headers.get('etag'), response.headers.get('last-modified'));
    }
  } catch (caught) {
    const error = caught instanceof Error ? caught.message : String(caught);
    // Removed while the fetch ran: write nothing, since every row would point at a missing feed.
    if (!feedExists(feed.id)) throw new RequestError('This feed was removed in the Unabridged dashboard.', 410);
    httpStatus = caught instanceof HttpError ? caught.status : null;
    const stale = Boolean(previous) && config.serveStale;
    markFeedFailure(feed.id, stale ? 'stale' : 'error', error);
    logFetch({
      feed_id: feed.id,
      started_at: started,
      status: stale ? 'stale' : 'error',
      http_status: httpStatus,
      error,
      items_total: 0,
      items_new: 0,
      items_failed: 0,
      items_cached: 0,
      trigger,
    });
    void checkFeedAlert(feed.id);
    if (stale && previous) return { snapshot: previous, name: feed.name };
    if (caught instanceof HttpError && caught.blocked) throw new RequestError(error, 403);
    throw new RequestError(`Could not load source: ${error}`, httpStatus && httpStatus < 500 ? 502 : 504);
  }

  const adapter = adapterFor(feed.url);
  const items = select(snapshot.items, options, adapter);
  const jobs: ExtractJob[] = items
    .filter((item) => adapter.extract && !adapter.content(item) && isDue(getArticleState(item.url)))
    .map((item) => ({
      url: item.url,
      feedId: feed.id,
      feedContent: item.content ?? item.summary,
      feedTitle: item.title || null,
      html: pageHtml,
    }));

  const all = Promise.allSettled(jobs.map(extractAndStore));
  await waitUpTo(all, Math.max(1000, config.responseBudgetMs - (Date.now() - started)));

  // Keep the unfiltered list, so a filter change also applies when the source answers 304 Not Modified.
  const kept: Snapshot = { ...snapshot, items: snapshot.items.slice(0, config.maxItemsLimit) };
  if (!feedExists(feed.id)) return { snapshot: kept, name: feed.name };
  // After 304 the stored copy is still right, unless it predates the sanitizer; skip rewriting it.
  const unchanged = status === 'not_modified' && stored?.clean === true;
  markFeedSuccess(feed.id, {
    title: snapshot.title,
    siteUrl: snapshot.siteUrl,
    snapshot: unchanged ? null : JSON.stringify(kept),
  });
  const fetchId = logFetch({
    feed_id: feed.id,
    started_at: started,
    status,
    http_status: httpStatus,
    error: null,
    items_total: items.length,
    items_new: jobs.length,
    items_failed: countFailed(items),
    items_cached: items.length - jobs.length,
    trigger,
  });
  void checkFeedAlert(feed.id);

  // Jobs past the response budget finish in the background; record the final failure count when they do.
  void all.then(() => setFetchFailedCount(fetchId, countFailed(items)));
  return { snapshot: kept, name: feed.name };
}

function select(items: FeedItem[], options: FeedOptions, adapter: ItemAdapter): FeedItem[] {
  return items
    .map((item) => adapter.prepare?.(item) ?? item)
    .filter((item) => item.url && itemPasses(item, options.filters))
    .slice(0, options.max);
}

function toOutput(item: FeedItem, options: FeedOptions, adapter: ItemAdapter): OutputItem | null {
  const output = bodyFor(item, options, adapter);
  const footer = adapter.footer?.(item);
  if (!output || !footer) return output;
  return { ...output, fullContent: `${output.fullContent ?? ''}${applyLinkMode(footer, options.links)}` };
}

function bodyFor(item: FeedItem, options: FeedOptions, adapter: ItemAdapter): OutputItem | null {
  const thumbnail = item.media?.thumbnail ?? null;
  const built = adapter.content(item);
  if (built) return { ...item, image: thumbnail, fullContent: applyLinkMode(built, options.links), extraction: 'feed' };
  const article = getArticle(item.url);
  const image = article?.image ?? thumbnail;
  if (article?.status === 'ok' && article.content) {
    return { ...item, image, fullContent: applyLinkMode(article.content, options.links), extraction: article.method };
  }
  if (options.exclude && article?.status === 'failed') return null;
  const feedBody = item.content ?? item.summary;
  return {
    ...item,
    image,
    fullContent: feedBody ? applyLinkMode(feedBody, options.links) : null,
    extraction: article ? 'feed' : 'pending',
  };
}

function assemble(
  snapshot: Snapshot,
  options: FeedOptions,
  selfUrl: string,
  name: string | null,
  adapter: ItemAdapter,
): OutputFeed {
  const items = select(snapshot.items, options, adapter)
    .map((item) => toOutput(item, options, adapter))
    .filter((item): item is OutputItem => item !== null);
  return {
    title: name ?? snapshot.title,
    siteUrl: snapshot.siteUrl,
    description: snapshot.description,
    selfUrl,
    summary: options.summary,
    items,
  };
}
