import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_FILTERS } from './filters.ts';
import { normalizeUrl, parseOptions, RequestError, storedOptions, toQuery } from './options.ts';

test('accepts the Full-Text RSS URL forms', () => {
  assert.equal(normalizeUrl('sec://www.jeffgeerling.com/blog.xml'), 'https://www.jeffgeerling.com/blog.xml');
  assert.equal(normalizeUrl('example.com/feed'), 'http://example.com/feed');
  assert.throws(() => normalizeUrl('http://'), RequestError);
});

test('reads the query string of an old Full-Text RSS feed URL', () => {
  const params = new URLSearchParams(
    'url=sec%3A%2F%2Fwww.jeffgeerling.com%2Fblog.xml&max=50&links=preserve&exc=&summary=1&submit=Create+Feed',
  );
  assert.deepEqual(parseOptions(params), {
    max: 50,
    links: 'preserve',
    exclude: false,
    summary: true,
    filters: NO_FILTERS,
  });
});

test('clamps max and falls back to defaults', () => {
  assert.equal(parseOptions(new URLSearchParams('max=100000')).max, 100);
  assert.equal(parseOptions(new URLSearchParams('max=-3')).max, 10);
  assert.equal(parseOptions(new URLSearchParams('links=bogus')).links, 'preserve');
});

test('fills options missing from older stored rows', () => {
  assert.deepEqual(storedOptions('{"max":5,"links":"remove","exclude":true}'), {
    max: 5,
    links: 'remove',
    exclude: true,
    summary: false,
    filters: NO_FILTERS,
  });
});

test('round-trips options into a query string', () => {
  const query = toQuery('https://a.test/f', {
    max: 20,
    links: 'footnotes',
    exclude: true,
    summary: true,
    filters: NO_FILTERS,
  });
  assert.equal(query.toString(), 'url=https%3A%2F%2Fa.test%2Ff&max=20&links=footnotes&exc=1&summary=1');
});
