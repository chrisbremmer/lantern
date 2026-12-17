// Golden conformance tests: carts and ROMs (docs/spec/06-cart.md), plus the audio
// sequencer's most basic behaviour (docs/spec/03-audio.md).
// Owned by the architect — do not edit. Report disagreements in notes/issues/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Machine } from '../../src/machine/machine.js'
import { parseCart, serializeCart, emptyCart } from '../../src/cart/text.js'
import { encodeRom, decodeRom } from '../../src/cart/rom.js'
import { buildCart } from '../../src/cart/build.js'

const HELLO = readFileSync(new URL('../../examples/hello.lantern', import.meta.url), 'utf8')

function parsed(text) {
  const r = parseCart(text)
  assert.equal(r.ok, true, JSON.stringify(r.errors))
  return r.cart
}

test('emptyCart has the documented shape', () => {
  const c = emptyCart()
  assert.deepEqual(c.meta, { title: '', author: '', desc: '' })
  assert.equal(c.code, '')
  assert.equal(c.sprites.length, 8192)
  assert.equal(c.flags.length, 256)
  assert.equal(c.map.length, 8192)
  assert.equal(c.audio.length, 3584)
  assert.ok(c.sprites.every((b) => b === 0))
  for (let i = 0; i < 3584; i++) {
    const inOrder = i >= 0xce0 && i < 0xde0
    assert.equal(c.audio[i], inOrder ? 0xff : 0, `audio[${i}]`)
  }
})

test('parse: header and code', () => {
  const c = parsed(HELLO)
  assert.equal(c.meta.title, 'Hello Lantern')
  assert.equal(c.meta.author, 'Lantern')
  assert.equal(c.meta.desc, 'A lantern that sways. Press A to chime.')
  assert.ok(c.code.startsWith('// The smallest complete cart'))
  assert.ok(c.code.endsWith('}'))
  assert.equal(parseCart(HELLO).codeStartLine, 7)
})

test('parse: sprites, flags and map land at the right bytes', () => {
  const c = parsed(HELLO)
  // sprite 1, row 0 "..6666..": sheet pixels x = 8..15 → bytes 4..7 of the row
  assert.deepEqual([...c.sprites.slice(4, 8)], [0x00, 0x66, 0x66, 0x00])
  // row 3 "67766776"
  assert.deepEqual([...c.sprites.slice(3 * 64 + 4, 3 * 64 + 8)], [0x76, 0x67, 0x76, 0x67])
  assert.equal(c.flags[1], 1)
  assert.equal(c.flags[0], 0)
  // "@ 2 1" then "0101..01" and "01"
  assert.deepEqual([...c.map.slice(128 + 2, 128 + 6)], [1, 1, 0, 1])
  assert.equal(c.map[2 * 128 + 2], 1)
  assert.equal(c.map[2 * 128 + 3], 0)
})

test('parse: audio data', () => {
  const a = parsed(HELLO).audio
  // instrument 0
  assert.deepEqual([...a.slice(0, 8)], [3, 2, 10, 8, 12, 0, 0, 0])
  // instrument 1 has sweep = -8
  assert.deepEqual([...a.slice(8, 16)], [2, 0, 6, 0, 4, 0, 0, 0xf8])
  // pattern 0: speed 12, length 8
  const p0 = 0x80
  assert.equal(a[p0], 12)
  assert.equal(a[p0 + 1], 8)
  assert.deepEqual([...a.slice(p0 + 2, p0 + 6)], [25, 0x0a, 0, 0]) // C-3 = 25, instrument 0 volume a
  assert.deepEqual([...a.slice(p0 + 2 + 4, p0 + 2 + 6)], [32, 0x0a]) // G-3 = 32
  assert.equal(a[p0 + 2 + 14], 97) // off
  // pattern 1
  const p1 = 0x80 + 66
  assert.equal(a[p1], 3)
  assert.equal(a[p1 + 1], 4)
  assert.deepEqual([...a.slice(p1 + 2, p1 + 4)], [49, 0x1f]) // C-5 = 49
  assert.deepEqual([...a.slice(p1 + 8, p1 + 10)], [61, 0x1c]) // C-6 = 61
  // order row 0 and an untouched row
  assert.deepEqual([...a.slice(0xce0, 0xce8)], [0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff])
  // song 0
  assert.deepEqual([...a.slice(0xde0, 0xde4)], [0, 0, 0, 0])
})

test('serialise then parse is the identity', () => {
  const c = parsed(HELLO)
  const again = parsed(serializeCart(c))
  assert.deepEqual(again, c)
  // and the canonical text is stable
  assert.equal(serializeCart(again), serializeCart(c))
  const e = emptyCart()
  assert.deepEqual(parsed(serializeCart(e)), e)
})

test('parse errors carry a line number', () => {
  const bad = HELLO.replace('..6666..\n.6....6.', '..6666..\n.6..x.6.')
  const r = parseCart(bad)
  assert.equal(r.ok, false)
  assert.equal(r.errors[0].section, 'sprites')
  assert.equal(r.errors[0].line, 29)
  assert.equal(parseCart('not a cart').ok, false)
  assert.equal(parseCart('lantern cart v1\n== nope ==\n').ok, false)
})

test('buildCart produces a ROM that runs', () => {
  const b = buildCart(HELLO)
  assert.equal(b.ok, true, JSON.stringify(b.errors))
  assert.equal(b.rom.meta.title, 'Hello Lantern')
  assert.ok(b.rom.code instanceof Uint8Array && b.rom.code.length > 0)
  assert.notEqual(b.rom.entries.draw, 0xffff)
  const m = new Machine()
  m.load(b.rom)
  assert.equal(m.tick(0, 0).presented, true)
  assert.equal(m.fault, null)
  // the lantern sprite: row 0 is "..6666.." drawn at (92, 56) over clear(1)
  assert.equal(m.front[56 * 192 + 92], 1)
  assert.equal(m.front[56 * 192 + 94], 6)
  assert.equal(m.front[59 * 192 + 94], 7)
  for (let i = 0; i < 120; i++) m.tick(i === 50 ? 16 : 0, 0)
  assert.equal(m.fault, null)
})

test('buildCart reports compile errors with code-section line numbers', () => {
  const b = buildCart(HELLO.replace('t += 1', 't += nope'))
  assert.equal(b.ok, false)
  assert.equal(b.errors[0].code, 'E_UNDEFINED')
  assert.equal(b.errors[0].line, 9)
})

test('ROM files round-trip and are validated', () => {
  const b = buildCart(HELLO)
  const bytes = encodeRom(b.rom)
  assert.ok(bytes instanceof Uint8Array)
  assert.equal(String.fromCharCode(...bytes.slice(0, 4)), 'LNTN')
  assert.equal(bytes[4], 1)
  const rom = decodeRom(bytes)
  assert.deepEqual(rom.code, b.rom.code)
  assert.deepEqual(rom.entries, b.rom.entries)
  assert.equal(rom.meta.title, 'Hello Lantern')
  assert.equal(rom.sprites.length, 8192)
  assert.deepEqual(rom.sprites, b.rom.sprites)
  assert.deepEqual(rom.audio, b.rom.audio)
  const m = new Machine()
  m.load(rom)
  m.tick(0, 0)
  assert.equal(m.fault, null)
  assert.equal(m.front[56 * 192 + 94], 6)
  // corruption is detected
  const corrupt = bytes.slice()
  corrupt[corrupt.length - 1] ^= 0xff
  assert.throws(() => decodeRom(corrupt))
  assert.throws(() => decodeRom(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])))
})

test('audio: music starts, the status mirror follows the pattern, sfx overrides', () => {
  const b = buildCart(HELLO)
  const m = new Machine()
  m.load(b.rom)
  const st = 0x7160
  m.tick(0, 0) // init calls music(0); this tick's APU step applies row 0
  assert.equal(m.ram[0x7180], 0) // song 0
  assert.equal(m.ram[0x7181], 0) // order row 0
  assert.equal(m.ram[st + 0], 3) // triangle
  assert.equal(m.ram[st + 4], 0) // pattern 0
  assert.equal(m.ram[st + 5], 0) // row 0
  assert.equal(m.ram[st + 7] & 1, 1) // voice active
  assert.equal(m.ram[st + 2] | (m.ram[st + 3] << 8), 131) // C-3 = 130.81 Hz
  assert.equal(m.ram[st + 1], 0) // attack 2: env is 0 at age 0
  m.tick(0, 0)
  assert.equal(m.ram[st + 1], 84) // age 1: env = floor(255*1/2) = 127; level = floor(10*127/15)
  m.tick(0, 0)
  assert.equal(m.ram[st + 1], 170) // age 2: env = 255; level = floor(10*255/15)
  // row 2 (G-3) is applied on the 25th tick (speed 12)
  for (let i = 3; i < 25; i++) m.tick(0, 0)
  assert.equal(m.ram[st + 5], 2)
  assert.equal(m.ram[st + 2] | (m.ram[st + 3] << 8), 196) // G-3 = 196.00 Hz
  // press A: play(1) picks channel 3
  m.tick(16, 0)
  const s3 = st + 24
  assert.equal(m.ram[s3 + 4], 1) // pattern 1
  assert.equal(m.ram[s3 + 7] & 3, 3) // active + sfx
  assert.equal(m.ram[s3 + 2] | (m.ram[s3 + 3] << 8), 523) // C-5 = 523.25 Hz
  assert.equal(m.ram[s3 + 1], 255) // instant attack, volume f
  // 4 rows × 3 ticks later the sfx slot is free again
  for (let i = 0; i < 12; i++) m.tick(0, 0)
  assert.equal(m.ram[s3 + 7] & 2, 0)
  assert.equal(m.ram[s3 + 4], 0xff)
})
