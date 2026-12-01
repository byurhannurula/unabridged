import { config } from '../config.ts';
import type { LinkMode } from '../extract/clean.ts';
import { NO_FILTERS, normalizeFilters, type FeedFilters } from './filters.ts';

export type FeedOptions = {
  max: number;
  links: LinkMode;
  /** Drop items whose full text could not be found. Full-Text RSS calls this `exc`. */
  exclude: boolean;
  /** Put the original excerpt in <description> and the full text only in <content:encoded>. */
  summary: boolean;
  filters: FeedFilters;
};

export class RequestError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

const TRUE_VALUES = new Set(['1', 'true', 'yes', 'on']);

/** Accept the URL forms Full-Text RSS accepted: sec:// for https, and bare hosts. */
export function normalizeUrl(raw: string): string {
  let url = raw.trim();
  if (url.startsWith('sec://')) url = `https://${url.slice('sec://'.length)}`;
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new RequestError(`Not a valid URL: ${raw}`, 400);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new RequestError('Only http and https URLs are supported', 400);
  }
  return parsed.href;
}

type Params = URLSearchParams | Record<string, string | undefined>;

function read(params: Params, key: string): string | undefined {
  return (params instanceof URLSearchParams ? params.get(key) : params[key]) ?? undefined;
}

function flag(params: Params, key: string): boolean {
  return TRUE_VALUES.has((read(params, key) ?? '').toLowerCase());
}

export function parseOptions(params: Params): FeedOptions {
  const max = Number.parseInt(read(params, 'max') ?? '', 10);
  const links = read(params, 'links');
  return {
    max: Math.min(Number.isFinite(max) && max > 0 ? max : config.defaultMaxItems, config.maxItemsLimit),
    links: links === 'remove' || links === 'footnotes' ? links : 'preserve',
    exclude: flag(params, 'exc'),
    summary: flag(params, 'summary'),
    filters: NO_FILTERS,
  };
}

/** Options from an older stored row may lack newer fields. */
export function storedOptions(json: string): FeedOptions {
  const value = JSON.parse(json) as Partial<FeedOptions>;
  return {
    max: value.max ?? config.defaultMaxItems,
    links: value.links ?? 'preserve',
    exclude: value.exclude ?? false,
    summary: value.summary ?? false,
    filters: normalizeFilters(value.filters),
  };
}

export function toQuery(url: string, options: FeedOptions): URLSearchParams {
  const query = new URLSearchParams({ url, max: String(options.max), links: options.links });
  if (options.exclude) query.set('exc', '1');
  if (options.summary) query.set('summary', '1');
  return query;
}
