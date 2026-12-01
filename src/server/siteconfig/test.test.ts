import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRuleTests } from './test.ts';

test('test_contains lines attach to the test_url above them', () => {
  assert.deepEqual(
    parseRuleTests(`body: //article
test_url: https://a.test/1
test_contains: first phrase
test_contains: second
test_url: https://a.test/2
`),
    [
      { url: 'https://a.test/1', contains: ['first phrase', 'second'] },
      { url: 'https://a.test/2', contains: [] },
    ],
  );
});
