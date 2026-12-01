import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSiteConfig } from '../siteconfig/parse.ts';
import { extractArticle } from './extractor.ts';

const paragraph = '<p>' + 'This sentence is part of a long article body. '.repeat(12) + '</p>';

test('site rule body wins and strip rules apply, with a doctype present', async () => {
  const html = `<!doctype html><html><head><title>Page</title></head><body><nav>Menu</nav><article><h1>Head</h1>${paragraph}<div class="promo">Buy</div>${paragraph}</article></body></html>`;
  const result = await extractArticle({
    url: 'https://example.com/a',
    html,
    ruleOverride: parseSiteConfig('body: //article\nstrip_id_or_class: promo\ntitle: //h1'),
  });
  assert.equal(result.method, 'siteconfig');
  assert.equal(result.title, 'Head');
  assert.ok(!result.content?.includes('Buy'));
});

test('falls back to auto-detection when the rule does not match', async () => {
  const html = `<!doctype html><html><body><div class="story">${paragraph}${paragraph}</div><footer>Links</footer></body></html>`;
  const result = await extractArticle({
    url: 'https://example.com/b',
    html,
    ruleOverride: parseSiteConfig('body: //article'),
  });
  assert.equal(result.method, 'readability');
  assert.ok((result.content ?? '').includes('long article body'));
});

test('makes links absolute and removes scripts', async () => {
  const html = `<html><body><article>${paragraph}<a href="/x" onclick="evil()">x</a><img data-src="/i.jpg" src="data:image/gif;base64,R0"><script>bad()</script>${paragraph}</article></body></html>`;
  const result = await extractArticle({
    url: 'https://example.com/c',
    html,
    ruleOverride: parseSiteConfig('body: //article'),
  });
  assert.ok(result.content?.includes('href="https://example.com/x"'));
  assert.ok(result.content?.includes('src="https://example.com/i.jpg"'));
  assert.ok(!result.content?.includes('onclick'));
  assert.ok(!result.content?.includes('bad()'));
});
