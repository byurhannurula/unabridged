import { config } from './config.ts';
import { isTextual } from './extract/media.ts';
import { assertPublicUrl } from './guard.ts';

export type FetchResult = {
  url: string;
  status: number;
  headers: Headers;
  body: string;
  contentType: string;
  notModified: boolean;
  /** Time spent queued behind other requests and per-host spacing, not on the network. */
  waitedMs: number;
};

/**
 * Name the blocker when we can tell: a Cloudflare browser check needs JavaScript, so no rule or
 * header gets past it, and the person should know that before they try.
 */
export function statusMessage(response: Pick<Response, 'status' | 'statusText' | 'headers'>): string {
  const base = `HTTP ${response.status} ${response.statusText}`.trim();
  if (response.headers.get('cf-mitigated') === 'challenge') {
    return `${base}: blocked by Cloudflare's browser check. The site needs a real browser, so the feed's own text is used.`;
  }
  return base;
}

export class HttpError extends Error {
  status: number | null;
  headers: Headers | undefined;
  /** Refused before sending, because the address is private. Retrying cannot help. */
  blocked = false;
  constructor(message: string, status: number | null = null, headers?: Headers) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

type Waiter = () => void;

class Limiter {
  private active = 0;
  private queue: Waiter[] = [];
  private max: number;
  constructor(max: number) {
    this.max = max;
  }
  /** True when nothing runs or waits, so the limiter can be dropped. */
  get idle(): boolean {
    return this.active === 0 && this.queue.length === 0;
  }
  async run<T>(task: () => Promise<T>): Promise<T> {
    // A released slot goes straight to the next waiter, so a new caller cannot take it in between.
    if (this.active >= this.max) await new Promise<void>((resolve) => this.queue.push(resolve));
    else this.active++;
    try {
      return await task();
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.active--;
    }
  }
}

const globalLimiter = new Limiter(config.concurrency);
const lastStart = new Map<string, number>();
const cooldownUntil = new Map<string, number>();
const hostLimiters = new Map<string, Limiter>();

function hostLimiter(host: string): Limiter {
  let limiter = hostLimiters.get(host);
  if (!limiter) {
    limiter = new Limiter(config.perHostConcurrency);
    hostLimiters.set(host, limiter);
  }
  return limiter;
}

/** Forget hosts with no work and no pending delay, so the maps do not grow with every site ever seen. */
function forgetIdleHosts(): void {
  const now = Date.now();
  for (const [host, limiter] of hostLimiters) if (limiter.idle) hostLimiters.delete(host);
  for (const [host, at] of lastStart) if (at + config.perHostDelayMs < now) lastStart.delete(host);
  for (const [host, until] of cooldownUntil) if (until < now) cooldownUntil.delete(host);
}

setInterval(forgetIdleHosts, 10 * 60_000).unref();

const CHARSET_META = /<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/i;

function decode(bytes: Uint8Array, contentType: string): string {
  let charset = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1];
  if (!charset) {
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
    charset = CHARSET_META.exec(head)?.[1] ?? /<\?xml[^>]+encoding=["']([\w-]+)/i.exec(head)?.[1];
  }
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

async function readLimited(response: Response): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared > config.maxResponseBytes)
    throw new HttpError(`Response too large (${declared} bytes)`, response.status);
  if (!response.body) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > config.maxResponseBytes)
      throw new HttpError(`Response too large (over ${config.maxResponseBytes} bytes)`, response.status);
    chunks.push(chunk);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export type FetchOptions = {
  headers?: Record<string, string>;
  accept?: string;
  etag?: string | null;
  lastModified?: string | null;
  retries?: number;
  /** Skip reading the body of non-page responses (images, PDFs, archives). */
  textOnly?: boolean;
};

const MAX_REDIRECTS = 5;

async function attempt(url: string, options: FetchOptions): Promise<FetchResult> {
  const baseHeaders: Record<string, string> = {
    'user-agent': config.userAgent,
    accept: options.accept ?? 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'accept-language': 'en-US,en;q=0.9',
  };
  const headers: Record<string, string> = { ...baseHeaders, ...lowerKeys(options.headers ?? {}) };
  if (options.etag) headers['if-none-match'] = options.etag;
  if (options.lastModified) headers['if-modified-since'] = options.lastModified;
  const ruleHeaders = Object.keys(lowerKeys(options.headers ?? {}));

  // Follow redirects by hand, so every hop passes the private-address check.
  const signal = AbortSignal.timeout(config.fetchTimeoutMs);
  let current = url;
  let response: Response;
  for (let hop = 0; ; hop++) {
    try {
      await assertPublicUrl(current);
    } catch (error) {
      const blocked = new HttpError((error as Error).message);
      blocked.blocked = true;
      throw blocked;
    }
    try {
      response = await fetch(current, { headers, redirect: 'manual', signal });
    } catch (error) {
      throw new HttpError(describeNetworkError(error));
    }
    const location = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || response.status === 304 || !location) break;
    await response.body?.cancel();
    if (hop >= MAX_REDIRECTS) throw new HttpError(`Too many redirects (over ${MAX_REDIRECTS})`, response.status);
    const next = new URL(location, current);
    // Headers from a site rule (often a cookie) are for that site only; fetch() does the same for credentials.
    if (next.origin !== new URL(current).origin) {
      for (const name of [...ruleHeaders, 'cookie', 'authorization']) delete headers[name];
      Object.assign(headers, { ...baseHeaders, ...headers });
    }
    current = next.href;
  }
  const contentType = response.headers.get('content-type') ?? '';
  if (response.status === 304) {
    return {
      url: current,
      status: 304,
      headers: response.headers,
      body: '',
      contentType,
      notModified: true,
      waitedMs: 0,
    };
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new HttpError(statusMessage(response), response.status, response.headers);
  }
  if (options.textOnly && !isTextual(contentType)) {
    await response.body?.cancel();
    return {
      url: current,
      status: response.status,
      headers: response.headers,
      body: '',
      contentType,
      notModified: false,
      waitedMs: 0,
    };
  }
  const bytes = await readLimited(response);
  return {
    url: current,
    status: response.status,
    headers: response.headers,
    body: decode(bytes, contentType),
    contentType,
    notModified: false,
    waitedMs: 0,
  };
}

function lowerKeys(record: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key.toLowerCase(), value]));
}

function describeNetworkError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError') return `Timed out after ${config.fetchTimeoutMs} ms`;
    const cause = (error as Error & { cause?: { code?: string; message?: string } }).cause;
    if (cause?.code) return `${cause.code}: ${cause.message ?? error.message}`;
    return error.message;
  }
  return String(error);
}

function isRetryable(error: unknown): boolean {
  if (!(error instanceof HttpError) || error.blocked) return false;
  return error.status === null || error.status >= 500;
}

function retryAfterMs(headers: Headers | undefined): number {
  const raw = headers?.get('retry-after');
  if (!raw) return 60_000;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return Math.min(Math.max(seconds * 1000, 5_000), 3_600_000);
  const date = Date.parse(raw);
  return Number.isNaN(date) ? 60_000 : Math.min(Math.max(date - Date.now(), 5_000), 3_600_000);
}

/** Space out requests to one host, and back off entirely after it answers 429. */
async function politeness(host: string): Promise<void> {
  const blocked = cooldownUntil.get(host) ?? 0;
  if (blocked > Date.now()) {
    throw new HttpError(`Rate limited by ${host}; paused for ${Math.ceil((blocked - Date.now()) / 1000)} s`, 429);
  }
  const wait = (lastStart.get(host) ?? 0) + config.perHostDelayMs - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastStart.set(host, Date.now());
}

export async function httpGet(url: string, options: FetchOptions = {}): Promise<FetchResult> {
  const host = new URL(url).host;
  const queued = Date.now();
  let waited = 0;
  const retries = options.retries ?? 1;
  // Queue per host first, so requests waiting on a slow or rate-limited host do not hold global slots.
  return hostLimiter(host).run(async () => {
    let lastError: unknown;
    for (let i = 0; i <= retries; i++) {
      try {
        await politeness(host);
        const result = await globalLimiter.run(() => {
          waited = Date.now() - queued;
          return attempt(url, options);
        });
        return { ...result, waitedMs: waited };
      } catch (error) {
        lastError = error;
        if (error instanceof HttpError && error.status === 429 && error.headers) {
          cooldownUntil.set(host, Date.now() + retryAfterMs(error.headers));
        }
        if (!isRetryable(error) || i === retries) break;
        await new Promise((resolve) => setTimeout(resolve, 800 * (i + 1)));
      }
    }
    throw lastError;
  });
}
