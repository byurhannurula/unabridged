import path from 'node:path';
import { version } from './version.ts';

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.toLowerCase();
  if (raw === undefined || raw === '') return fallback;
  return raw === '1' || raw === 'true' || raw === 'yes';
}

const dataDir = path.resolve(process.env.DATA_DIR ?? './data');

export const config = {
  port: int('PORT', 8080),
  host: process.env.HOST ?? '0.0.0.0',
  dataDir,
  dbPath: path.join(dataDir, 'unabridged.db'),
  siteConfigDir: path.resolve(process.env.SITE_CONFIG_DIR ?? path.join(dataDir, 'site-config')),
  customConfigDir: path.resolve(process.env.CUSTOM_CONFIG_DIR ?? path.join(dataDir, 'custom-config')),
  siteConfigRepo:
    process.env.SITE_CONFIG_TARBALL ??
    'https://codeload.github.com/fivefilters/ftr-site-config/tar.gz/refs/heads/master',
  siteConfigUpdateHours: int('SITE_CONFIG_UPDATE_HOURS', 24),
  apiKey: process.env.API_KEY ?? '',
  /** Public base address, like https://fulltext.example.com. Every reader URL in the UI uses it. */
  publicUrl: (process.env.PUBLIC_URL ?? '').trim().replace(/\/+$/, ''),
  userAgent: process.env.USER_AGENT ?? `Unabridged/${version} (self-hosted full-text feed reader)`,
  fetchTimeoutMs: int('FETCH_TIMEOUT_MS', 15000),
  maxResponseBytes: int('MAX_RESPONSE_BYTES', 8 * 1024 * 1024),
  concurrency: int('CONCURRENCY', 4),
  perHostConcurrency: int('PER_HOST_CONCURRENCY', 1),
  perHostDelayMs: int('PER_HOST_DELAY_MS', 1000),
  // Feed readers give up on slow feeds, so answer within this budget and finish the rest in the background.
  responseBudgetMs: int('RESPONSE_BUDGET_MS', 12000),
  defaultMaxItems: int('DEFAULT_MAX_ITEMS', 10),
  maxItemsLimit: int('MAX_ITEMS_LIMIT', 100),
  maxPages: int('MAX_PAGES', 10),
  /** Feed items with at least this many words already carry the article; their pages are not fetched. 0 always fetches. */
  feedFullTextWords: int('FEED_FULL_TEXT_WORDS', 300),
  serveStale: bool('SERVE_STALE', true),
  articleTtlDays: int('ARTICLE_TTL_DAYS', 30),
  logRetentionDays: int('LOG_RETENTION_DAYS', 30),
  /** Base of a Nitter server, like http://nitter:8080, for X profiles and searches. */
  nitterUrl: (process.env.NITTER_URL ?? '').trim().replace(/\/+$/, ''),
  /** Base of an RSSHub server, like http://rsshub:1200, for X when Nitter is not set. */
  rsshubUrl: (process.env.RSSHUB_URL ?? '').trim().replace(/\/+$/, ''),
  /** Host names (or IPs) that may resolve to private addresses, separated by spaces or commas. `*` allows all. */
  allowPrivateHosts: (process.env.ALLOW_PRIVATE_HOSTS ?? '')
    .split(/[\s,]+/)
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean),
  /** Where to send a message when a feed keeps failing: an ntfy topic URL or any webhook. */
  notifyUrl: (process.env.NOTIFY_URL ?? '').trim(),
  notifyFormat: process.env.NOTIFY_FORMAT?.trim().toLowerCase() === 'ntfy' ? ('ntfy' as const) : ('json' as const),
  /** Sent as a Bearer token, for an ntfy topic with access control. */
  notifyToken: (process.env.NOTIFY_TOKEN ?? '').trim(),
  notifyAfterFailures: Math.max(1, int('NOTIFY_AFTER_FAILURES', 3)),
  webDir: path.resolve(process.env.WEB_DIR ?? './dist/web'),
};

export type Config = typeof config;
