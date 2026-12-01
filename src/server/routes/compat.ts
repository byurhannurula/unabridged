import { Hono } from 'hono';
import { config } from '../config.ts';
import { renderJson, renderRss } from '../feed/render.ts';
import { buildFullTextFeed, extractAndStore, FeedError, normalizeFeedUrl, parseOptions } from '../service/feeds.ts';

export const compat = new Hono();

function checkKey(key: string | undefined): boolean {
  return !config.apiKey || key === config.apiKey;
}

for (const path of ['/makefulltextfeed.php', '/feed']) {
  compat.get(path, async (c) => {
    const params = new URL(c.req.url).searchParams;
    if (!checkKey(params.get('key') ?? undefined)) return c.text('Invalid key', 403);
    const url = params.get('url');
    if (!url) return c.text('Missing url parameter', 400);
    try {
      const feed = await buildFullTextFeed(url, parseOptions(params), c.req.url);
      if (params.get('format') === 'json') {
        return c.body(renderJson(feed), 200, { 'content-type': 'application/feed+json; charset=utf-8' });
      }
      return c.body(renderRss(feed), 200, { 'content-type': 'application/rss+xml; charset=utf-8' });
    } catch (error) {
      const status = error instanceof FeedError ? error.status : 500;
      return c.text((error as Error).message, status as 400);
    }
  });
}

for (const path of ['/extract.php', '/extract']) {
  compat.get(path, async (c) => {
    const params = new URL(c.req.url).searchParams;
    if (!checkKey(params.get('key') ?? undefined)) return c.json({ error: 'Invalid key' }, 403);
    const raw = params.get('url');
    if (!raw) return c.json({ error: 'Missing url parameter' }, 400);
    let url: string;
    try {
      url = normalizeFeedUrl(raw);
    } catch (error) {
      return c.json({ error: (error as Error).message }, 400);
    }
    const article = await extractAndStore(url, null, null);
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
  });
}
