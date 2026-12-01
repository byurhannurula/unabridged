import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { config } from '../config.ts';
import { parseOptions } from '../service/options.ts';
import { createFeed } from '../store/feeds.ts';
import { publicRoutes } from './public.ts';

const body = Array.from({ length: 400 }, (_, i) => `word${i}`).join(' ');
const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>Fixture</title><link>http://127.0.0.1/</link>
<item><title>One</title><link>http://127.0.0.1/one</link><guid>one</guid><description>${body}</description></item>
</channel></rss>`;

let server: ReturnType<typeof createServer>;
let slug = '';

before(async () => {
  server = createServer((_req, res) => res.writeHead(200, { 'content-type': 'application/rss+xml' }).end(rss));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  config.allowPrivateHosts.push('127.0.0.1');
  config.perHostDelayMs = 0;
  slug = createFeed(`http://127.0.0.1:${port}/feed.xml`, parseOptions({}), 'Fixture').slug;
});

after(() => server.close());

test('a feed reader that sends the ETag back gets 304 Not Modified', async () => {
  const first = await publicRoutes.request(`/f/${slug}`);
  assert.equal(first.status, 200);
  const tag = first.headers.get('etag');
  assert.match(tag ?? '', /^W\/"/);

  const second = await publicRoutes.request(`/f/${slug}`, { headers: { 'if-none-match': tag! } });
  assert.equal(second.status, 304);
  assert.equal(await second.text(), '');
});
