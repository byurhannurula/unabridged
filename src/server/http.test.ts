import assert from 'node:assert/strict';
import { test } from 'node:test';
import { statusMessage } from './http.ts';

test('a Cloudflare browser check is named, other errors stay plain', () => {
  const challenge = { status: 403, statusText: 'Forbidden', headers: new Headers({ 'cf-mitigated': 'challenge' }) };
  assert.match(statusMessage(challenge), /^HTTP 403 Forbidden: blocked by Cloudflare's browser check/);
  assert.equal(statusMessage({ status: 404, statusText: 'Not Found', headers: new Headers() }), 'HTTP 404 Not Found');
});
