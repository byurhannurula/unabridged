import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FeedItem } from '../feed/parse.ts';
import { itemPasses, normalizeFilters } from './filters.ts';

const item = (title: string, published: string | null = null): FeedItem => ({
  guid: title,
  url: `https://example.com/${title}`,
  title,
  published,
  author: null,
  summary: null,
  content: null,
  categories: [],
  enclosures: [],
});

test('include and exclude match words in any case', () => {
  const filters = normalizeFilters({ include: 'Raspberry Pi\nhomelab', exclude: ['sponsored'] });
  assert.ok(itemPasses(item('My new raspberry pi cluster'), filters));
  assert.ok(!itemPasses(item('Kitchen tips'), filters));
  assert.ok(!itemPasses(item('Homelab gear (Sponsored)'), filters));
});

test('maxAgeDays drops old items but keeps undated ones', () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  const filters = normalizeFilters({ maxAgeDays: 7 });
  assert.ok(itemPasses(item('new', '2026-11-28T00:00:00Z'), filters, now));
  assert.ok(!itemPasses(item('old', '2026-10-01T00:00:00Z'), filters, now));
  assert.ok(itemPasses(item('undated'), filters, now));
});

test('bad input normalizes to no filter', () => {
  assert.deepEqual(normalizeFilters({ include: 5, maxAgeDays: 'x' }), { include: [], exclude: [], maxAgeDays: null });
});
