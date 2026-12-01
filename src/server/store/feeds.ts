import { sql, type FeedRow, type FetchRow } from '../db.ts';
import type { FeedOptions } from '../service/options.ts';
import { SLUG_PATTERN, slugFromUrl, slugify, uniqueSlug } from '../slug.ts';

export type Trigger = 'request' | 'manual';

export class FeedConflictError extends Error {}

// An alias still serves its feed, so it counts as taken for every other feed.
const slugTaken = (excludeId: number) => (slug: string) =>
  sql('SELECT 1 FROM feeds WHERE slug = ? AND id != ?').get(slug, excludeId) !== undefined ||
  sql('SELECT 1 FROM feed_slug_aliases WHERE slug = ? AND feed_id != ?').get(slug, excludeId) !== undefined;

/** Move a feed to a new address and keep the old one as an alias. */
function renameSlug(feed: Pick<FeedRow, 'id' | 'slug'>, slug: string): void {
  sql('INSERT OR REPLACE INTO feed_slug_aliases(slug, feed_id) VALUES(?, ?)').run(feed.slug, feed.id);
  sql('DELETE FROM feed_slug_aliases WHERE slug = ? AND feed_id = ?').run(slug, feed.id);
  sql('UPDATE feeds SET slug = ?, slug_locked = 1 WHERE id = ?').run(slug, feed.id);
}

export function feedExists(id: number): boolean {
  return sql('SELECT 1 FROM feeds WHERE id = ?').get(id) !== undefined;
}

export function getFeed(id: number): FeedRow | undefined {
  return sql('SELECT * FROM feeds WHERE id = ?').get(id) as FeedRow | undefined;
}

export function getFeedBySlug(slug: string): FeedRow | undefined {
  return (sql('SELECT * FROM feeds WHERE slug = ?').get(slug) ??
    sql('SELECT feeds.* FROM feeds JOIN feed_slug_aliases a ON a.feed_id = feeds.id WHERE a.slug = ?').get(slug)) as
    | FeedRow
    | undefined;
}

export function getFeedByUrl(url: string): FeedRow | undefined {
  return sql('SELECT * FROM feeds WHERE url = ?').get(url) as FeedRow | undefined;
}

// Every column but the snapshot, which can hold 100 items of feed HTML and is not needed for a list.
const LIST_COLUMNS = `id, url, slug, slug_locked, name, title, site_url, options, created_at, last_request_at,
  last_fetch_at, last_success_at, last_status, last_error, request_count, etag, last_modified, alerted_at,
  NULL AS snapshot`;

export function listFeeds(): FeedRow[] {
  return sql(`SELECT ${LIST_COLUMNS} FROM feeds ORDER BY COALESCE(name, title, url) COLLATE NOCASE`).all() as FeedRow[];
}

/**
 * @param title The feed's own title when already known (from Add feed), so the address is final at once.
 */
export function createFeed(
  url: string,
  options: FeedOptions,
  name: string | null = null,
  title: string | null = null,
): FeedRow {
  if (getFeedByUrl(url)) throw new FeedConflictError(`A feed for ${url} already exists`);
  const label = name ?? title;
  const slug = uniqueSlug(label ? slugify(label) : slugFromUrl(url), slugTaken(0));
  const result = sql(
    'INSERT INTO feeds(url, slug, slug_locked, name, options, created_at) VALUES(?, ?, ?, ?, ?, ?)',
  ).run(url, slug, label ? 1 : 0, name, JSON.stringify(options), Date.now());
  forgetRemoved(url);
  return getFeed(Number(result.lastInsertRowid))!;
}

/** Remove a feed and remember its source, so a reader that still asks for it does not add it back. */
export function deleteFeed(id: number): void {
  const feed = getFeed(id);
  if (!feed) return;
  sql('INSERT OR REPLACE INTO removed_feeds(url, removed_at) VALUES(?, ?)').run(feed.url, Date.now());
  sql('DELETE FROM feeds WHERE id = ?').run(id);
}

function forgetRemoved(url: string): void {
  sql('DELETE FROM removed_feeds WHERE url = ?').run(url);
}

export function wasRemoved(url: string): boolean {
  return sql('SELECT 1 FROM removed_feeds WHERE url = ?').get(url) !== undefined;
}

/** Count a reader request. Legacy query-string URLs also carry the options, so store those. */
export function recordRequest(id: number, options?: FeedOptions): void {
  sql(
    `UPDATE feeds SET request_count = request_count + 1, last_request_at = ?, options = COALESCE(?, options) WHERE id = ?`,
  ).run(Date.now(), options ? JSON.stringify(options) : null, id);
}

export type FeedPatch = { url?: string; slug?: string; name?: string | null; options?: FeedOptions };

export function updateFeed(id: number, patch: FeedPatch): FeedRow {
  const feed = getFeed(id);
  if (!feed) throw new FeedConflictError('Feed not found');
  if (patch.url !== undefined && patch.url !== feed.url) {
    if (getFeedByUrl(patch.url)) throw new FeedConflictError(`A feed for ${patch.url} already exists`);
    // A new source invalidates the cached copy and its HTTP validators.
    sql('UPDATE feeds SET url = ?, snapshot = NULL, etag = NULL, last_modified = NULL WHERE id = ?').run(patch.url, id);
    forgetRemoved(patch.url);
  }
  if (patch.slug !== undefined && patch.slug !== feed.slug) {
    if (!SLUG_PATTERN.test(patch.slug))
      throw new FeedConflictError('Use lower-case letters, digits and dashes for the address');
    if (slugTaken(id)(patch.slug)) throw new FeedConflictError(`The address /f/${patch.slug} is already in use`);
    renameSlug(feed, patch.slug);
  }
  if (patch.name !== undefined) sql('UPDATE feeds SET name = ? WHERE id = ?').run(patch.name?.trim() || null, id);
  if (patch.options) sql('UPDATE feeds SET options = ? WHERE id = ?').run(JSON.stringify(patch.options), id);
  return getFeed(id)!;
}

export function saveValidators(id: number, etag: string | null, lastModified: string | null): void {
  sql('UPDATE feeds SET etag = ?, last_modified = ? WHERE id = ?').run(etag, lastModified, id);
}

/** @param update.snapshot Null keeps the stored one, as after 304 Not Modified. */
export function markFeedSuccess(
  id: number,
  update: { title: string; siteUrl: string | null; snapshot: string | null },
): void {
  const now = Date.now();
  const feed = sql('SELECT id, slug, slug_locked, title FROM feeds WHERE id = ?').get(id) as
    | Pick<FeedRow, 'id' | 'slug' | 'slug_locked' | 'title'>
    | undefined;
  // On the first successful fetch, swap the provisional host-based slug for one from the title, then keep it fixed.
  // The provisional address stays an alias, so a reader that already saved it keeps working.
  if (feed && !feed.slug_locked && !feed.title) {
    const slug = uniqueSlug(slugify(update.title), slugTaken(id));
    if (slug === feed.slug) sql('UPDATE feeds SET slug_locked = 1 WHERE id = ?').run(id);
    else renameSlug(feed, slug);
  }
  sql(
    `UPDATE feeds SET title = ?, site_url = ?, snapshot = COALESCE(?, snapshot), last_fetch_at = ?, last_success_at = ?,
       last_status = 'ok', last_error = NULL WHERE id = ?`,
  ).run(update.title, update.siteUrl, update.snapshot, now, now, id);
}

export function markFeedFailure(id: number, status: 'stale' | 'error', error: string): void {
  sql('UPDATE feeds SET last_fetch_at = ?, last_status = ?, last_error = ? WHERE id = ?').run(
    Date.now(),
    status,
    error,
    id,
  );
}

export type FetchLog = Omit<FetchRow, 'id' | 'duration_ms'>;

export function logFetch(entry: FetchLog): number {
  const result = sql(
    `INSERT INTO fetches(feed_id, started_at, duration_ms, status, http_status, error, items_total, items_new,
                           items_failed, items_cached, trigger)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    entry.feed_id,
    entry.started_at,
    Date.now() - entry.started_at,
    entry.status,
    entry.http_status,
    entry.error,
    entry.items_total,
    entry.items_new,
    entry.items_failed,
    entry.items_cached,
    entry.trigger,
  );
  return Number(result.lastInsertRowid);
}

export function setFetchFailedCount(fetchId: number, failed: number): void {
  sql('UPDATE fetches SET items_failed = ? WHERE id = ?').run(failed, fetchId);
}

export type FeedHealth = {
  fetches7d: number;
  failures7d: number;
  /** Average time of the fetches in the last 7 days, in milliseconds. */
  averageMs: number | null;
  /** Failed fetches since the last one that worked. */
  failingInRow: number;
};

const FAILED = "status IN ('error', 'stale')";

export function feedHealth(id: number): FeedHealth {
  const week = sql(
    `SELECT COUNT(*) AS total, SUM(${FAILED}) AS failed, AVG(duration_ms) AS average
       FROM fetches WHERE feed_id = ? AND started_at > ?`,
  ).get(id, Date.now() - 7 * 86_400_000) as { total: number; failed: number | null; average: number | null };
  const { at } = sql(
    `SELECT MAX(started_at) AS at FROM fetches WHERE feed_id = ? AND status IN ('ok', 'not_modified')`,
  ).get(id) as { at: number | null };
  const { n } = sql(`SELECT COUNT(*) AS n FROM fetches WHERE feed_id = ? AND ${FAILED} AND started_at > ?`).get(
    id,
    at ?? 0,
  ) as { n: number };
  return {
    fetches7d: week.total,
    failures7d: week.failed ?? 0,
    averageMs: week.average === null ? null : Math.round(week.average),
    failingInRow: n,
  };
}

export function setAlertedAt(id: number, at: number | null): void {
  sql('UPDATE feeds SET alerted_at = ? WHERE id = ?').run(at, id);
}
