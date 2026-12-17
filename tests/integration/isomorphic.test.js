// CLAUDE.md rule 4 and 07-interfaces.md: "Modules under src/spec, src/asm,
// src/machine, src/wick and src/cart are isomorphic: they must run unchanged in Node
// and in a browser, so they may not import node:* modules or touch process, Buffer,
// window or document." Each area checks its own files; this checks the whole core at
// once, including that no module reaches outside it, and then proves it by running the
// core with Node's globals taken away.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { REPO } from './kit.js'

const CORE = ['spec', 'asm', 'machine', 'wick', 'cart']
const files = CORE.flatMap((dir) =>
  readdirSync(path.join(REPO, 'src', dir), { recursive: true })
    .filter((f) => f.endsWith('.js'))
    .map((f) => path.join('src', dir, f))
)

/** Source with comments and string contents removed, so only code is searched. */
function codeOnly(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, '""')
}

test('the core is the five directories of the spec and has files in each', () => {
  for (const dir of CORE) assert.ok(files.some((f) => f.startsWith(path.join('src', dir) + path.sep)), `src/${dir} has modules`)
  assert.ok(files.length >= 15, `found ${files.length} core modules`)
})

test('core modules import only other core modules, by relative path', () => {
  for (const file of files) {
    const text = readFileSync(path.join(REPO, file), 'utf8')
    const specifiers = [...text.matchAll(/^\s*(?:import|export)\b[^'"]*?from\s*['"]([^'"]+)['"]/gm)].map((m) => m[1])
    for (const m of text.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm)) specifiers.push(m[1])
    for (const spec of specifiers) {
      assert.ok(spec.startsWith('./') || spec.startsWith('../'), `${file} imports "${spec}", which is not a relative path`)
      const target = path.relative(REPO, path.resolve(REPO, path.dirname(file), spec))
      assert.ok(files.includes(target), `${file} imports ${target}, which is outside the isomorphic core`)
    }
    assert.equal(/\bimport\s*\(/.test(codeOnly(text)), false, `${file} uses a dynamic import()`)
  }
})

test('core modules touch no Node or browser globals, no clock and no host randomness', () => {
  const banned = [
    'process', 'Buffer', 'window', 'document', 'globalThis', 'global', 'self', 'require', 'module', '__dirname',
    'navigator', 'localStorage', 'fetch', 'setTimeout', 'setInterval', 'performance', 'Date', 'console',
  ]
  for (const file of files) {
    const code = codeOnly(readFileSync(path.join(REPO, file), 'utf8'))
    for (const word of banned) {
      // a property or object key of that name (x.process, { node: … }) is not the global
      const re = new RegExp(`(?<![.\\w$])${word}\\b(?!\\s*:)`)
      assert.equal(re.test(code), false, `${file} must not use ${word}`)
    }
    assert.equal(/Math\s*\.\s*random/.test(code), false, `${file} must not use Math.random`)
  }
})

test('the whole core runs with Node\'s globals removed, and gives the same bytes', () => {
  const script = fileURLToPath(new URL('./bare-realm.mjs', import.meta.url))
  const run = (mode) => JSON.parse(execFileSync(process.execPath, [script, mode], { encoding: 'utf8', timeout: 120_000 }))
  const bare = run('strip')
  const plain = run('keep')
  assert.ok(bare.removed.includes('process') && bare.removed.includes('Buffer'), 'the globals were really removed')
  assert.equal(bare.process, 'undefined')
  assert.equal(bare.buffer, 'undefined')
  assert.equal(bare.ok, true)
  assert.equal(bare.state, 'running')
  assert.equal(bare.fault, null)
  assert.equal(bare.sound, true)
  assert.equal(bare.diagnostic, 'E_UNDEFINED')
  assert.deepEqual(bare.listing, ['PUSH8 1', 'SYS trace_int', 'DROP', 'PUSH8 0', 'RET'])
  for (const key of ['rom', 'front', 'ram']) assert.equal(bare[key], plain[key], `${key} hash with and without Node's globals`)
})
