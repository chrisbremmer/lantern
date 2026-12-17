import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyCart, parseCart, serializeCart, validateCart } from '../../../../src/cart/text.js'
import * as A from '../../../../web/tools/sound/audio-data.js'

const C4 = 37
const E4 = 41
const G4 = 44

/** The cart is still writable, and text → cart → text gives back the same bytes. */
function assertValidRoundTrip(cart) {
  assert.deepEqual(validateCart(cart), [])
  const text = serializeCart(cart)
  const parsed = parseCart(text)
  assert.ok(parsed.ok, JSON.stringify(parsed.errors))
  assert.deepEqual(parsed.cart.audio, cart.audio)
  return text
}

test('layout: offsets inside cart.audio match 03-audio.md §1 (RAM 0x7200 is offset 0)', () => {
  assert.equal(A.INSTRUMENTS_AT, 0)
  assert.equal(A.PATTERNS_AT, 0x80)
  assert.equal(A.ORDER_AT, 0xce0)
  assert.equal(A.SONGS_AT, 0xde0)
  assert.equal(A.AUDIO_SIZE, 3584)
  assert.equal(A.patternAt(0), 0x80)
  assert.equal(A.patternAt(47), 0x80 + 47 * 66)
})

test('instrument fields are bytes 0–7 in spec order; sweep is signed', () => {
  const cart = emptyCart()
  const a = cart.audio
  A.setInstrumentField(a, 3, 'wave', 4)
  A.setInstrumentField(a, 3, 'attack', 2)
  A.setInstrumentField(a, 3, 'decay', 10)
  A.setInstrumentField(a, 3, 'sustain', 8)
  A.setInstrumentField(a, 3, 'release', 12)
  A.setInstrumentField(a, 3, 'vibrato', 5)
  A.setInstrumentField(a, 3, 'vibspeed', 6)
  A.setInstrumentField(a, 3, 'sweep', -8)
  assert.deepEqual([...a.subarray(24, 32)], [4, 2, 10, 8, 12, 5, 6, 248])
  assert.deepEqual(A.readInstrument(a, 3), { wave: 4, attack: 2, decay: 10, sustain: 8, release: 12, vibrato: 5, vibspeed: 6, sweep: -8 })
  const text = assertValidRoundTrip(cart)
  assert.match(text, /3: wave=4 attack=2 decay=10 sustain=8 release=12 vibrato=5 vibspeed=6 sweep=-8/)
  // Clamped to the field's range.
  A.setInstrumentField(a, 3, 'sustain', 99)
  A.setInstrumentField(a, 3, 'wave', 9)
  A.setInstrumentField(a, 3, 'sweep', -500)
  assert.deepEqual([a[24], a[27], a[31]], [5, 15, 128])
  assertValidRoundTrip(cart)
  assert.throws(() => A.setInstrumentField(a, 16, 'wave', 1), /instrument must be a whole number from 0 to 15/)
  assert.throws(() => A.setInstrumentField(a, 0, 'pitch', 1), /unknown instrument field "pitch"/)
})

test('writing a note into an empty pattern gives it rows and the default speed; the bytes are note, inst<<4|vol', () => {
  const cart = emptyCart()
  const a = cart.audio
  A.setRow(a, 5, 3, { note: C4, instrument: 2, volume: 10 })
  const at = A.patternAt(5)
  assert.equal(a[at], A.DEFAULT_SPEED)
  assert.equal(a[at + 1], 4)
  assert.deepEqual([a[at + 2 + 6], a[at + 3 + 6]], [C4, 0x2a])
  assert.deepEqual(A.readRow(a, 5, 3), { note: C4, instrument: 2, volume: 10 })
  const text = assertValidRoundTrip(cart)
  assert.match(text, /# 5 speed=6\n\.\.\.\n\.\.\.\n\.\.\.\nC-4 2 a/)
})

test('note-off and no-event rows never keep an instrument or volume', () => {
  const cart = emptyCart()
  const a = cart.audio
  A.setRow(a, 0, 0, { note: A.NOTE_OFF, instrument: 5, volume: 5 })
  A.setRow(a, 0, 1, { note: 0, instrument: 5, volume: 5 })
  assert.deepEqual(A.readRow(a, 0, 0), { note: 97, instrument: 0, volume: 0 })
  assert.deepEqual(A.readRow(a, 0, 1), { note: 0, instrument: 0, volume: 0 })
  assert.equal(A.setRowPart(a, 0, 0, 'volume', 3), false, 'no volume on a note-off')
  A.setRow(a, 0, 2, { note: E4, instrument: 1, volume: 15 })
  assert.equal(A.setRowPart(a, 0, 2, 'instrument', 7), true)
  assert.equal(A.setRowPart(a, 0, 2, 'volume', 4), true)
  assert.deepEqual(A.readRow(a, 0, 2), { note: E4, instrument: 7, volume: 4 })
  assertValidRoundTrip(cart)
})

test('setLength clears the rows that fall off; 0 empties the pattern; setSpeed leaves an empty pattern alone', () => {
  const cart = emptyCart()
  const a = cart.audio
  for (let r = 0; r < 8; r++) A.setRow(a, 1, r, { note: C4 + r, instrument: 0, volume: 15 })
  A.setSpeed(a, 1, 3)
  A.setLength(a, 1, 4)
  assert.equal(A.patternLength(a, 1), 4)
  assert.equal(A.patternSpeed(a, 1), 3)
  assert.deepEqual(A.readRow(a, 1, 4), { note: 0, instrument: 0, volume: 0 })
  assertValidRoundTrip(cart)
  A.setLength(a, 1, 0)
  assert.deepEqual([...a.subarray(A.patternAt(1), A.patternAt(1) + 66)], new Array(66).fill(0))
  A.setSpeed(a, 1, 9)
  assert.equal(A.patternSpeed(a, 1), 0)
  A.setLength(a, 1, 16)
  assert.equal(A.patternSpeed(a, 1), A.DEFAULT_SPEED)
  assertValidRoundTrip(cart)
  assert.throws(() => A.setLength(a, 1, 33), /length must be a whole number from 0 to 32/)
  assert.throws(() => A.setSpeed(a, 1, 0), /speed must be a whole number from 1 to 255/)
})

test('insert and delete rows shift inside the length only', () => {
  const cart = emptyCart()
  const a = cart.audio
  const notes = [C4, E4, G4, C4 + 12]
  notes.forEach((n, r) => A.setRow(a, 2, r, { note: n, instrument: 1, volume: 9 }))
  A.insertRow(a, 2, 1)
  assert.deepEqual(A.readRows(a, 2).slice(0, 5).map((c) => c.note), [C4, 0, E4, G4, 0])
  assert.equal(A.patternLength(a, 2), 4, 'the last row fell off rather than growing the pattern')
  A.deleteRow(a, 2, 0)
  assert.deepEqual(A.readRows(a, 2).slice(0, 4).map((c) => c.note), [0, E4, G4, 0])
  assertValidRoundTrip(cart)
})

test('copy, paste (growing the pattern) and transpose by semitone and octave', () => {
  const cart = emptyCart()
  const a = cart.audio
  A.setRow(a, 0, 0, { note: C4, instrument: 1, volume: 15 })
  A.setRow(a, 0, 1, { note: A.NOTE_OFF, instrument: 0, volume: 0 })
  A.setRow(a, 0, 2, { note: G4, instrument: 2, volume: 8 })
  const clip = A.copyRows(a, 0, 0, 2)
  assert.equal(clip.length, 3)
  assert.equal(A.pasteRows(a, 7, 30, clip), 2, 'only two rows fit below row 30')
  assert.equal(A.patternLength(a, 7), 32)
  assert.deepEqual(A.readRow(a, 7, 30), { note: C4, instrument: 1, volume: 15 })
  assert.deepEqual(A.readRow(a, 7, 31), { note: 97, instrument: 0, volume: 0 })
  assert.equal(A.transposeRows(a, 0, 0, 31, 12), 2)
  assert.deepEqual(A.readRows(a, 0).slice(0, 3).map((c) => c.note), [C4 + 12, 97, G4 + 12])
  A.transposeRows(a, 0, 2, 2, -1)
  assert.deepEqual(A.readRow(a, 0, 2), { note: G4 + 11, instrument: 2, volume: 8 }, 'instrument and volume are kept')
  // B-8 cannot go higher: it stays.
  A.setRow(a, 0, 3, { note: 96, instrument: 0, volume: 1 })
  A.transposeRows(a, 0, 3, 3, 1)
  assert.equal(A.readRow(a, 0, 3).note, 96)
  A.clearRows(a, 0, 0, 1)
  assert.deepEqual(A.readRows(a, 0).slice(0, 2).map((c) => c.note), [0, 0])
  assertValidRoundTrip(cart)
})

test('order list: four bytes per row, 0xFF for none; insert and delete move the songs that point below', () => {
  const cart = emptyCart()
  const a = cart.audio
  assert.equal(A.readOrder(a, 0, 0), A.NONE)
  A.setOrder(a, 0, 0, 3)
  A.setOrder(a, 1, 2, 4)
  A.setOrder(a, 2, 0, 5)
  assert.deepEqual([...a.subarray(0xce0, 0xce0 + 8)], [3, 255, 255, 255, 255, 255, 4, 255])
  A.setSong(a, 1, { start: 1, end: 2, loop: 1 })
  A.insertOrderRow(a, 1)
  assert.equal(A.readOrder(a, 1, 2), A.NONE)
  assert.equal(A.readOrder(a, 2, 2), 4)
  assert.deepEqual(A.readSong(a, 1), { start: 2, end: 3, loop: 2 })
  A.deleteOrderRow(a, 0)
  assert.equal(A.readOrder(a, 0, 0), A.NONE)
  assert.equal(A.readOrder(a, 1, 2), 4)
  assert.deepEqual(A.readSong(a, 1), { start: 1, end: 2, loop: 1 })
  assert.equal(A.readOrder(a, 63, 0), A.NONE)
  assert.equal(A.lastOrderRow(a), 2)
  A.setOrder(a, 1, 2, null)
  assert.equal(A.readOrder(a, 1, 2), A.NONE)
  assert.throws(() => A.setOrder(a, 0, 0, 48), /pattern must be a whole number from 0 to 47/)
  assertValidRoundTrip(cart)
})

test('songs: start, end, loop (null = stop) and the reserved byte stays zero', () => {
  const cart = emptyCart()
  const a = cart.audio
  A.setSong(a, 2, { start: 4, end: 9, loop: null })
  assert.deepEqual([...a.subarray(0xde0 + 8, 0xde0 + 12)], [4, 9, 255, 0])
  assert.deepEqual(A.readSong(a, 2), { start: 4, end: 9, loop: null })
  assert.equal(A.songUsed(a, 2), true)
  A.setSong(a, 2, { loop: 70 })
  assert.equal(A.readSong(a, 2).loop, 63)
  let text = assertValidRoundTrip(cart)
  assert.match(text, /2: start=4 end=9 loop=63/)
  A.setSong(a, 2, { loop: null })
  text = assertValidRoundTrip(cart)
  assert.match(text, /2: start=4 end=9 loop=none/)
  A.clearSong(a, 2)
  assert.equal(A.songUsed(a, 2), false)
})

test('durations: pattern ticks, order row ticks from the lowest channel, song ticks', () => {
  const cart = emptyCart()
  const a = cart.audio
  A.setLength(a, 0, 8)
  A.setSpeed(a, 0, 4)
  A.setLength(a, 1, 4)
  A.setSpeed(a, 1, 12)
  A.setOrder(a, 0, 1, 1)
  A.setOrder(a, 0, 2, 0)
  A.setOrder(a, 1, 0, 0)
  assert.equal(A.patternTicks(a, 0), 32)
  assert.equal(A.orderRowTicks(a, 0), 48, 'channel 1 is the lowest with a pattern')
  A.setSong(a, 0, { start: 0, end: 1, loop: 0 })
  assert.equal(A.songTicks(a, 0), 80)
  assert.deepEqual(A.patternUses(a).slice(0, 3), [2, 1, 0])
})
