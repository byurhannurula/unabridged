import { config } from './config.ts';
import type { FeedRow } from './db.ts';

/** Base address for links we hand out: PUBLIC_URL when set, else the origin this request came in on. */
export function baseUrl(requestUrl: string): string {
  return config.publicUrl || new URL(requestUrl).origin;
}

export function readerUrl(feed: Pick<FeedRow, 'slug'>, base: string): string {
  const url = new URL(`/f/${feed.slug}`, `${base}/`);
  if (config.apiKey) url.searchParams.set('key', config.apiKey);
  return url.href;
}
