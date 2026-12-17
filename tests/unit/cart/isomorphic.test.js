// src/cart must run unchanged in Node and in a browser (CLAUDE.md rule 4): no node:
// imports and no Node or DOM globals.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import vm from 'node:vm'

const dir = new URL('../../../src/cart/', import.meta.url)
const files = readdirSync(dir).filter((name) => name.endsWith('.js'))

/** Source with comments and string/template contents removed, so only code is searched. */
function codeOnly(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1')
    .replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, "''")
}

test('the cart modules are text.js, rom.js and build.js', () => {
  assert.deepEqual(files.sort(), ['build.js', 'rom.js', 'text.js'])
})

test('no node: imports, and imports stay inside the isomorphic core', () => {
  for (const name of files) {
    const source = readFileSync(new URL(name, dir), 'utf8')
    const imports = [...source.matchAll(/^\s*import\s[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1])
    for (const from of imports) {
      assert.match(from, /^\.\.?\/(spec\/|wick\/|[a-z]+\.js$)/, `${name} imports ${from}`)
      assert.ok(!from.startsWith('node:'), `${name} imports ${from}`)
    }
    assert.ok(!/\brequire\s*\(/.test(codeOnly(source)), `${name} uses require()`)
    assert.ok(!/\bimport\s*\(/.test(codeOnly(source)), `${name} uses a dynamic import`)
  }
})

test('no Node or DOM globals, no clocks and no randomness', () => {
  const banned = ['process', 'Buffer', 'window', 'document', 'globalThis', 'require', '__dirname', 'Date', 'Math.random', 'performance', 'setTimeout', 'navigator', 'localStorage', 'console']
  for (const name of files) {
    const code = codeOnly(readFileSync(new URL(name, dir), 'utf8'))
    for (const word of banned) {
      assert.ok(!new RegExp(`(^|[^.\\w$])${word.replace('.', '\\.')}\\b`).test(code), `${name} mentions ${word}`)
    }
  }
})

/**
 * Run a module and the spec tables it imports as one plain script inside a bare
 * realm (no process, Buffer or require), and return the named bindings.
 */
function runBare(context, file, deps, names) {
  const strip = (source) =>
    source.replace(/^import\s[^'"]*['"][^'"]+['"]\s*;?\s*$/gm, '').replace(/^export\s+/gm, '')
  const parts = [...deps.map((d) => new URL(`../spec/${d}`, dir)), new URL(file, dir)].map((url) => strip(readFileSync(url, 'utf8')))
  assert.ok(parts.every((p) => !/^\s*(import|export)\s/m.test(p)), 'every import and export was stripped')
  return vm.runInContext(`(function () { 'use strict';\n${parts.join('\n')}\nreturn { ${names.join(', ')} } })()`, context)
}

test('text.js and rom.js run in a realm with nothing but the language and TextEncoder/TextDecoder', () => {
  const context = vm.createContext({ TextEncoder, TextDecoder })
  assert.equal(vm.runInContext('typeof process + typeof Buffer + typeof require', context), 'undefined'.repeat(3))

  const text = runBare(context, 'text.js', ['memory.js'], ['emptyCart', 'parseCart', 'serializeCart'])
  const cart = text.emptyCart()
  cart.flags[2] = 5
  cart.code = 'fn draw() { }'
  const written = text.serializeCart(cart)
  assert.equal(written, 'lantern cart v1\ntitle:\nauthor:\ndesc:\n\n== code ==\nfn draw() { }\n== flags ==\n2: 05\n')
  const back = text.parseCart(written)
  assert.equal(back.ok, true)
  assert.equal(back.cart.flags[2], 5)
  assert.equal(text.parseCart('nope').ok, false)

  const rom = runBare(context, 'rom.js', ['memory.js', 'isa.js'], ['encodeRom', 'decodeRom', 'crc32'])
  assert.equal(rom.crc32(new TextEncoder().encode('123456789')), 0xcbf43926)
  // a Uint8Array from another realm (as from an iframe) is still a Uint8Array to the codec
  const bytes = rom.encodeRom({ code: new Uint8Array([1, 2]), entries: { init: 0 }, source: 'é', meta: { title: 't' } })
  const decoded = rom.decodeRom(bytes)
  assert.deepEqual([...decoded.code], [1, 2])
  assert.equal(decoded.source, 'é')
  assert.equal(decoded.meta.title, 't')
  assert.equal(decoded.sprites.length, 8192)
  assert.throws(() => rom.decodeRom(new Uint8Array(20)), /not a Lantern ROM/)
})
