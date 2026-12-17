// A tiny static file server for the browser harness. One per harness run, bound to
// 127.0.0.1 on a free port, never caching, never serving anything outside its root.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.wav': 'audio/wav',
  '.svg': 'image/svg+xml',
  '.lantern': 'text/plain; charset=utf-8',
  '.wick': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.rom': 'application/octet-stream',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

/**
 * The Content-Type header value for a file name.
 * @param {string} file
 * @returns {string}
 */
export function contentTypeFor(file) {
  return CONTENT_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

/**
 * Map a request URL onto a file path inside `root`.
 * @param {string} root absolute directory being served
 * @param {string} requestUrl the raw request target, e.g. "/web/app.js?x=1"
 * @returns {string | null} absolute path, or null when the request must be refused
 */
export function resolveRequestPath(root, requestUrl) {
  let pathname = requestUrl.split(/[?#]/, 1)[0];
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (pathname.includes('\0') || pathname.includes('\\')) return null;
  if (pathname.split('/').includes('..')) return null;
  const resolved = path.resolve(root, '.' + path.posix.normalize('/' + pathname));
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
  return resolved;
}

/**
 * Start a static server for `root` on a free port of 127.0.0.1.
 * @param {string} root directory to serve
 * @returns {Promise<{ url: string, port: number, root: string, close: () => Promise<void> }>}
 */
export async function startStaticServer(root) {
  const absRoot = path.resolve(root);
  const server = http.createServer((req, res) => handle(absRoot, req, res));
  server.keepAliveTimeout = 1000;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    root: absRoot,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

function send(res, status, headers, body, headOnly) {
  res.writeHead(status, {
    'Cache-Control': 'no-store, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(headOnly ? undefined : body);
}

function sendText(res, status, text, headOnly) {
  send(res, status, { 'Content-Type': 'text/plain; charset=utf-8' }, text + '\n', headOnly);
}

function handle(root, req, res) {
  const headOnly = req.method === 'HEAD';
  if (req.method !== 'GET' && !headOnly) {
    res.setHeader('Allow', 'GET, HEAD');
    return sendText(res, 405, 'Method not allowed', false);
  }
  const url = req.url ?? '/';
  let file = resolveRequestPath(root, url);
  if (file === null) return sendText(res, 403, 'Forbidden: the path leaves the served directory', headOnly);

  let stat = statOrNull(file);
  if (stat?.isDirectory()) {
    const pathname = url.split(/[?#]/, 1)[0];
    if (!pathname.endsWith('/')) {
      // Redirect so that relative URLs inside the index page resolve against the directory.
      const rest = url.slice(pathname.length);
      return send(res, 301, { Location: pathname + '/' + rest }, '', headOnly);
    }
    file = path.join(file, 'index.html');
    stat = statOrNull(file);
  }
  if (!stat?.isFile()) {
    // Chrome asks for /favicon.ico by itself; a missing one is not the page's fault.
    if (url.split(/[?#]/, 1)[0] === '/favicon.ico') return send(res, 204, {}, '', true);
    return sendText(res, 404, `Not found: ${url}`, headOnly);
  }
  fs.readFile(file, (err, data) => {
    if (err) return sendText(res, 500, `Could not read ${url}: ${err.message}`, headOnly);
    send(res, 200, { 'Content-Type': contentTypeFor(file), 'Content-Length': data.length }, data, headOnly);
  });
}

function statOrNull(file) {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}
