import { parseFeed } from '../feed/parse.ts';
import { httpGet } from '../http.ts';
import { feedHasFullText } from './articles.ts';
import { FEED_ACCEPT } from './feeds.ts';

export type Probe = { ok: true; items: number; fullText: boolean } | { ok: false; error: string };

/** Load and parse a feed once, without fetching any article, to see if it works and needs full text. */
export async function probeFeed(url: string): Promise<Probe> {
  try {
    const response = await httpGet(url, { accept: FEED_ACCEPT, retries: 1 });
    const feed = parseFeed(response.body, response.url);
    const sample = feed.items.slice(0, 5);
    // Most of the newest items carry the whole article, so this feed does not need Unabridged.
    const full = sample.filter((item) => feedHasFullText(item.content ?? item.summary)).length;
    return { ok: true, items: feed.items.length, fullText: sample.length > 0 && full * 2 > sample.length };
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
}
