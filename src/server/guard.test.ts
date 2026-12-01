import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { config } from './config.ts';
import { assertPublicUrl, isPrivateAddress } from './guard.ts';
import { httpGet, HttpError } from './http.ts';

test('private, loopback and metadata addresses are private', () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '172.20.0.5', '192.168.1.10', '169.254.169.254', '100.64.0.1']) {
    assert.equal(isPrivateAddress(address), true, address);
  }
  for (const address of ['::1', 'fd00::1', 'fe80::1', '::ffff:192.168.0.1', '::ffff:127.0.0.1']) {
    assert.equal(isPrivateAddress(address), true, address);
  }
});

test('public addresses pass', () => {
  for (const address of ['93.184.215.14', '1.1.1.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) {
    assert.equal(isPrivateAddress(address), false, address);
  }
});

test('assertPublicUrl refuses private hosts and other schemes', async () => {
  await assert.rejects(assertPublicUrl('http://127.0.0.1:8080/feed'), /private address 127\.0\.0\.1/);
  await assert.rejects(assertPublicUrl('http://[::1]/'), /private address ::1/);
  await assert.rejects(assertPublicUrl('http://localhost/'), /ALLOW_PRIVATE_HOSTS/);
  await assert.rejects(assertPublicUrl('file:///etc/passwd'), /Only http and https/);
  await assertPublicUrl('http://93.184.215.14/');
});

let server: ReturnType<typeof createServer>;
let port = 0;

before(async () => {
  server = createServer((req, res) => {
    if (req.url === '/hop') {
      res.writeHead(302, { location: `http://localhost:${port}/feed` }).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});

after(() => {
  server.close();
  config.allowPrivateHosts.length = 0;
});

test('httpGet refuses a private address without retrying', async () => {
  const error = await httpGet(`http://127.0.0.1:${port}/`, { retries: 2 }).catch((e: unknown) => e);
  assert.ok(error instanceof HttpError);
  assert.equal(error.blocked, true);
});

test('an allowed host works, and a redirect to a private host is still checked', async () => {
  config.allowPrivateHosts.push('127.0.0.1');
  const ok = await httpGet(`http://127.0.0.1:${port}/`);
  assert.equal(ok.body, 'ok');
  await assert.rejects(httpGet(`http://127.0.0.1:${port}/hop`), /localhost points to the private address/);
});
