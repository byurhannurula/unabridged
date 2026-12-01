import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_FILTERS } from '../service/filters.ts';
import { parseOpml } from './opml.ts';

test('unwraps Full-Text RSS URLs from a reader export', () => {
  const xml = `<?xml version="1.0"?><opml version="2.0"><body>
    <outline text="Homelab">
      <outline type="rss" text="Jeff Geerling" xmlUrl="https://ffrss.example/makefulltextfeed.php?url=sec%3A%2F%2Fwww.jeffgeerling.com%2Fblog.xml&amp;max=50&amp;links=preserve&amp;exc=&amp;summary=1&amp;submit=Create+Feed"/>
      <outline type="rss" text="Plain" xmlUrl="https://example.com/feed.xml"/>
    </outline>
  </body></opml>`;
  const [wrapped, plain] = parseOpml(xml);
  assert.equal(wrapped.source, 'https://www.jeffgeerling.com/blog.xml');
  assert.deepEqual(wrapped.options, { max: 50, links: 'preserve', exclude: false, summary: true, filters: NO_FILTERS });
  assert.equal(wrapped.title, 'Jeff Geerling');
  assert.equal(plain.source, 'https://example.com/feed.xml');
  assert.equal(plain.options, null);
});
