// Black-box tests of the canonical serialisation (docs/spec/06-cart.md §2): the text
// serializeCart must write for hand-built cart objects.
//
// The spec fixes the content and order of every line but not a few points of white
// space (whether a blank line follows the header, whether an empty value is written
// `title:` or `title: `). `outline()` compares everything else exactly: the first line,
// the header lines, the order of the sections and every line inside them. Line shapes
// follow the format description and its examples (`# 1`, `1: 01`, `@ 2 1`,
// `0: wave=2 attack=0 …`, `# 0 speed=6`, `C-4 0 f`, `00 -- -- --`,
// `0: start=0 end=0 loop=0`).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCart, serializeCart } from '../../../src/cart/text.js'
import {
  parser, blankCart, outline, sectionLines, assertSameCart, paintSprite, poke,
  instrAt, patAt, rowAt, orderAt, songAt, mapAt, AUDIO,
} from './_util.js'

const { parseOk } = parser(parseCart)

const LANTERN = ['..6666..', '.6....6.', '.677776.', '67766776', '67766776', '.677776.', '.6....6.', '..6666..']
const GEM = ['abcdef..', '........', '........', '...12...', '........', '........', '........', '.......9']

/** A cart object with something in every section, built byte by byte. */
function fullCart() {
  const cart = blankCart({
    title: 'Glow Worm',
    author: 'Lantern Team',
    desc: 'Eat the fireflies, mind the walls.',
    version: '3',
    tags: 'arcade, snake',
  })
  cart.code = 'fn draw() { clear(1) }'
  paintSprite(cart.sprites, 34, GEM) // written out of order on purpose
  paintSprite(cart.sprites, 1, LANTERN)
  poke(cart.flags, { 1: 0x01, 200: 0x80 })
  poke(cart.map, { [mapAt(2, 1)]: [1, 1, 0, 1], [mapAt(2, 2)]: 1 })
  poke(cart.audio, {
    [instrAt(0)]: [3, 2, 10, 8, 12, 0, 0, 0],
    [instrAt(1)]: [2, 0, 6, 0, 4, 0, 0, 0xf8],
    [patAt(0)]: [12, 3, 25, 0x09, 0, 0, 97, 0], // C-3 0 9 / ... / off
    [patAt(5)]: [6, 1, 43, 0x17], // F#4 1 7
    [orderAt(0)]: [0, 0xff, 0xff, 0xff],
    [orderAt(2)]: [5, 0, 0xff, 47],
    [songAt(0)]: [0, 2, 0xff, 0],
    [songAt(3)]: [1, 2, 1, 0],
  })
  return cart
}

const FULL_OUTLINE = {
  first: 'lantern cart v1',
  header: [
    'title: Glow Worm',
    'author: Lantern Team',
    'desc: Eat the fireflies, mind the walls.',
    'version: 3',
    'tags: arcade, snake',
  ],
  sections: [
    ['code', ['fn draw() { clear(1) }']],
    ['sprites', ['# 1', ...LANTERN, '# 34', ...GEM]],
    ['flags', ['1: 01', '200: 80']],
    ['map', ['@ 2 1', '0101..01', '01......']],
    ['instruments', [
      '0: wave=3 attack=2 decay=10 sustain=8 release=12 vibrato=0 vibspeed=0 sweep=0',
      '1: wave=2 attack=0 decay=6 sustain=0 release=4 vibrato=0 vibspeed=0 sweep=-8',
    ]],
    ['patterns', ['# 0 speed=12', 'C-3 0 9', '...', 'off', '# 5 speed=6', 'F#4 1 7']],
    ['order', ['00 -- -- --', '-- -- -- --', '05 00 -- 47']],
    ['songs', ['0: start=0 end=2 loop=none', '3: start=1 end=2 loop=1']],
  ],
}

test('a cart with something in every section is written in canonical form', () => {
  const text = serializeCart(fullCart())
  assert.equal(typeof text, 'string')
  assert.deepEqual(outline(text), FULL_OUTLINE)
})

test('the canonical text parses back to the same cart object', () => {
  const cart = fullCart()
  assertSameCart(parseOk(serializeCart(cart)), cart)
})

test('the hand-written canonical text of that cart parses to it too', () => {
  // ties the two directions together without going through serializeCart
  const lines = [FULL_OUTLINE.first, ...FULL_OUTLINE.header, '']
  for (const [name, body] of FULL_OUTLINE.sections) lines.push(`== ${name} ==`, ...body)
  assertSameCart(parseOk(lines.join('\n') + '\n'), fullCart())
})

test('the text uses "\\n" line endings and ends with one', () => {
  for (const cart of [blankCart(), fullCart()]) {
    const text = serializeCart(cart)
    assert.ok(text.startsWith('lantern cart v1\n'))
    assert.ok(text.endsWith('\n'), 'every line ends in "\\n"')
    assert.ok(!text.includes('\r'))
  }
})

test('serialising is a fixed point: parse then serialise gives the same text', () => {
  const text = serializeCart(fullCart())
  assert.equal(serializeCart(parseOk(text)), text)
  const empty = serializeCart(blankCart())
  assert.equal(serializeCart(parseOk(empty)), empty)
})

test('serialising does not change the cart object', () => {
  const cart = fullCart()
  serializeCart(cart)
  assertSameCart(cart, fullCart())
  assert.deepEqual(Object.keys(cart.meta), ['title', 'author', 'desc', 'version', 'tags'])
})

// ---------------------------------------------------------------------------
// header and code

test('an empty cart is the header and an empty code section, nothing else', () => {
  const o = outline(serializeCart(blankCart()))
  assert.equal(o.first, 'lantern cart v1')
  assert.deepEqual(o.header, ['title:', 'author:', 'desc:'])
  assert.deepEqual(o.sections, [['code', []]])
})

test('title, author and desc come first, then extra keys in insertion order', () => {
  const cart = blankCart()
  cart.meta = { zeta: 'last letter first', title: 'T', alpha: '2', desc: 'D', author: 'A', mid: 'x: y' }
  assert.deepEqual(outline(serializeCart(cart)).header, [
    'title: T',
    'author: A',
    'desc: D',
    'zeta: last letter first',
    'alpha: 2',
    'mid: x: y',
  ])
})

test('code is always written, verbatim', () => {
  const cart = blankCart({ title: 'T' })
  cart.code = '\n// leading blank line above\nfn init() {\n    music(0)   \n}\n\n; not a comment\n# 1\nfn draw() { }'
  const text = serializeCart(cart)
  assert.deepEqual(outline(text).sections, [['code', cart.code.split('\n')]])
  assert.equal(parseOk(text).code, cart.code)
})

test('sections with nothing to write are omitted; the rest keep the documented order', () => {
  const only = (edit) => {
    const cart = blankCart()
    edit(cart)
    return outline(serializeCart(cart)).sections.map(([name]) => name)
  }
  assert.deepEqual(only((c) => { c.sprites[0] = 1 }), ['code', 'sprites'])
  assert.deepEqual(only((c) => { c.flags[3] = 1 }), ['code', 'flags'])
  assert.deepEqual(only((c) => { c.map[0] = 1 }), ['code', 'map'])
  assert.deepEqual(only((c) => { c.audio[instrAt(2) + 1] = 1 }), ['code', 'instruments'])
  assert.deepEqual(only((c) => { poke(c.audio, { [patAt(0)]: [6, 1] }) }), ['code', 'patterns'])
  assert.deepEqual(only((c) => { c.audio[orderAt(0)] = 0 }), ['code', 'order'])
  assert.deepEqual(only((c) => { c.audio[songAt(1)] = 1 }), ['code', 'songs'])
  assert.deepEqual(only((c) => { c.audio[songAt(1)] = 1; c.flags[0] = 1; c.sprites[9] = 1 }),
    ['code', 'sprites', 'flags', 'songs'])
  assert.deepEqual(only((c) => { c.audio[orderAt(0)] = 0; c.map[5] = 1; c.audio[instrAt(0)] = 1 }),
    ['code', 'map', 'instruments', 'order'])
})

// ---------------------------------------------------------------------------
// sprites

test('sprites: one "# N" block per sprite with a non-zero pixel, ascending, lower-case hex, "." for 0', () => {
  const cart = blankCart()
  paintSprite(cart.sprites, 255, ['........', '........', '........', '........', '........', '........', '........', '.......f'])
  paintSprite(cart.sprites, 16, ['0123456.', '789abcde', 'f.......', '........', '........', '........', '........', '........'])
  paintSprite(cart.sprites, 0, ['1.......', '........', '........', '........', '........', '........', '........', '........'])
  assert.deepEqual(sectionLines(serializeCart(cart), 'sprites'), [
    '# 0',
    '1.......', '........', '........', '........', '........', '........', '........', '........',
    '# 16',
    '.123456.', '789abcde', 'f.......', '........', '........', '........', '........', '........',
    '# 255',
    '........', '........', '........', '........', '........', '........', '........', '.......f',
  ])
})

test('sprites: a multi-sprite picture is written as separate one-sprite blocks', () => {
  const cart = blankCart()
  // a 16×8 picture across sprites 4 and 5, and one pixel in sprite 21 below sprite 5
  paintSprite(cart.sprites, 4, ['.......11.......'])
  paintSprite(cart.sprites, 21, ['........', '..c.....'])
  const lines = sectionLines(serializeCart(cart), 'sprites')
  assert.deepEqual(lines.filter((l) => l.startsWith('#')), ['# 4', '# 5', '# 21'])
  assert.equal(lines.length, 27)
  assert.equal(lines[1], '.......1')
  assert.equal(lines[10], '1.......')
  assert.equal(lines[20], '..c.....')
})

// ---------------------------------------------------------------------------
// flags

test('flags: one "N: HH" line per non-zero flag, ascending', () => {
  const cart = blankCart()
  poke(cart.flags, { 255: 0x99, 0: 0x05, 17: 0x40, 100: 0x10 })
  assert.deepEqual(sectionLines(serializeCart(cart), 'flags'), ['0: 05', '17: 40', '100: 10', '255: 99'])
})

// ---------------------------------------------------------------------------
// map

test('map: "@ x0 y0" of the bounding box, then one full-width row per line', () => {
  const cart = blankCart()
  poke(cart.map, { [mapAt(3, 2)]: 0x10, [mapAt(6, 5)]: 0x07 })
  assert.deepEqual(sectionLines(serializeCart(cart), 'map'), [
    '@ 3 2',
    '10......',
    '........',
    '........',
    '......07',
  ])
})

test('map: a single cell, in each corner', () => {
  const at = (mx, my) => {
    const cart = blankCart()
    cart.map[mapAt(mx, my)] = 0x42
    return sectionLines(serializeCart(cart), 'map')
  }
  assert.deepEqual(at(0, 0), ['@ 0 0', '42'])
  assert.deepEqual(at(127, 0), ['@ 127 0', '42'])
  assert.deepEqual(at(0, 63), ['@ 0 63', '42'])
  assert.deepEqual(at(127, 63), ['@ 127 63', '42'])
})

test('map: the box is as wide as the widest row and as tall as the cells need', () => {
  const cart = blankCart()
  poke(cart.map, { [mapAt(10, 0)]: 1, [mapAt(8, 1)]: 2, [mapAt(12, 3)]: 3 })
  assert.deepEqual(sectionLines(serializeCart(cart), 'map'), [
    '@ 8 0',
    '....01....',
    '02........',
    '..........',
    '........03',
  ])
})

test('map: a full map is 64 rows of 128 cells with no spaces', () => {
  const cart = blankCart()
  for (let i = 0; i < cart.map.length; i++) cart.map[i] = 1 + (i % 9)
  const lines = sectionLines(serializeCart(cart), 'map')
  assert.equal(lines.length, 65)
  assert.equal(lines[0], '@ 0 0')
  for (let y = 0; y < 64; y++) {
    let row = ''
    for (let x = 0; x < 128; x++) row += '0' + (1 + ((y * 128 + x) % 9))
    assert.equal(lines[1 + y], row, `map row ${y}`)
  }
})

// ---------------------------------------------------------------------------
// instruments

test('instruments: one line per instrument with any non-zero byte, all eight keys', () => {
  const cart = blankCart()
  poke(cart.audio, {
    [instrAt(2)]: [5, 255, 254, 15, 253, 252, 251, 0x7f],
    [instrAt(9)]: [0, 0, 0, 0, 0, 0, 0, 0x80],
    [instrAt(15)]: [0, 0, 0, 0, 0, 0, 1, 0],
  })
  assert.deepEqual(sectionLines(serializeCart(cart), 'instruments'), [
    '2: wave=5 attack=255 decay=254 sustain=15 release=253 vibrato=252 vibspeed=251 sweep=127',
    '9: wave=0 attack=0 decay=0 sustain=0 release=0 vibrato=0 vibspeed=0 sweep=-128',
    '15: wave=0 attack=0 decay=0 sustain=0 release=0 vibrato=0 vibspeed=1 sweep=0',
  ])
})

test('instruments: sweep is written as a signed number', () => {
  const sweepText = (byte) => {
    const cart = blankCart()
    poke(cart.audio, { [instrAt(0)]: [1, 0, 0, 0, 0, 0, 0, byte] })
    return sectionLines(serializeCart(cart), 'instruments')[0].split(' ').pop()
  }
  assert.equal(sweepText(0xff), 'sweep=-1')
  assert.equal(sweepText(0xf8), 'sweep=-8')
  assert.equal(sweepText(0x81), 'sweep=-127')
  assert.equal(sweepText(0x01), 'sweep=1')
  assert.equal(sweepText(0x7f), 'sweep=127')
})

// ---------------------------------------------------------------------------
// patterns

test('patterns: one block per pattern with length > 0, always with speed=', () => {
  const cart = blankCart()
  poke(cart.audio, {
    [patAt(47)]: [6, 2, 96, 0x00, 1, 0x99], // B-8 0 0 / C-1 9 9
    [patAt(3)]: [255, 1], // one empty row
    [patAt(10)]: [1, 4, 97, 0, 0, 0, 46, 0x21, 97, 0], // off / ... / A-4 2 1 / off
  })
  assert.deepEqual(sectionLines(serializeCart(cart), 'patterns'), [
    '# 3 speed=255',
    '...',
    '# 10 speed=1',
    'off',
    '...',
    'A-4 2 1',
    'off',
    '# 47 speed=6',
    'B-8 0 0',
    'C-1 9 9',
  ])
})

test('patterns: every note is written with its name; "-" for naturals, "#" for sharps', () => {
  const names = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-']
  const cart = blankCart()
  const expected = []
  for (let p = 0; p < 3; p++) {
    cart.audio[patAt(p)] = 4
    cart.audio[patAt(p) + 1] = 32
    expected.push(`# ${p} speed=4`)
    for (let r = 0; r < 32; r++) {
      const note = p * 32 + r + 1
      cart.audio[rowAt(p, r)] = note
      cart.audio[rowAt(p, r) + 1] = 0x35
      expected.push(`${names[(note - 1) % 12]}${Math.floor((note - 1) / 12) + 1} 3 5`)
    }
  }
  assert.equal(expected[1], 'C-1 3 5')
  assert.equal(expected[46 + Math.floor(45 / 32)], 'A-4 3 5') // note 46, one header line earlier
  assert.equal(expected[98], 'B-8 3 5')
  assert.deepEqual(sectionLines(serializeCart(cart), 'patterns'), expected)
})

test('patterns: a 32-row pattern is written in full', () => {
  const cart = blankCart()
  poke(cart.audio, { [patAt(1)]: [6, 32] })
  cart.audio[rowAt(1, 31)] = AUDIO.NOTE_OFF
  assert.deepEqual(sectionLines(serializeCart(cart), 'patterns'),
    ['# 1 speed=6', ...Array(31).fill('...'), 'off'])
})

// ---------------------------------------------------------------------------
// order

test('order: rows 0 … the last row that is not all-none', () => {
  const cart = blankCart()
  poke(cart.audio, { [orderAt(5)]: [0xff, 0xff, 7, 0xff] })
  assert.deepEqual(sectionLines(serializeCart(cart), 'order'), [
    '-- -- -- --',
    '-- -- -- --',
    '-- -- -- --',
    '-- -- -- --',
    '-- -- -- --',
    '-- -- 07 --',
  ])
})

test('order: pattern numbers are written with two digits', () => {
  const cart = blankCart()
  poke(cart.audio, { [orderAt(0)]: [0, 9, 10, 47] })
  // compare the raw text here: outline() deliberately normalises the digit count
  const text = serializeCart(cart)
  const at = text.indexOf('== order ==\n')
  assert.notEqual(at, -1)
  assert.equal(text.slice(at).split('\n')[1].trim(), '00 09 10 47')
})

test('order: all 64 rows', () => {
  const cart = blankCart()
  const expected = []
  for (let r = 0; r < 64; r++) {
    poke(cart.audio, { [orderAt(r)]: [r % 48, 0xff, 47, 0xff] })
    expected.push(`${String(r % 48).padStart(2, '0')} -- 47 --`)
  }
  assert.deepEqual(sectionLines(serializeCart(cart), 'order'), expected)
})

// ---------------------------------------------------------------------------
// songs

test('songs: one line per song with any non-zero byte; loop=none for 0xFF', () => {
  const cart = blankCart()
  poke(cart.audio, {
    [songAt(0)]: [0, 0, 0xff, 0], // only the loop byte is non-zero
    [songAt(2)]: [0, 5, 0, 0],
    [songAt(7)]: [10, 63, 12, 0],
  })
  assert.deepEqual(sectionLines(serializeCart(cart), 'songs'), [
    '0: start=0 end=0 loop=none',
    '2: start=0 end=5 loop=0',
    '7: start=10 end=63 loop=12',
  ])
})

// ---------------------------------------------------------------------------
// points the spec leaves to the examples (see the notes in the final report)

test('flags, map cells and pattern rows use lower-case hex, like the sprites and the examples', () => {
  const cart = blankCart()
  poke(cart.flags, { 4: 0xab, 5: 0xf0 })
  poke(cart.map, { 0: [0xfe, 0x0c] })
  poke(cart.audio, { [patAt(0)]: [6, 1, 37, 0xaf] })
  const text = serializeCart(cart)
  assert.deepEqual(sectionLines(text, 'flags'), ['4: ab', '5: f0'])
  assert.deepEqual(sectionLines(text, 'map'), ['@ 0 0', 'fe0c'])
  assert.deepEqual(sectionLines(text, 'patterns'), ['# 0 speed=6', 'C-4 a f'])
})
