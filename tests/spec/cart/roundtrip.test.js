// The round-trip property of docs/spec/06-cart.md §2: for every valid cart object c,
// parseCart(serializeCart(c)).cart deep-equals c. Checked with a seeded pseudo-random
// generator of valid cart objects (see randomCart in _util.js for what "valid" means:
// the bytes the text format cannot express stay 0) and with a few extreme carts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCart, serializeCart } from '../../../src/cart/text.js'
import {
  parser, blankCart, randomCart, rng, assertSameCart, outline, poke, SECTION_NAMES,
  instrAt, patAt, rowAt, orderAt, songAt, AUDIO, SIZE,
} from './_util.js'

const { parseOk } = parser(parseCart)

/** Serialise, parse back and compare; also check the text is canonical and stable. */
function roundTrip(cart, label) {
  const text = serializeCart(cart)
  const back = parseOk(text)
  assertSameCart(back, cart, label)
  assert.deepEqual(back, cart, `${label}: deep equality`)
  assert.equal(serializeCart(back), text, `${label}: the canonical text is stable`)
  // sections appear at most once and in the documented order, code always first
  const names = outline(text).sections.map(([name]) => name)
  assert.deepEqual(names, SECTION_NAMES.filter((n) => names.includes(n)), `${label}: section order`)
  assert.equal(names[0], 'code', `${label}: code is always written`)
  return text
}

test('the generator is deterministic and respects the reserved bytes', () => {
  const a = randomCart(rng(1234), 0.5)
  const b = randomCart(rng(1234), 0.5)
  assert.deepEqual(a, b)
  for (let n = 0; n < AUDIO.SONG_COUNT; n++) assert.equal(a.audio[songAt(n) + 3], 0)
  for (let n = 0; n < AUDIO.PATTERN_COUNT; n++) {
    const length = a.audio[patAt(n) + 1]
    assert.ok(length <= 32)
    for (let r = length; r < 32; r++) {
      assert.equal(a.audio[rowAt(n, r)], 0)
      assert.equal(a.audio[rowAt(n, r) + 1], 0)
    }
  }
})

test('round trip: the empty cart', () => {
  roundTrip(blankCart(), 'empty cart')
})

for (const [density, count] of [[0.02, 40], [0.3, 40], [0.9, 20]]) {
  test(`round trip: ${count} random valid carts, density ${density}`, () => {
    for (let i = 0; i < count; i++) {
      const seed = 0x1a27e00 + Math.round(density * 100) * 1000 + i
      roundTrip(randomCart(rng(seed), density), `seed ${seed}`)
    }
  })
}

test('round trip: every asset byte at its largest value', () => {
  const cart = blankCart({ title: 'Max', author: 'Everyone', desc: 'All the bytes.' })
  cart.code = 'fn draw() { clear(15) }'
  cart.sprites.fill(0xff)
  cart.flags.fill(0xff)
  cart.map.fill(0xff)
  for (let n = 0; n < AUDIO.INSTRUMENT_COUNT; n++) {
    poke(cart.audio, { [instrAt(n)]: [5, 255, 255, 15, 255, 255, 255, 0xff] })
  }
  for (let n = 0; n < AUDIO.PATTERN_COUNT; n++) {
    poke(cart.audio, { [patAt(n)]: [255, 32] })
    for (let r = 0; r < 32; r++) poke(cart.audio, { [rowAt(n, r)]: [96, 0xff] })
  }
  for (let r = 0; r < AUDIO.ORDER_ROWS; r++) poke(cart.audio, { [orderAt(r)]: [47, 47, 47, 47] })
  for (let n = 0; n < AUDIO.SONG_COUNT; n++) poke(cart.audio, { [songAt(n)]: [63, 63, 63, 0] })
  roundTrip(cart, 'max cart')
})

test('round trip: every byte value in flags and map, every pixel pair in the sheet', () => {
  const cart = blankCart()
  for (let i = 0; i < SIZE.flags; i++) cart.flags[i] = i
  for (let i = 0; i < SIZE.map; i++) cart.map[i] = (i * 7) & 255
  for (let i = 0; i < SIZE.sprites; i++) cart.sprites[i] = (i * 5 + (i >> 8)) & 255
  roundTrip(cart, 'byte sweep')
})

test('round trip: every note with every instrument and volume nibble', () => {
  const cart = blankCart()
  let note = 1
  for (let n = 0; n < AUDIO.PATTERN_COUNT; n++) {
    poke(cart.audio, { [patAt(n)]: [1 + n * 5, 32] })
    for (let r = 0; r < 32; r++) {
      const kind = (n * 32 + r) % 11
      if (kind === 9) poke(cart.audio, { [rowAt(n, r)]: [AUDIO.NOTE_OFF, 0] })
      else if (kind !== 10) {
        poke(cart.audio, { [rowAt(n, r)]: [note, (n * 32 + r) & 255] })
        note = (note % 96) + 1
      }
    }
  }
  roundTrip(cart, 'note sweep')
})

test('round trip: patterns of every length', () => {
  const cart = blankCart()
  for (let n = 0; n < 32; n++) {
    poke(cart.audio, { [patAt(n)]: [n + 1, n + 1] })
    poke(cart.audio, { [rowAt(n, n)]: [n + 1, n] }) // a note in the last row
  }
  roundTrip(cart, 'pattern lengths')
})

test('round trip: a pattern whose rows are all empty keeps its speed and length', () => {
  const cart = blankCart()
  poke(cart.audio, { [patAt(12)]: [17, 5], [patAt(13)]: [6, 32], [patAt(14)]: [1, 1] })
  const back = parseOk(roundTrip(cart, 'silent patterns'))
  assert.deepEqual([...back.audio.slice(patAt(12), patAt(12) + 2)], [17, 5])
})

test('round trip: signed sweeps', () => {
  const cart = blankCart()
  const sweeps = [0x80, 0x81, 0xc0, 0xfe, 0xff, 0x01, 0x02, 0x40, 0x7e, 0x7f]
  sweeps.forEach((s, n) => poke(cart.audio, { [instrAt(n)]: [n % 6, 0, 0, 0, 0, 0, 0, s] }))
  roundTrip(cart, 'sweeps')
})

test('round trip: order lists with gaps and a last row at every position', () => {
  for (const last of [0, 1, 31, 62, 63]) {
    const cart = blankCart()
    poke(cart.audio, { [orderAt(last)]: [0xff, 0xff, 0xff, 0] })
    if (last > 1) poke(cart.audio, { [orderAt(1)]: [47, 0xff, 0, 0xff] })
    roundTrip(cart, `order ending at row ${last}`)
  }
})

test('round trip: songs that stop, songs that loop, and a song that is only "loop=none"', () => {
  const cart = blankCart()
  poke(cart.audio, {
    [songAt(0)]: [0, 0, 0xff, 0],
    [songAt(1)]: [0, 0, 0, 0],
    [songAt(2)]: [63, 0, 0, 0],
    [songAt(3)]: [0, 63, 0, 0],
    [songAt(4)]: [0, 0, 63, 0],
    [songAt(7)]: [5, 9, 0xff, 0],
  })
  roundTrip(cart, 'songs')
})

test('round trip: one map cell anywhere, and cells in opposite corners', () => {
  for (const at of [0, 127, 128, 4000, 63 * 128, 8191]) {
    const cart = blankCart()
    cart.map[at] = 0xee
    roundTrip(cart, `map cell ${at}`)
  }
  const corners = blankCart()
  corners.map[0] = 1
  corners.map[8191] = 2
  roundTrip(corners, 'map corners')
  const other = blankCart()
  other.map[127] = 3
  other.map[63 * 128] = 4
  roundTrip(other, 'map other corners')
})

test('round trip: header values and extra keys', () => {
  const cart = blankCart({
    title: 'Worm: The Return',
    author: 'A & B = C',
    desc: '',
    version: '1.0.3',
    empty: '',
    'made-with': 'Lantern ✦ 灯籠',
    note: '; not a comment == not a section ==',
  })
  const back = parseOk(roundTrip(cart, 'header'))
  assert.deepEqual(Object.keys(back.meta).slice(3), ['version', 'empty', 'made-with', 'note'],
    'extra keys keep their order through a round trip')
})

test('round trip: code with blank lines, indentation and lines that look like cart syntax', () => {
  const cart = blankCart({ title: 'Code' })
  cart.code = [
    '',
    '// == code ==',
    'var t = 0',
    '',
    '',
    'fn update() {',
    '\tt += 1   ',
    '    if t == 3 { play(1) }',
    '}',
    '; semicolon line',
    '# 1',
    '@ 2 1',
    '0: wave=3',
    'title: not a header',
    'print("== sprites ==", 0, 0, 6)',
  ].join('\n')
  cart.flags[1] = 1 // so that a section follows the code
  roundTrip(cart, 'code')
})

// ---------------------------------------------------------------------------
// Added in reconciliation (notes/issues/cart-reconcile.md, C1). Still black-box: every
// expectation below follows from the two quoted sentences.

test('round trip: a cart parsed from text with a doubled "\\r" comes back unchanged', () => {
  // 06-cart.md §1: "Lines end in `\n` (a `\r` before it is ignored)." One `\r` is
  //   ignored, so the text "x\r\r\n" holds the code line "x\r".
  // 06-cart.md §2: "for every valid cart object `c`, `parseCart(serializeCart(c)).cart`
  //   deep-equals `c`." A cart that parseCart returned for a valid file is a valid cart.
  const first = parseOk('lantern cart v1\n== code ==\nvar t = 0\r\r\n\r\r\nfn draw() { clear(t) }\n== flags ==\n1: 01\n')
  assert.equal(first.code, 'var t = 0\r\n\r\nfn draw() { clear(t) }')
  roundTrip(first, 'doubled CR')
})

test('round trip: code with "\\r\\n" line ends inside the cart object', () => {
  // Same sentences: the text format can hold a code line that ends in "\r", so such a
  // cart object is valid and must come back as it went in.
  const cart = blankCart({ title: 'CRLF' })
  cart.code = 'var t = 0\r\n\r\nfn draw() {\r\n  clear(t)\r\n}\r'
  cart.flags[1] = 1
  roundTrip(cart, 'CR at line ends')
  cart.code = 'a\rb\r\rc' // carriage returns that are not at a line end are plain text
  roundTrip(cart, 'CR inside lines')
})

test('round trip: a section line followed by "\\r" is a line of code', () => {
  // 06-cart.md §1: "Sections start with a line of exactly `== name ==`."
  const cart = blankCart({ title: 'Look-alike' })
  cart.code = '/*\n== map ==\r\n== nope ==\r\n*/\nfn draw() { }'
  cart.flags[1] = 1
  const text = roundTrip(cart, 'CR after a section look-alike')
  assert.deepEqual(outline(text).sections.map(([name]) => name), ['code', 'flags'])
})
