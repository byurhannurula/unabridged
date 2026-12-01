import assert from 'node:assert/strict';
import { test } from 'node:test';
import { feedHasFullText } from './articles.ts';

test('a long feed body counts as the full article, a summary does not', () => {
  assert.ok(feedHasFullText(`<p>${'word '.repeat(300)}</p>`));
  assert.ok(!feedHasFullText('<p>A short summary of the post.</p>'));
  assert.ok(!feedHasFullText(null));
});
