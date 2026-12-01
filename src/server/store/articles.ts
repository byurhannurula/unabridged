import { sql, type ArticleRow } from '../db.ts';
import type { ExtractResult } from '../extract/extractor.ts';

// Minutes to wait before retrying a failed article, indexed by attempt count.
const RETRY_MINUTES = [10, 60, 360, 1440];

const selectOne = sql('SELECT * FROM articles WHERE url = ?');
const upsert = sql(
  `INSERT INTO articles(url, feed_id, title, author, published, content, method, rule_file, status, error, http_status,
                        word_count, pages, fetched_at, duration_ms, attempts, next_retry_at, image, language)
   VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT(url) DO UPDATE SET
     feed_id = COALESCE(excluded.feed_id, feed_id), title = excluded.title, author = excluded.author,
     published = excluded.published, content = excluded.content, method = excluded.method,
     rule_file = excluded.rule_file, status = excluded.status, error = excluded.error,
     http_status = excluded.http_status, word_count = excluded.word_count, pages = excluded.pages,
     fetched_at = excluded.fetched_at, duration_ms = excluded.duration_ms, attempts = excluded.attempts,
     next_retry_at = excluded.next_retry_at, image = excluded.image, language = excluded.language`,
);

export function getArticle(url: string): ArticleRow | undefined {
  return selectOne.get(url) as ArticleRow | undefined;
}

export type ArticleState = Pick<ArticleRow, 'status' | 'next_retry_at'>;

/** Status only, without the article HTML, for the checks made on every feed request. */
export function getArticleState(url: string): ArticleState | undefined {
  return sql('SELECT status, next_retry_at FROM articles WHERE url = ?').get(url) as ArticleState | undefined;
}

/** True when the article was never fetched, or it failed and its retry time has come. */
export function isDue(article: ArticleState | undefined, now = Date.now()): boolean {
  return !article || (article.status === 'failed' && (article.next_retry_at ?? 0) <= now);
}

export function saveArticle(
  result: ExtractResult,
  context: { feedId: number | null; fallbackTitle: string | null; previous: ArticleRow | undefined },
): ArticleRow {
  const ok = !result.error && Boolean(result.content);
  const { previous } = context;
  const attempts = ok ? 1 : previous?.status === 'failed' ? previous.attempts + 1 : 1;
  const retryAt = ok ? null : Date.now() + RETRY_MINUTES[Math.min(attempts - 1, RETRY_MINUTES.length - 1)] * 60_000;
  upsert.run(
    result.url,
    context.feedId,
    result.title ?? context.fallbackTitle ?? previous?.title ?? null,
    result.author,
    result.published,
    result.content,
    result.method === 'jsonld' ? 'readability' : result.method,
    result.ruleFiles.join(', ') || null,
    ok ? 'ok' : 'failed',
    result.error,
    result.httpStatus,
    result.wordCount,
    result.pages,
    Date.now(),
    result.durationMs,
    attempts,
    retryAt,
    result.image,
    result.language,
  );
  return getArticle(result.url)!;
}

export function failedArticleUrls(feedId: number): string[] {
  const rows = sql(`SELECT url FROM articles WHERE feed_id = ? AND status = 'failed'`).all(feedId) as {
    url: string;
  }[];
  return rows.map((row) => row.url);
}
