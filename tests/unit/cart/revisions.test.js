// The two changes the design review made to docs/spec/06-cart.md, on the example cart:
//
//   §1  "Lines end in `\n` (any `\r` characters directly before it are ignored)."
//   §4  "CRC-32 (IEEE, as in zip/PNG) of bytes 4–11 followed by every byte after this
//        field"
//
// These follow the two cart tests of tests/conformance/revisions.test.js step by step.
// The golden test for §1 hands the whole result of parseCart to serializeCart; here the
// cart is taken out of the result first, as 07-interfaces.md §7 has it
// (`parseCart(text) → { ok: true, cart, codeStartLine }`, `serializeCart(cart)`). See
// notes/issues/revisions-cart.md.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import { parseCart, serializeCart } from '../../../src/cart/text.js'
import { encodeRom, decodeRom } from '../../../src/cart/rom.js'
import { buildCart } from '../../../src/cart/build.js'
import { HELLO, parsed } from './_util.js'

test('cart: any number of CRs before a line feed is ignored (the golden test, with .cart)', () => {
  const canonical = serializeCart(parseCart(HELLO).cart)
  assert.equal(serializeCart(parseCart(HELLO.replace(/\n/g, '\r\n')).cart), canonical)
  assert.equal(serializeCart(parseCart(HELLO.replace(/\n/g, '\r\r\n')).cart), canonical)
  assert.ok(!canonical.includes('\r'))
  // and so on: each further trip through a CR LF editor adds one more
  let text = HELLO
  for (let trips = 1; trips <= 6; trips++) {
    text = text.replace(/\n/g, '\r\n')
    assert.equal(serializeCart(parsed(text)), canonical, `${trips} trips`)
    assert.deepEqual(parsed(text), parsed(HELLO), `${trips} trips`)
  }
})

test('cart: the canonical text is the same cart however it is saved', () => {
  const canonical = serializeCart(parsed(HELLO))
  for (const end of ['\r\n', '\r\r\n']) {
    const saved = canonical.replace(/\n/g, end)
    assert.equal(serializeCart(parsed(saved)), canonical)
    const a = buildCart(saved)
    const b = buildCart(canonical)
    assert.equal(a.ok && b.ok, true)
    assert.deepEqual(a.rom.code, b.rom.code)
    assert.deepEqual(a.rom.data, b.rom.data)
    assert.deepEqual(a.rom.debug, b.rom.debug)
    assert.equal(a.codeStartLine, b.codeStartLine)
  }
})

test('rom: the checksum covers the header fields (the golden test, every bit)', () => {
  const bytes = encodeRom(buildCart(HELLO).rom)
  decodeRom(bytes)
  for (const at of [5, 6, 7, 8, 9, 10, 11]) {
    for (let bit = 0; bit < 8; bit++) {
      const bad = bytes.slice()
      bad[at] ^= 1 << bit
      assert.throws(() => decodeRom(bad), /decodeRom: /, `a changed byte ${at} (bit ${bit}) must be rejected`)
    }
  }
  // byte 4 is covered too; a changed version is reported as that
  const bad = bytes.slice()
  bad[4] ^= 0x01
  assert.throws(() => decodeRom(bad), /unsupported ROM version 0/)
})

test('rom: the stored checksum of the example cart is the CRC-32 of bytes 4–11 and 16 onwards', () => {
  const bytes = encodeRom(buildCart(HELLO).rom)
  const stored = new DataView(bytes.buffer).getUint32(12, true)
  const covered = new Uint8Array(bytes.length - 8)
  covered.set(bytes.subarray(4, 12), 0)
  covered.set(bytes.subarray(16), 8)
  assert.equal(stored, zlib.crc32(covered))
  assert.notEqual(stored, zlib.crc32(bytes.subarray(16)))
})
