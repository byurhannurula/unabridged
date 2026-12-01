import { useCallback, useEffect, useRef, useState } from 'react';

export type FeedStatus = 'ok' | 'stale' | 'error' | 'pending';
export type FetchStatus = 'ok' | 'stale' | 'error' | 'not_modified';
export type Method = 'siteconfig' | 'readability' | 'feed' | 'media' | 'none';

export type LinkMode = 'preserve' | 'remove' | 'footnotes';
export type FeedFilters = { include: string[]; exclude: string[]; maxAgeDays: number | null };
export type FeedOptions = { max: number; links: LinkMode; exclude: boolean; summary: boolean; filters: FeedFilters };

export type Candidate = {
  url: string;
  kind: string;
  label: string;
  title: string | null;
  items: number | null;
  error: string | null;
};

export type FeedSummary = {
  id: number;
  url: string;
  slug: string;
  name: string | null;
  displayName: string;
  /** Stable address for feed readers, built on the server from PUBLIC_URL. */
  readerUrl: string;
  title: string | null;
  site_url: string | null;
  options: FeedOptions;
  created_at: number;
  last_request_at: number | null;
  last_fetch_at: number | null;
  last_success_at: number | null;
  last_status: FeedStatus;
  last_error: string | null;
  request_count: number;
  recent: { status: FetchStatus; started_at: number; items_failed: number }[];
  articles: { ok: number; failed: number };
  health: { fetches7d: number; failures7d: number; averageMs: number | null; failingInRow: number };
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

export type AlertSettings = {
  url: string;
  format: 'ntfy' | 'json';
  afterFailures: number;
  tokenSet: boolean;
  /** False while only environment variables apply. */
  savedInDashboard: boolean;
};

export type Settings = { alerts: AlertSettings };

export type Stats = {
  feeds: { total: number; ok: number | null; stale: number | null; error: number | null };
  fetches24h: { total: number; ok: number | null; stale: number | null; error: number | null };
  articles24h: {
    total: number;
    ok: number | null;
    failed: number | null;
    siteconfig: number | null;
    readability: number | null;
    feed: number | null;
  };
  memory: { rss: number; heapUsed: number };
  uptimeMs: number;
  rules: { files: number; customFiles: number; updatedAt: number | null; error: string | null; updating: boolean };
  links: { base: string; fromConfig: boolean; keyRequired: boolean };
  /** Null when NOTIFY_URL is not set. */
  alerts: { format: 'ntfy' | 'json'; afterFailures: number } | null;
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

/** Sent on `window` when any request gets a 401, so the app can ask for the key again. */
export const LOCKED_EVENT = 'unabridged:locked';

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-api-key': apiKey() };
  let body = init.body;
  if (init.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(init.json);
  }
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      body,
      headers: { ...headers, ...(init.headers as Record<string, string>) },
    });
  } catch {
    // fetch() only rejects when no response arrived at all.
    throw new ApiError('Cannot reach the Unabridged server. Check that it is running, then reload the page.', 0);
  }
  if (response.status === 401) window.dispatchEvent(new Event(LOCKED_EVENT));
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new ApiError(
      (data as { error?: string }).error ?? `Request failed: HTTP ${response.status}`,
      response.status,
    );
  return data as T;
}

type AsyncState<T> = { key: string; data: T | null; error: string | null };

/**
 * Run `load` whenever `key` changes, and again on `reload()` or every `refreshMs` while the tab is visible
 * (and at once when it becomes visible again).
 * A null key means "nothing to load". Data from an older key is never returned for a newer one.
 */
export function useAsync<T>(key: string | null, load: () => Promise<T>, refreshMs = 0) {
  const [state, setState] = useState<AsyncState<T> | null>(null);
  const [version, setVersion] = useState(0);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    if (key === null) return;
    let cancelled = false;
    loadRef.current().then(
      (data) => !cancelled && setState({ key, data, error: null }),
      (error: unknown) =>
        !cancelled &&
        setState((prev) => ({ key, data: prev?.key === key ? prev.data : null, error: (error as Error).message })),
    );
    return () => {
      cancelled = true;
    };
    // `version` is a deliberate trigger: bumping it re-runs the load for the same key.
    // oxlint-disable-next-line react/exhaustive-deps, react/exhaustive-effect-dependencies
  }, [key, version]);

  useEffect(() => {
    if (!refreshMs || key === null) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') setVersion((n) => n + 1);
    }, refreshMs);
    // Hidden tabs skip ticks, so catch up as soon as the tab is back instead of at the next tick.
    const onVisible = () => {
      if (document.visibilityState === 'visible') setVersion((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [key, refreshMs]);

  const reload = useCallback(() => setVersion((n) => n + 1), []);
  const current = state && state.key === key ? state : null;
  return {
    data: current?.data ?? null,
    error: current?.error ?? null,
    loading: key !== null && current === null,
    reload,
  };
}

/** GET an API path with useAsync. */
export function useResource<T>(path: string | null, refreshMs = 0) {
  return useAsync<T>(path, () => api<T>(path!), refreshMs);
}

export type ImportResult = {
  title: string | null;
  source: string;
  status: 'added' | 'exists' | 'skipped' | 'failed' | 'full-text';
  slug?: string;
  /** The address the rewritten OPML uses for this feed. */
  address?: string;
  error?: string;
};

export type ImportResponse = { results: ImportResult[]; opml: string };

/** Save text as a file through the browser's download. */
export function downloadText(name: string, text: string, type = 'text/x-opml'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** GET a text resource from the API, with the stored key. */
export async function apiText(path: string): Promise<string> {
  const response = await fetch(`/api${path}`, { headers: { 'x-api-key': apiKey() } });
  if (!response.ok) throw new ApiError(`Request failed: HTTP ${response.status}`, response.status);
  return response.text();
}
