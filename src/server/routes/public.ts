import { Hono, type Context } from 'hono';
import { etag } from 'hono/etag';
import { keyMatches } from '../auth.ts';
import { renderJson, renderRss, type OutputFeed } from '../feed/render.ts';
import { baseUrl } from '../links.ts';
import { extractAndStore } from '../service/articles.ts';
import { serveByQuery, serveFeed } from '../service/feeds.ts';
import { normalizeUrl, parseOptions, RequestError } from '../service/options.ts';
import { getFeedBySlug } from '../store/feeds.ts';

/** Endpoints that feed readers call. */
export const publicRoutes = new Hono();

// A reader that sends back the ETag gets 304 Not Modified when nothing changed, and skips parsing the feed again.
// Weak, because compression changes the bytes but not the meaning.
publicRoutes.use('/f/*', etag({ weak: true }));
publicRoutes.use('/makefulltextfeed.php', etag({ weak: true }));

type Status = 400 | 403 | 404 | 410 | 500 | 502 | 504;

function errorStatus(error: unknown): Status {
  return error instanceof RequestError ? (error.status as Status) : 500;
}

// The self link ends up in readers and shared OPML files, so it must not carry the API key.
function selfUrl(c: Context): string {
  const url = new URL(c.req.url);
  url.searchParams.delete('key');
  return `${baseUrl(c.req.url)}${url.pathname}${url.search}`;
}

function respond(c: Context, feed: OutputFeed, json: boolean) {
  if (json) return c.body(renderJson(feed), 200, { 'content-type': 'application/feed+json; charset=utf-8' });
  return c.body(renderRss(feed), 200, { 'content-type': 'application/rss+xml; charset=utf-8' });
}

async function bySlug(c: Context, json: boolean) {
  if (!keyMatches(c.req.query('key'))) return c.text('Invalid key', 403);
  const feed = getFeedBySlug(c.req.param('slug') ?? '');
  if (!feed) return c.text('No feed at this address. Check the list in the dashboard.', 404);
  try {
    return respond(c, await serveFeed(feed, selfUrl(c)), json);
  } catch (error) {
    return c.text((error as Error).message, errorStatus(error));
  }
}

// Stable address per feed. The source URL and options live in the database, so they can change without
// touching the reader.
publicRoutes.get('/f/:slug{[a-z0-9-]+}.json', (c) => bySlug(c, true));
publicRoutes.get('/f/:slug{[a-z0-9-]+}', (c) => bySlug(c, c.req.query('format') === 'json'));

/** Full-Text RSS compatible: the query string carries the source URL and options. */
publicRoutes.get('/makefulltextfeed.php', async (c) => {
  const params = new URL(c.req.url).searchParams;
  if (!keyMatches(params.get('key'))) return c.text('Invalid key', 403);
  const url = params.get('url');
  if (!url) return c.text('Missing url parameter', 400);
  try {
    return respond(c, await serveByQuery(url, parseOptions(params), selfUrl(c)), params.get('format') === 'json');
  } catch (error) {
    return c.text((error as Error).message, errorStatus(error));
  }
});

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

publicRoutes.get('/extract', extractHandler);
publicRoutes.get('/extract.php', extractHandler);
