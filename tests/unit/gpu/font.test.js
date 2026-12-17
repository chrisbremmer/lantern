// The firmware font: format (07-interfaces.md §2), the blank margins that keep
// neighbouring characters apart (02-graphics.md §5), and the design promises made in
// src/machine/font.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FONT } from '../../../src/machine/font.js'
import { FONT_W, FONT_H } from '../../../src/spec/memory.js'
import { renderSpecimen, SPECIMEN_PATH } from './font-specimen.js'

const glyph = (ch) => FONT.subarray((ch.charCodeAt(0) - 32) * 8, (ch.charCodeAt(0) - 32) * 8 + 8)
const bitCount = (v) => {
  let n = 0
  for (; v; v >>= 1) n += v & 1
  return n
}
const ink = (ch) => glyph(ch).reduce((n, row) => n + bitCount(row), 0)
/** Number of pixels in which two glyphs differ. */
const distance = (a, b) => glyph(a).reduce((n, row, i) => n + bitCount(row ^ glyph(b)[i]), 0)
/** Rows (0–7) in which the glyph has any ink. */
const rowsUsed = (ch) => [...glyph(ch)].map((row, i) => (row ? i : -1)).filter((i) => i >= 0)
const top = (ch) => rowsUsed(ch)[0]
const bottom = (ch) => rowsUsed(ch).at(-1)

const PRINTABLE = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i))
const UPPER = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
const LOWER = [...'abcdefghijklmnopqrstuvwxyz']
const DIGITS = [...'0123456789']

test('FONT is a Uint8Array of 95 glyphs × 8 rows for a 6 × 8 cell', () => {
  assert.ok(FONT instanceof Uint8Array)
  assert.equal(FONT.length, 95 * 8)
  assert.equal(FONT_W, 6)
  assert.equal(FONT_H, 8)
})

test('rows use only the six column bits; bit 5 is the leftmost column', () => {
  for (const row of FONT) assert.equal(row & ~0x3f, 0)
  // 'L' is a left-hand stem with a foot: its stem must sit in bit 5.
  assert.equal(glyph('L')[0], 0b100000)
  assert.equal(glyph('L')[5], 0b111110)
  // 'J' leans right: nothing in the leftmost column on its top row.
  assert.equal(glyph('J')[0] & 0b100000, 0)
})

test('the rightmost column and the bottom row of every cell are blank', () => {
  for (const ch of PRINTABLE) {
    const rows = glyph(ch)
    for (let r = 0; r < 8; r++) assert.equal(rows[r] & 1, 0, `'${ch}' row ${r} uses the rightmost column`)
    assert.equal(rows[7], 0, `'${ch}' uses the bottom row`)
  }
})

test('space is blank and every other glyph has ink', () => {
  assert.equal(ink(' '), 0)
  for (const ch of PRINTABLE.slice(1)) assert.ok(ink(ch) > 0, `'${ch}' is blank`)
})

test('no two glyphs are the same, and none differ by a single pixel', () => {
  // (space is left out: the full stop is one pixel, so it is one pixel away from blank)
  for (let a = 1; a < PRINTABLE.length; a++) {
    for (let b = a + 1; b < PRINTABLE.length; b++) {
      const d = distance(PRINTABLE[a], PRINTABLE[b])
      assert.ok(d >= 2, `'${PRINTABLE[a]}' and '${PRINTABLE[b]}' differ by only ${d} pixel(s)`)
    }
  }
})

test('classic look-alikes are clearly different', () => {
  const pairs = ['0O', '0o', '0D', '1l', '1I', 'lI', '1|', 'l|', 'I|', '5S', '8B', '2Z', '38', '3B', '6b', '6G', '9g', '9q', 'gq', 'hn', 'rn', 'ce', 'co', 'uv', 'UV', '([', ')]', '({', ')}', ':;', '!i', 'il', 'ij']
  for (const pair of pairs) {
    const d = distance(pair[0], pair[1])
    assert.ok(d >= 3, `'${pair[0]}' and '${pair[1]}' differ by only ${d} pixels`)
  }
  // The pairs called out in the design brief get a wider margin where the shapes allow it.
  assert.ok(distance('0', 'O') >= 4, 'zero must be slashed')
  assert.ok(distance('1', 'l') >= 4)
  assert.ok(distance('l', 'I') >= 4)
  assert.ok(distance('5', 'S') >= 5)
})

test('zero is slashed and the letter O is hollow', () => {
  const inside = (ch) => glyph(ch).slice(1, 5).reduce((n, row) => n + bitCount(row & 0b011100), 0)
  assert.equal(inside('O'), 0)
  assert.ok(inside('0') >= 3)
})

test('capitals and digits stand on the baseline and reach the cap height (rows 0–5)', () => {
  for (const ch of [...UPPER, ...DIGITS]) {
    assert.equal(top(ch), 0, `'${ch}' should start on row 0`)
    if (ch === 'Q') continue // its tail hangs below the baseline
    assert.equal(bottom(ch), 5, `'${ch}' should end on row 5`)
  }
  assert.equal(bottom('Q'), 6)
})

test('lower case: x-height bodies, ascenders, and real descenders', () => {
  for (const ch of 'acemnorsuvwxz') {
    assert.equal(top(ch), 1, `'${ch}' should start at the x-height (row 1)`)
    assert.equal(bottom(ch), 5, `'${ch}' should sit on the baseline (row 5)`)
  }
  for (const ch of 'bdfhklt') {
    assert.equal(top(ch), 0, `'${ch}' should have an ascender`)
    assert.equal(bottom(ch), 5, `'${ch}' should sit on the baseline`)
  }
  for (const ch of 'gpqy') {
    assert.equal(top(ch), 1, `'${ch}' should start at the x-height`)
    assert.equal(bottom(ch), 6, `'${ch}' should descend below the baseline`)
  }
  // i and j: a dot on row 0, a gap on row 1, then the stem
  for (const ch of 'ij') {
    assert.ok(glyph(ch)[0] !== 0, `'${ch}' needs its dot`)
    assert.equal(glyph(ch)[1], 0, `'${ch}' needs a gap under its dot`)
  }
  assert.equal(bottom('i'), 5)
  assert.equal(bottom('j'), 6)
})

test('lower case differs from upper case for every letter', () => {
  for (let i = 0; i < 26; i++) {
    const d = distance(UPPER[i], LOWER[i])
    assert.ok(d >= 3, `'${UPPER[i]}' and '${LOWER[i]}' differ by only ${d} pixels`)
  }
})

test('punctuation sits where it should', () => {
  assert.deepEqual(rowsUsed('_'), [6])
  assert.deepEqual(rowsUsed('.'), [5])
  assert.deepEqual(rowsUsed('-'), [3])
  assert.deepEqual(rowsUsed('='), [2, 4])
  assert.equal(bottom(','), 6)
  assert.equal(bottom(';'), 6)
  assert.ok(bottom("'") <= 2 && bottom('"') <= 2 && bottom('`') <= 2 && bottom('^') <= 2)
  // mirrored pairs really are mirror images (within the 5 artwork columns)
  const mirror = (row) => {
    let out = 0
    for (let col = 0; col < 5; col++) if (row & (0x20 >> col)) out |= 0x20 >> (4 - col)
    return out
  }
  for (const [a, b] of ['()', '[]', '{}', '<>', '/\\']) {
    assert.deepEqual([...glyph(a)].map(mirror), [...glyph(b)], `'${a}' and '${b}' should mirror each other`)
  }
})

test('stroke weight is even: no glyph is a blob or a speck', () => {
  for (const ch of [...UPPER, ...LOWER, ...DIGITS]) {
    const n = ink(ch)
    assert.ok(n >= 6 && n <= 20, `'${ch}' has ${n} pixels of ink`)
  }
})

test('font-specimen.txt is up to date with the font', () => {
  const onDisk = readFileSync(SPECIMEN_PATH, 'utf8')
  assert.equal(
    onDisk,
    renderSpecimen(),
    'tests/unit/gpu/font-specimen.txt is stale: run `node tests/unit/gpu/font-specimen.js --write`'
  )
})
