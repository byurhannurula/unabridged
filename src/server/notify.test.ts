import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { config } from './config.ts';
import { checkFeedAlert } from './notify.ts';
import { parseOptions } from './service/options.ts';
import { createFeed, getFeed, logFetch, markFeedFailure } from './store/feeds.ts';

const received: { url: string; body: Record<string, unknown> }[] = [];
let server: ReturnType<typeof createServer>;

before(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => (raw += chunk));
    req.on('end', () => {
      received.push({ url: req.url ?? '', body: JSON.parse(raw) as Record<string, unknown> });
      res.writeHead(200).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  // Without API_KEY, alert hosts on the private network must be allowed by name.
  config.allowPrivateHosts.push('127.0.0.1');
  config.notifyUrl = `http://127.0.0.1:${port}/unabridged-alerts`;
  config.notifyFormat = 'ntfy';
  config.notifyAfterFailures = 3;
});

after(() => server.close());

function fetchResult(feedId: number, status: 'ok' | 'error') {
  logFetch({
    feed_id: feedId,
    started_at: Date.now(),
    status,
    http_status: status === 'ok' ? 200 : 503,
    error: status === 'ok' ? null : 'HTTP 503',
    items_total: 0,
    items_new: 0,
    items_failed: 0,
    items_cached: 0,
    trigger: 'request',
  });
}

test('the JSON format carries Gotify fields', async () => {
  config.notifyFormat = 'json';
  const feed = createFeed('https://gotify.example.com/feed.xml', parseOptions({}), 'Example gotify');
  for (let i = 0; i < 3; i++) fetchResult(feed.id, 'error');
  received.length = 0;
  await checkFeedAlert(feed.id);
  assert.equal(received.length, 1);
  assert.equal(received[0].url, '/unabridged-alerts');
  assert.equal(received[0].body.title, 'Example gotify is failing');
  assert.match(String(received[0].body.message), /3 fetches failed in a row/);
  assert.equal(received[0].body.priority, 8);
  config.notifyFormat = 'ntfy';
  received.length = 0;
});

test('one alert after the set number of failures, and one when the feed works again', async () => {
  const feed = createFeed('https://alerts.example.com/feed.xml', parseOptions({}), 'Example alerts');
  markFeedFailure(feed.id, 'error', 'HTTP 503');

  for (let i = 0; i < 2; i++) {
    fetchResult(feed.id, 'error');
    await checkFeedAlert(feed.id);
  }
  assert.equal(received.length, 0);

  fetchResult(feed.id, 'error');
  await checkFeedAlert(feed.id);
  fetchResult(feed.id, 'error');
  await checkFeedAlert(feed.id);
  assert.equal(received.length, 1);
  assert.equal(received[0].url, '/');
  assert.equal(received[0].body.topic, 'unabridged-alerts');
  assert.equal(received[0].body.title, 'Example alerts is failing');
  assert.ok(getFeed(feed.id)?.alerted_at);

  fetchResult(feed.id, 'ok');
  await checkFeedAlert(feed.id);
  assert.equal(received.length, 2);
  assert.equal(received[1].body.title, 'Example alerts works again');
  assert.equal(getFeed(feed.id)?.alerted_at, null);
});
