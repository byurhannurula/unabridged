import type { FeedItem } from '../feed/parse.ts';

const FEED_BASE = 'https://www.youtube.com/feeds/videos.xml';

export function isYouTubeHost(hostname: string): boolean {
  return /(^|\.)youtube\.com$/i.test(hostname) || /(^|\.)youtu\.be$/i.test(hostname);
}

export function isYouTubeFeed(url: string): boolean {
  try {
    const parsed = new URL(url);
    return isYouTubeHost(parsed.hostname) && parsed.pathname === '/feeds/videos.xml';
  } catch {
    return false;
  }
}

export function channelFeed(channelId: string): string {
  return `${FEED_BASE}?channel_id=${channelId}`;
}

export function playlistFeed(playlistId: string): string {
  return `${FEED_BASE}?playlist_id=${playlistId}`;
}

/**
 * YouTube keeps per-channel playlists: UU<id> is every upload, UULF<id> only long-form videos, so
 * subscribing to UULF drops Shorts. Neither is documented; the channel feed is the documented fallback.
 */
export function videosOnlyFeed(channelId: string): string {
  return playlistFeed(`UULF${channelId.slice(2)}`);
}

const CHANNEL_ID = /(?:channel_id=|\/channel\/|"(?:externalId|channelId)":")(UC[\w-]{22})/;

export function channelIdFromHtml(html: string): string | null {
  return CHANNEL_ID.exec(html)?.[1] ?? null;
}

/** Channel or playlist IDs that can be read from the URL alone, without a fetch. */
export function idsFromUrl(url: URL): { channelId?: string; playlistId?: string } {
  const playlistId = url.searchParams.get('list');
  if (playlistId) return { playlistId };
  const channel = /^\/channel\/(UC[\w-]{22})/.exec(url.pathname);
  if (channel) return { channelId: channel[1] };
  const fromFeed = url.searchParams.get('channel_id');
  return fromFeed ? { channelId: fromFeed } : {};
}

function escapeHtml(value: string): string {
  return value.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);
}

function linkify(text: string): string {
  return escapeHtml(text)
    .replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (url) => `<a href="${url}">${url}</a>`)
    .replace(/\n/g, '<br>');
}

/** Video pages need JavaScript, so build the article from the feed: player, thumbnail link and description. */
export function videoContent(item: FeedItem): string | null {
  const media = item.media;
  const videoId = media?.videoId ?? (item.url ? new URL(item.url).searchParams.get('v') : null);
  if (!videoId) return null;
  const watch = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  const parts = [
    `<p><iframe width="640" height="360" src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}" title="${escapeHtml(item.title)}" allowfullscreen></iframe></p>`,
  ];
  if (media?.thumbnail) {
    parts.push(
      `<p><a href="${watch}"><img src="${escapeHtml(media.thumbnail)}" alt="${escapeHtml(item.title)}"></a></p>`,
    );
  }
  if (media?.description) parts.push(`<p>${linkify(media.description)}</p>`);
  return parts.join('\n');
}
