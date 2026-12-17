// Helpers for the cart unit tests: the example cart, a seeded random generator and
// builders for random valid cart objects.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { emptyCart, parseCart } from '../../../src/cart/text.js'

export const HELLO = readFileSync(new URL('../../../examples/hello.lantern', import.meta.url), 'utf8')

/** Cart text from lines, with the first line and a final newline added. */
export function cartText(...lines) {
  return ['lantern cart v1', ...lines].join('\n') + '\n'
}

/** Parse text that must be valid; returns the cart. */
export function parsed(text) {
  const r = parseCart(text)
  assert.equal(r.ok, true, `expected the cart to parse, but got: ${JSON.stringify(r.errors, null, 1)}`)
  return r.cart
}

/** Parse text that must be invalid; returns the errors. */
export function errorsOf(text) {
  const r = parseCart(text)
  assert.equal(r.ok, false, 'expected parse errors, but the cart parsed')
  assert.ok(r.errors.length > 0)
  for (const e of r.errors) {
    assert.ok(Number.isInteger(e.line) && e.line >= 1, `bad line in ${JSON.stringify(e)}`)
    assert.equal(typeof e.section, 'string')
    assert.ok(typeof e.message === 'string' && e.message.length > 10, `message too short: ${JSON.stringify(e)}`)
  }
  return r.errors
}

/** Asserts that the text has exactly one error, on `line`, in `section`, matching `pattern`. */
export function oneError(text, line, section, pattern) {
  const errors = errorsOf(text)
  assert.equal(errors.length, 1, `expected exactly one error, got ${JSON.stringify(errors, null, 1)}`)
  assert.equal(errors[0].line, line, `line of ${JSON.stringify(errors[0])}`)
  assert.equal(errors[0].section, section)
  assert.match(errors[0].message, pattern)
  return errors[0]
}

/** A small deterministic generator (xorshift32) so that failures can be reproduced. */
export function rng(seed) {
  let x = seed >>> 0 || 1
  const next = () => {
    x ^= x << 13
    x >>>= 0
    x ^= x >>> 17
    x ^= x << 5
    x >>>= 0
    return x
  }
  const r = (n) => next() % n // 0 … n-1
  r.chance = (p) => next() / 0x100000000 < p
  r.pick = (list) => list[r(list.length)]
  return r
}

const WORDS = ['glow', 'worm', 'Lantern', 'x', '42', 'fn', '{', '}', 'a: b', '==', '#', ';', '@', '...', 'été', '灯', '  ', '-', 'if x == 1 { y = 2 }']

function phrase(r, max) {
  const n = r(max + 1)
  const parts = []
  for (let i = 0; i < n; i++) parts.push(r.pick(WORDS))
  return parts.join(' ').trim()
}

/** A random valid cart object: everything the text format can express, and nothing else. */
export function randomCart(r) {
  const c = emptyCart()
  c.meta.title = phrase(r, 3)
  c.meta.author = phrase(r, 2)
  c.meta.desc = phrase(r, 6)
  if (r.chance(0.3)) c.meta.version = phrase(r, 2)
  if (r.chance(0.2)) c.meta['play time'] = '5 min'

  const codeLines = []
  for (let i = r(8); i > 0; i--) {
    let line = r.chance(0.2) ? '' : '  '.repeat(r(3)) + (phrase(r, 5) || 'x')
    if (/^\s*==.*==\s*$/.test(line)) line = `// ${line}` // a section line cannot be code
    codeLines.push(line)
  }
  while (codeLines.length > 0 && codeLines[codeLines.length - 1].trim() === '') codeLines.pop()
  c.code = codeLines.join('\n')

  for (let i = r(6); i > 0; i--) {
    const n = r(256)
    const sx = (n % 16) * 8
    const sy = (n >> 4) * 8
    for (let k = r(64) + 1; k > 0; k--) {
      const x = sx + r(8)
      const y = sy + r(8)
      const at = y * 64 + (x >> 1)
      const colour = r(16)
      c.sprites[at] = x & 1 ? (c.sprites[at] & 0x0f) | (colour << 4) : (c.sprites[at] & 0xf0) | colour
    }
  }
  for (let i = r(5); i > 0; i--) c.flags[r(256)] = r(256)
  if (r.chance(0.7)) {
    const x0 = r(128)
    const y0 = r(64)
    const w = 1 + r(128 - x0)
    const h = 1 + r(64 - y0)
    for (let i = r(40); i > 0; i--) c.map[(y0 + r(h)) * 128 + x0 + r(w)] = r(256)
  }

  for (let i = r(4); i > 0; i--) {
    const at = r(16) * 8
    c.audio.set([r(6), r(256), r(256), r(16), r(256), r(256), r(256), r(256)], at)
  }
  for (let i = r(5); i > 0; i--) {
    const at = 0x80 + r(48) * 66
    c.audio.fill(0, at, at + 66)
    const length = 1 + r(32)
    c.audio[at] = 1 + r(255)
    c.audio[at + 1] = length
    for (let row = 0; row < length; row++) {
      const kind = r(4)
      if (kind === 0) continue
      if (kind === 1) c.audio[at + 2 + row * 2] = 97
      else c.audio.set([1 + r(96), r(256)], at + 2 + row * 2)
    }
  }
  for (let row = r(8); row > 0; row--) {
    const at = 0xce0 + r(64) * 4
    for (let ch = 0; ch < 4; ch++) c.audio[at + ch] = r.chance(0.4) ? 0xff : r(48)
  }
  for (let i = r(3); i > 0; i--) {
    c.audio.set([r(64), r(64), r.chance(0.3) ? 0xff : r(64), 0], 0xde0 + r(8) * 4)
  }
  return c
}
