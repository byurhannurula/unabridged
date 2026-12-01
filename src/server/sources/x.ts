import { config } from '../config.ts';
import { RequestError } from '../service/options.ts';

type Draft = { url: string; kind: 'x-user' | 'x-search'; label: string };

// Paths on x.com that are app pages, not accounts.
const RESERVED = new Set([
  'home',
  'explore',
  'i',
  'search',
  'settings',
  'notifications',
  'messages',
  'hashtag',
  'intent',
]);

export function isXHost(hostname: string): boolean {
  return /(^|\.)(x|twitter)\.com$/i.test(hostname);
}

export type Bridges = { nitterUrl: string; rsshubUrl: string };

/**
 * X has no public feeds and its API is paid, so posts come through a bridge the person runs:
 * Nitter (`/<user>/rss`) or RSSHub (`/twitter/user/<user>`).
 */
export function xDrafts(url: URL, bridges: Bridges = config): Draft[] {
  const parts = url.pathname.split('/').filter(Boolean);
  const hashtag = parts[0] === 'hashtag' && parts[1] ? `#${parts[1]}` : null;
  const query = hashtag ?? (parts[0] === 'search' ? url.searchParams.get('q')?.trim() : null);
  const user = !query && parts[0] && !RESERVED.has(parts[0].toLowerCase()) ? parts[0] : null;
  if (!query && !user) return [];

  const { nitterUrl: nitter, rsshubUrl: rsshub } = bridges;
  if (!nitter && !rsshub) {
    throw new RequestError(
      'X has no public feeds. Set NITTER_URL or RSSHUB_URL to a Nitter or RSSHub server you run, then try again.',
      400,
    );
  }

  const drafts: Draft[] = [];
  if (user) {
    const label = `Posts by @${user}`;
    if (nitter) drafts.push({ url: `${nitter}/${user}/rss`, kind: 'x-user', label: `${label}, through Nitter` });
    if (rsshub)
      drafts.push({ url: `${rsshub}/twitter/user/${user}`, kind: 'x-user', label: `${label}, through RSSHub` });
  } else if (query) {
    const label = `Posts that match "${query}"`;
    const params = new URLSearchParams({ f: 'tweets', q: query });
    if (nitter)
      drafts.push({ url: `${nitter}/search/rss?${params}`, kind: 'x-search', label: `${label}, through Nitter` });
    if (rsshub) {
      drafts.push({
        url: `${rsshub}/twitter/keyword/${encodeURIComponent(query)}`,
        kind: 'x-search',
        label: `${label}, through RSSHub`,
      });
    }
  }
  return drafts;
}

/** Feeds served by the configured bridge. Their items are the posts themselves. */
export function isXBridgeFeed(url: string, bridges: Bridges = config): boolean {
  const { nitterUrl, rsshubUrl } = bridges;
  return (!!nitterUrl && url.startsWith(`${nitterUrl}/`)) || (!!rsshubUrl && url.startsWith(`${rsshubUrl}/twitter/`));
}
