// The harness's own static file server.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { startStaticServer, resolveRequestPath, contentTypeFor } from '../../../scripts/browser/server.js';
import { FIXTURES } from './harness-helpers.js';

/** @type {Awaited<ReturnType<typeof startStaticServer>>} */
let server;

before(async () => {
  server = await startStaticServer(FIXTURES);
});
after(async () => {
  await server.close();
});

/** A raw request: unlike fetch, the path is sent exactly as written (no "../" clean-up). */
function request(rawPath, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.port, path: rawPath, method }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('listens on 127.0.0.1 on a free port', () => {
  assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.ok(server.port > 0);
});

test('serves files with the right Content-Type and never caches', async () => {
  const expected = {
    '/page.html': 'text/html; charset=utf-8',
    '/page.js': 'text/javascript; charset=utf-8',
    '/scripts/pass.mjs': 'text/javascript; charset=utf-8',
    '/page.css': 'text/css; charset=utf-8',
    '/sample.lantern': 'text/plain; charset=utf-8',
    '/sample.rom': 'application/octet-stream',
  };
  for (const [url, type] of Object.entries(expected)) {
    const res = await request(url);
    assert.equal(res.status, 200, url);
    assert.equal(res.headers['content-type'], type, url);
    assert.match(res.headers['cache-control'], /no-store/, url);
    assert.deepEqual(res.body, fs.readFileSync(path.join(FIXTURES, url)), url);
  }
});

test('knows the content types the web app needs', () => {
  assert.equal(contentTypeFor('a.json'), 'application/json; charset=utf-8');
  assert.equal(contentTypeFor('a.png'), 'image/png');
  assert.equal(contentTypeFor('a.wav'), 'audio/wav');
  assert.equal(contentTypeFor('a.svg'), 'image/svg+xml');
  assert.equal(contentTypeFor('A.HTML'), 'text/html; charset=utf-8');
  assert.equal(contentTypeFor('mystery.bin'), 'application/octet-stream');
});

test('binary files arrive byte for byte', async () => {
  const res = await request('/sample.rom');
  assert.deepEqual([...res.body], [0x4c, 0x52, 0x4f, 0x4d, 0x00, 0x01, 0x02, 0xff]);
  assert.equal(res.headers['content-length'], '8');
});

test('serves index.html for a directory and redirects to the trailing slash', async () => {
  const root = await request('/');
  assert.equal(root.status, 200);
  assert.match(root.body.toString(), /<title>Fixture index<\/title>/);

  const sub = await request('/sub/');
  assert.equal(sub.status, 200);
  assert.match(sub.body.toString(), /directory index/);

  const bare = await request('/sub?x=1');
  assert.equal(bare.status, 301);
  assert.equal(bare.headers.location, '/sub/?x=1');
});

test('ignores query strings and answers HEAD without a body', async () => {
  assert.equal((await request('/page.html?v=123')).status, 200);
  const head = await request('/page.html', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.body.length, 0);
  assert.equal(head.headers['content-type'], 'text/html; charset=utf-8');
});

test('answers 404 for missing files, 405 for other methods, 204 for a missing favicon', async () => {
  const missing = await request('/nope.js');
  assert.equal(missing.status, 404);
  assert.match(missing.body.toString(), /Not found: \/nope\.js/);
  assert.equal((await request('/page.html', 'POST')).status, 405);
  assert.equal((await request('/favicon.ico')).status, 204);
});

test('refuses path traversal in every spelling', async () => {
  const secret = path.basename(path.resolve(FIXTURES, '..')); // a real directory above the root
  for (const attempt of [
    '/../harness-helpers.js',
    '/../../../../package.json',
    '/%2e%2e/harness-helpers.js',
    '/%2E%2E%2Fharness-helpers.js',
    '/sub/../../harness-helpers.js',
    '/..%5charness-helpers.js',
    `/..%2f..%2f${secret}/harness-helpers.js`,
    '/page.html%00.png',
    '/%zz',
  ]) {
    const res = await request(attempt);
    assert.equal(res.status, 403, attempt);
    assert.doesNotMatch(res.body.toString(), /chromePidsFor|"name"/, attempt);
  }
});

test('resolveRequestPath maps URLs into the root and nothing else', () => {
  const root = '/srv/site';
  assert.equal(resolveRequestPath(root, '/'), '/srv/site');
  assert.equal(resolveRequestPath(root, '/a/b.js?x=1#y'), '/srv/site/a/b.js');
  assert.equal(resolveRequestPath(root, '/a%20b.txt'), '/srv/site/a b.txt');
  assert.equal(resolveRequestPath(root, '//a///b.js'), '/srv/site/a/b.js');
  assert.equal(resolveRequestPath(root, '/a/./b.js'), '/srv/site/a/b.js');
  assert.equal(resolveRequestPath(root, '/../site2/x'), null);
  assert.equal(resolveRequestPath(root, '/a/../../x'), null);
  assert.equal(resolveRequestPath(root, '/a/..'), null);
});

test('close() stops listening', async () => {
  const extra = await startStaticServer(FIXTURES);
  assert.equal((await fetch(extra.url + '/page.css')).status, 200);
  await extra.close();
  await assert.rejects(fetch(extra.url + '/page.css'));
});
