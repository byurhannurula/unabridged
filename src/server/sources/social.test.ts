import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FeedItem } from '../feed/parse.ts';
import { RequestError } from '../service/options.ts';
import { adapterFor } from './adapters.ts';
import { expandRedditShorthand, prepareRedditItem, redditContent, redditDrafts } from './reddit.ts';
import { isXBridgeFeed, xDrafts } from './x.ts';

const urls = (drafts: { url: string }[]) => drafts.map((d) => d.url);

test('Reddit short forms become addresses', () => {
  assert.equal(expandRedditShorthand('r/selfhosted'), 'https://www.reddit.com/r/selfhosted/');
  assert.equal(expandRedditShorthand('/u/someone'), 'https://www.reddit.com/user/someone/');
  assert.equal(expandRedditShorthand('example.com/r/x'), null);
});

test('a subreddit offers hot, new and top feeds', () => {
  assert.deepEqual(urls(redditDrafts(new URL('https://old.reddit.com/r/selfhosted/top/'))), [
    'https://www.reddit.com/r/selfhosted/.rss',
    'https://www.reddit.com/r/selfhosted/new/.rss',
    'https://www.reddit.com/r/selfhosted/top/.rss?t=week',
  ]);
});

test('Reddit searches follow a keyword, site-wide or in one subreddit', () => {
  assert.deepEqual(urls(redditDrafts(new URL('https://www.reddit.com/search/?q=home+lab'))), [
    'https://www.reddit.com/search.rss?q=home+lab&sort=new',
  ]);
  assert.deepEqual(urls(redditDrafts(new URL('https://www.reddit.com/r/homelab/search/?q=ups'))), [
    'https://www.reddit.com/r/homelab/search.rss?q=ups&sort=new&restrict_sr=on',
  ]);
  assert.deepEqual(urls(redditDrafts(new URL('https://www.reddit.com/u/someone'))), [
    'https://www.reddit.com/user/someone/submitted/.rss',
  ]);
});

const redditItem = (content: string): FeedItem => ({
  guid: 't3_abc',
  url: 'https://www.reddit.com/r/test/comments/abc/post/',
  title: 'Post',
  published: null,
  author: null,
  summary: null,
  content,
  categories: [],
  enclosures: [],
});
const trailer = (link: string) =>
  `submitted by <a href="https://www.reddit.com/user/u">/u/u</a> <span><a href="${link}">[link]</a></span> <span><a href="https://www.reddit.com/r/test/comments/abc/post/">[comments]</a></span>`;

test('a Reddit link post points at the shared article and keeps the thread', () => {
  const item = prepareRedditItem(redditItem(trailer('https://blog.example.org/a?x=1&amp;y=2')));
  assert.equal(item.url, 'https://blog.example.org/a?x=1&y=2');
  assert.equal(item.comments, 'https://www.reddit.com/r/test/comments/abc/post/');
  assert.equal(item.guid, 't3_abc');
  assert.equal(redditContent(item), null);
});

test('a Reddit text post or video keeps the feed body and is not fetched', () => {
  for (const link of ['https://www.reddit.com/r/test/comments/abc/post/', 'https://v.redd.it/xyz']) {
    const item = prepareRedditItem(redditItem(`<div class="md"><p>Body</p></div>${trailer(link)}`));
    assert.equal(item.url, 'https://www.reddit.com/r/test/comments/abc/post/');
    assert.match(redditContent(item) ?? '', /Body/);
  }
  assert.ok(adapterFor('https://www.reddit.com/r/test/.rss').prepare);
});

test('X needs a bridge, and says so', () => {
  const none = { nitterUrl: '', rsshubUrl: '' };
  assert.throws(() => xDrafts(new URL('https://x.com/someone'), none), RequestError);
  assert.deepEqual(xDrafts(new URL('https://x.com/home'), none), []);
});

test('X profiles and searches go through Nitter or RSSHub', () => {
  const both = { nitterUrl: 'http://nitter.test', rsshubUrl: 'http://rsshub.test' };
  assert.deepEqual(urls(xDrafts(new URL('https://twitter.com/someone/'), both)), [
    'http://nitter.test/someone/rss',
    'http://rsshub.test/twitter/user/someone',
  ]);
  assert.deepEqual(urls(xDrafts(new URL('https://x.com/search?q=self+hosted'), both)), [
    'http://nitter.test/search/rss?f=tweets&q=self+hosted',
    'http://rsshub.test/twitter/keyword/self%20hosted',
  ]);
  assert.deepEqual(urls(xDrafts(new URL('https://x.com/hashtag/rss'), { ...both, rsshubUrl: '' })), [
    'http://nitter.test/search/rss?f=tweets&q=%23rss',
  ]);
  assert.ok(isXBridgeFeed('http://nitter.test/someone/rss', both));
  assert.ok(!isXBridgeFeed('http://rsshub.test/github/repos/x', both));
});
