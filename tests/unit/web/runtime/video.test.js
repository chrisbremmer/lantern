import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SCREEN_W,
  SCREEN_H,
  PIXELS,
  RGBA_BYTES,
  DEFAULT_PALETTE_BYTES,
  paletteWords,
  blitFrame,
  frameToRGBA,
  averageColor,
  frameHash,
  rgbaHash,
} from '../../../../web/lib/runtime/video.js'
import { DEFAULT_PALETTE } from '../../../../src/spec/memory.js'
import { toRGBA } from '../../../../src/host/headless.js'

function testFrame() {
  const front = new Uint8Array(PIXELS)
  for (let i = 0; i < PIXELS; i++) front[i] = (i * 7 + (i >> 9)) & 15
  return front
}

test('screen size', () => {
  assert.equal(SCREEN_W, 192)
  assert.equal(SCREEN_H, 128)
  assert.equal(PIXELS, 24576)
  assert.equal(RGBA_BYTES, 98304)
})

test('the default palette bytes are Lantern-16', () => {
  assert.equal(DEFAULT_PALETTE_BYTES.length, 48)
  assert.deepEqual([...DEFAULT_PALETTE_BYTES.subarray(18, 21)], DEFAULT_PALETTE[6])
})

test('paletteWords writes R, G, B, 255 into memory', () => {
  const lut = paletteWords(DEFAULT_PALETTE_BYTES, new Uint32Array(16))
  const bytes = new Uint8Array(lut.buffer)
  for (let i = 0; i < 16; i++) {
    assert.deepEqual([...bytes.subarray(i * 4, i * 4 + 4)], [...DEFAULT_PALETTE[i], 255], `colour ${i}`)
  }
})

test('blitFrame gives the same bytes as the headless host', () => {
  const front = testFrame()
  const palette = DEFAULT_PALETTE_BYTES.slice()
  palette[3] = 1 // a reprogrammed colour
  palette[4] = 2
  palette[5] = 3
  const rgba = new Uint8ClampedArray(RGBA_BYTES)
  blitFrame(front, palette, new Uint32Array(rgba.buffer), new Uint32Array(16))
  assert.deepEqual(new Uint8Array(rgba.buffer), toRGBA(front, palette))
})

test('blitFrame uses only the low 4 bits of a pixel', () => {
  const front = new Uint8Array(PIXELS).fill(0xf6)
  const out = new Uint32Array(PIXELS)
  blitFrame(front, DEFAULT_PALETTE_BYTES, out, new Uint32Array(16))
  assert.deepEqual([...new Uint8Array(out.buffer, 0, 4)], [...DEFAULT_PALETTE[6], 255])
})

test('frameToRGBA matches the headless host, and reuses a buffer when given one', () => {
  const front = testFrame()
  const rgba = frameToRGBA(front)
  assert.ok(rgba instanceof Uint8ClampedArray)
  assert.deepEqual(new Uint8Array(rgba), toRGBA(front))
  const mine = new Uint8Array(RGBA_BYTES)
  assert.equal(frameToRGBA(front, DEFAULT_PALETTE_BYTES, mine), mine)
  assert.deepEqual(mine, toRGBA(front))
})

test('frameToRGBA says what is wrong with bad arguments', () => {
  assert.throws(() => frameToRGBA(new Uint8Array(10)), /must hold 24576 colour indices \(got 10\)/)
  assert.throws(() => frameToRGBA(new Uint8Array(PIXELS), new Uint8Array(3)), /palette must hold 48 bytes/)
  assert.throws(() => frameToRGBA(new Uint8Array(PIXELS), DEFAULT_PALETTE_BYTES, new Uint8Array(4)), /output must hold 98304 bytes/)
})

test('averageColor of a flat frame is that colour', () => {
  const front = new Uint8Array(PIXELS).fill(6)
  assert.deepEqual(averageColor(front, DEFAULT_PALETTE_BYTES), DEFAULT_PALETTE[6])
})

test('averageColor weighs colours by area and fills the array it is given', () => {
  const front = new Uint8Array(PIXELS)
  front.fill(5, 0, PIXELS / 4) // a quarter paper, the rest night
  const out = [9, 9, 9]
  assert.equal(averageColor(front, DEFAULT_PALETTE_BYTES, out), out)
  const expected = [0, 1, 2].map((k) => Math.round(DEFAULT_PALETTE[5][k] * 0.25 + DEFAULT_PALETTE[0][k] * 0.75))
  assert.deepEqual(out, expected)
})

test('averageColor agrees with a plain mean over the RGBA pixels', () => {
  const front = testFrame()
  const rgba = toRGBA(front)
  const sum = [0, 0, 0]
  for (let i = 0; i < rgba.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += rgba[i + k]
  assert.deepEqual(averageColor(front, DEFAULT_PALETTE_BYTES), sum.map((v) => Math.round(v / PIXELS)))
})

test('frameHash and rgbaHash agree, and notice a single changed pixel', () => {
  const front = testFrame()
  const hash = frameHash(front, DEFAULT_PALETTE_BYTES)
  assert.match(hash, /^[0-9a-f]{8}$/)
  assert.equal(rgbaHash(toRGBA(front)), hash)
  front[12345] ^= 1
  assert.notEqual(frameHash(front, DEFAULT_PALETTE_BYTES), hash)
})

test('frameHash depends on colours shown, not on indices', () => {
  const a = new Uint8Array(PIXELS).fill(2)
  const b = new Uint8Array(PIXELS).fill(3)
  const palette = DEFAULT_PALETTE_BYTES.slice()
  palette.copyWithin(9, 6, 9) // colour 3 := colour 2
  assert.equal(frameHash(a, palette), frameHash(b, palette))
})
