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

test('a link straight to a file becomes a media block without a fetch', async () => {
  const pdf = await extractArticle({ url: 'https://example.com/files/report.pdf' });
  assert.equal(pdf.method, 'media');
  assert.match(
    pdf.content ?? '',
    /PDF document: <a href="https:\/\/example\.com\/files\/report\.pdf">report\.pdf<\/a>/,
  );
  const audio = await extractArticle({ url: 'https://example.com/ep1.mp3' });
  assert.match(audio.content ?? '', /<audio controls/);
});

test('adds the lead image and language from page metadata', async () => {
  const html = `<html lang="de-DE"><head><meta property="og:image" content="/lead.jpg"></head><body><article>${paragraph}${paragraph}</article></body></html>`;
  const result = await extractArticle({
    url: 'https://example.com/d',
    html,
    ruleOverride: parseSiteConfig('body: //article'),
  });
  assert.equal(result.image, 'https://example.com/lead.jpg');
  assert.equal(result.language, 'de-DE');
  assert.match(result.content ?? '', /^<figure><img src="https:\/\/example\.com\/lead\.jpg"/);
  const off = await extractArticle({
    url: 'https://example.com/d',
    html,
    ruleOverride: parseSiteConfig('body: //article\ninsert_detected_image: no'),
  });
  assert.doesNotMatch(off.content ?? '', /<figure>/);
});

test('convert_double_br_tags splits paragraphs', async () => {
  const text = 'Words in a paragraph that goes on. '.repeat(8);
  const html = `<html><body><div id="c">${text}<br><br>${text}<br/> <br/>${text}</div></body></html>`;
  const result = await extractArticle({
    url: 'https://example.com/e',
    html,
    ruleOverride: parseSiteConfig("body: //div[@id='c']\nconvert_double_br_tags: yes"),
  });
  assert.ok((result.content?.match(/<p>/g) ?? []).length >= 2);
  assert.doesNotMatch(result.content ?? '', /<br>\s*<br>/);
});
