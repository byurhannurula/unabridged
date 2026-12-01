import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SLUG_PATTERN, slugFromUrl, slugify, uniqueSlug } from './slug.ts';

test('slugify makes short, safe addresses', () => {
  assert.equal(slugify('Biz & IT – Ars Technica'), 'biz-and-it-ars-technica');
  assert.equal(slugify('Café Déjà Vu'), 'cafe-deja-vu');
  assert.equal(slugify('!!!'), 'feed');
  assert.ok(SLUG_PATTERN.test(slugify('x'.repeat(80))));
});

test('slugFromUrl uses the host and the first meaningful path part', () => {
  assert.equal(slugFromUrl('https://www.theregister.com/software/headlines.atom'), 'theregister-software');
  assert.equal(slugFromUrl('https://www.jeffgeerling.com/blog.xml'), 'jeffgeerling');
  assert.equal(slugFromUrl('https://example.com/feed/'), 'example');
});

test('uniqueSlug adds a number on collision', () => {
  const taken = new Set(['news', 'news-2']);
  assert.equal(
    uniqueSlug('news', (s) => taken.has(s)),
    'news-3',
  );
  assert.equal(
    uniqueSlug('other', (s) => taken.has(s)),
    'other',
  );
});
