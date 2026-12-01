import { useCallback, useEffect, useRef, useState } from 'react';

export type FeedStatus = 'ok' | 'stale' | 'error' | 'pending';
export type FetchStatus = 'ok' | 'stale' | 'error' | 'not_modified';
export type Method = 'siteconfig' | 'readability' | 'feed' | 'none';

export type FeedSummary = {
  id: number;
  url: string;
  title: string | null;
  site_url: string | null;
  options: { max: number; links: 'preserve' | 'remove' | 'footnotes'; exclude: boolean };
  created_at: number;
  last_request_at: number | null;
  last_fetch_at: number | null;
  last_success_at: number | null;
  last_status: FeedStatus;
  last_error: string | null;
  request_count: number;
  recent: { status: FetchStatus; started_at: number; items_failed: number }[];
  articles: { ok: number; failed: number };
};

export type FetchEntry = {
  id: number;
  feed_id: number;
  started_at: number;
  duration_ms: number;
  status: FetchStatus;
  http_status: number | null;
  error: string | null;
  items_total: number;
  items_new: number;
  items_failed: number;
  items_cached: number;
  trigger: string;
  feed_title?: string | null;
  feed_url?: string;
};

export type ArticleEntry = {
  url: string;
  title: string | null;
  author: string | null;
  published: string | null;
  method: Method;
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
  content?: string | null;
};

export type ExtractResult = {
  url: string;
  finalUrl: string;
  title: string | null;
  author: string | null;
  published: string | null;
  content: string | null;
  method: Method | 'jsonld';
  ruleFiles: string[];
  pages: number;
  wordCount: number;
  httpStatus: number | null;
  durationMs: number;
  error: string | null;
  steps: string[];
};

export type Stats = {
  feeds: { total: number; ok: number | null; stale: number | null; error: number | null };
  fetches24h: { total: number; ok: number | null; stale: number | null; error: number | null };
  articles24h: { total: number; ok: number | null; failed: number | null; siteconfig: number | null; readability: number | null; feed: number | null };
  memory: { rss: number; heapUsed: number };
  uptimeMs: number;
  rules: { files: number; customFiles: number; updatedAt: number | null; error: string | null; updating: boolean };
  version: string;
};

function apiKey(): string {
  try {
    return localStorage.getItem('unabridged:key') ?? '';
  } catch {
    return '';
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-api-key': apiKey() };
  let body = init.body;
  if (init.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(init.json);
  }
  const response = await fetch(`/api${path}`, { ...init, body, headers: { ...headers, ...(init.headers as Record<string, string>) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError((data as { error?: string }).error ?? `Request failed: HTTP ${response.status}`, response.status);
  return data as T;
}

/** Load a resource and refresh it on an interval while the tab is visible. */
export function useResource<T>(path: string | null, refreshMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pathRef = useRef(path);
  pathRef.current = path;

  const reload = useCallback(async () => {
    if (!pathRef.current) return;
    try {
      const result = await api<T>(pathRef.current);
      setData(result);
      setError(null);
    } catch (caught) {
      setError((caught as Error).message);
    }
  }, []);

  useEffect(() => {
    setData(null);
    void reload();
    if (!refreshMs) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, refreshMs);
    return () => clearInterval(timer);
  }, [path, refreshMs, reload]);

  return { data, error, reload };
}

export function fullTextUrl(feed: Pick<FeedSummary, 'url' | 'options'>): string {
  const params = new URLSearchParams({ url: feed.url, max: String(feed.options.max), links: feed.options.links });
  if (feed.options.exclude) params.set('exc', '1');
  return `${location.origin}/makefulltextfeed.php?${params}`;
}
