import { Hono } from 'hono';
import { keyMatches } from '../../auth.ts';
import { config } from '../../config.ts';
import { db } from '../../db.ts';
import { extractArticle } from '../../extract/extractor.ts';
import { sendAlert } from '../../notify.ts';
import {
  alertSettings,
  normalizeAlerts,
  publicAlertSettings,
  resetAlertSettings,
  saveAlertSettings,
  SettingsError,
  type AlertSettings,
} from '../../settings.ts';
import { baseUrl } from '../../links.ts';
import { version } from '../../version.ts';
import { extractAndStore } from '../../service/articles.ts';
import { normalizeUrl, RequestError } from '../../service/options.ts';
import { parseSiteConfig } from '../../siteconfig/parse.ts';
import {
  deleteCustomConfig,
  listConfigs,
  readConfig,
  resolveConfig,
  siteConfigStatus,
  updateSiteConfigs,
  writeCustomConfig,
} from '../../siteconfig/store.ts';
import { runRuleTests } from '../../siteconfig/test.ts';
import { getArticle } from '../../store/articles.ts';
import { FeedConflictError } from '../../store/feeds.ts';
import { feeds as feedRoutes, NotFound } from './feeds.ts';

export const api = new Hono();

const startedAt = Date.now();

api.use('*', async (c, next) => {
  if (!keyMatches(c.req.header('x-api-key'))) return c.json({ error: 'Invalid API key' }, 401);
  await next();
});

function statusFor(error: Error): 400 | 404 | 409 | 500 {
  if (error instanceof SettingsError) return 400;
  if (error instanceof RequestError) return error.status as 400;
  if (error instanceof NotFound) return 404;
  if (error instanceof FeedConflictError) return 409;
  return 500;
}

api.onError((error, c) => c.json({ error: error.message }, statusFor(error)));

api.route('/feeds', feedRoutes);

api.get('/stats', (c) => {
  const dayAgo = Date.now() - 86_400_000;
  const fetches = db
    .prepare(
      `SELECT COUNT(*) AS total, SUM(status IN ('ok','not_modified')) AS ok, SUM(status = 'stale') AS stale, SUM(status = 'error') AS error FROM fetches WHERE started_at > ?`,
    )
    .get(dayAgo) as Record<string, number | null>;
  const articles = db
    .prepare(
      `SELECT COUNT(*) AS total, SUM(status = 'ok') AS ok, SUM(status = 'failed') AS failed, SUM(method = 'siteconfig') AS siteconfig, SUM(method = 'readability') AS readability, SUM(method = 'feed') AS feed FROM articles WHERE fetched_at > ?`,
    )
    .get(dayAgo) as Record<string, number | null>;
  const feeds = db
    .prepare(
      `SELECT COUNT(*) AS total, SUM(last_status = 'ok') AS ok, SUM(last_status = 'stale') AS stale, SUM(last_status = 'error') AS error FROM feeds`,
    )
    .get() as Record<string, number | null>;
  const memory = process.memoryUsage();
  return c.json({
    feeds,
    fetches24h: fetches,
    articles24h: articles,
    memory: { rss: memory.rss, heapUsed: memory.heapUsed },
    uptimeMs: Date.now() - startedAt,
    rules: siteConfigStatus(),
    links: { base: baseUrl(c.req.url), fromConfig: Boolean(config.publicUrl), keyRequired: Boolean(config.apiKey) },
    alerts: alertSettings().url
      ? { format: alertSettings().format, afterFailures: alertSettings().afterFailures }
      : null,
    version,
  });
});

api.get('/settings', (c) => c.json({ alerts: publicAlertSettings() }));

api.put('/settings/alerts', async (c) => {
  saveAlertSettings((await c.req.json()) as Partial<AlertSettings>);
  return c.json({ alerts: publicAlertSettings() });
});

api.delete('/settings/alerts', (c) => {
  resetAlertSettings();
  return c.json({ alerts: publicAlertSettings() });
});

/** Send a test alert with the values in the body, so they can be tried before saving. */
api.post('/alerts/test', async (c) => {
  const input = (await c.req.json().catch(() => ({}))) as Partial<AlertSettings>;
  const settings = normalizeAlerts(input);
  try {
    await sendAlert(
      {
        event: 'test',
        title: 'Unabridged test alert',
        message: 'Alerts work. You get one when a feed keeps failing, and one when it works again.',
        link: config.publicUrl || null,
        feed: null,
      },
      settings,
    );
  } catch (error) {
    return c.json({ error: (error as Error).message }, 502);
  }
  return c.json({ ok: true });
});

api.get('/fetches', (c) => {
  const rows = db
    .prepare(
      `SELECT f.*, COALESCE(feeds.name, feeds.title) AS feed_title, feeds.url AS feed_url FROM fetches f JOIN feeds ON feeds.id = f.feed_id
       ORDER BY f.started_at DESC LIMIT 200`,
    )
    .all();
  return c.json(rows);
});

api.get('/article', (c) => {
  const row = getArticle(c.req.query('url') ?? '');
  if (!row) return c.json({ error: 'Article not found' }, 404);
  return c.json(row);
});

api.post('/article/retry', async (c) => {
  const { url } = (await c.req.json()) as { url: string };
  const existing = getArticle(url);
  return c.json(await extractAndStore({ url, feedId: existing?.feed_id ?? null, feedTitle: existing?.title ?? null }));
});

api.post('/extract', async (c) => {
  const body = (await c.req.json()) as { url: string; rules?: string };
  const url = normalizeUrl(body.url);
  const ruleOverride = body.rules?.trim() ? parseSiteConfig(body.rules) : undefined;
  return c.json(await extractArticle({ url, ruleOverride }));
});

api.get('/rules', (c) => {
  const q = c.req.query('q') ?? '';
  const custom = listConfigs('custom', q);
  const standard = listConfigs('standard', q).slice(0, 300);
  return c.json({ custom, standard, status: siteConfigStatus() });
});

api.get('/rules/match', (c) => {
  const url = c.req.query('url') ?? '';
  const resolved = resolveConfig(normalizeUrl(url));
  return c.json({ files: resolved?.files ?? [] });
});

api.get('/rules/:source/:name', (c) => {
  const source = c.req.param('source') === 'custom' ? 'custom' : 'standard';
  const body = readConfig(source, c.req.param('name'));
  if (body === null) return c.json({ error: 'Rule file not found' }, 404);
  return c.json({ source, name: c.req.param('name'), body });
});

/** Run the test_url / test_contains checks of a rule, as given in the body (so drafts can be tested). */
api.post('/rules/test', async (c) => {
  const { body } = (await c.req.json()) as { body: string };
  return c.json(await runRuleTests(body));
});

api.put('/rules/custom/:name', async (c) => {
  const { body } = (await c.req.json()) as { body: string };
  writeCustomConfig(c.req.param('name'), body);
  return c.json({ ok: true });
});

api.delete('/rules/custom/:name', (c) => {
  deleteCustomConfig(c.req.param('name'));
  return c.json({ ok: true });
});

api.post('/rules/update', async (c) => {
  return c.json(await updateSiteConfigs());
});
