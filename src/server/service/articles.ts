import type { ArticleRow } from '../db.ts';
import { extractArticle } from '../extract/extractor.ts';
import { getArticle, saveArticle } from '../store/articles.ts';

export type ExtractJob = {
  url: string;
  feedId?: number | null;
  /** The item body from the feed, used when the page itself yields less. */
  feedContent?: string | null;
  feedTitle?: string | null;
  /** Page HTML already in hand, to skip a second download. */
  html?: string;
};

const inflight = new Map<string, Promise<ArticleRow>>();

/** Extract one article and cache the result. Concurrent calls for one URL share a single fetch. */
export function extractAndStore(job: ExtractJob): Promise<ArticleRow> {
  const running = inflight.get(job.url);
  if (running) return running;
  const previous = getArticle(job.url);
  const task = extractArticle({ url: job.url, feedContent: job.feedContent, html: job.html })
    .then((result) =>
      saveArticle(result, { feedId: job.feedId ?? null, fallbackTitle: job.feedTitle ?? null, previous }),
    )
    .finally(() => inflight.delete(job.url));
  inflight.set(job.url, task);
  return task;
}
