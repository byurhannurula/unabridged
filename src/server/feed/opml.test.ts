import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_FILTERS } from '../service/filters.ts';
import { parseOpml, rewriteOpml } from './opml.ts';

test('unwraps Full-Text RSS URLs from a reader export', () => {
  const xml = `<?xml version="1.0"?><opml version="2.0"><body>
    <outline text="Homelab">
      <outline type="rss" text="Example Blog" xmlUrl="https://ffrss.example/makefulltextfeed.php?url=sec%3A%2F%2Fblog.example.org%2Fblog.xml&amp;max=50&amp;links=preserve&amp;exc=&amp;summary=1&amp;submit=Create+Feed"/>
      <outline type="rss" text="Plain" xmlUrl="https://example.com/feed.xml"/>
    </outline>
  </body></opml>`;
  const [wrapped, plain] = parseOpml(xml);
  assert.equal(wrapped.source, 'https://blog.example.org/blog.xml');
  assert.deepEqual(wrapped.options, { max: 50, links: 'preserve', exclude: false, summary: true, filters: NO_FILTERS });
  assert.equal(wrapped.title, 'Example Blog');
  assert.equal(plain.source, 'https://example.com/feed.xml');
  assert.equal(plain.options, null);
});

test('rewriteOpml swaps only the feed addresses and keeps folders and names', () => {
  const xml = `<?xml version="1.0"?><opml version="2.0"><body>
  <outline text="Tech" title="Tech">
    <outline text="Example &amp; Co" xmlUrl="https://example.com/feed?a=1&amp;b=2" htmlUrl="https://example.com/"/>
    <outline text='Other' xmlUrl='https://example.org/rss'/>
  </outline></body></opml>`;
  const out = rewriteOpml(
    xml,
    new Map([['https://example.com/feed?a=1&b=2', 'https://unabridged.test/f/example?key=a&b']]),
  );
  assert.match(out, /xmlUrl="https:\/\/unabridged\.test\/f\/example\?key=a&amp;b"/);
  assert.match(out, /xmlUrl='https:\/\/example\.org\/rss'/);
  assert.match(out, /<outline text="Tech" title="Tech">/);
  assert.match(out, /text="Example &amp; Co"/);
});
