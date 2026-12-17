// Black-box tests of the `sprites`, `flags` and `map` sections of the text cart
// (docs/spec/06-cart.md §1), with byte positions from 01-machine.md §1:
// sheet pixel (sx, sy) is byte sy*64 + (sx >> 1), even x in the low nibble; sprite n
// starts at sx = (n % 16)*8, sy = (n >> 4)*8; map tile (mx, my) is byte my*128 + mx.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCart } from '../../../src/cart/text.js'
import {
  parser, section, doc, expectCart, blankCart, assertBytes, setSheetPixel, getSheetPixel, SIZE,
} from './_util.js'

const { parseOk, parseSection } = parser(parseCart)
const BLANK_ROW = '........'
const blankRows = (n) => Array(n).fill(BLANK_ROW)

// ---------------------------------------------------------------------------
// sprites

test('sprites: two pixels per byte, the even x in the low nibble', () => {
  const cart = parseSection('sprites', [
    '# 0',
    '12345678',
    ...blankRows(6),
    '9abcdef0',
  ])
  expectCart(cart, {
    meta: { title: 'T' },
    sprites: { 0: [0x21, 0x43, 0x65, 0x87], [7 * 64]: [0xa9, 0xcb, 0xed, 0x0f] },
  })
})

test('sprites: "." is 0 and hex digits may be upper or lower case', () => {
  const cart = parseSection('sprites', [
    '# 0',
    'aAbBfF.0',
    'cCdDeE09',
    'A.B.C.D.',
    ...blankRows(5),
  ])
  expectCart(cart, {
    meta: { title: 'T' },
    sprites: {
      0: [0xaa, 0xbb, 0xff, 0x00],
      64: [0xcc, 0xdd, 0xee, 0x90],
      128: [0x0a, 0x0b, 0x0c, 0x0d],
    },
  })
})

test('sprites: a sprite index selects its 8×8 cell of the sheet', () => {
  const corner = (first, last) => [first, ...blankRows(6), last]
  const cart = parseSection('sprites', [
    '# 15', ...corner('.......5', BLANK_ROW), // column 15, row 0: sx 120…127
    '# 16', ...corner('3.......', BLANK_ROW), // column 0, row 1: sy 8
    '# 17', ...corner('f.......', '.......f'), // column 1, row 1
    '# 255', ...corner('1.......', '.......1'), // the last sprite
  ])
  expectCart(cart, {
    meta: { title: 'T' },
    sprites: {
      63: 0x50, // sprite 15: pixel (127, 0) is the high nibble of the last byte of row 0
      [8 * 64]: 0x03, // sprite 16: pixel (0, 8)
      [8 * 64 + 4]: 0x0f, // sprite 17: pixel (8, 8)
      [15 * 64 + 7]: 0xf0, // sprite 17: pixel (15, 15)
      [120 * 64 + 60]: 0x01, // sprite 255: pixel (120, 120)
      [127 * 64 + 63]: 0x10, // sprite 255: pixel (127, 127), the last byte of the sheet
    },
  })
})

test('sprites: "# N 1x1" is the same as "# N"', () => {
  const rows = ['.1234567', ...blankRows(6), '89abcdef']
  const a = parseSection('sprites', ['# 37', ...rows])
  const b = parseSection('sprites', ['# 37 1x1', ...rows])
  assertBytes(b.sprites, a.sprites, 'sprites')
  assert.equal(a.sprites[(2 * 8) * 64 + (5 * 8) / 2], 0x10) // sprite 37 = column 5, row 2: pixels (40, 16) = 0, (41, 16) = 1
})

test('sprites: a "# N WxH" block spans W×H sprites from its top-left sprite', () => {
  // 2×2 sprites starting at sprite 18 (column 2, row 1): sheet x 16…31, y 8…23,
  // that is sprites 18, 19, 34 and 35.
  const pixel = (px, py) => (px + 3 * py) & 15
  const digit = (v, px) => (v === 0 ? '.' : px % 3 === 0 ? v.toString(16).toUpperCase() : v.toString(16))
  const rows = []
  for (let py = 0; py < 16; py++) {
    let row = ''
    for (let px = 0; px < 16; px++) row += digit(pixel(px, py), px)
    rows.push(row)
  }
  const cart = parseSection('sprites', ['# 18 2x2', ...rows])
  const expected = new Uint8Array(SIZE.sprites)
  for (let py = 0; py < 16; py++) {
    for (let px = 0; px < 16; px++) setSheetPixel(expected, 16 + px, 8 + py, pixel(px, py))
  }
  // two bytes worked out by hand, so the helper above is not the only witness
  assert.equal(expected[8 * 64 + 8], 0x10) // pixels (16, 8) = 0 and (17, 8) = 1
  assert.equal(expected[23 * 64 + 15], 0xcb) // pixels (30, 23) = 11 and (31, 23) = 12
  expectCart(cart, { meta: { title: 'T' }, sprites: expected })
  // each of the four sprites got its own quadrant
  assert.equal(getSheetPixel(cart.sprites, 24, 8), pixel(8, 0)) // sprite 19, top-left pixel
  assert.equal(getSheetPixel(cart.sprites, 16, 16), pixel(0, 8)) // sprite 34
  assert.equal(getSheetPixel(cart.sprites, 31, 23), pixel(15, 15)) // sprite 35, bottom-right
})

test('sprites: one 16x16 block can describe the whole sheet', () => {
  const pixel = (sx, sy) => (sx * 7 + sy * 13 + (sx >> 3)) & 15
  const rows = []
  const expected = new Uint8Array(SIZE.sprites)
  for (let sy = 0; sy < 128; sy++) {
    let row = ''
    for (let sx = 0; sx < 128; sx++) {
      const v = pixel(sx, sy)
      row += v === 0 ? '.' : v.toString(16)
      setSheetPixel(expected, sx, sy, v)
    }
    rows.push(row)
  }
  const cart = parseSection('sprites', ['# 0 16x16', ...rows])
  expectCart(cart, { meta: { title: 'T' }, sprites: expected })
})

test('sprites: blocks may touch the right and bottom edges of the sheet', () => {
  const wide = (ch) => [ch.repeat(128), ...Array(7).fill('.'.repeat(128))]
  const tall = (ch) => [...Array(127).fill(BLANK_ROW), ch.repeat(8)]

  const top = parseSection('sprites', ['# 0 16x1', ...wide('7')])
  expectCart(top, { meta: { title: 'T' }, sprites: { 0: Array(64).fill(0x77) } })

  const bottom = parseSection('sprites', ['# 240 16x1', ...wide('2')])
  expectCart(bottom, { meta: { title: 'T' }, sprites: { [120 * 64]: Array(64).fill(0x22) } })

  const right = parseSection('sprites', ['# 15 1x16', ...tall('c')])
  expectCart(right, { meta: { title: 'T' }, sprites: { [127 * 64 + 60]: [0xcc, 0xcc, 0xcc, 0xcc] } })

  const left = parseSection('sprites', ['# 0 1x16', ...tall('4')])
  expectCart(left, { meta: { title: 'T' }, sprites: { [127 * 64]: [0x44, 0x44, 0x44, 0x44] } })

  const corner = parseSection('sprites', ['# 238 2x2', ...Array(15).fill('.'.repeat(16)), '.'.repeat(15) + 'e'])
  expectCart(corner, { meta: { title: 'T' }, sprites: { [127 * 64 + 63]: 0xe0 } })
})

test('sprites: several blocks in any order, with comments, blank lines and indentation', () => {
  const cart = parseSection('sprites', [
    '; a comment before the first block',
    '',
    '# 9',
    '1.......',
    '',
    '   ; an indented comment between rows',
    '  .2......  ',
    ...blankRows(6),
    '',
    '   # 2   ',
    '   3.......',
    ...blankRows(7),
    '; the end',
  ])
  expectCart(cart, {
    meta: { title: 'T' },
    sprites: {
      [9 * 4]: 0x01, // sprite 9, pixel (72, 0)
      [64 + 9 * 4]: 0x20, // sprite 9, pixel (73, 1)
      [2 * 4]: 0x03, // sprite 2, pixel (16, 0)
    },
  })
})

test('sprites: an empty section and a section of comments leave the sheet blank', () => {
  expectCart(parseSection('sprites', []), { meta: { title: 'T' } })
  expectCart(parseSection('sprites', ['; nothing here', '', '   ']), { meta: { title: 'T' } })
})

// ---------------------------------------------------------------------------
// flags

test('flags: "N: HH" sets one flag byte; hex in either case', () => {
  const cart = parseSection('flags', [
    '0: ff',
    '1: 01',
    '10: aB',
    '99: 7F',
    '200: 80',
    '255: C3',
    '7: 00',
  ])
  expectCart(cart, {
    meta: { title: 'T' },
    flags: { 0: 0xff, 1: 0x01, 10: 0xab, 99: 0x7f, 200: 0x80, 255: 0xc3 },
  })
})

test('flags: comments, blank lines and surrounding spaces are ignored', () => {
  const cart = parseSection('flags', [
    '; solid tiles',
    '',
    '   3: 10   ',
    '     ; bit 0 = wall',
    '4: 01',
    '',
  ])
  expectCart(cart, { meta: { title: 'T' }, flags: { 3: 0x10, 4: 0x01 } })
})

test('flags: every index 0…255 can be set', () => {
  const lines = []
  const expected = new Uint8Array(SIZE.flags)
  for (let n = 0; n < 256; n++) {
    const v = (n * 37 + 11) & 255
    lines.push(`${n}: ${v.toString(16).padStart(2, '0')}`)
    expected[n] = v
  }
  expectCart(parseSection('flags', lines), { meta: { title: 'T' }, flags: expected })
})

// ---------------------------------------------------------------------------
// map

test('map: rows start at cell (0, 0) and each row moves the cursor down one', () => {
  const cart = parseSection('map', [
    '0102ff',
    'a0',
    '..B1',
  ])
  expectCart(cart, {
    meta: { title: 'T' },
    map: { 0: [0x01, 0x02, 0xff], 128: 0xa0, 256: [0x00, 0xb1] },
  })
})

test('map: "@ mx my" moves the cursor; the column is kept from row to row', () => {
  const cart = parseSection('map', [
    '@ 5 3',
    '01..A0fe',
    '1011',
    '@ 100 40',
    '7f',
    '@ 0 2',
    '09',
  ])
  expectCart(cart, {
    meta: { title: 'T' },
    map: {
      [3 * 128 + 5]: [0x01, 0x00, 0xa0, 0xfe],
      [4 * 128 + 5]: [0x10, 0x11],
      [40 * 128 + 100]: 0x7f,
      [2 * 128]: 0x09,
    },
  })
})

test('map: cells may be separated by spaces', () => {
  const cart = parseSection('map', [
    '@ 2 1',
    '01 02 .. 04',
    '05 0607 ..08',
  ])
  expectCart(cart, {
    meta: { title: 'T' },
    map: { [128 + 2]: [1, 2, 0, 4], [256 + 2]: [5, 6, 7, 0, 8] },
  })
})

test('map: ".." writes a 0, it does not skip the cell', () => {
  const cart = parseSection('map', [
    '0101',
    '@ 0 0',
    '..02',
  ])
  expectCart(cart, { meta: { title: 'T' }, map: { 0: [0x00, 0x02] } })
})

test('map: the last column, the last row and a full-width row are inside the map', () => {
  const full = []
  for (let x = 0; x < 128; x++) full.push(((x * 2 + 1) & 255).toString(16).padStart(2, '0'))
  const cart = parseSection('map', [
    '@ 127 0',
    '11',
    '22',
    '@ 127 63',
    '33',
    '@ 0 63',
    '44',
    '@ 0 10',
    full.join(''),
    '@ 126 62',
    '5566',
  ])
  expectCart(cart, {
    meta: { title: 'T' },
    map: {
      127: 0x11,
      [128 + 127]: 0x22,
      [63 * 128 + 127]: 0x33, // the last byte of the map
      [63 * 128]: 0x44,
      [10 * 128]: full.map((h) => parseInt(h, 16)),
      [62 * 128 + 126]: [0x55, 0x66],
    },
  })
  assert.equal(cart.map[8191], 0x33)
})

test('map: 64 rows fill the map from top to bottom', () => {
  const lines = []
  const expected = new Uint8Array(SIZE.map)
  for (let y = 0; y < 64; y++) {
    lines.push((y + 1).toString(16).padStart(2, '0'))
    expected[y * 128 + 9] = y + 1
  }
  const cart = parseSection('map', ['@ 9 0', ...lines])
  expectCart(cart, { meta: { title: 'T' }, map: expected })
})

test('map: comments, blank lines and surrounding spaces are ignored and do not move the cursor', () => {
  const cart = parseSection('map', [
    '; the first room',
    '  @ 1 1  ',
    '',
    '  0a0b  ',
    '; between rows',
    '',
    '0c',
  ])
  expectCart(cart, { meta: { title: 'T' }, map: { [128 + 1]: [0x0a, 0x0b], [256 + 1]: 0x0c } })
})

// ---------------------------------------------------------------------------

test('sprites, flags and map sections do not disturb each other or the sound data', () => {
  const cart = parseOk(doc([
    'lantern cart v1',
    '== map ==',
    '@ 1 0',
    '2a',
    '== flags ==',
    '42: 2a',
    '== sprites ==',
    '# 1',
    '2a......',
    ...blankRows(7),
  ]))
  expectCart(cart, { sprites: { 4: 0xa2 }, flags: { 42: 0x2a }, map: { 1: 0x2a } })
  assertBytes(cart.audio, blankCart().audio, 'audio')
})

test('section() helper line numbers match the text it builds', () => {
  // guards the line arithmetic the error tests rely on
  const s = section('flags', ['1: 01', '2: 02'])
  const lines = s.text.split('\n')
  assert.equal(lines[s.line(0) - 1], '1: 01')
  assert.equal(lines[s.line(1) - 1], '2: 02')
  assert.equal(lines[s.line(-1) - 1], '== flags ==')
})
