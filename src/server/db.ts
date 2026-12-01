import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { config } from './config.ts';
import { slugFromUrl, uniqueSlug } from './slug.ts';

export type FeedRow = {
  id: number;
  url: string;
  /** Path segment of the stable reader URL: /f/<slug>. */
  slug: string;
  /** True once a person set the slug, so automatic renames stop. */
  slug_locked: number;
  /** Display name set by a person; overrides the feed's own title. */
  name: string | null;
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
  /** When an alert said this feed keeps failing; cleared when it works again. */
  alerted_at: number | null;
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
  image: string | null;
  language: string | null;
  method: 'siteconfig' | 'readability' | 'feed' | 'media' | 'none';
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

function open(): DatabaseSync {
  try {
    // Wait for a lock instead of failing at once, for example while a second process migrates.
    return new DatabaseSync(config.dbPath, { timeout: 5000 });
  } catch (error) {
    const user = process.getuid ? ` by user ${process.getuid()}` : '';
    throw new Error(
      `Cannot open ${config.dbPath}: ${(error as Error).message}. The data folder must be writable${user}.`,
      { cause: error },
    );
  }
}

export const db = open();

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

// Each entry runs once, in order; PRAGMA user_version records how many have run.
const MIGRATIONS: ((database: DatabaseSync) => void)[] = [
  (database) => {
    database.exec(`
      ALTER TABLE feeds ADD COLUMN slug TEXT;
      ALTER TABLE feeds ADD COLUMN slug_locked INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE feeds ADD COLUMN name TEXT;
    `);
    const rows = database.prepare('SELECT id, url FROM feeds ORDER BY id').all() as { id: number; url: string }[];
    const used = new Set<string>();
    const update = database.prepare('UPDATE feeds SET slug = ? WHERE id = ?');
    for (const row of rows) {
      const slug = uniqueSlug(slugFromUrl(row.url), (s) => used.has(s));
      used.add(slug);
      update.run(slug, row.id);
    }
    database.exec('CREATE UNIQUE INDEX feeds_slug ON feeds(slug)');
  },
  (database) => {
    database.exec(`
      ALTER TABLE articles ADD COLUMN image TEXT;
      ALTER TABLE articles ADD COLUMN language TEXT;
    `);
  },
  (database) => {
    // Earlier addresses of a feed, so a reader that saved one keeps working after a rename.
    database.exec(`
      CREATE TABLE feed_slug_aliases (
        slug TEXT PRIMARY KEY,
        feed_id INTEGER NOT NULL REFERENCES feeds(id) ON DELETE CASCADE
      );
    `);
  },
  (database) => {
    database.exec('ALTER TABLE feeds ADD COLUMN alerted_at INTEGER');
  },
  (database) => {
    // Sources removed in the dashboard, so an old makefulltextfeed.php request does not add them again.
    database.exec('CREATE TABLE removed_feeds (url TEXT PRIMARY KEY, removed_at INTEGER NOT NULL)');
  },
  (database) => {
    // prune(), /api/stats and /api/fetches filter on time alone; the per-feed article counts use (feed_id, status).
    database.exec(`
      CREATE INDEX fetches_started ON fetches(started_at);
      CREATE INDEX articles_fetched ON articles(fetched_at);
      CREATE INDEX articles_feed_status ON articles(feed_id, status);
    `);
  },
];

function migrate(database: DatabaseSync): void {
  const { user_version: version } = database.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let i = version; i < MIGRATIONS.length; i++) {
    database.exec('BEGIN');
    try {
      MIGRATIONS[i](database);
      database.exec(`PRAGMA user_version = ${i + 1}`);
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }
}

migrate(db);

const statements = new Map<string, StatementSync>();

/** A prepared statement, made once per SQL text. node:sqlite does not cache them itself. */
export function sql(text: string): StatementSync {
  let statement = statements.get(text);
  if (!statement) {
    statement = db.prepare(text);
    statements.set(text, statement);
  }
  return statement;
}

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
