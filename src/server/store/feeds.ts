import { db, type FeedRow, type FetchRow } from '../db.ts';
import type { FeedOptions } from '../service/options.ts';

export type Trigger = 'request' | 'manual';

export function getFeed(id: number): FeedRow | undefined {
  return db.prepare('SELECT * FROM feeds WHERE id = ?').get(id) as FeedRow | undefined;
}

/** Register a feed on first sight. Only client requests change its stored options and request count. */
export function upsertFeed(url: string, options: FeedOptions, trigger: Trigger): FeedRow {
  const now = Date.now();
  const fromClient = trigger === 'request' ? 1 : 0;
  db.prepare(
    `INSERT INTO feeds(url, options, created_at, last_request_at, request_count) VALUES(?, ?, ?, ?, ?)
     ON CONFLICT(url) DO UPDATE SET
       options = CASE WHEN ? = 1 THEN excluded.options ELSE options END,
       last_request_at = CASE WHEN ? = 1 THEN excluded.last_request_at ELSE last_request_at END,
       request_count = request_count + ?`,
  ).run(url, JSON.stringify(options), now, fromClient ? now : null, fromClient, fromClient, fromClient, fromClient);
  return db.prepare('SELECT * FROM feeds WHERE url = ?').get(url) as FeedRow;
}

export function setFeedOptions(id: number, options: FeedOptions): void {
  db.prepare('UPDATE feeds SET options = ? WHERE id = ?').run(JSON.stringify(options), id);
}

export function saveValidators(id: number, etag: string | null, lastModified: string | null): void {
  db.prepare('UPDATE feeds SET etag = ?, last_modified = ? WHERE id = ?').run(etag, lastModified, id);
}

export function markFeedSuccess(id: number, update: { title: string; siteUrl: string | null; snapshot: string }): void {
  const now = Date.now();
  db.prepare(
    `UPDATE feeds SET title = ?, site_url = ?, snapshot = ?, last_fetch_at = ?, last_success_at = ?,
       last_status = 'ok', last_error = NULL WHERE id = ?`,
  ).run(update.title, update.siteUrl, update.snapshot, now, now, id);
}

export function markFeedFailure(id: number, status: 'stale' | 'error', error: string): void {
  db.prepare('UPDATE feeds SET last_fetch_at = ?, last_status = ?, last_error = ? WHERE id = ?').run(
    Date.now(),
    status,
    error,
    id,
  );
}

export type FetchLog = Omit<FetchRow, 'id' | 'duration_ms'>;

export function logFetch(entry: FetchLog): number {
  const result = db
    .prepare(
      `INSERT INTO fetches(feed_id, started_at, duration_ms, status, http_status, error, items_total, items_new,
                           items_failed, items_cached, trigger)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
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
  db.prepare('UPDATE fetches SET items_failed = ? WHERE id = ?').run(failed, fetchId);
}
