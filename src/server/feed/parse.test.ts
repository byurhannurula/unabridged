import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFeed } from './parse.ts';
import { renderRss } from './render.ts';

test('parses RSS 2.0 with content:encoded', () => {
  const feed = parseFeed(
    `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>T</title><link>https://example.com</link>
     <item><title>A &amp; B</title><link>/a</link><guid isPermaLink="false">id-1</guid><content:encoded><![CDATA[<p>Full</p>]]></content:encoded></item></channel></rss>`,
    'https://example.com/feed',
  );
  assert.equal(feed.format, 'rss');
  assert.equal(feed.items[0].url, 'https://example.com/a');
  assert.equal(feed.items[0].guid, 'id-1');
  assert.equal(feed.items[0].title, 'A & B');
  assert.equal(feed.items[0].content, '<p>Full</p>');
});

test('parses Atom alternate links', () => {
  const feed = parseFeed(
    `<feed xmlns="http://www.w3.org/2005/Atom"><title>T</title><link rel="self" href="https://example.com/atom"/><link href="https://example.com/"/>
     <entry><id>tag:1</id><title>E</title><link rel="alternate" href="https://example.com/e"/><updated>2026-11-30T10:00:00Z</updated></entry></feed>`,
    'https://example.com/atom',
  );
  assert.equal(feed.siteUrl, 'https://example.com/');
  assert.equal(feed.items[0].url, 'https://example.com/e');
});

test('output is valid XML without control characters', () => {
  const xml = renderRss({
    title: 'T',
    siteUrl: null,
    description: null,
    selfUrl: 'http://x/',
    summary: false,
    items: [
      {
        guid: 'g',
        url: 'https://example.com/a',
        title: 'bad\u0001title',
        published: null,
        author: null,
        summary: null,
        content: 'x ]]> y',
        categories: [],
        enclosures: [],
        fullContent: null,
        image: null,
        extraction: 'feed',
      },
    ],
  });
  assert.ok(!xml.includes('\u0001'));
  assert.ok(xml.includes(']]]]><![CDATA[>'));
});

test('summary mode keeps a short excerpt in the description', () => {
  const xml = renderRss({
    title: 'T',
    siteUrl: null,
    description: null,
    selfUrl: 'http://x/',
    summary: true,
    items: [
      {
        guid: 'g',
        url: 'https://example.com/a',
        title: 'A',
        published: null,
        author: null,
        summary: '<p>Short teaser &amp; more</p>',
        content: null,
        categories: [],
        enclosures: [],
        fullContent: '<p>The whole article.</p>',
        image: null,
        extraction: 'readability',
      },
    ],
  });
  assert.match(xml, /<description><!\[CDATA\[Short teaser &amp; more\]\]><\/description>/);
  assert.match(xml, /<content:encoded><!\[CDATA\[<p>The whole article.<\/p>\]\]><\/content:encoded>/);
});

test('an RSS comments link is kept when it differs from the item link', () => {
  const feed = parseFeed(
    `<?xml version="1.0"?><rss version="2.0"><channel><title>T</title><link>https://example.com</link>
     <item><title>Shared</title><link>https://blog.example.org/post</link><comments>https://example.com/s/abc</comments></item>
     <item><title>Text post</title><link>https://example.com/s/def</link><comments>https://example.com/s/def</comments></item></channel></rss>`,
    'https://example.com/rss',
  );
  assert.equal(feed.items[0].comments, 'https://example.com/s/abc');
  assert.equal(feed.items[1].comments, undefined);
});
