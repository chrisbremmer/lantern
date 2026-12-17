// Gpu.print on a bare Uint8Array(65536) — docs/spec/02-graphics.md §5.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FONT } from '../../../src/machine/font.js'
import { REG, SCREEN_W, SCREEN_H } from '../../../src/spec/memory.js'
import { fresh, px, lit, countLit } from './support.js'

/** Is the font pixel (col, row) of character code `code` on? */
const fontBit = (code, col, row) => (FONT[(code - 32) * 8 + row] & (32 >> col)) !== 0

/** Assert that the 6 × 8 cell at (x, y) shows exactly the glyph for `code` in colour c over bg. */
function assertGlyph(ram, code, x, y, c, bg = 0) {
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 6; col++) {
      const expected = fontBit(code, col, row) ? c : bg
      assert.equal(px(ram, x + col, y + row), expected, `'${String.fromCharCode(code)}' cell pixel (${col}, ${row})`)
    }
  }
}

const glyphInk = (code) => {
  let n = 0
  for (let row = 0; row < 8; row++) for (let col = 0; col < 6; col++) if (fontBit(code, col, row)) n++
  return n
}

test('print returns the pen x after the last character', () => {
  const { gpu } = fresh()
  assert.equal(gpu.print('AB', 10, 20, 7), 22)
  assert.equal(gpu.print('', 9, 0, 7), 9)
  assert.equal(gpu.print('-42', 0, 40, 7), 18)
  assert.equal(gpu.print('1.50', 0, 50, 7), 24)
  assert.equal(gpu.print('hello world', -100, 0, 7), -100 + 66)
})

test('print: a newline moves the pen to the starting x and down 8 pixels', () => {
  const { ram, gpu } = fresh()
  assert.equal(gpu.print('AB\nC', 5, 70, 7), 11)
  assertGlyph(ram, 65, 5, 70, 7)
  assertGlyph(ram, 66, 11, 70, 7)
  assertGlyph(ram, 67, 5, 78, 7)
  assert.equal(countLit(ram), glyphInk(65) + glyphInk(66) + glyphInk(67))
  assert.equal(gpu.print('AB\n', 5, 0, 7), 5)
  assert.equal(gpu.print('\n\n', 31, 0, 7), 31)
  assert.equal(gpu.print('\nxyz', 31, 0, 7), 49)
})

test('print: consecutive newlines each move down one cell', () => {
  const { ram, gpu } = fresh()
  gpu.print('A\n\n\nB', 40, 10, 3)
  assertGlyph(ram, 65, 40, 10, 3)
  assertGlyph(ram, 66, 40, 34, 3)
  assert.equal(countLit(ram), glyphInk(65) + glyphInk(66))
})

test('print draws every printable glyph exactly as the font defines it', () => {
  const { ram, gpu } = fresh()
  let ink = 0
  for (let code = 32; code <= 126; code++) {
    const i = code - 32
    const x = (i % 32) * 6
    const y = Math.floor(i / 32) * 8
    assert.equal(gpu.print(String.fromCharCode(code), x, y, 5), x + 6)
    ink += glyphInk(code)
  }
  for (let code = 32; code <= 126; code++) {
    const i = code - 32
    assertGlyph(ram, code, (i % 32) * 6, Math.floor(i / 32) * 8, 5)
  }
  assert.equal(countLit(ram), ink)
})

test('print: only the glyph’s on pixels are drawn; the background is untouched', () => {
  const { ram, gpu } = fresh()
  gpu.clear(3)
  gpu.print('Ag', 50, 50, 7)
  assertGlyph(ram, 65, 50, 50, 7, 3)
  assertGlyph(ram, 103, 56, 50, 7, 3)
  let changed = 0
  for (let y = 0; y < SCREEN_H; y++) for (let x = 0; x < SCREEN_W; x++) if (px(ram, x, y) !== 3) changed++
  assert.equal(changed, glyphInk(65) + glyphInk(103))
})

test('print: a space draws nothing but advances the pen', () => {
  const { ram, gpu } = fresh()
  assert.equal(gpu.print('   ', 60, 60, 7), 78)
  assert.equal(countLit(ram), 0)
  assert.equal(gpu.print('A B', 0, 0, 7), 18)
  assertGlyph(ram, 66, 12, 0, 7)
})

test('print: codes outside 32–126 (other than newline) are drawn as a space', () => {
  const odd = [0, 1, 9, 11, 13, 27, 31, 127, 128, 160, 255, 256, 0x263a, 0xffff]
  for (const code of odd) {
    const { ram, gpu } = fresh()
    const text = 'A' + String.fromCharCode(code) + 'B'
    assert.equal(gpu.print(text, 20, 20, 6), 38, `code ${code}`)
    assertGlyph(ram, 65, 20, 20, 6)
    assertGlyph(ram, 32, 26, 20, 6)
    assertGlyph(ram, 66, 32, 20, 6)
    assert.equal(countLit(ram), glyphInk(65) + glyphInk(66), `code ${code}`)
  }
})

test('print: the first and last glyphs of the range are drawn', () => {
  const { ram, gpu } = fresh()
  gpu.print('!~', 0, 0, 4)
  assertGlyph(ram, 33, 0, 0, 4)
  assertGlyph(ram, 126, 6, 0, 4)
  assert.ok(glyphInk(33) > 0 && glyphInk(126) > 0)
})

test('print: the colour is masked and goes through REMAP', () => {
  const { ram, gpu } = fresh()
  gpu.print('A', 0, 0, 0x17)
  assertGlyph(ram, 65, 0, 0, 7)
  gpu.remap(7, 12)
  gpu.print('A', 10, 0, 7)
  assertGlyph(ram, 65, 10, 0, 12)
  ram[REG.REMAP + 7] = 0x35 // poked: low nibble counts
  gpu.print('A', 20, 0, 7)
  assertGlyph(ram, 65, 20, 0, 5)
})

test('print: colour 0 really draws colour 0 over the background', () => {
  const { ram, gpu } = fresh()
  gpu.clear(9)
  gpu.print('A', 0, 0, 0)
  assertGlyph(ram, 65, 0, 0, 0, 9)
})

test('print: the camera moves the text; the result stays in the caller’s coordinates', () => {
  const { ram, gpu } = fresh()
  gpu.camera(1000, -500)
  assert.equal(gpu.print('Hi', 1030, -480, 5), 1042)
  assertGlyph(ram, 72, 30, 20, 5)
  assertGlyph(ram, 105, 36, 20, 5)
})

test('print: text is clipped pixel-exactly on all four sides', () => {
  const text = 'gWjQ@#\nMy_|[}'
  const whole = fresh()
  whole.gpu.print(text, 30, 30, 7)
  for (const [cx, cy, cw, ch] of [[33, 32, 20, 9], [30, 30, 1, 1], [35, 37, 31, 2], [0, 0, 192, 34], [47, 0, 3, 128]]) {
    const { ram, gpu } = fresh()
    gpu.clip(cx, cy, cw, ch)
    assert.equal(gpu.print(text, 30, 30, 7), 66)
    for (let y = 0; y < SCREEN_H; y++) {
      for (let x = 0; x < SCREEN_W; x++) {
        const inside = x >= cx && x < cx + cw && y >= cy && y < cy + ch
        const expected = inside ? px(whole.ram, x, y) : 0
        if (px(ram, x, y) !== expected) assert.fail(`clip ${[cx, cy, cw, ch]}: pixel (${x}, ${y}) should be ${expected}`)
      }
    }
  }
  assert.ok(countLit(whole.ram) > 100)
})

test('print: text hanging off each screen edge shows its visible part', () => {
  const whole = fresh()
  whole.gpu.print('W@W', 100, 60, 7)
  for (const [x, y] of [[-8, 60], [183, 60], [100, -3], [100, 124], [-8, -3], [183, 124]]) {
    const { ram, gpu } = fresh()
    assert.equal(gpu.print('W@W', x, y, 7), x + 18)
    for (let sy = 0; sy < SCREEN_H; sy++) {
      for (let sx = 0; sx < SCREEN_W; sx++) {
        const ux = sx - x + 100
        const uy = sy - y + 60
        const expected = ux >= 0 && ux < SCREEN_W && uy >= 0 && uy < SCREEN_H ? px(whole.ram, ux, uy) : 0
        if (px(ram, sx, sy) !== expected) assert.fail(`print at (${x}, ${y}): pixel (${sx}, ${sy}) should be ${expected}`)
      }
    }
    assert.ok(countLit(ram) > 0)
  }
})

test('print: text entirely off screen draws nothing and still reports the pen', () => {
  const { ram, gpu } = fresh()
  assert.equal(gpu.print('off', -18, 10, 7), 0)
  assert.equal(gpu.print('off', 192, 10, 7), 210)
  assert.equal(gpu.print('off', 10, -8, 7), 28)
  assert.equal(gpu.print('off', 10, 128, 7), 28)
  assert.equal(gpu.print('off\noff', 5000, 5000, 7), 5018)
  assert.equal(countLit(ram), 0)
})

test('print: x and y are clamped to the coordinate range', () => {
  const { ram, gpu } = fresh()
  gpu.camera(32767 - 10, 32767 - 20)
  assert.equal(gpu.print('A', 100000, 100000, 7), 32767 + 6)
  assertGlyph(ram, 65, 10, 20, 7)
  assert.equal(gpu.print('A', -100000, 0, 7), -32768 + 6)
})

test('print: a long string runs off the right edge without wrapping', () => {
  const { ram, gpu } = fresh()
  const text = 'M'.repeat(40) // 240 pixels wide
  assert.equal(gpu.print(text, 0, 0, 7), 240)
  for (let i = 0; i < 32; i++) assertGlyph(ram, 77, i * 6, 0, 7)
  assert.equal(countLit(ram), glyphInk(77) * 32)
  assert.deepEqual(lit(ram).filter((p) => Number(p.split(',')[1].split(':')[0]) >= 8), [])
})

test('print: a glyph is drawn when only its last inked row or column is inside the clip rectangle', () => {
  // Found by mutating the Gpu's whole-glyph cull. 'g' has a descender on row 6; 'M'
  // has ink in column 4. (Row 7 and column 5 are blank in every glyph.)
  const g = 'g'.charCodeAt(0)
  assert.ok([0, 1, 2, 3, 4].some((col) => fontBit(g, col, 6)), "this test needs 'g' to use row 6")
  {
    const { ram, gpu } = fresh()
    gpu.clip(0, 46, 192, 82) // first visible row is the descender row of text at y = 40
    gpu.print('g', 30, 40, 7)
    for (let col = 0; col < 6; col++) assert.equal(px(ram, 30 + col, 46), fontBit(g, col, 6) ? 7 : 0, `descender column ${col}`)
    assert.equal(countLit(ram), [0, 1, 2, 3, 4].filter((col) => fontBit(g, col, 6)).length)
  }
  {
    const m = 'M'.charCodeAt(0)
    const { ram, gpu } = fresh()
    gpu.clip(34, 0, 158, 128) // first visible column is column 4 of the cell at x = 30
    gpu.print('M', 30, 40, 7)
    let expected = 0
    for (let row = 0; row < 8; row++) {
      assert.equal(px(ram, 34, 40 + row), fontBit(m, 4, row) ? 7 : 0, `row ${row}`)
      if (fontBit(m, 4, row)) expected++
    }
    assert.ok(expected > 0, "this test needs 'M' to use column 4")
    assert.equal(countLit(ram), expected)
  }
})

test('print: the pen runs past 32767 without being clamped', () => {
  // §1 clamps arguments; §5: "Each character advances the pen 6 pixels" and "The result
  // is the pen's x position after the last character". Neither is clamped again
  // (notes/issues/gpu-reconcile.md items 2 and 3).
  const { ram, gpu } = fresh()
  gpu.camera(32767 - 100, 0)
  assert.equal(gpu.print('AB', 32764, 0, 7), 32776)
  assertGlyph(ram, 65, 97, 0, 7)
  assertGlyph(ram, 66, 103, 0, 7) // this cell starts at logical x = 32770
  assert.equal(gpu.print('AB', 40000, 20, 7), 32779)
  assertGlyph(ram, 65, 100, 20, 7)
  assertGlyph(ram, 66, 106, 20, 7)
})
