import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_FILTERS } from '../service/filters.ts';
import { createFeed, FeedConflictError, getFeedBySlug, markFeedSuccess, updateFeed } from './feeds.ts';

const options = { max: 10, links: 'preserve' as const, exclude: false, summary: false, filters: NO_FILTERS };

test('a known title gives the final address at once', () => {
  const feed = createFeed('https://titled.example.com/feed', options, null, 'Biz & IT');
  assert.equal(feed.slug, 'biz-and-it');
  markFeedSuccess(feed.id, { title: 'Something Else', siteUrl: null, snapshot: '{}' });
  assert.equal(getFeedBySlug('biz-and-it')?.id, feed.id);
});

test('earlier addresses keep serving the feed after a rename', () => {
  const feed = createFeed('https://renamed.example.org/rss', options);
  const provisional = feed.slug;
  markFeedSuccess(feed.id, { title: 'Renamed Blog', siteUrl: null, snapshot: '{}' });
  assert.equal(getFeedBySlug('renamed-blog')?.id, feed.id);
  assert.equal(getFeedBySlug(provisional)?.id, feed.id);

  updateFeed(feed.id, { slug: 'my-blog' });
  for (const slug of [provisional, 'renamed-blog', 'my-blog']) assert.equal(getFeedBySlug(slug)?.id, feed.id);

  const other = createFeed('https://other.example.net/rss', options);
  assert.throws(() => updateFeed(other.id, { slug: 'renamed-blog' }), FeedConflictError);
  updateFeed(feed.id, { slug: 'renamed-blog' });
  assert.equal(getFeedBySlug('renamed-blog')?.slug, 'renamed-blog');
});
