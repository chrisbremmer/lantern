// Black-box tests of the `instruments`, `patterns`, `order` and `songs` sections of the
// text cart (docs/spec/06-cart.md §1). Byte positions come from 03-audio.md §1: inside
// the cart's `audio` array the instruments start at 0 (16 × 8 bytes), the patterns at
// 0x80 (48 × 66), the order list at 0xCE0 (64 × 4) and the songs at 0xDE0 (8 × 4).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCart } from '../../../src/cart/text.js'
import {
  parser, doc, expectCart, blankCart, assertBytes, OFF, SIZE, NOTE_NAMES,
  instrAt, patAt, rowAt, orderAt, songAt,
} from './_util.js'

const { parseOk, parseSection } = parser(parseCart)
const T = { title: 'T' }

test('layout: the sound tables sit where 03-audio.md puts them', () => {
  // the numbers every other test in this file leans on, written out once
  assert.deepEqual({ ...OFF }, { instruments: 0, patterns: 0x80, order: 0xce0, songs: 0xde0 })
  assert.equal(SIZE.audio, 0xe00)
  assert.equal(instrAt(15) + 8, 0x80)
  assert.equal(patAt(1), 0x80 + 66)
  assert.equal(patAt(47) + 66, 0xce0)
  assert.equal(rowAt(0, 31) + 2, patAt(1))
  assert.equal(orderAt(63, 3) + 1, 0xde0)
  assert.equal(songAt(7) + 4, 0xe00)
})

// ---------------------------------------------------------------------------
// instruments

test('instruments: every key lands in its byte, in the documented order', () => {
  const cart = parseSection('instruments', [
    '3: wave=5 attack=255 decay=1 sustain=15 release=200 vibrato=17 vibspeed=33 sweep=-128',
  ])
  expectCart(cart, { meta: T, audio: { 24: [5, 255, 1, 15, 200, 17, 33, 0x80] } })
})

test('instruments: one key at a time', () => {
  const keys = ['wave', 'attack', 'decay', 'sustain', 'release', 'vibrato', 'vibspeed', 'sweep']
  keys.forEach((key, byte) => {
    const cart = parseSection('instruments', [`6: ${key}=4`])
    expectCart(cart, { meta: T, audio: { [6 * 8 + byte]: 4 } })
  })
})

test('instruments: omitted keys are 0 and keys may come in any order', () => {
  const cart = parseSection('instruments', [
    '0: wave=2 attack=0 decay=8 sustain=6 release=6',
    '1: sweep=5 wave=1',
    '2: vibspeed=9 vibrato=3 release=2 sustain=1 decay=7 attack=4 wave=3',
  ])
  expectCart(cart, {
    meta: T,
    audio: {
      0: [2, 0, 8, 6, 6, 0, 0, 0],
      8: [1, 0, 0, 0, 0, 0, 0, 5],
      16: [3, 4, 7, 1, 2, 3, 9, 0],
    },
  })
})

test('instruments: sweep is a signed byte', () => {
  const cases = [[-128, 0x80], [-127, 0x81], [-8, 0xf8], [-1, 0xff], [0, 0], [1, 1], [100, 100], [127, 0x7f]]
  for (const [value, byte] of cases) {
    const cart = parseSection('instruments', [`9: sweep=${value}`])
    expectCart(cart, { meta: T, audio: { [9 * 8 + 7]: byte } })
  }
})

test('instruments: the largest value of every key is accepted', () => {
  const cart = parseSection('instruments', [
    '15: wave=5 attack=255 decay=255 sustain=15 release=255 vibrato=255 vibspeed=255 sweep=127',
    '0: wave=0 attack=0 decay=0 sustain=0 release=0 vibrato=0 vibspeed=0 sweep=0',
  ])
  expectCart(cart, { meta: T, audio: { 120: [5, 255, 255, 15, 255, 255, 255, 127] } })
})

test('instruments: all 16, with comments, blank lines and surrounding spaces', () => {
  const lines = ['; the band', '']
  const audio = {}
  for (let n = 0; n < 16; n++) {
    lines.push(`   ${n}: wave=${n % 6} attack=${n + 1} sweep=${n - 8}   `)
    if (n === 7) lines.push('', '   ; half way')
    audio[n * 8] = [n % 6, n + 1, 0, 0, 0, 0, 0, (n - 8) & 255]
  }
  expectCart(parseSection('instruments', lines), { meta: T, audio })
})

// ---------------------------------------------------------------------------
// patterns

test('patterns: speed, length and rows land in the 66-byte pattern record', () => {
  const cart = parseSection('patterns', [
    '# 0 speed=6',
    'C-4 0 f',
    '...',
    'E-4 0 f',
    'off',
  ])
  expectCart(cart, {
    meta: T,
    audio: { 0x80: [6, 4, 37, 0x0f, 0, 0, 41, 0x0f, 97, 0] },
  })
})

test('patterns: speed defaults to 6; 1 and 255 are the limits', () => {
  const cart = parseSection('patterns', [
    '# 1',
    '...',
    '# 2 speed=1',
    '...',
    '# 3 speed=255',
    '...',
    '# 4 speed=6',
    '...',
  ])
  expectCart(cart, {
    meta: T,
    audio: {
      [0x80 + 66]: [6, 1],
      [0x80 + 2 * 66]: [1, 1],
      [0x80 + 3 * 66]: [255, 1],
      [0x80 + 4 * 66]: [6, 1],
    },
  })
})

test('patterns: every note name in every octave (C-1 = 1 … B-8 = 96)', () => {
  // 96 notes in rising order fill three 32-row patterns; their numbers are 1, 2, … 96
  const names = []
  for (let octave = 1; octave <= 8; octave++) for (const name of NOTE_NAMES) names.push(name + octave)
  assert.equal(names.length, 96)
  assert.deepEqual(names.slice(0, 13), ['C-1', 'C#1', 'D-1', 'D#1', 'E-1', 'F-1', 'F#1', 'G-1', 'G#1', 'A-1', 'A#1', 'B-1', 'C-2'])
  const lines = []
  const audio = {}
  for (let p = 0; p < 3; p++) {
    lines.push(`# ${p + 10} speed=3`)
    const bytes = [3, 32]
    for (let r = 0; r < 32; r++) {
      lines.push(`${names[p * 32 + r]} 2 9`)
      bytes.push(p * 32 + r + 1, 0x29)
    }
    audio[0x80 + (p + 10) * 66] = bytes
  }
  expectCart(parseSection('patterns', lines), { meta: T, audio })
})

test('patterns: note numbers quoted by the spec', () => {
  // 03-audio.md §1: 1 = C-1, 13 = C-2, 46 = A-4, 96 = B-8;
  // 06-cart.md: note = (octave − 1) × 12 + semitone + 1
  const known = [
    ['C-1', 1], ['C-2', 13], ['A-4', 46], ['B-8', 96],
    ['C-3', 25], ['G-3', 32], ['E-3', 29], ['F#3', 31], ['C-4', 37], ['E-4', 41],
    ['C-5', 49], ['C-6', 61], ['A#1', 11], ['B-1', 12], ['C#2', 14], ['D-5', 51],
    ['D#6', 64], ['F-7', 78], ['G-8', 92], ['G#8', 93], ['A-8', 94], ['A#8', 95], ['C-8', 85],
  ]
  const lines = ['# 20 speed=4', ...known.map(([name]) => `${name} 0 0`)]
  const bytes = [4, known.length]
  for (const [, number] of known) bytes.push(number, 0)
  expectCart(parseSection('patterns', lines), { meta: T, audio: { [0x80 + 20 * 66]: bytes } })
})

test('patterns: instrument is the high nibble, volume the low nibble', () => {
  const digits = '0123456789abcdef'
  const lines = ['# 5']
  const bytes = [6, 16]
  for (let i = 0; i < 16; i++) {
    lines.push(`D-2 ${digits[i]} ${digits[15 - i]}`)
    bytes.push(15, (i << 4) | (15 - i)) // D-2 = 12 + 2 + 1
  }
  expectCart(parseSection('patterns', lines), { meta: T, audio: { [0x80 + 5 * 66]: bytes } })
})

test('patterns: instrument and volume hex digits may be upper case', () => {
  const cart = parseSection('patterns', [
    '# 0',
    'A-4 A F',
    'A-4 c D',
    'A-4 E b',
  ])
  expectCart(cart, { meta: T, audio: { 0x80: [6, 3, 46, 0xaf, 46, 0xcd, 46, 0xeb] } })
})

test('patterns: "..." is an empty row and "off" a note-off (97); both count towards the length', () => {
  const cart = parseSection('patterns', [
    '# 7 speed=2',
    '...',
    'off',
    '...',
    '...',
    'off',
    'B-8 f f',
    '...',
  ])
  expectCart(cart, {
    meta: T,
    audio: { [0x80 + 7 * 66]: [2, 7, 0, 0, 97, 0, 0, 0, 0, 0, 97, 0, 96, 0xff, 0, 0] },
  })
})

test('patterns: a pattern of only empty rows still has a length', () => {
  const cart = parseSection('patterns', ['# 30 speed=10', '...', '...', '...'])
  expectCart(cart, { meta: T, audio: { [0x80 + 30 * 66]: [10, 3] } })
})

test('patterns: one row is the shortest pattern and 32 rows the longest', () => {
  const rows = []
  const bytes = [9, 32]
  for (let r = 0; r < 32; r++) {
    rows.push(r % 2 ? 'off' : 'C-1 1 1')
    bytes.push(...(r % 2 ? [97, 0] : [1, 0x11]))
  }
  const cart = parseSection('patterns', ['# 46', 'G#5 3 4', '# 47 speed=9', ...rows])
  expectCart(cart, {
    meta: T,
    audio: {
      [0x80 + 46 * 66]: [6, 1, 57, 0x34], // G#5 = 48 + 8 + 1
      [0x80 + 47 * 66]: bytes,
    },
  })
  // pattern 47's last row is the last two bytes before the order list
  assert.deepEqual([...cart.audio.slice(0xce0 - 2, 0xce0 + 2)], [97, 0, 0xff, 0xff])
})

test('patterns: comments and blank lines inside a block are not rows; blocks in any order', () => {
  const cart = parseSection('patterns', [
    '; jingle',
    '   # 9 speed=5   ',
    '',
    '  C-2 1 2  ',
    '; a rest',
    '...',
    '',
    '   ; indented comment',
    'off',
    '# 4',
    'D#3 0 1',
  ])
  expectCart(cart, {
    meta: T,
    audio: {
      [0x80 + 9 * 66]: [5, 3, 13, 0x12, 0, 0, 97, 0],
      [0x80 + 4 * 66]: [6, 1, 28, 0x01], // D#3 = 24 + 3 + 1
    },
  })
})

// ---------------------------------------------------------------------------
// order

test('order: one line per row from row 0; "--" is none (0xFF)', () => {
  const cart = parseSection('order', [
    '00 -- -- --',
    '01 02 03 47',
    '-- -- -- --',
    '-- 10 -- 09',
  ])
  expectCart(cart, {
    meta: T,
    audio: {
      0xce0: [0, 0xff, 0xff, 0xff],
      0xce4: [1, 2, 3, 47],
      0xce8: [0xff, 0xff, 0xff, 0xff],
      0xcec: [0xff, 10, 0xff, 9],
    },
  })
  // rows that are not written stay "none"
  assert.ok(cart.audio.slice(0xcf0, 0xde0).every((b) => b === 0xff))
})

test('order: pattern numbers are decimal and need not be two digits', () => {
  const cart = parseSection('order', [
    '0 1 9 10',
    '08 09 47 7',
  ])
  expectCart(cart, { meta: T, audio: { 0xce0: [0, 1, 9, 10, 8, 9, 47, 7] } })
})

test('order: comments and blank lines are not rows', () => {
  const cart = parseSection('order', [
    '; intro',
    '   05 -- -- --   ',
    '',
    '; verse',
    '06 07 -- --',
  ])
  expectCart(cart, { meta: T, audio: { 0xce0: [5, 0xff, 0xff, 0xff, 6, 7, 0xff, 0xff] } })
})

test('order: 64 rows fill the whole order list', () => {
  const lines = []
  const bytes = []
  for (let r = 0; r < 64; r++) {
    const row = [r % 48, (r * 5) % 48, 0xff, 47 - (r % 48)]
    lines.push(row.map((p) => (p === 0xff ? '--' : String(p).padStart(2, '0'))).join(' '))
    bytes.push(...row)
  }
  const cart = parseSection('order', lines)
  expectCart(cart, { meta: T, audio: { 0xce0: bytes } })
  assert.deepEqual([...cart.audio.slice(0xde0 - 4, 0xde0)], [15, 27, 0xff, 32]) // row 63
})

// ---------------------------------------------------------------------------
// songs

test('songs: start, end and loop rows; the reserved byte stays 0', () => {
  const cart = parseSection('songs', [
    '1: start=5 end=63 loop=5',
    '4: start=2 end=3 loop=0',
  ])
  expectCart(cart, { meta: T, audio: { [0xde0 + 4]: [5, 63, 5, 0], [0xde0 + 16]: [2, 3, 0, 0] } })
})

test('songs: loop=none and an omitted loop are both 0xFF', () => {
  const cart = parseSection('songs', [
    '7: start=3 end=10 loop=none',
    '2: start=1 end=2',
    '0: start=0 end=0',
  ])
  expectCart(cart, {
    meta: T,
    audio: {
      0xde0: [0, 0, 0xff, 0],
      [0xde0 + 8]: [1, 2, 0xff, 0],
      [0xde0 + 28]: [3, 10, 0xff, 0],
    },
  })
})

test('songs: "0: start=0 end=0 loop=0" is four zero bytes', () => {
  const cart = parseSection('songs', ['0: start=0 end=0 loop=0'])
  expectCart(cart, { meta: T })
})

test('songs: all 8, with comments, blank lines and surrounding spaces', () => {
  const lines = ['; the soundtrack']
  const bytes = []
  for (let n = 0; n < 8; n++) {
    lines.push(`   ${n}: start=${n * 3} end=${n * 3 + 2} loop=${n * 3 + 1}   `, '')
    bytes.push(n * 3, n * 3 + 2, n * 3 + 1, 0)
  }
  const cart = parseSection('songs', lines)
  expectCart(cart, { meta: T, audio: { 0xde0: bytes } })
  assert.equal(cart.audio.length, 0xe00)
})

// ---------------------------------------------------------------------------

test('the four sound sections together, in an unusual order', () => {
  const cart = parseOk(doc([
    'lantern cart v1',
    '== songs ==',
    '0: start=0 end=1 loop=1',
    '== order ==',
    '00 01 -- --',
    '01 00 -- --',
    '== patterns ==',
    '# 1 speed=3',
    'C-5 1 f',
    'E-5 1 f',
    '# 0 speed=12',
    'C-3 0 a',
    '== instruments ==',
    '1: wave=2 attack=0 decay=6 sustain=0 release=4 sweep=-8',
    '0: wave=3 attack=2 decay=10 sustain=8 release=12',
  ]))
  expectCart(cart, {
    audio: {
      0: [3, 2, 10, 8, 12, 0, 0, 0, 2, 0, 6, 0, 4, 0, 0, 0xf8],
      0x80: [12, 1, 25, 0x0a],
      [0x80 + 66]: [3, 2, 49, 0x1f, 53, 0x1f],
      0xce0: [0, 1, 0xff, 0xff, 1, 0, 0xff, 0xff],
      0xde0: [0, 1, 1, 0],
    },
  })
  const blank = blankCart()
  assertBytes(cart.sprites, blank.sprites, 'sprites')
  assertBytes(cart.flags, blank.flags, 'flags')
  assertBytes(cart.map, blank.map, 'map')
})
