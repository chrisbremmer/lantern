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
// Carriage returns. Added in reconciliation (notes/issues/cart-reconcile.md, C1) for the
// first wording of §1, "a `\r` before it is ignored", and rewritten when the spec
// changed to the sentence quoted below (notes/issues/revisions-cart.md). Still
// black-box: every expectation follows from the quoted sentences.

test('round trip: text with any number of "\\r" before its line feeds parses to a cart without them', () => {
  // 06-cart.md §1: "Lines end in `\n` (any `\r` characters directly before it are
  //   ignored)." So "x\r\r\n" holds the code line "x", exactly as "x\n" does.
  // 06-cart.md §2: "for every valid cart object `c`, `parseCart(serializeCart(c)).cart`
  //   deep-equals `c`." A cart that parseCart returned for a valid file is a valid cart.
  const plain = 'lantern cart v1\n== code ==\nvar t = 0\n\nfn draw() { clear(t) }\n== flags ==\n1: 01\n'
  const want = parseOk(plain)
  assert.equal(want.code, 'var t = 0\n\nfn draw() { clear(t) }')
  for (const end of ['\r\n', '\r\r\n', '\r\r\r\r\r\n']) {
    const cart = parseOk(plain.replaceAll('\n', end))
    assert.deepEqual(cart, want, `line ends ${JSON.stringify(end)}`)
    const text = roundTrip(cart, `line ends ${JSON.stringify(end)}`)
    assert.ok(!text.includes('\r'), 'the canonical text has plain "\\n" line ends')
    assert.equal(text, serializeCart(want))
  }
  // a different number on every line
  const mixed = parseOk('lantern cart v1\r\r\n== code ==\r\nvar t = 0\r\r\r\n\r\r\nfn draw() { clear(t) }\n== flags ==\r\r\n1: 01\r\n')
  assert.deepEqual(mixed, want)
})

test('round trip: text that went through a CR LF editor once or twice is written back the same', () => {
  const rand = rng(4242)
  for (let i = 0; i < 40; i++) {
    const cart = randomCart(rand, 0.3)
    const text = serializeCart(cart)
    const once = text.replaceAll('\n', '\r\n')
    const twice = once.replaceAll('\n', '\r\n')
    assert.ok(twice.includes('\r\r\n'))
    for (const [label, edited] of [['once', once], ['twice', twice]]) {
      const back = parseOk(edited)
      assert.deepEqual(back, cart, `cart ${i}, CR LF ${label}`)
      assert.equal(serializeCart(back), text, `cart ${i}, CR LF ${label}: written back with plain "\\n"`)
    }
  }
})

test('round trip: carriage returns that are not directly before a line feed are plain text', () => {
  // "directly before it": a `\r` followed by anything else is part of the line.
  const cart = blankCart({ title: 'CR' })
  cart.code = 'a\rb\r\rc\n\rd\r e\n  f\r\tg'
  cart.flags[1] = 1
  roundTrip(cart, 'CR inside lines')
  cart.meta.note = 'one\rtwo'
  roundTrip(cart, 'CR inside a header value')
  assert.equal(parseOk('lantern cart v1\n== code ==\nx\ry\r\r\nz\r \r\n').code, 'x\ry\nz\r ')
})

test('code with "\\r\\n" line ends inside a cart object is never written so that it reads back differently', () => {
  // The text format cannot hold a code line that ends in "\r" any more (§1), so such a
  // cart object is not one the round-trip sentence of §2 covers, and the spec does not
  // say whether serializeCart refuses it or leaves the "\r" out. Either way the text it
  // writes must not hold them, and must parse to the same code with plain line ends.
  const cart = blankCart({ title: 'CRLF' })
  cart.code = 'var t = 0\r\n\r\nfn draw() {\r\n  clear(t)\r\r\n}\r'
  cart.flags[1] = 1
  let text
  try {
    text = serializeCart(cart)
  } catch (e) {
    assert.ok(e instanceof Error && e.message.length > 0)
    return
  }
  assert.ok(!text.includes('\r'), 'no "\\r" directly before a line end can be in canonical text')
  const back = parseOk(text)
  assert.equal(back.code, 'var t = 0\n\nfn draw() {\n  clear(t)\n}')
  assert.equal(serializeCart(back), text)
})

test('a section line followed by "\\r"s is a section line, inside code too', () => {
  // 06-cart.md §1: "Sections start with a line of exactly `== name ==`." and "any `\r`
  // characters directly before [the `\n`] are ignored": the line is exactly that.
  for (const end of ['\r\n', '\r\r\n', '\r\r\r\n']) {
    const cart = parseOk(`lantern cart v1\n== code ==${end}/* not closed\n== flags ==${end}1: 01\n`)
    assert.equal(cart.code, '/* not closed', JSON.stringify(end))
    assert.equal(cart.flags[1], 1, JSON.stringify(end))
  }
  // with something other than "\r" between the "==" and the line feed it is code
  const cart = parseOk('lantern cart v1\n== code ==\n/*\n== flags ==\r \n== flags == \r\n*/\n')
  assert.equal(cart.code, '/*\n== flags ==\r \n== flags == \n*/')
  assert.equal(cart.flags[1], 0)
})
