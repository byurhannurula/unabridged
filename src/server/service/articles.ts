import { config } from '../config.ts';
import type { ArticleRow } from '../db.ts';
import { wordCount } from '../extract/dom.ts';
import { extractArticle, type ExtractResult } from '../extract/extractor.ts';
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

/** True when the feed already carries the whole article, as Medium and many blogs do. */
export function feedHasFullText(content: string | null | undefined): boolean {
  return config.feedFullTextWords > 0 && wordCount(content) >= config.feedFullTextWords;
}

function fromFeed(job: ExtractJob): ExtractResult {
  return {
    url: job.url,
    finalUrl: job.url,
    title: job.feedTitle ?? null,
    author: null,
    published: null,
    content: job.feedContent ?? null,
    image: null,
    language: null,
    method: 'feed',
    ruleFiles: [],
    pages: 0,
    wordCount: wordCount(job.feedContent),
    httpStatus: null,
    durationMs: 0,
    error: null,
    steps: ['The feed already has the full text; the page was not fetched'],
  };
}

/** Extract one article and cache the result. Concurrent calls for one URL share a single fetch. */
export function extractAndStore(job: ExtractJob): Promise<ArticleRow> {
  if (job.html === undefined && feedHasFullText(job.feedContent)) {
    const previous = getArticle(job.url);
    return Promise.resolve(
      saveArticle(fromFeed(job), { feedId: job.feedId ?? null, fallbackTitle: job.feedTitle ?? null, previous }),
    );
  }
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
