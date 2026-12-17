import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCart, serializeCart, emptyCart } from '../../../../src/cart/text.js'
import { Machine } from '../../../../src/machine/machine.js'
import { buildCart } from '../../../../src/cart/build.js'
import {
  getPixel,
  setPixel,
  readRegion,
  writeRegion,
  unpackSheet,
  spriteOrigin,
  spriteAt,
  blockFor,
  spritesInBlock,
  animationFrames,
  spriteIsEmpty,
  pixelsToText,
  textToPixels,
} from '../../../../web/tools/sprites/sheet.js'

const sheet = () => new Uint8Array(8192)

test('the even x is the low nibble, the odd x the high nibble (01-machine §1)', () => {
  const s = sheet()
  setPixel(s, 0, 0, 5)
  assert.equal(s[0], 0x05)
  setPixel(s, 1, 0, 0xa)
  assert.equal(s[0], 0xa5)
  setPixel(s, 0, 0, 0)
  assert.equal(s[0], 0xa0)
  setPixel(s, 127, 127, 0xf)
  assert.equal(s[127 * 64 + 63], 0xf0)
  setPixel(s, 6, 3, 0x17) // only the low four bits count
  assert.equal(s[3 * 64 + 3], 0x07)
  assert.equal(getPixel(s, 1, 0), 0xa)
  assert.equal(getPixel(s, 0, 0), 0)
  assert.equal(getPixel(s, 6, 3), 7)
  assert.equal(getPixel(s, 127, 127), 15)
})

test('pixels outside the sheet read as 0 and are not written', () => {
  const s = sheet()
  s.fill(0xff)
  for (const [x, y] of [[-1, 0], [0, -1], [128, 0], [0, 128]]) assert.equal(getPixel(s, x, y), 0)
  const before = s.slice()
  for (const [x, y] of [[-1, 0], [0, -1], [128, 5], [3, 128]]) setPixel(s, x, y, 0)
  assert.deepEqual(s, before)
})

test('every pixel can be set and read back without touching its neighbours', () => {
  const s = sheet()
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) setPixel(s, x, y, (x * 7 + y * 3) & 15)
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) assert.equal(getPixel(s, x, y), (x * 7 + y * 3) & 15)
  const flat = unpackSheet(s)
  for (let i = 0; i < flat.length; i++) assert.equal(flat[i], ((i % 128) * 7 + Math.floor(i / 128) * 3) & 15)
})

test('the sheet bytes agree with the cart text and with sprite() on the machine', () => {
  const text = `lantern cart v1
title: t
author: a
desc: d

== code ==
fn draw() { clear(0); sprite(17, 0, 0) }
== sprites ==
# 17
12345678
9abcdef.
........
........
........
........
........
f......e
`
  const parsed = parseCart(text)
  assert.ok(parsed.ok, JSON.stringify(parsed.errors))
  const { x, y } = spriteOrigin(17)
  assert.deepEqual([x, y], [8, 8])
  const region = readRegion(parsed.cart.sprites, x, y, 8, 8)
  assert.deepEqual([...region.subarray(0, 8)], [1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepEqual([...region.subarray(8, 16)], [9, 10, 11, 12, 13, 14, 15, 0])
  assert.equal(region[63], 14)
  assert.equal(region[56], 15)

  // Writing it with our own code gives the same bytes as the parser.
  const mine = emptyCart()
  writeRegion(mine.sprites, x, y, 8, 8, region)
  assert.deepEqual(mine.sprites, parsed.cart.sprites)
  // …and the serialiser writes it back the same way.
  assert.match(serializeCart(mine), /# 17\n12345678\n9abcdef\.\n/)

  // The machine draws those bytes as the spec says: build the cart, run one frame.
  mine.code = parsed.cart.code
  const built = buildCart(serializeCart(mine))
  assert.ok(built.ok, JSON.stringify(built.errors))
  const m = new Machine()
  m.load(built.rom)
  m.tick()
  for (let py = 0; py < 8; py++) {
    for (let px = 0; px < 8; px++) assert.equal(m.pixel(px, py), region[py * 8 + px], `screen pixel ${px},${py}`)
  }
})

test('readRegion and writeRegion round-trip any rectangle, also across byte boundaries', () => {
  const s = sheet()
  const pixels = Uint8Array.from({ length: 5 * 3 }, (_, i) => (i * 5 + 1) & 15)
  writeRegion(s, 3, 7, 5, 3, pixels)
  assert.deepEqual(readRegion(s, 3, 7, 5, 3), pixels)
  // nothing else was touched
  let count = 0
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) if (getPixel(s, x, y)) count++
  assert.equal(count, pixels.filter((p) => p).length)
  // a region hanging off the sheet reads 0 there and drops the writes
  writeRegion(s, 126, 126, 4, 4, new Uint8Array(16).fill(9))
  assert.equal(getPixel(s, 127, 127), 9)
  assert.deepEqual([...readRegion(s, 126, 126, 4, 4)], [9, 9, 0, 0, 9, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
})

test('sprite numbers and positions', () => {
  assert.deepEqual(spriteOrigin(0), { x: 0, y: 0 })
  assert.deepEqual(spriteOrigin(15), { x: 120, y: 0 })
  assert.deepEqual(spriteOrigin(16), { x: 0, y: 8 })
  assert.deepEqual(spriteOrigin(255), { x: 120, y: 120 })
  assert.deepEqual(spriteOrigin(256), { x: 0, y: 0 })
  assert.equal(spriteAt(0, 0), 0)
  assert.equal(spriteAt(127, 127), 255)
  assert.equal(spriteAt(9, 17), 33)
  assert.equal(spriteAt(-1, 0), -1)
  assert.equal(spriteAt(0, 128), -1)
})

test('a block stays on the sheet and still contains the picked sprite', () => {
  assert.deepEqual(blockFor(37, 1), { first: 37, col: 5, row: 2, size: 1, x: 40, y: 16, w: 8, h: 8 })
  assert.equal(blockFor(37, 2).first, 37)
  assert.equal(blockFor(15, 2).first, 14)
  assert.equal(blockFor(255, 2).first, 238)
  assert.equal(blockFor(255, 4).first, 204)
  assert.equal(blockFor(13, 4).first, 12)
  assert.equal(blockFor(7, 3).size, 1, 'an unknown size falls back to 1')
  for (const size of [1, 2, 4]) {
    for (let n = 0; n < 256; n++) {
      const b = blockFor(n, size)
      assert.ok(b.x + b.w <= 128 && b.y + b.h <= 128, `block of ${n} at ${size}`)
      assert.ok(spritesInBlock(b).includes(n), `block of ${n} at ${size} contains it`)
    }
  }
  assert.deepEqual(spritesInBlock(blockFor(14, 2)), [14, 15, 30, 31])
})

test('animation frames step by whole blocks and wrap at the sheet edges', () => {
  assert.deepEqual(animationFrames(4, 4, 1), [4, 5, 6, 7])
  assert.deepEqual(animationFrames(14, 4, 1), [14, 15, 16, 17])
  assert.deepEqual(animationFrames(0, 3, 2), [0, 2, 4])
  assert.deepEqual(animationFrames(12, 3, 2), [12, 14, 32])
  assert.deepEqual(animationFrames(254, 3, 1), [254, 255, 0])
  assert.deepEqual(animationFrames(8, 3, 4), [8, 12, 64])
  assert.deepEqual(animationFrames(5, 0, 1), [5], 'at least one frame')
  assert.equal(animationFrames(0, 1000, 1).length, 64, 'at most 64 frames')
})

test('spriteIsEmpty', () => {
  const s = sheet()
  assert.ok(spriteIsEmpty(s, 40))
  setPixel(s, spriteOrigin(40).x + 7, spriteOrigin(40).y + 7, 1)
  assert.ok(!spriteIsEmpty(s, 40))
  assert.ok(spriteIsEmpty(s, 41))
  assert.ok(spriteIsEmpty(s, 39))
})

test('pixels as text use the cart format and paste back', () => {
  const pixels = Uint8Array.from({ length: 64 }, (_, i) => i & 15)
  const text = pixelsToText(pixels, 8, 8, 12)
  assert.ok(text.startsWith('# 12\n.1234567\n89abcdef\n'), text)
  const back = textToPixels(text)
  assert.ok(back.ok)
  assert.deepEqual([back.w, back.h], [8, 8])
  assert.deepEqual(back.pixels, pixels)
  // dots are 0
  assert.equal(pixelsToText(new Uint8Array(8 * 8), 8, 8).split('\n')[0], '........')

  // a 2×2 block gets a WxH header and parses as a cart
  const big = Uint8Array.from({ length: 256 }, (_, i) => (i * 3) & 15)
  const bigText = pixelsToText(big, 16, 16, 3)
  assert.ok(bigText.startsWith('# 3 2x2\n'))
  const cart = parseCart(`lantern cart v1\ntitle: t\nauthor: a\ndesc: d\n\n== code ==\n== sprites ==\n${bigText}`)
  assert.ok(cart.ok, JSON.stringify(cart.errors))
  assert.deepEqual(readRegion(cart.cart.sprites, 24, 0, 16, 16), big)

  // an odd-sized rectangle has no header but still pastes
  const odd = pixelsToText(Uint8Array.of(1, 2, 3, 4, 5, 6), 3, 2, 0)
  assert.equal(odd, '123\n456\n')
  assert.deepEqual(textToPixels(odd), { ok: true, w: 3, h: 2, pixels: Uint8Array.of(1, 2, 3, 4, 5, 6) })
})

test('textToPixels skips comments and CRs and explains what is wrong', () => {
  const ok = textToPixels('; a comment\r\n# 5\r\n\r\n  1A.\r\n  ..f\r\n')
  assert.deepEqual(ok, { ok: true, w: 3, h: 2, pixels: Uint8Array.of(1, 10, 0, 0, 0, 15) })
  const ragged = textToPixels('123\n12\n')
  assert.equal(ragged.ok, false)
  assert.match(ragged.error, /Row 2 has 2 pixels; the first row has 3/)
  const junk = textToPixels('hello world')
  assert.equal(junk.ok, false)
  assert.match(junk.error, /Line 1 is not a row of pixels/)
  assert.equal(textToPixels('').ok, false)
  assert.equal(textToPixels(undefined).ok, false)
  assert.match(textToPixels('1'.repeat(129)).error, /128 × 128/)
})
