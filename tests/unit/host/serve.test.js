import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  startServer,
  resolveRequestPath,
  contentTypeFor,
  parseServeArgs,
  DEFAULT_PORT,
} from '../../../scripts/serve.js'

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
let base // folder that holds the served root and a secret beside it
let root
let running

/** A raw request: unlike fetch, http.request sends the path exactly as written. */
function request(rawPath, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: running.port, path: rawPath, method }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    req.on('error', reject)
    req.end()
  })
}

before(async () => {
  fs.mkdirSync(path.join(repo, 'out/host'), { recursive: true })
  base = fs.mkdtempSync(path.join(repo, 'out/host/serve-test-'))
  root = path.join(base, 'site')
  fs.mkdirSync(path.join(root, 'web/sub'), { recursive: true })
  fs.mkdirSync(path.join(root, 'empty'))
  fs.mkdirSync(path.join(root, '.hidden'))
  fs.writeFileSync(path.join(base, 'secret.txt'), 'top secret')
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>root</title>')
  fs.writeFileSync(path.join(root, 'web/index.html'), '<!doctype html><title>web</title>')
  fs.writeFileSync(path.join(root, 'web/app.js'), 'export const x = 1\n')
  fs.writeFileSync(path.join(root, 'web/style.css'), 'body { margin: 0 }\n')
  fs.writeFileSync(path.join(root, 'web/library.json'), '[]\n')
  fs.writeFileSync(path.join(root, 'web/shot.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  fs.writeFileSync(path.join(root, 'web/chime.wav'), Buffer.from('RIFF'))
  fs.writeFileSync(path.join(root, 'web/game.lantern'), 'lantern cart v1\n')
  fs.writeFileSync(path.join(root, 'web/game.rom'), Buffer.from([0x4c, 0x4e, 0x54, 0x4e, 0, 255, 1, 2]))
  fs.writeFileSync(path.join(root, 'web/data.bin'), Buffer.from([1, 2, 3]))
  fs.writeFileSync(path.join(root, 'web/a b.txt'), 'spaced')
  fs.writeFileSync(path.join(root, 'web/sub/deep.txt'), 'deep')
  fs.writeFileSync(path.join(root, '.hidden/x.txt'), 'hidden')
  fs.writeFileSync(path.join(root, '.env'), 'KEY=1')
  try {
    fs.symlinkSync(path.join(base, 'secret.txt'), path.join(root, 'web/link.txt'))
  } catch {
    // no symlinks on this file system; that test is skipped below
  }
  running = await startServer({ root, port: 0 })
})

after(async () => {
  await running?.close()
  fs.rmSync(base, { recursive: true, force: true })
})

test('serves files with the right Content-Type and no caching', async () => {
  const expected = {
    '/index.html': 'text/html; charset=utf-8',
    '/web/app.js': 'text/javascript; charset=utf-8',
    '/web/style.css': 'text/css; charset=utf-8',
    '/web/library.json': 'application/json; charset=utf-8',
    '/web/shot.png': 'image/png',
    '/web/chime.wav': 'audio/wav',
    '/web/game.lantern': 'text/plain; charset=utf-8',
    '/web/game.rom': 'application/octet-stream',
    '/web/data.bin': 'application/octet-stream',
  }
  for (const [url, type] of Object.entries(expected)) {
    const res = await request(url)
    assert.equal(res.status, 200, url)
    assert.equal(res.headers['content-type'], type, url)
    assert.match(res.headers['cache-control'], /no-store/, url)
    assert.equal(res.headers['etag'], undefined, url)
    assert.equal(res.headers['last-modified'], undefined, url)
    const onDisk = fs.readFileSync(path.join(root, url))
    assert.deepEqual(res.body, onDisk, url)
    assert.equal(Number(res.headers['content-length']), onDisk.length, url)
  }
})

test('a folder serves its index.html', async () => {
  const top = await request('/')
  assert.equal(top.status, 200)
  assert.equal(top.headers['content-type'], 'text/html; charset=utf-8')
  assert.match(top.body.toString(), /<title>root<\/title>/)
  const web = await request('/web/')
  assert.equal(web.status, 200)
  assert.match(web.body.toString(), /<title>web<\/title>/)
})

test('a folder without a trailing slash redirects, keeping the query', async () => {
  const res = await request('/web')
  assert.equal(res.status, 301)
  assert.equal(res.headers.location, '/web/')
  const withQuery = await request('/web?x=1')
  assert.equal(withQuery.headers.location, '/web/?x=1')
})

test('the redirect for a folder keeps odd characters in its name escaped', async () => {
  fs.mkdirSync(path.join(root, 'web/a #1 b?'))
  fs.writeFileSync(path.join(root, 'web/a #1 b?/index.html'), '<!doctype html><title>odd</title>')
  try {
    const res = await request('/web/a%20%231%20b%3F')
    assert.equal(res.status, 301)
    assert.equal(res.headers.location, '/web/a%20%231%20b%3F/')
    const followed = await request(res.headers.location)
    assert.equal(followed.status, 200)
    assert.match(followed.body.toString(), /<title>odd<\/title>/)
  } finally {
    fs.rmSync(path.join(root, 'web/a #1 b?'), { recursive: true })
  }
})

test('a folder with no index.html is a 404', async () => {
  const res = await request('/empty/')
  assert.equal(res.status, 404)
  assert.match(res.body.toString(), /no index\.html/)
})

test('missing files are 404 with a readable message', async () => {
  const res = await request('/web/nope.js')
  assert.equal(res.status, 404)
  assert.equal(res.headers['content-type'], 'text/plain; charset=utf-8')
  assert.match(res.body.toString(), /Not found: \/web\/nope\.js/)
  assert.match(res.headers['cache-control'], /no-store/)
})

// Browsers ask for /favicon.ico unprompted, and a 404 shows up as an error in the page's
// console. docs/browser-harness.md: "A missing /favicon.ico is answered with 204 so it
// never counts as an error", and the harness behaves "as on the plain dev server".
test('a missing /favicon.ico is 204 No Content, not an error; a real one is served', async () => {
  const missing = await request('/favicon.ico')
  assert.equal(missing.status, 204)
  assert.equal(missing.body.length, 0)
  assert.match(missing.headers['cache-control'], /no-store/)
  assert.equal((await request('/favicon.ico?v=2')).status, 204)
  assert.equal((await request('/favicon.ico', 'HEAD')).status, 204)
  // only the root one: anything else that is missing is still a 404
  assert.equal((await request('/web/favicon.ico')).status, 404)
  assert.equal((await request('/favicon.png')).status, 404)

  fs.writeFileSync(path.join(root, 'favicon.ico'), Buffer.from([0, 0, 1, 0]))
  try {
    const real = await request('/favicon.ico')
    assert.equal(real.status, 200)
    assert.equal(real.headers['content-type'], 'image/x-icon')
    assert.deepEqual([...real.body], [0, 0, 1, 0])
  } finally {
    fs.rmSync(path.join(root, 'favicon.ico'))
  }
})

test('query strings and fragments are ignored; %20 is decoded', async () => {
  assert.equal((await request('/web/app.js?v=123')).status, 200)
  assert.equal((await request('/web/a%20b.txt')).body.toString(), 'spaced')
  assert.equal((await request('/web/sub/deep.txt')).body.toString(), 'deep')
})

test('path traversal is refused', async () => {
  const attempts = [
    '/../secret.txt',
    '/web/../../secret.txt',
    '/%2e%2e/secret.txt',
    '/web/%2e%2e/%2e%2e/secret.txt',
    '/..%2fsecret.txt',
    '/web/..%5c..%5csecret.txt',
    '/web/..\\..\\secret.txt',
    '/web/sub/../../../secret.txt',
    '//../secret.txt',
  ]
  for (const url of attempts) {
    const res = await request(url)
    assert.equal(res.status, 403, url)
    assert.doesNotMatch(res.body.toString(), /top secret/, url)
  }
  // ".." is refused even when it would stay inside the root
  assert.equal((await request('/web/../index.html')).status, 403)
})

test('malformed escapes and NUL bytes are bad requests', async () => {
  assert.equal((await request('/web/%zz')).status, 400)
  assert.equal((await request('/web/app.js%00.png')).status, 400)
})

test('hidden files and folders are not served', async () => {
  assert.equal((await request('/.env')).status, 404)
  assert.equal((await request('/.hidden/x.txt')).status, 404)
  assert.equal((await request('/web/.git/config')).status, 404)
})

test('a symbolic link that leaves the root is refused', async (t) => {
  if (!fs.existsSync(path.join(root, 'web/link.txt'))) return t.skip('symlinks unavailable')
  const res = await request('/web/link.txt')
  assert.equal(res.status, 403)
  assert.doesNotMatch(res.body.toString(), /top secret/)
})

test('HEAD sends headers only', async () => {
  const res = await request('/web/app.js', 'HEAD')
  assert.equal(res.status, 200)
  assert.equal(res.headers['content-type'], 'text/javascript; charset=utf-8')
  assert.equal(Number(res.headers['content-length']), fs.statSync(path.join(root, 'web/app.js')).size)
  assert.equal(res.body.length, 0)
  assert.equal((await request('/web/nope', 'HEAD')).status, 404)
})

test('other methods are refused with 405', async () => {
  for (const method of ['POST', 'PUT', 'DELETE']) {
    const res = await request('/web/app.js', method)
    assert.equal(res.status, 405, method)
    assert.equal(res.headers.allow, 'GET, HEAD')
  }
  assert.ok(fs.existsSync(path.join(root, 'web/app.js')))
})

test('works with fetch, as a browser would use it', async () => {
  const res = await fetch(new URL('web/app.js', running.url))
  assert.equal(res.status, 200)
  assert.equal(await res.text(), 'export const x = 1\n')
})

test('resolveRequestPath on its own', () => {
  const r = path.resolve('/srv/site')
  assert.deepEqual(resolveRequestPath(r, '/a/b.js?q#h'), { ok: true, file: path.join(r, 'a/b.js'), pathname: '/a/b.js' })
  assert.equal(resolveRequestPath(r, '/').file, r)
  assert.equal(resolveRequestPath(r, '/../x').status, 403)
  assert.equal(resolveRequestPath(r, '/a/%2e%2e/%2e%2e/x').status, 403)
  assert.equal(resolveRequestPath(r, 'http://evil/x').status, 400)
  assert.equal(resolveRequestPath(r, '/%').status, 400)
  assert.equal(resolveRequestPath(r, '/.git/HEAD').status, 404)
  // dots inside a name are fine
  assert.equal(resolveRequestPath(r, '/a..b/c...js').ok, true)
})

test('contentTypeFor ignores letter case and falls back to bytes', () => {
  assert.equal(contentTypeFor('X.HTML'), 'text/html; charset=utf-8')
  assert.equal(contentTypeFor('cart.lantern'), 'text/plain; charset=utf-8')
  assert.equal(contentTypeFor('cart.rom'), 'application/octet-stream')
  assert.equal(contentTypeFor('noextension'), 'application/octet-stream')
})

test('command-line arguments', () => {
  assert.equal(parseServeArgs([]).port, DEFAULT_PORT)
  assert.equal(DEFAULT_PORT, 4173)
  assert.equal(parseServeArgs(['--port', '8080']).port, 8080)
  assert.equal(parseServeArgs(['--port=8081']).port, 8081)
  assert.equal(parseServeArgs(['-p', '0']).port, 0)
  assert.equal(parseServeArgs(['--help']).help, true)
  assert.equal(parseServeArgs(['--quiet']).quiet, true)
  assert.match(parseServeArgs(['--port']).error, /needs a value/)
  assert.match(parseServeArgs(['--port', 'abc']).error, /0 to 65535/)
  assert.match(parseServeArgs(['--port', '70000']).error, /0 to 65535/)
  assert.match(parseServeArgs(['--wat']).error, /unknown option "--wat"/)
  assert.equal(parseServeArgs([]).root, repo)
})

test('run as a script: serves the repository root and reports a busy port', async () => {
  const script = path.join(repo, 'scripts/serve.js')
  const start = (args) => {
    const child = spawn(process.execPath, [script, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    return { child, out: () => out, err: () => err, exit: new Promise((r) => child.on('exit', (code) => r(code))) }
  }
  const waitFor = async (fn) => {
    for (let i = 0; i < 200; i++) {
      const v = fn()
      if (v) return v
      await new Promise((r) => setTimeout(r, 25))
    }
    throw new Error('timed out waiting for the server to start')
  }

  const first = start(['--port', '0'])
  try {
    const match = await waitFor(() => first.out().match(/http:\/\/localhost:(\d+)\//))
    const port = Number(match[1])
    const res = await fetch(`http://127.0.0.1:${port}/package.json`)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('content-type'), 'application/json; charset=utf-8')
    assert.equal((await res.json()).name, 'lantern')
    assert.equal((await fetch(`http://127.0.0.1:${port}/.git/HEAD`)).status, 404)

    const second = start(['--port', String(port)])
    assert.equal(await second.exit, 1)
    assert.match(second.err(), new RegExp(`port ${port} is already in use`))
    assert.match(second.err(), /--port/)
  } finally {
    first.child.kill()
    await first.exit
  }

  const help = start(['--help'])
  assert.equal(await help.exit, 0)
  assert.match(help.out(), /--port N/)
  const bad = start(['--port', 'x'])
  assert.equal(await bad.exit, 2)
  assert.match(bad.err(), /--port must be a number/)
})
