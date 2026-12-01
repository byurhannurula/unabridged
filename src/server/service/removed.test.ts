import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFeed, deleteFeed, getFeedByUrl, updateFeed, wasRemoved } from '../store/feeds.ts';
import { parseOptions, RequestError } from './options.ts';
import { serveByQuery } from './feeds.ts';

test('a removed feed is not added back by an old makefulltextfeed.php request', async () => {
  const url = 'https://removed.example.com/feed.xml';
  deleteFeed(createFeed(url, parseOptions({})).id);

  const error = await serveByQuery(url, parseOptions({}), 'http://unabridged.test/').catch((e: unknown) => e);
  assert.ok(error instanceof RequestError);
  assert.equal(error.status, 410);
  assert.equal(getFeedByUrl(url), undefined);

  // Adding it in the dashboard again lifts the block.
  createFeed(url, parseOptions({}));
  assert.ok(getFeedByUrl(url));
});

test('moving a feed to a removed source in the dashboard lifts the block', () => {
  const url = 'https://moved-to.example.com/feed.xml';
  deleteFeed(createFeed(url, parseOptions({})).id);
  const other = createFeed('https://moved-from.example.com/feed.xml', parseOptions({}));

  updateFeed(other.id, { url });
  assert.equal(wasRemoved(url), false);
});
