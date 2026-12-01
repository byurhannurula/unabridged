import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFeed, deleteFeed, getFeedByUrl } from '../store/feeds.ts';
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
