// The hosting rules of docs/spec/08-web.md §1, checked on the runtime's own files and
// on everything they import: relative paths only, nothing from Node, no dialogs, and
// the helper modules free of DOM.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')

const ENTRY_POINTS = ['web/lib/runtime.js', 'web/lib/audio-out.js', 'web/lib/input.js']

/** Modules that must not touch the DOM at all (they are tested without one). */
const DOM_FREE = [
  'web/lib/runtime/clock.js',
  'web/lib/runtime/video.js',
  'web/lib/runtime/storage.js',
  'web/lib/runtime/poster.js',
]

function importsOf(file) {
  const source = readFileSync(path.join(ROOT, file), 'utf8')
  const found = []
  const pattern = /(?:^|\n)\s*(?:import|export)\s[^'"\n]*?from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/g
  for (const match of source.matchAll(pattern)) found.push(match[1] ?? match[2] ?? match[3])
  return found
}

/** Every file reachable from the entry points: repo-relative path → its import specifiers. */
function graph() {
  const seen = new Map()
  const queue = [...ENTRY_POINTS, ...DOM_FREE]
  while (queue.length > 0) {
    const file = queue.pop()
    if (seen.has(file)) continue
    const specifiers = importsOf(file)
    seen.set(file, specifiers)
    for (const specifier of specifiers) {
      if (specifier.startsWith('.')) queue.push(path.posix.join(path.posix.dirname(file), specifier))
    }
  }
  return seen
}

/** Source text without comments and string contents, for looking for identifiers. */
function codeOnly(file) {
  return readFileSync(path.join(ROOT, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, "''")
}

test('the runtime imports its helpers and the console core, and nothing else', () => {
  const files = [...graph().keys()].sort()
  for (const expected of [...ENTRY_POINTS, ...DOM_FREE, 'src/machine/machine.js', 'src/host/input.js', 'src/spec/memory.js']) {
    assert.ok(files.includes(expected), `${expected} should be part of the runtime`)
  }
  for (const file of files) {
    assert.match(file, /^(web\/lib\/(runtime|audio-out|input)\.js|web\/lib\/runtime\/[a-z-]+\.js|src\/(spec|machine|asm|wick|cart)\/[a-z-]+\.js|src\/host\/input\.js)$/, `unexpected module in the runtime: ${file}`)
  }
})

test('every import is a relative path to a .js file (no "/", no packages, no node:)', () => {
  for (const [file, specifiers] of graph()) {
    for (const specifier of specifiers) {
      assert.match(specifier, /^\.\.?\/.+\.js$/, `${file} imports "${specifier}"`)
    }
  }
})

test('nothing the browser loads uses Node globals', () => {
  for (const file of graph().keys()) {
    const code = codeOnly(file)
    for (const name of ['process', 'Buffer', '__dirname', 'require']) {
      assert.doesNotMatch(code, new RegExp(`(?<![.\\w$])${name}\\b(?!\\s*:)`), `${file} uses ${name}`)
    }
  }
})

test('src/host/input.js, which the runtime borrows, is still isomorphic', () => {
  assert.deepEqual(importsOf('src/host/input.js'), ['../spec/memory.js'])
})

test('no dialogs, no new windows, no fetches, no absolute URLs in the runtime', () => {
  for (const file of graph().keys()) {
    if (!file.startsWith('web/')) continue
    const code = codeOnly(file)
    for (const banned of ['alert', 'confirm', 'prompt', 'fetch', 'XMLHttpRequest', 'importScripts', 'Worker', 'serviceWorker']) {
      assert.doesNotMatch(code, new RegExp(`(?<![.\\w$])${banned}\\s*\\(`), `${file} calls ${banned}()`)
    }
    assert.doesNotMatch(code, /window\s*\.\s*(open|print)\b/, `${file} uses window.open or window.print`)
    assert.doesNotMatch(readFileSync(path.join(ROOT, file), 'utf8'), /https?:\/\//, `${file} mentions an absolute URL`)
  }
})

test('the helper modules never mention the DOM', () => {
  for (const file of DOM_FREE) {
    const code = codeOnly(file)
    for (const name of ['document', 'window', 'navigator', 'HTMLCanvasElement', 'ImageData', 'requestAnimationFrame', 'AudioContext', 'addEventListener']) {
      assert.doesNotMatch(code, new RegExp(`(?<![\\w$])${name}\\b`), `${file} mentions ${name}`)
    }
  }
})

test('the machine is deterministic in the browser too: no clocks or randomness in the tick path', () => {
  // Host time is only read through the injected host (runtime.js) and performance.now
  // in the poster slicer; neither may leak into machine state.
  for (const file of ['web/lib/runtime/clock.js', 'web/lib/runtime/video.js', 'web/lib/input.js', 'web/lib/audio-out.js']) {
    const code = codeOnly(file)
    assert.doesNotMatch(code, /Date\.now|Math\.random|performance\.now|new Date/, file)
  }
  assert.doesNotMatch(codeOnly('web/lib/runtime.js'), /Date\.now|Math\.random|new Date/)
  assert.doesNotMatch(codeOnly('web/lib/runtime/poster.js'), /Date\.now|Math\.random|new Date/)
})

test('localStorage is only ever touched inside the storage wrapper', () => {
  for (const file of graph().keys()) {
    if (!file.startsWith('web/') || file === 'web/lib/runtime/storage.js') continue
    assert.doesNotMatch(codeOnly(file), /localStorage|sessionStorage/, file)
  }
})
