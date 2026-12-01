import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeConfigs, parseSiteConfig } from './parse.ts';
import { candidateFiles } from './store.ts';

test('parses directives, find/replace pairs and headers', () => {
  const config = parseSiteConfig(`
# comment
body: //article
body: //div[@id='body']
strip_id_or_class: promo
find_string: class="blockextract"
replace_string: class="blockquote"
replace_string(<br>): <p>
http_header(User-Agent): Test/1.0
wrap_in(blockquote): //div[@class='q']
prune: no
`);
  assert.deepEqual(config.body, ['//article', "//div[@id='body']"]);
  assert.deepEqual(config.stripIdOrClass, ['promo']);
  assert.deepEqual(config.replace, [
    { find: 'class="blockextract"', replace: 'class="blockquote"' },
    { find: '<br>', replace: '<p>' },
  ]);
  assert.equal(config.httpHeaders['user-agent'], 'Test/1.0');
  assert.deepEqual(config.wrapIn, [{ tag: 'blockquote', xpath: "//div[@class='q']" }]);
  assert.equal(config.prune, false);
});

test('custom rules come first when merged', () => {
  const merged = mergeConfigs(parseSiteConfig('body: //main\ntidy: yes'), parseSiteConfig('body: //article\ntidy: no'));
  assert.deepEqual(merged.body, ['//main', '//article']);
  assert.equal(merged.tidy, true);
});

test('looks up the host, then wildcard parents', () => {
  assert.deepEqual(candidateFiles('www.news.example.co.uk'), [
    'news.example.co.uk.txt',
    '.example.co.uk.txt',
    '.co.uk.txt',
    '.uk.txt',
  ]);
});
