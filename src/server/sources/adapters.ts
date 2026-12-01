import type { FeedItem } from '../feed/parse.ts';
import { isRedditFeed, prepareRedditItem, redditContent, redditFooter } from './reddit.ts';
import { isXBridgeFeed } from './x.ts';
import { isYouTubeFeed, videoContent } from './youtube.ts';

/** How items of one kind of source become articles. */
export type ItemAdapter = {
  /** False when the item page cannot be extracted, so the content comes from the feed alone. */
  extract: boolean;
  /** Article HTML built from the feed item, or null to use extraction or the feed's own body. */
  content: (item: FeedItem) => string | null;
  /** Rewrite an item before anything else sees it, like pointing it at the article it shares. */
  prepare?: (item: FeedItem) => FeedItem;
  /** HTML added after the article, like a link to the discussion. */
  footer?: (item: FeedItem) => string | null;
};

// Link aggregators (Lobsters, Hacker News) point at the article and name the thread in <comments>.
const commentsLink = (item: FeedItem) => (item.comments ? `<p><a href="${item.comments}">Comments</a></p>` : null);
const DEFAULT: ItemAdapter = { extract: true, content: () => null, footer: commentsLink };
const YOUTUBE: ItemAdapter = { extract: false, content: videoContent };
const REDDIT: ItemAdapter = { extract: true, content: redditContent, prepare: prepareRedditItem, footer: redditFooter };
// A post is the whole item; its status page has nothing more to extract.
const X: ItemAdapter = { extract: false, content: (item) => item.content ?? item.summary };

export function adapterFor(feedUrl: string): ItemAdapter {
  if (isYouTubeFeed(feedUrl)) return YOUTUBE;
  if (isRedditFeed(feedUrl)) return REDDIT;
  if (isXBridgeFeed(feedUrl)) return X;
  return DEFAULT;
}
