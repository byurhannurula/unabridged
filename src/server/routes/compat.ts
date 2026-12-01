import { Hono, type Context } from 'hono';
import { keyMatches } from '../auth.ts';
import { renderJson, renderRss } from '../feed/render.ts';
import { extractAndStore } from '../service/articles.ts';
import { buildFullTextFeed } from '../service/feeds.ts';
import { normalizeUrl, parseOptions, RequestError } from '../service/options.ts';

/** Endpoints with the same paths and query parameters as FiveFilters Full-Text RSS. */
export const compat = new Hono();

function errorStatus(error: unknown): 400 | 403 | 500 | 502 | 504 {
  return error instanceof RequestError ? (error.status as 400 | 502 | 504) : 500;
}

async function feedHandler(c: Context) {
  const params = new URL(c.req.url).searchParams;
  if (!keyMatches(params.get('key'))) return c.text('Invalid key', 403);
  const url = params.get('url');
  if (!url) return c.text('Missing url parameter', 400);
  try {
    const feed = await buildFullTextFeed(url, parseOptions(params), c.req.url);
    if (params.get('format') === 'json') {
      return c.body(renderJson(feed), 200, { 'content-type': 'application/feed+json; charset=utf-8' });
    }
    return c.body(renderRss(feed), 200, { 'content-type': 'application/rss+xml; charset=utf-8' });
  } catch (error) {
    return c.text((error as Error).message, errorStatus(error));
  }
}

async function extractHandler(c: Context) {
  const params = new URL(c.req.url).searchParams;
  if (!keyMatches(params.get('key'))) return c.json({ error: 'Invalid key' }, 403);
  const raw = params.get('url');
  if (!raw) return c.json({ error: 'Missing url parameter' }, 400);
  try {
    const url = normalizeUrl(raw);
    const article = await extractAndStore({ url });
    return c.json({
      title: article.title,
      author: article.author,
      date: article.published,
      url,
      effective_url: url,
      domain: new URL(url).hostname,
      word_count: article.word_count,
      content: article.content,
      extraction: article.method,
      error: article.error,
    });
  } catch (error) {
    return c.json({ error: (error as Error).message }, errorStatus(error));
  }
}

compat.get('/makefulltextfeed.php', feedHandler);
compat.get('/feed', feedHandler);
compat.get('/extract.php', extractHandler);
compat.get('/extract', extractHandler);
