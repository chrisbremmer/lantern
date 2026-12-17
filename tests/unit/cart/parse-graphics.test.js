// parseCart: the sprites, flags and map sections (docs/spec/06-cart.md §1,
// pixel packing from docs/spec/01-machine.md §1).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCart } from '../../../src/cart/text.js'
import { cartText, parsed, errorsOf, oneError } from './_util.js'

const BLANK = Array(8).fill('........')

/** Colour of sheet pixel (sx, sy), read the way the machine does. */
function sheetPixel(sprites, sx, sy) {
  const b = sprites[sy * 64 + (sx >> 1)]
  return sx & 1 ? b >> 4 : b & 15
}

test('sprites: a pixel row lands in the sheet with the even x in the low nibble', () => {
  const c = parsed(cartText('== sprites ==', '# 0', '12345678', ...Array(7).fill('........')))
  assert.deepEqual([...c.sprites.slice(0, 4)], [0x21, 0x43, 0x65, 0x87])
  assert.ok(c.sprites.slice(4).every((b) => b === 0))
})

test('sprites: sprite n sits at sheet column n % 16, row n >> 4', () => {
  for (const n of [0, 1, 15, 16, 17, 100, 240, 255]) {
    const rows = Array.from({ length: 8 }, (_, y) => (y === 3 ? '.....a..' : '........'))
    const c = parsed(cartText('== sprites ==', `# ${n}`, ...rows))
    const sx = (n % 16) * 8 + 5
    const sy = (n >> 4) * 8 + 3
    assert.equal(sheetPixel(c.sprites, sx, sy), 10, `sprite ${n}`)
    assert.equal(c.sprites.reduce((sum, b) => sum + (b !== 0 ? 1 : 0), 0), 1, `sprite ${n} touches one byte`)
    assert.equal(c.sprites[sy * 64 + (sx >> 1)], 0xa0)
  }
})

test('sprites: all sixteen colours, both cases of hex, and "." for 0', () => {
  const c = parsed(cartText('== sprites ==', '# 2 2x1', '0123456789abcdef', '.123456789ABCDEF', ...Array(6).fill('................')))
  for (let x = 0; x < 16; x++) {
    assert.equal(sheetPixel(c.sprites, 16 + x, 0), x)
    assert.equal(sheetPixel(c.sprites, 16 + x, 1), x)
  }
})

test('sprites: a WxH block covers W sprites across and H down from its top-left sprite', () => {
  const rows = Array.from({ length: 16 }, (_, y) =>
    Array.from({ length: 24 }, (_, x) => ((x + y) % 15 + 1).toString(16)).join('')
  )
  const c = parsed(cartText('== sprites ==', '# 18 3x2', ...rows))
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 24; x++) {
      assert.equal(sheetPixel(c.sprites, 16 + x, 8 + y), (x + y) % 15 + 1, `pixel ${x},${y}`)
    }
  }
  // nothing outside the block: sprites 18,19,20 and 34,35,36 only
  let outside = 0
  for (let sy = 0; sy < 128; sy++) {
    for (let sx = 0; sx < 128; sx++) {
      const inside = sx >= 16 && sx < 40 && sy >= 8 && sy < 24
      if (!inside && sheetPixel(c.sprites, sx, sy) !== 0) outside += 1
    }
  }
  assert.equal(outside, 0)
})

test('sprites: blocks may touch the right and bottom edges of the sheet', () => {
  parsed(cartText('== sprites ==', '# 14 2x1', ...Array(8).fill('.'.repeat(16))))
  parsed(cartText('== sprites ==', '# 224 1x2', ...Array(16).fill('........')))
  const whole = parsed(cartText('== sprites ==', '# 0 16x16', ...Array(128).fill('f'.repeat(128))))
  assert.ok(whole.sprites.every((b) => b === 0xff))
})

test('sprites: a block that would wrap past an edge is an error', () => {
  oneError(cartText('== sprites ==', '# 15 2x1', ...Array(8).fill('.'.repeat(16))), 3, 'sprites', /2 sprites wide starting at sprite 15 \(column 15 of the sheet\) runs past the right edge; at most 1 fit/)
  oneError(cartText('== sprites ==', '# 240 1x2', ...Array(16).fill('........')), 3, 'sprites', /2 sprites tall starting at sprite 240 \(row 15 of the sheet\) runs past the bottom edge; at most 1 fit/)
  oneError(cartText('== sprites ==', '# 0 17x1'), 3, 'sprites', /right edge/)
})

test('sprites: malformed block headers', () => {
  oneError(cartText('== sprites ==', '# 256', ...BLANK), 3, 'sprites', /sprite 256 does not exist; sprites are numbered 0–255/)
  oneError(cartText('== sprites ==', '# 1 0x1', ...BLANK), 3, 'sprites', /at least 1x1, found 0x1/)
  for (const header of ['#', '#1', '# one', '# 1 2', '# 1 2x', '# 1 2X2', '# 1 2 x 2', '# -1', '# 1 2x2 extra', '# 0x10']) {
    oneError(cartText('== sprites ==', header, ...BLANK), 3, 'sprites', /expected "# N" \(one sprite\) or "# N WxH"/)
  }
})

test('sprites: the number of rows must be exactly 8·H', () => {
  oneError(cartText('== sprites ==', '# 1', ...BLANK.slice(0, 5)), 3, 'sprites', /sprite block "# 1" has 5 rows but needs exactly 8; add the missing 3 rows/)
  oneError(cartText('== sprites ==', '# 1'), 3, 'sprites', /has 0 rows but needs exactly 8/)
  oneError(cartText('== sprites ==', '# 1 1x2', ...BLANK, ...BLANK.slice(0, 7), '== flags =='), 3, 'sprites', /has 15 rows but needs exactly 16; add the missing 1 row below/)
  // too many: reported once, on the first extra row
  oneError(cartText('== sprites ==', '# 1', ...BLANK, '........', '........', '# 2', ...BLANK), 12, 'sprites', /"# 1" \(line 3\) already has its 8 rows/)
})

test('sprites: a short block is reported at its own header even when another follows', () => {
  const errors = errorsOf(cartText('== sprites ==', '# 1', ...BLANK.slice(0, 7), '# 2', ...BLANK.slice(0, 6)))
  assert.deepEqual(errors.map((e) => e.line), [3, 11])
})

test('sprites: each row must be exactly 8·W characters', () => {
  oneError(cartText('== sprites ==', '# 1', '.......', ...BLANK.slice(1)), 4, 'sprites', /needs exactly 8 characters, but this one has 7/)
  oneError(cartText('== sprites ==', '# 1', ...BLANK.slice(1), '.........'), 11, 'sprites', /needs exactly 8 characters, but this one has 9/)
  oneError(cartText('== sprites ==', '# 1 2x1', '................', '........', ...Array(6).fill('.'.repeat(16))), 5, 'sprites', /needs exactly 16 characters, but this one has 8/)
})

test('sprites: a character that is not a pixel is reported with its column', () => {
  const e = oneError(cartText('== sprites ==', '# 1', ...BLANK.slice(1), '  .6..x.6.'), 11, 'sprites', /"x" is not a pixel; use a hex digit/)
  assert.equal(e.col, 7)
  for (const ch of ['g', 'G', ' ', '-', '#', '_', 'é']) {
    oneError(cartText('== sprites ==', '# 1', `...${ch}....`, ...BLANK.slice(1)), 4, 'sprites', /is not a pixel/)
  }
})

test('sprites: rows before any block header are reported once', () => {
  oneError(cartText('== sprites ==', '........', '........', '# 1', ...BLANK), 3, 'sprites', /must come after a block header such as "# 1"/)
})

test('sprites: rows under a bad header are not reported one by one', () => {
  oneError(cartText('== sprites ==', '# 999', ...BLANK, '# 1', ...BLANK), 3, 'sprites', /does not exist/)
})

test('sprites: defining a sprite twice is allowed, the later block wins, and it is a warning', () => {
  const r = parseCart(cartText('== sprites ==', '# 5', ...Array(8).fill('11111111'), '# 4 2x1', ...Array(8).fill('2222222222222222')))
  assert.equal(r.ok, true)
  assert.equal(sheetPixel(r.cart.sprites, 40, 0), 2)
  assert.equal(sheetPixel(r.cart.sprites, 47, 7), 2)
  assert.deepEqual(r.warnings.map((w) => [w.line, w.section]), [[12, 'sprites']])
  assert.match(r.warnings[0].message, /sprite 5 is already defined by the block on line 3; this block replaces it/)
})

test('flags: "N: HH" sets one flag byte', () => {
  const c = parsed(cartText('== flags ==', '0: ff', '1: 01', '17: 0A', '255: 80', '9: 00', '007:7f', '12 : 3c'))
  assert.equal(c.flags[0], 0xff)
  assert.equal(c.flags[1], 0x01)
  assert.equal(c.flags[17], 0x0a)
  assert.equal(c.flags[255], 0x80)
  assert.equal(c.flags[9], 0)
  assert.equal(c.flags[7], 0x7f)
  assert.equal(c.flags[12], 0x3c)
  assert.equal(c.flags.reduce((n, b) => n + (b !== 0 ? 1 : 0), 0), 6)
})

test('flags: malformed lines', () => {
  oneError(cartText('== flags ==', '256: 01'), 3, 'flags', /sprite 256 does not exist/)
  oneError(cartText('== flags ==', '1 01'), 3, 'flags', /expected "N: HH"/)
  oneError(cartText('== flags ==', 'x: 01'), 3, 'flags', /sprite number in decimal before the ":", found "x"/)
  oneError(cartText('== flags ==', '0x10: 01'), 3, 'flags', /sprite number in decimal/)
  oneError(cartText('== flags ==', '-1: 01'), 3, 'flags', /sprite number in decimal/)
  for (const value of ['1', '001', '0g', '', '0 1', '1h', '0x1']) {
    oneError(cartText('== flags ==', `1: ${value}`), 3, 'flags', /exactly two hex digits \(00–ff\)/)
  }
  // both halves wrong: both reported
  assert.equal(errorsOf(cartText('== flags ==', '999: zz')).length, 2)
})

test('flags: setting a flag twice is a warning and the later line wins', () => {
  const r = parseCart(cartText('== flags ==', '3: 01', '3: 02'))
  assert.equal(r.ok, true)
  assert.equal(r.cart.flags[3], 2)
  assert.match(r.warnings[0].message, /flags of sprite 3 are already set on line 3/)
  assert.equal(r.warnings[0].line, 4)
})

test('map: rows start at (0, 0) and the cursor moves down one row per line', () => {
  const c = parsed(cartText('== map ==', '010203', '..ff', 'Ab'))
  assert.deepEqual([...c.map.slice(0, 4)], [1, 2, 3, 0])
  assert.deepEqual([...c.map.slice(128, 131)], [0, 0xff, 0])
  assert.equal(c.map[256], 0xab)
  assert.equal(c.map.reduce((n, b) => n + (b !== 0 ? 1 : 0), 0), 5)
})

test('map: "@ mx my" moves the cursor; the column is kept from row to row', () => {
  const c = parsed(cartText('== map ==', '@ 5 2', '1122', '33', '@ 127 63', '44', '@ 0 0', '55'))
  assert.deepEqual([...c.map.slice(2 * 128 + 5, 2 * 128 + 7)], [0x11, 0x22])
  assert.equal(c.map[3 * 128 + 5], 0x33)
  assert.equal(c.map[3 * 128 + 6], 0)
  assert.equal(c.map[63 * 128 + 127], 0x44)
  assert.equal(c.map[0], 0x55)
})

test('map: spaces between cells are optional, ".." is 0 and overwrites', () => {
  const a = parsed(cartText('== map ==', '01 02  03\t04', '0506 ....07'))
  assert.deepEqual([...a.map.slice(0, 4)], [1, 2, 3, 4])
  assert.deepEqual([...a.map.slice(128, 133)], [5, 6, 0, 0, 7])
  const b = parsed(cartText('== map ==', 'ffff', '@ 0 0', '..'))
  assert.deepEqual([...b.map.slice(0, 2)], [0, 0xff])
})

test('map: a full-width row and the last row fit', () => {
  const c = parsed(cartText('== map ==', '@ 0 63', '7f'.repeat(128)))
  assert.ok(c.map.slice(63 * 128).every((b) => b === 0x7f))
  assert.ok(c.map.slice(0, 63 * 128).every((b) => b === 0))
})

test('map: cells outside the 128 × 64 map are errors', () => {
  oneError(cartText('== map ==', '01'.repeat(129)), 3, 'map', /129 cells starting at column 0, which runs past the right edge.*at most 128 fit/)
  oneError(cartText('== map ==', '@ 127 0', '0102'), 4, 'map', /2 cells starting at column 127.*at most 1 fit/)
  // below the bottom: reported once, however many rows follow
  oneError(cartText('== map ==', '@ 0 63', '01', '02', '03', '04'), 5, 'map', /would be map row 64, below the bottom of the map \(rows 0–63\)/)
  oneError(cartText('== map ==', ...Array(65).fill('01')), 67, 'map', /map row 64/)
})

test('map: a cursor outside the map is an error, and its rows are not reported again', () => {
  oneError(cartText('== map ==', '@ 128 0', '01', '02'), 3, 'map', /"@ 128 0" is outside the map; columns are 0–127 and rows are 0–63/)
  oneError(cartText('== map ==', '@ 0 64', '01'), 3, 'map', /outside the map/)
})

test('map: malformed cursor lines and cells', () => {
  for (const line of ['@', '@ 1', '@1 2', '@ 1 2 3', '@ x y', '@ -1 0', '@ 1,2']) {
    oneError(cartText('== map ==', line, '01'), 3, 'map', /expected "@ mx my"/)
  }
  const odd = oneError(cartText('== map ==', '0102 0'), 3, 'map', /"0" has an odd number of characters; every map cell is two hex digits, or ".." for 0/)
  assert.equal(odd.col, 6)
  const bad = oneError(cartText('== map ==', '  01zz03'), 3, 'map', /"zz" is not a map cell/)
  assert.equal(bad.col, 5)
  oneError(cartText('== map ==', '0.'), 3, 'map', /"0\." is not a map cell/)
  oneError(cartText('== map ==', '.1'), 3, 'map', /is not a map cell/)
  // a broken row still moves the cursor down, so later rows keep their place
  const r = parseCart(cartText('== map ==', 'zz', '07'))
  assert.equal(r.ok, false)
  assert.equal(r.errors.length, 1)
})
