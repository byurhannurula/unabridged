import type { FeedItem } from '../feed/parse.ts';

const BASE = 'https://www.reddit.com';

export type RedditKind = 'reddit-hot' | 'reddit-new' | 'reddit-top' | 'reddit-search' | 'reddit-user';
type Draft = { url: string; kind: RedditKind; label: string };

export function isRedditHost(hostname: string): boolean {
  return /(^|\.)reddit\.com$/i.test(hostname);
}

export function isRedditFeed(url: string): boolean {
  try {
    const parsed = new URL(url);
    return isRedditHost(parsed.hostname) && parsed.pathname.endsWith('.rss');
  } catch {
    return false;
  }
}

/** Accept the short forms people write, like `r/selfhosted` or `u/name`, as Reddit addresses. */
export function expandRedditShorthand(input: string): string | null {
  const match = /^\/?(r|u|user)\/([\w-]+)\/?$/i.exec(input.trim());
  if (!match) return null;
  const section = match[1].toLowerCase() === 'r' ? 'r' : 'user';
  return `${BASE}/${section}/${match[2]}/`;
}

function search(query: string, subreddit: string | null): Draft {
  const params = new URLSearchParams({ q: query, sort: 'new' });
  if (subreddit) params.set('restrict_sr', 'on');
  const path = subreddit ? `/r/${subreddit}/search.rss` : '/search.rss';
  const where = subreddit ? ` in r/${subreddit}` : '';
  return {
    url: `${BASE}${path}?${params}`,
    kind: 'reddit-search',
    label: `Reddit posts that match "${query}"${where}`,
  };
}

/** Reddit's own feeds for a subreddit, a user or a search. */
export function redditDrafts(url: URL): Draft[] {
  const parts = url.pathname.split('/').filter(Boolean);
  const query = url.searchParams.get('q')?.trim();

  if (parts[0] === 'search' && query) return [search(query, null)];
  if (parts[0] === 'r' && parts[1]) {
    const sub = parts[1];
    if (parts[2] === 'search' && query) return [search(query, sub)];
    return [
      { url: `${BASE}/r/${sub}/.rss`, kind: 'reddit-hot', label: `r/${sub}, hot posts` },
      { url: `${BASE}/r/${sub}/new/.rss`, kind: 'reddit-new', label: `r/${sub}, every new post` },
      { url: `${BASE}/r/${sub}/top/.rss?t=week`, kind: 'reddit-top', label: `r/${sub}, top posts of the week` },
    ];
  }
  if ((parts[0] === 'user' || parts[0] === 'u') && parts[1]) {
    return [{ url: `${BASE}/user/${parts[1]}/submitted/.rss`, kind: 'reddit-user', label: `Posts by u/${parts[1]}` }];
  }
  return [];
}

const LINK = /<a href="([^"]+)">\[link\]<\/a>/;
const COMMENTS = /<a href="([^"]+)">\[comments\]<\/a>/;

// Reddit-hosted video and galleries have no page to extract; the feed's own HTML shows them.
function isExternalArticle(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return !isRedditHost(host) && host !== 'v.redd.it' && host !== 'redd.it';
  } catch {
    return false;
  }
}

const decode = (href: string) => href.replace(/&amp;/g, '&');

/**
 * Point link posts at the article they share, so that page is extracted, and keep the thread as
 * `comments`. Text posts keep the thread URL.
 */
export function prepareRedditItem(item: FeedItem): FeedItem {
  const html = item.content ?? '';
  const link = LINK.exec(html)?.[1];
  const comments = decode(COMMENTS.exec(html)?.[1] ?? item.url);
  if (link && isExternalArticle(decode(link))) return { ...item, url: decode(link), comments };
  return { ...item, comments };
}

/** A text post, video or gallery: the feed already carries everything there is. */
export function redditContent(item: FeedItem): string | null {
  return isExternalArticle(item.url) ? null : item.content;
}

export function redditFooter(item: FeedItem): string | null {
  return item.comments ? `<p><a href="${item.comments}">Comments on Reddit</a></p>` : null;
}
