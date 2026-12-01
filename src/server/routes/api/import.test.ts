import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { config } from '../../config.ts';
import type { ImportResult } from './feeds.ts';
import { api } from './index.ts';

const long = Array.from({ length: 400 }, (_, i) => `word${i}`).join(' ');
const rss = (body: string) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>F</title><link>http://127.0.0.1/</link>
  <item><title>A</title><link>http://127.0.0.1/a</link><guid>a</guid><description>${body}</description></item>
  </channel></rss>`;

let server: ReturnType<typeof createServer>;
let origin = '';

before(async () => {
  server = createServer((req, res) => {
    if (req.url === '/summary.xml') res.writeHead(200, { 'content-type': 'application/rss+xml' }).end(rss('Short.'));
    else if (req.url === '/full.xml') res.writeHead(200, { 'content-type': 'application/rss+xml' }).end(rss(long));
    else res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  config.allowPrivateHosts.push('127.0.0.1');
  config.perHostDelayMs = 0;
});

after(() => server.close());

test('import checks each feed and returns the file with working feeds pointing here', async () => {
  const opml = `<?xml version="1.0"?><opml version="2.0"><body><outline text="Folder">
    <outline text="Summary" xmlUrl="${origin}/summary.xml"/>
    <outline text="Full" xmlUrl="${origin}/full.xml"/>
    <outline text="Broken" xmlUrl="${origin}/gone.xml"/>
  </outline></body></opml>`;
  const response = await api.request('http://unabridged.test/feeds/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ opml }),
  });
  assert.equal(response.status, 200);
  const { results, opml: out } = (await response.json()) as { results: ImportResult[]; opml: string };
  const status = Object.fromEntries(results.map((r) => [r.title, r.status]));
  assert.deepEqual(status, { Summary: 'added', Full: 'full-text', Broken: 'failed' });

  assert.match(out, /text="Summary" xmlUrl="http:\/\/unabridged\.test\/f\/summary"/);
  assert.ok(out.includes(`xmlUrl="${origin}/full.xml"`));
  assert.ok(out.includes(`xmlUrl="${origin}/gone.xml"`));
  assert.match(out, /<outline text="Folder">/);

  const exported = await (await api.request('http://unabridged.test/feeds/export.opml')).text();
  assert.match(exported, /xmlUrl="http:\/\/unabridged\.test\/f\/summary"/);
});
