import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { config } from './config.ts';
import { version } from './version.ts';
import { getMeta, prune } from './db.ts';
import { api } from './routes/api/index.ts';
import { publicRoutes } from './routes/public.ts';
import { listConfigs, updateSiteConfigs } from './siteconfig/store.ts';

const app = new Hono();

// Feeds are XML or JSON full of article text, so gzip makes them several times smaller.
app.use(compress());

app.get('/healthz', (c) => c.text('ok'));
app.route('/api', api);
app.route('/', publicRoutes);

if (fs.existsSync(config.webDir)) {
  const root = path.relative(process.cwd(), config.webDir) || '.';
  app.use(
    '/assets/*',
    serveStatic({ root, onFound: (_p, c) => c.header('cache-control', 'public, max-age=31536000, immutable') }),
  );
  app.use('/favicon.svg', serveStatic({ root }));
  // Client-side routes all serve the SPA shell.
  app.get('*', serveStatic({ root, path: 'index.html' }));
} else {
  app.get('/', (c) => c.text('Unabridged API is running. Build the UI with `pnpm build`.'));
}

async function maintainRules(): Promise<void> {
  const last = Number(getMeta('siteconfig_updated_at') ?? 0);
  const stale = Date.now() - last > config.siteConfigUpdateHours * 3_600_000;
  if (config.siteConfigUpdateHours <= 0 && listConfigs('standard').length > 0) return;
  if (!stale && listConfigs('standard').length > 0) return;
  try {
    const result = await updateSiteConfigs();
    console.log(`site rules updated: ${result.files} files`);
  } catch (error) {
    console.error(`site rules update failed: ${(error as Error).message}`);
  }
}

serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`unabridged ${version} listening on http://${config.host}:${info.port}`);
});

prune();
void maintainRules();
setInterval(() => {
  prune();
  void maintainRules();
}, 3_600_000).unref();
