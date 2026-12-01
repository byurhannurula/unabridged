import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanitizeHtml } from './clean.ts';

const BASE = 'https://example.com/post';

test('links that run code are removed, even when hidden with control characters', () => {
  const out = sanitizeHtml(
    [
      '<a href="java&#9;script:alert(1)">a</a>',
      '<a href="&#1;javascript:alert(1)">b</a>',
      '<a href="vbscript:x">c</a>',
      '<a href="/ok">d</a>',
      '<a href="#top">e</a>',
    ].join(''),
    BASE,
  );
  assert.doesNotMatch(out, /script:/i);
  assert.match(out, /href="https:\/\/example\.com\/ok"/);
  assert.match(out, /href="#top"/);
});

test('script vectors in feed HTML are removed', () => {
  const out = sanitizeHtml(
    [
      '<script>alert(1)</script>',
      '<img src="x.png" onerror="alert(1)">',
      '<iframe src="https://www.youtube.com/embed/abc" srcdoc="<script>alert(1)</script>"></iframe>',
      '<svg><a xlink:href="javascript:alert(1)"><text>x</text></a><animate attributeName="href" values="javascript:alert(1)"/></svg>',
      '<base href="https://evil.example/">',
      '<button formaction="javascript:alert(1)">x</button>',
    ].join(''),
    BASE,
  );
  assert.doesNotMatch(out, /<script|onerror|srcdoc|javascript:|<animate|<base|formaction/i);
  assert.match(out, /<img [^>]*src="https:\/\/example\.com\/x\.png"/);
  assert.match(out, /<iframe src="https:\/\/www\.youtube\.com\/embed\/abc"/);
});

test('data images stay, other data URLs go', () => {
  const out = sanitizeHtml('<img src="data:image/png;base64,AAAA"><a href="data:text/html,x">x</a>', BASE);
  assert.match(out, /src="data:image\/png/);
  assert.doesNotMatch(out, /data:text/);
});
