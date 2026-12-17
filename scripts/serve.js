#!/usr/bin/env node
// A zero-dependency static file server for developing Lantern in a browser.
//
//   node scripts/serve.js              serve the repository root on http://localhost:4173/
//   node scripts/serve.js --port 8080
//
// Nothing is cached, so a reload always shows the files as they are on disk.

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const DEFAULT_PORT = 4173
export const DEFAULT_HOST = '127.0.0.1'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** File extension → Content-Type. */
export const CONTENT_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.wav': 'audio/wav',
  '.lantern': 'text/plain; charset=utf-8',
  '.rom': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
})

/**
 * The Content-Type for a file name; unknown extensions are served as bytes.
 * @param {string} file
 * @returns {string}
 */
export function contentTypeFor(file) {
  return CONTENT_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream'
}

/**
 * Turn the path of a request URL into a file path under `root`, refusing anything
 * that tries to leave it.
 *
 * @param {string} root absolute directory
 * @param {string} requestUrl the request target, e.g. "/web/app.js?x=1"
 * @returns {{ ok: true, file: string, pathname: string } | { ok: false, status: number, message: string }}
 */
export function resolveRequestPath(root, requestUrl) {
  let pathname = requestUrl.split('#')[0].split('?')[0]
  try {
    pathname = decodeURIComponent(pathname)
  } catch {
    return { ok: false, status: 400, message: 'Bad request: the URL has a malformed % escape.' }
  }
  if (!pathname.startsWith('/')) {
    return { ok: false, status: 400, message: 'Bad request: the path must start with "/".' }
  }
  if (pathname.includes('\0')) {
    return { ok: false, status: 400, message: 'Bad request: the path contains a NUL byte.' }
  }
  const segments = pathname.split(/[\\/]/)
  if (segments.includes('..')) {
    return { ok: false, status: 403, message: 'Forbidden: ".." is not allowed in a path.' }
  }
  if (segments.some((s) => s.startsWith('.') && s !== '.')) {
    return { ok: false, status: 404, message: 'Not found (hidden files are not served).' }
  }
  const file = path.resolve(root, '.' + pathname.replaceAll('\\', '/'))
  if (file !== root && !file.startsWith(root + path.sep)) {
    return { ok: false, status: 403, message: 'Forbidden: the path leaves the served folder.' }
  }
  return { ok: true, file, pathname }
}

/**
 * Create (but do not start) the static server.
 *
 * @param {{ root?: string, log?: (line: string) => void }} [opts]
 *   root: folder to serve (default: the repository root); log: called once per request.
 * @returns {http.Server}
 */
export function createStaticServer(opts = {}) {
  const root = fs.realpathSync(path.resolve(opts.root ?? REPO_ROOT))
  const log = opts.log ?? (() => {})

  return http.createServer((req, res) => {
    const finish = (status, headers, body) => {
      res.writeHead(status, {
        'Cache-Control': 'no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
        ...headers,
      })
      if (body !== undefined && req.method !== 'HEAD') res.end(body)
      else res.end()
      log(`${req.method} ${req.url} ${status}`)
    }
    const text = (status, message, extra = {}) =>
      finish(
        status,
        {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Length': Buffer.byteLength(message + '\n'),
          ...extra,
        },
        message + '\n'
      )

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return text(405, `Method ${req.method} is not allowed: this server only serves files (GET, HEAD).`, {
        Allow: 'GET, HEAD',
      })
    }
    const resolved = resolveRequestPath(root, req.url ?? '/')
    if (!resolved.ok) return text(resolved.status, resolved.message)

    let file = resolved.file
    let stat = statOrNull(file)
    if (stat?.isDirectory()) {
      if (!resolved.pathname.endsWith('/')) {
        // Redirect so that relative URLs in the index page resolve inside the folder.
        const query = (req.url ?? '').includes('?') ? '?' + req.url.split('#')[0].split('?').slice(1).join('?') : ''
        // Escape each segment fully: encodeURI would leave a "#" or "?" that is part of
        // a folder's name bare, and the browser would then cut the path short there.
        const location = resolved.pathname.split('/').map(encodeURIComponent).join('/') + '/' + query
        return text(301, `Moved to ${location}`, { Location: location })
      }
      file = path.join(file, 'index.html')
      stat = statOrNull(file)
      if (!stat) return text(404, `Not found: ${resolved.pathname} has no index.html.`)
    }
    if (!stat || !stat.isFile()) {
      // Browsers ask for /favicon.ico on their own. Without one, "no content" keeps a
      // 404 out of the page's console (scripts/browser.js answers the same way, and
      // docs/browser-harness.md promises that it behaves "as on the plain dev server").
      if (resolved.pathname === '/favicon.ico') return finish(204, {})
      return text(404, `Not found: ${resolved.pathname}`)
    }

    // A symbolic link must not lead outside the served folder either.
    let real
    try {
      real = fs.realpathSync(file)
    } catch {
      return text(404, `Not found: ${resolved.pathname}`)
    }
    if (real !== root && !real.startsWith(root + path.sep)) {
      return text(403, 'Forbidden: the path leaves the served folder.')
    }

    const headers = { 'Content-Type': contentTypeFor(file), 'Content-Length': stat.size }
    if (req.method === 'HEAD') return finish(200, headers)
    const stream = fs.createReadStream(real)
    stream.on('open', () => {
      res.writeHead(200, {
        'Cache-Control': 'no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
        ...headers,
      })
      stream.pipe(res)
      log(`${req.method} ${req.url} 200`)
    })
    stream.on('error', (err) => {
      if (res.headersSent) res.destroy()
      else text(500, `Could not read ${resolved.pathname}: ${err.message}`)
    })
  })
}

function statOrNull(file) {
  try {
    return fs.statSync(file)
  } catch {
    return null
  }
}

/**
 * Start serving.
 *
 * @param {{ root?: string, port?: number, host?: string, log?: (line: string) => void }} [opts]
 *   port 0 picks a free port.
 * @returns {Promise<{ server: http.Server, port: number, host: string, url: string, close: () => Promise<void> }>}
 */
export function startServer(opts = {}) {
  const host = opts.host ?? DEFAULT_HOST
  const server = createStaticServer(opts)
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(opts.port ?? DEFAULT_PORT, host, () => {
      server.off('error', reject)
      const { port } = /** @type {import('node:net').AddressInfo} */ (server.address())
      const shown = host === '127.0.0.1' || host === '0.0.0.0' ? 'localhost' : host.includes(':') ? `[${host}]` : host
      resolve({
        server,
        port,
        host,
        url: `http://${shown}:${port}/`,
        close: () =>
          new Promise((done) => {
            server.close(() => done())
            server.closeAllConnections?.()
          }),
      })
    })
  })
}

const HELP = `Usage: node scripts/serve.js [options]

Serve the Lantern repository over HTTP for development. Nothing is cached.

Options:
  --port N     port to listen on (default ${DEFAULT_PORT}; 0 picks a free one)
  --host H     address to bind (default ${DEFAULT_HOST}; use 0.0.0.0 to allow other devices)
  --root DIR   folder to serve (default: the repository root)
  --quiet      do not log each request
  -h, --help   show this help
`

/**
 * Parse command-line arguments.
 * @param {string[]} argv arguments after the script name
 * @returns {{ help?: boolean, error?: string, port: number, host: string, root: string, quiet: boolean }}
 */
export function parseServeArgs(argv) {
  const out = { port: DEFAULT_PORT, host: DEFAULT_HOST, root: REPO_ROOT, quiet: false }
  for (let i = 0; i < argv.length; i++) {
    let arg = argv[i]
    let inline
    const eq = arg.startsWith('--') ? arg.indexOf('=') : -1
    if (eq > 0) {
      inline = arg.slice(eq + 1)
      arg = arg.slice(0, eq)
    }
    const value = () => {
      const v = inline ?? argv[++i]
      if (v === undefined) throw new Error(`${arg} needs a value`)
      return v
    }
    try {
      if (arg === '-h' || arg === '--help') return { ...out, help: true }
      else if (arg === '--quiet' || arg === '-q') out.quiet = true
      else if (arg === '--port' || arg === '-p') {
        const text = value()
        const port = Number(text)
        if (!/^\d+$/.test(text) || port > 65535) {
          throw new Error(`--port must be a number from 0 to 65535 (got "${text}")`)
        }
        out.port = port
      } else if (arg === '--host') out.host = value()
      else if (arg === '--root') out.root = path.resolve(value())
      else throw new Error(`unknown option "${argv[i]}"`)
    } catch (err) {
      return { ...out, error: err.message }
    }
  }
  return out
}

async function main() {
  const args = parseServeArgs(process.argv.slice(2))
  if (args.help) {
    process.stdout.write(HELP)
    return
  }
  if (args.error) {
    process.stderr.write(`serve: ${args.error}\n\n${HELP}`)
    process.exitCode = 2
    return
  }
  if (!statOrNull(args.root)?.isDirectory()) {
    process.stderr.write(`serve: ${args.root} is not a folder\n`)
    process.exitCode = 1
    return
  }
  try {
    const running = await startServer({
      root: args.root,
      port: args.port,
      host: args.host,
      log: args.quiet ? undefined : (line) => process.stdout.write(line + '\n'),
    })
    process.stdout.write(`Lantern dev server: ${running.url}  (serving ${args.root}; Ctrl+C to stop)\n`)
  } catch (err) {
    if (err.code === 'EADDRINUSE') {
      process.stderr.write(
        `serve: port ${args.port} is already in use. Stop the other server, or choose another port: ` +
          `node scripts/serve.js --port ${args.port + 1}\n`
      )
    } else if (err.code === 'EACCES') {
      process.stderr.write(`serve: not allowed to listen on port ${args.port}. Try a port above 1024.\n`)
    } else {
      process.stderr.write(`serve: could not start: ${err.message}\n`)
    }
    process.exitCode = 1
  }
}

/** True when this file is the script Node was started with (not when it is imported). */
function isMainModule() {
  if (!process.argv[1]) return false
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isMainModule()) main()
