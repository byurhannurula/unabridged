import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.ts';

export type FeedRow = {
  id: number;
  url: string;
  title: string | null;
  site_url: string | null;
  options: string;
  created_at: number;
  last_request_at: number | null;
  last_fetch_at: number | null;
  last_success_at: number | null;
  last_status: 'ok' | 'stale' | 'error' | 'pending';
  last_error: string | null;
  request_count: number;
  etag: string | null;
  last_modified: string | null;
  snapshot: string | null;
};

export type FetchRow = {
  id: number;
  feed_id: number;
  started_at: number;
  duration_ms: number;
  status: 'ok' | 'stale' | 'error' | 'not_modified';
  http_status: number | null;
  error: string | null;
  items_total: number;
  items_new: number;
  items_failed: number;
  items_cached: number;
  trigger: string;
};

export type ArticleRow = {
  url: string;
  feed_id: number | null;
  title: string | null;
  author: string | null;
  published: string | null;
  content: string | null;
  method: 'siteconfig' | 'readability' | 'feed' | 'none';
  rule_file: string | null;
  status: 'ok' | 'failed';
  error: string | null;
  http_status: number | null;
  word_count: number;
  pages: number;
  fetched_at: number;
  duration_ms: number;
  attempts: number;
  next_retry_at: number | null;
};

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

export const db = new DatabaseSync(config.dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;
  PRAGMA cache_size = -4000;

  CREATE TABLE IF NOT EXISTS feeds (
    id INTEGER PRIMARY KEY,
    url TEXT NOT NULL UNIQUE,
    title TEXT,
    site_url TEXT,
    options TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    last_request_at INTEGER,
    last_fetch_at INTEGER,
    last_success_at INTEGER,
    last_status TEXT NOT NULL DEFAULT 'pending',
    last_error TEXT,
    request_count INTEGER NOT NULL DEFAULT 0,
    etag TEXT,
    last_modified TEXT,
    snapshot TEXT
  );

  CREATE TABLE IF NOT EXISTS fetches (
    id INTEGER PRIMARY KEY,
    feed_id INTEGER NOT NULL REFERENCES feeds(id) ON DELETE CASCADE,
    started_at INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    status TEXT NOT NULL,
    http_status INTEGER,
    error TEXT,
    items_total INTEGER NOT NULL DEFAULT 0,
    items_new INTEGER NOT NULL DEFAULT 0,
    items_failed INTEGER NOT NULL DEFAULT 0,
    items_cached INTEGER NOT NULL DEFAULT 0,
    trigger TEXT NOT NULL DEFAULT 'request'
  );
  CREATE INDEX IF NOT EXISTS fetches_feed ON fetches(feed_id, started_at DESC);

  CREATE TABLE IF NOT EXISTS articles (
    url TEXT PRIMARY KEY,
    feed_id INTEGER REFERENCES feeds(id) ON DELETE SET NULL,
    title TEXT,
    author TEXT,
    published TEXT,
    content TEXT,
    method TEXT NOT NULL,
    rule_file TEXT,
    status TEXT NOT NULL,
    error TEXT,
    http_status INTEGER,
    word_count INTEGER NOT NULL DEFAULT 0,
    pages INTEGER NOT NULL DEFAULT 1,
    fetched_at INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 1,
    next_retry_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS articles_feed ON articles(feed_id, fetched_at DESC);

  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT
  );
`);

export function getMeta(key: string): string | null {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setMeta(key: string, value: string): void {
  db.prepare('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    value,
  );
}

export function prune(): void {
  const now = Date.now();
  const logCutoff = now - config.logRetentionDays * 86_400_000;
  const articleCutoff = now - config.articleTtlDays * 86_400_000;
  db.prepare('DELETE FROM fetches WHERE started_at < ?').run(logCutoff);
  db.prepare('DELETE FROM articles WHERE fetched_at < ?').run(articleCutoff);
}
