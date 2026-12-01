import type { FeedItem } from '../feed/parse.ts';
import { isYouTubeFeed, videoContent } from './youtube.ts';

/** How items of one kind of source become articles. */
export type ItemAdapter = {
  /** False when the item page cannot be extracted, so the content comes from the feed alone. */
  extract: boolean;
  /** Article HTML built from the feed item, or null to use extraction or the feed's own body. */
  content: (item: FeedItem) => string | null;
};

const DEFAULT: ItemAdapter = { extract: true, content: () => null };
const YOUTUBE: ItemAdapter = { extract: false, content: videoContent };

export function adapterFor(feedUrl: string): ItemAdapter {
  return isYouTubeFeed(feedUrl) ? YOUTUBE : DEFAULT;
}
