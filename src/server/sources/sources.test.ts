import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFeed } from '../feed/parse.ts';
import { adapterFor } from './adapters.ts';
import { discoverLinks } from './resolve.ts';
import { channelIdFromHtml, idsFromUrl, videosOnlyFeed } from './youtube.ts';

test('discovers announced feeds and resolves relative links', () => {
  const html = `<head>
    <link rel="stylesheet" href="/a.css">
    <link rel="alternate" type="application/rss+xml" title="RSS" href="/feed.xml">
    <link type="application/atom+xml" rel="alternate" href="https://example.com/atom?x=1&amp;y=2">
  </head>`;
  assert.deepEqual(discoverLinks(html, 'https://example.com/blog/'), [
    'https://example.com/feed.xml',
    'https://example.com/atom?x=1&y=2',
  ]);
});

test('YouTube ids come from the URL or the page', () => {
  assert.deepEqual(idsFromUrl(new URL('https://www.youtube.com/playlist?list=PL123')), { playlistId: 'PL123' });
  assert.deepEqual(idsFromUrl(new URL('https://www.youtube.com/channel/UC0123456789abcdefABCDEF')), {
    channelId: 'UC0123456789abcdefABCDEF',
  });
  assert.equal(
    channelIdFromHtml('<link href="https://www.youtube.com/feeds/videos.xml?channel_id=UC0123456789abcdefABCDEF">'),
    'UC0123456789abcdefABCDEF',
  );
  assert.equal(
    videosOnlyFeed('UC0123456789abcdefABCDEF'),
    'https://www.youtube.com/feeds/videos.xml?playlist_id=UULF0123456789abcdefABCDEF',
  );
});

test('YouTube items become a player and description without a page fetch', () => {
  const feed = parseFeed(
    `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
      <title>Chan</title><link rel="alternate" href="https://www.youtube.com/channel/UCx"/>
      <entry><id>yt:video:abc</id><yt:videoId>abc</yt:videoId><title>Vid &lt;1&gt;</title>
        <link rel="alternate" href="https://www.youtube.com/watch?v=abc"/>
        <media:group><media:thumbnail url="https://i.ytimg.com/vi/abc/hq.jpg"/>
        <media:description>Links: https://example.com/x
Second line</media:description></media:group></entry></feed>`,
    'https://www.youtube.com/feeds/videos.xml?channel_id=UCx',
  );
  const adapter = adapterFor('https://www.youtube.com/feeds/videos.xml?channel_id=UCx');
  assert.equal(adapter.extract, false);
  const html = adapter.content(feed.items[0])!;
  assert.match(html, /youtube-nocookie\.com\/embed\/abc/);
  assert.match(html, /<a href="https:\/\/example\.com\/x">/);
  assert.match(html, /<br>Second line/);
  assert.equal(adapterFor('https://example.com/feed').extract, true);
});

test('parses JSON Feed', () => {
  const feed = parseFeed(
    JSON.stringify({
      version: 'https://jsonfeed.org/version/1.1',
      title: 'J',
      home_page_url: 'https://j.test/',
      items: [{ id: 1, url: '/a', title: 'A', content_text: 'x < y' }],
    }),
    'https://j.test/feed.json',
  );
  assert.equal(feed.items[0].url, 'https://j.test/a');
  assert.equal(feed.items[0].content, '<p>x &lt; y</p>');
});
