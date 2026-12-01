import { parseFeed } from '../feed/parse.ts';
import { httpGet } from '../http.ts';
import { normalizeUrl } from '../service/options.ts';
import { expandRedditShorthand, isRedditHost, redditDrafts, type RedditKind } from './reddit.ts';
import { isXHost, xDrafts } from './x.ts';
import { channelFeed, channelIdFromHtml, idsFromUrl, isYouTubeHost, playlistFeed, videosOnlyFeed } from './youtube.ts';

export type SourceKind =
  | 'feed'
  | 'discovered'
  | 'youtube-videos'
  | 'youtube-all'
  | 'youtube-playlist'
  | 'github-releases'
  | 'github-activity'
  | 'bluesky'
  | 'medium'
  | 'hackernews'
  | 'lobsters'
  | RedditKind
  | 'x-user'
  | 'x-search'
  | 'page';

export type Candidate = {
  url: string;
  kind: SourceKind;
  label: string;
  /** Filled when the candidate was fetched and parsed. */
  title: string | null;
  items: number | null;
  error: string | null;
};

type Draft = Pick<Candidate, 'url' | 'kind' | 'label'>;

const FEED_ACCEPT =
  'application/rss+xml, application/atom+xml, application/feed+json, application/xml;q=0.9, */*;q=0.5';
const COMMON_PATHS = ['/feed', '/rss.xml', '/feed.xml', '/atom.xml', '/index.xml'];
const MAX_CHECKS = 5;

function youtubeChannel(channelId: string): Draft[] {
  return [
    { url: videosOnlyFeed(channelId), kind: 'youtube-videos', label: 'YouTube videos, without Shorts' },
    { url: channelFeed(channelId), kind: 'youtube-all', label: 'All YouTube uploads, with Shorts' },
  ];
}

/** Sites with a native feed at a predictable address. These need no page fetch. */
function shortcuts(url: URL): Draft[] {
  const host = url.hostname.replace(/^www\./, '');
  const parts = url.pathname.split('/').filter(Boolean);

  if (isYouTubeHost(url.hostname)) {
    const { channelId, playlistId } = idsFromUrl(url);
    if (playlistId) return [{ url: playlistFeed(playlistId), kind: 'youtube-playlist', label: 'YouTube playlist' }];
    if (channelId) return youtubeChannel(channelId);
  }
  if (host === 'github.com' && parts.length >= 2) {
    return [
      {
        url: `https://github.com/${parts[0]}/${parts[1]}/releases.atom`,
        kind: 'github-releases',
        label: 'GitHub releases',
      },
    ];
  }
  if (host === 'github.com' && parts.length === 1) {
    return [{ url: `https://github.com/${parts[0]}.atom`, kind: 'github-activity', label: 'GitHub public activity' }];
  }
  if (host === 'bsky.app' && parts[0] === 'profile' && parts[1]) {
    return [{ url: `https://bsky.app/profile/${parts[1]}/rss`, kind: 'bluesky', label: 'Bluesky posts' }];
  }
  if (host === 'medium.com' && parts[0]?.startsWith('@')) {
    return [{ url: `https://medium.com/feed/${parts[0]}`, kind: 'medium', label: 'Medium posts' }];
  }
  if (isRedditHost(url.hostname)) return redditDrafts(url);
  if (isXHost(url.hostname)) return xDrafts(url);
  if (host === 'lobste.rs') {
    if (parts[0] === 't' && parts[1]) {
      return [
        { url: `https://lobste.rs/t/${parts[1]}.rss`, kind: 'lobsters', label: `Lobsters stories tagged ${parts[1]}` },
      ];
    }
    return [
      { url: 'https://lobste.rs/rss', kind: 'lobsters', label: 'Lobsters front page' },
      { url: 'https://lobste.rs/newest.rss', kind: 'lobsters', label: 'Lobsters, every new story' },
    ];
  }
  if (host === 'news.ycombinator.com') {
    return [{ url: 'https://news.ycombinator.com/rss', kind: 'hackernews', label: 'Hacker News front page' }];
  }
  return [];
}

const LINK_TAG = /<link\b[^>]*>/gi;
const FEED_TYPE = /application\/(?:rss\+xml|atom\+xml|feed\+json)/i;

/** Feeds a page announces with <link rel="alternate" type="application/rss+xml" href="…">. */
export function discoverLinks(html: string, base: string): string[] {
  const found: string[] = [];
  for (const tag of html.match(LINK_TAG) ?? []) {
    if (!/rel=["']?alternate/i.test(tag) || !FEED_TYPE.test(tag)) continue;
    const href = /href=["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href) continue;
    try {
      const url = new URL(href.replace(/&amp;/g, '&'), base).href;
      if (!found.includes(url)) found.push(url);
    } catch {
      continue;
    }
  }
  return found;
}

async function check(draft: Draft): Promise<Candidate> {
  try {
    const response = await httpGet(draft.url, { accept: FEED_ACCEPT, retries: 0 });
    const feed = parseFeed(response.body, response.url);
    return { ...draft, url: response.url, title: feed.title, items: feed.items.length, error: null };
  } catch (error) {
    return { ...draft, title: null, items: null, error: (error as Error).message };
  }
}

async function checkAll(drafts: Draft[]): Promise<Candidate[]> {
  const results: Candidate[] = [];
  for (const draft of drafts.slice(0, MAX_CHECKS)) results.push(await check(draft));
  // The videos-only playlist feed is titled just "Videos"; borrow the channel's name.
  const channel = results.find((c) => c.kind === 'youtube-all' && c.title);
  for (const c of results) if (c.kind === 'youtube-videos' && channel) c.title = channel.title;
  return results;
}

/**
 * Turn whatever the person pasted into feed candidates: a feed as-is, a known site's native feed,
 * feeds the page links to, a feed at a common path, or, as the last choice, the page itself.
 */
export async function resolveSource(input: string): Promise<Candidate[]> {
  const url = new URL(normalizeUrl(expandRedditShorthand(input) ?? input));
  const known = shortcuts(url);
  if (known.length) return checkAll(known);

  let page;
  try {
    page = await httpGet(url.href, { accept: FEED_ACCEPT, retries: 0 });
  } catch (error) {
    return [
      {
        url: url.href,
        kind: 'feed',
        label: 'Address as entered',
        title: null,
        items: null,
        error: (error as Error).message,
      },
    ];
  }

  try {
    const feed = parseFeed(page.body, page.url);
    return [{ url: page.url, kind: 'feed', label: 'Feed', title: feed.title, items: feed.items.length, error: null }];
  } catch {
    // Not a feed; treat it as a page.
  }

  const finalUrl = new URL(page.url);
  const drafts: Draft[] = [];
  if (isYouTubeHost(finalUrl.hostname)) {
    const channelId = channelIdFromHtml(page.body);
    if (channelId) drafts.push(...youtubeChannel(channelId));
  }
  if (!drafts.length) {
    drafts.push(
      ...discoverLinks(page.body, page.url).map((href) => ({
        url: href,
        kind: 'discovered' as const,
        label: 'Linked from the page',
      })),
    );
  }

  let candidates = await checkAll(drafts);
  if (!candidates.some((c) => !c.error)) {
    const guesses = COMMON_PATHS.map((path) => ({
      url: new URL(path, finalUrl.origin).href,
      kind: 'discovered' as const,
      label: 'Common feed address',
    }));
    candidates = [...candidates, ...(await checkAll(guesses)).filter((c) => !c.error).slice(0, 1)];
  }

  // A YouTube channel page has no article to extract.
  if (isYouTubeHost(finalUrl.hostname))
    return [...candidates.filter((c) => !c.error), ...candidates.filter((c) => c.error)];
  const asPage: Candidate = {
    url: page.url,
    kind: 'page',
    label: 'This page as one article (for a single article, not a list page)',
    title: null,
    items: 1,
    error: null,
  };
  return [...candidates.filter((c) => !c.error), asPage, ...candidates.filter((c) => c.error)];
}
