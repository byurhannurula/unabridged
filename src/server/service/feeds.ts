import { config } from '../config.ts';
import type { FeedRow } from '../db.ts';
import { applyLinkMode } from '../extract/clean.ts';
import { FeedParseError, parseFeed, type FeedItem, type ParsedFeed } from '../feed/parse.ts';
import type { OutputFeed, OutputItem } from '../feed/render.ts';
import { httpGet, HttpError, type FetchResult } from '../http.ts';
import { getArticle, isDue } from '../store/articles.ts';
import {
  logFetch,
  markFeedFailure,
  markFeedSuccess,
  saveValidators,
  setFetchFailedCount,
  upsertFeed,
  type Trigger,
} from '../store/feeds.ts';
import { extractAndStore, type ExtractJob } from './articles.ts';
import { normalizeUrl, RequestError, type FeedOptions } from './options.ts';

type Snapshot = Pick<ParsedFeed, 'title' | 'siteUrl' | 'description' | 'items'>;

const FEED_ACCEPT = 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5';
const refreshing = new Map<number, Promise<OutputFeed>>();

/** Build the full-text version of a feed. Concurrent requests for one feed share one refresh. */
export function buildFullTextFeed(
  rawUrl: string,
  options: FeedOptions,
  selfUrl: string,
  trigger: Trigger = 'request',
): Promise<OutputFeed> {
  const feed = upsertFeed(normalizeUrl(rawUrl), options, trigger);
  const running = refreshing.get(feed.id);
  if (running) return running;
  const task = refresh(feed, options, selfUrl, trigger).finally(() => refreshing.delete(feed.id));
  refreshing.set(feed.id, task);
  return task;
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
  return items.filter((item) => getArticle(item.url)?.status === 'failed').length;
}

async function refresh(feed: FeedRow, options: FeedOptions, selfUrl: string, trigger: Trigger): Promise<OutputFeed> {
  const started = Date.now();
  const previous = feed.snapshot ? (JSON.parse(feed.snapshot) as Snapshot) : null;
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
      saveValidators(feed.id, response.headers.get('etag'), response.headers.get('last-modified'));
    }
  } catch (caught) {
    const error = caught instanceof Error ? caught.message : String(caught);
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
    if (stale && previous) return assemble(previous, options, selfUrl);
    throw new RequestError(`Could not load source: ${error}`, httpStatus && httpStatus < 500 ? 502 : 504);
  }

  const items = snapshot.items.filter((item) => item.url).slice(0, options.max);
  const jobs: ExtractJob[] = items
    .filter((item) => isDue(getArticle(item.url)))
    .map((item) => ({
      url: item.url,
      feedId: feed.id,
      feedContent: item.content ?? item.summary,
      feedTitle: item.title || null,
      html: pageHtml,
    }));

  const all = Promise.allSettled(jobs.map(extractAndStore));
  await waitUpTo(all, Math.max(1000, config.responseBudgetMs - (Date.now() - started)));

  const kept: Snapshot = { ...snapshot, items };
  markFeedSuccess(feed.id, { title: snapshot.title, siteUrl: snapshot.siteUrl, snapshot: JSON.stringify(kept) });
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

  // Jobs past the response budget finish in the background; record the final failure count when they do.
  void all.then(() => setFetchFailedCount(fetchId, countFailed(items)));
  return assemble(kept, options, selfUrl);
}

function toOutput(item: FeedItem, options: FeedOptions): OutputItem | null {
  const article = getArticle(item.url);
  if (article?.status === 'ok' && article.content) {
    return { ...item, fullContent: applyLinkMode(article.content, options.links), extraction: article.method };
  }
  if (options.exclude && article?.status === 'failed') return null;
  const feedBody = item.content ?? item.summary;
  return {
    ...item,
    fullContent: feedBody ? applyLinkMode(feedBody, options.links) : null,
    extraction: article ? 'feed' : 'pending',
  };
}

function assemble(snapshot: Snapshot, options: FeedOptions, selfUrl: string): OutputFeed {
  const items = snapshot.items
    .slice(0, options.max)
    .map((item) => toOutput(item, options))
    .filter((item): item is OutputItem => item !== null);
  return {
    title: snapshot.title,
    siteUrl: snapshot.siteUrl,
    description: snapshot.description,
    selfUrl,
    summary: options.summary,
    items,
  };
}
