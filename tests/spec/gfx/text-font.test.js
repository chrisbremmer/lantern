// Black-box tests of the built-in font and print() (docs/spec/02-graphics.md §5,
// font layout from docs/spec/07-interfaces.md §2).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FONT } from '../../../src/machine/font.js'
import { SCREEN_W, SCREEN_H, MEM, FONT_W, FONT_H } from '../../../src/spec/memory.js'
import { fresh, pixel, expectScreen, inked, agree, call, pokeCamera, pokeClip, pokeRemap } from './harness.js'

const glyphOf = (code) => (code >= 32 && code <= 126 ? code - 32 : 0)
const glyphRows = (g) => [...FONT.slice(g * 8, g * 8 + 8)]
const glyphArt = (g) => glyphRows(g).map((bits) => bits.toString(2).padStart(8, '0').replaceAll('0', '.').replaceAll('1', '#')).join('\n')
const name = (code) => `${JSON.stringify(String.fromCharCode(code))} (code ${code})`

// ---- the font data -----------------------------------------------------------------------------

test('font: FONT is a Uint8Array of 95 × 8 bytes', () => {
  assert.ok(FONT instanceof Uint8Array, 'FONT must be a Uint8Array')
  assert.equal(FONT.length, 95 * 8)
})

test('font: only bits 0–5 are used (bit 5 is the leftmost of 6 columns)', () => {
  for (let i = 0; i < FONT.length; i++) {
    assert.equal(FONT[i] & 0xc0, 0, `glyph ${name(32 + (i >> 3))} row ${i & 7} has bits 6–7 set:\n${glyphArt(i >> 3)}`)
  }
})

test('font: the rightmost column and the bottom row of every cell are blank', () => {
  for (let g = 0; g < 95; g++) {
    const rows = glyphRows(g)
    rows.forEach((bits, row) => {
      assert.equal(bits & 1, 0, `glyph ${name(32 + g)} uses the rightmost column in row ${row}:\n${glyphArt(g)}`)
    })
    assert.equal(rows[7], 0, `glyph ${name(32 + g)} uses the bottom row:\n${glyphArt(g)}`)
  }
})

test('font: space is blank and every other printable glyph has ink', () => {
  assert.deepEqual(glyphRows(0), [0, 0, 0, 0, 0, 0, 0, 0], 'the space glyph must be empty')
  for (let g = 1; g < 95; g++) {
    assert.ok(glyphRows(g).some((bits) => bits !== 0), `glyph ${name(32 + g)} is empty`)
  }
})

test('font: all 95 glyphs are different', () => {
  const seen = new Map()
  for (let g = 0; g < 95; g++) {
    const key = glyphRows(g).join(',')
    if (seen.has(key)) {
      assert.fail(`glyphs ${name(32 + seen.get(key))} and ${name(32 + g)} are identical:\n${glyphArt(g)}`)
    }
    seen.set(key, g)
  }
})

// ---- print: what it returns ------------------------------------------------------------------------

test('print: returns the pen x after the last character (6 per character; newline returns to the start x)', () => {
  const cases = [
    [['AB', 10, 20], 22],
    [['', 9, 0], 9],
    [['A', 0, 0], 6],
    [[' ', 0, 0], 6],
    [['AB\nC', 5, 70], 11],
    [['\n', 7, 0], 7],
    [['A\n', 7, 0], 7],
    [['ABC\n', 7, 0], 7],
    [['\n\n\nxyz', 3, 0], 21],
    [['one\ntwo\nthree', 100, 0], 130],
    [['abc', -30, 0], -12],
    [['abc', -18, 0], 0],
    [['0123456789abcdefghijklmnopqrstuv', 0, 0], 192], // 32 characters fill the screen width
    [['x'.repeat(100), 50, 0], 650],
    [['\t\x01\x7f\xff', 0, 0], 24], // codes outside 32–126 advance like a space
    [['a\x00b', 4, 4], 22],
    [['\r\n', 4, 4], 4],
    [['~', 1000, -1000], 1006],
    [['AB', -32768, 0], -32756],
    [['A', 32761, 0], 32767],
  ]
  for (const [[text, x, y], want] of cases) {
    for (const c of [7, 0]) {
      const { gpu } = fresh()
      assert.equal(gpu.print(text, x, y, c), want, `print(${JSON.stringify(text)}, ${x}, ${y}, ${c})`)
    }
  }
})

test('print: the return value does not depend on camera, clip or what is visible', () => {
  const { gpu } = fresh()
  gpu.camera(500, 500)
  gpu.clip(0, 0, 0, 0)
  assert.equal(gpu.print('AB', 10, 20, 7), 22)
  assert.equal(gpu.print('AB\nC', 5, 70, 7), 11)
  assert.equal(gpu.print('hello', -1000, 9999, 7), -970)
})

// ---- print: what it draws --------------------------------------------------------------------------

/**
 * The screen that results from drawing glyph cells at given screen positions:
 * cells = [{ code, x, y }], lit pixels `ink`, everything else `paper`.
 */
function textScreen(cells, ink, paper = 0) {
  const screen = new Uint8Array(SCREEN_W * SCREEN_H).fill(paper)
  for (const { code, x, y } of cells) {
    const g = glyphOf(code)
    for (let row = 0; row < FONT_H; row++) {
      for (let col = 0; col < FONT_W; col++) {
        if (!(FONT[g * 8 + row] & (0x20 >> col))) continue
        const sx = x + col
        const sy = y + row
        if (sx >= 0 && sx < SCREEN_W && sy >= 0 && sy < SCREEN_H) screen[sy * SCREEN_W + sx] = ink
      }
    }
  }
  return (x, y) => screen[y * SCREEN_W + x]
}

/** Cells for a string printed at (x, y), following §5. */
function layout(text, x, y) {
  const cells = []
  let penX = x
  let penY = y
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code === 10) {
      penX = x
      penY += 8
      continue
    }
    cells.push({ code, x: penX, y: penY })
    penX += 6
  }
  return cells
}

test('print: every printable character draws exactly its FONT glyph, bit 5 leftmost, top row first', () => {
  const { ram, gpu } = fresh()
  const cells = []
  for (let code = 32; code <= 126; code++) {
    const g = code - 32
    const cell = { code, x: 3 + (g % 16) * 11, y: 5 + Math.floor(g / 16) * 13 }
    cells.push(cell)
    gpu.print(String.fromCharCode(code), cell.x, cell.y, 7)
  }
  expectScreen(ram, textScreen(cells, 7), 'the 95 printable characters, one print() each')
  assert.ok(inked(ram).length >= 94 * 3, 'the font should have some ink (is FONT still a stub?)')
})

test('print: characters of a string sit in consecutive 6-pixel cells', () => {
  const text = 'Hello, World! 0123456789 ~{}|'
  const { ram, gpu } = fresh()
  gpu.print(text, 5, 9, 7)
  expectScreen(ram, textScreen(layout(text, 5, 9), 7), `print(${JSON.stringify(text)}, 5, 9, 7)`)
})

test('print: only "on" pixels are drawn — the background shows through', () => {
  const text = 'Wick & Lantern'
  const { ram, gpu } = fresh()
  gpu.clear(3)
  gpu.fill(0, 12, 192, 2, 9) // a stripe behind the text
  gpu.print(text, 20, 10, 6)
  const ink = textScreen(layout(text, 20, 10), 6, 0)
  expectScreen(ram, (x, y) => ink(x, y) || (y === 12 || y === 13 ? 9 : 3), 'text over a striped background')
})

test('print: newline moves the pen to the starting x and down 8 pixels', () => {
  const text = 'AB\nCD\n\nE\n'
  const { ram, gpu } = fresh()
  gpu.print(text, 20, 30, 7)
  const cells = [
    { code: 65, x: 20, y: 30 },
    { code: 66, x: 26, y: 30 },
    { code: 67, x: 20, y: 38 },
    { code: 68, x: 26, y: 38 },
    { code: 69, x: 20, y: 54 },
  ]
  expectScreen(ram, textScreen(cells, 7), `print(${JSON.stringify(text)}, 20, 30, 7)`)
})

test('print: codes outside 32–126 (other than newline) are drawn as a space', () => {
  const text = 'A\x00\x01\x09\x0d\x1f\x7f\x80\xa0\xffB'
  const { ram, gpu } = fresh()
  const end = gpu.print(text, 10, 10, 7)
  assert.equal(end, 10 + 6 * 11)
  // A in the first cell, B in the eleventh, nine spaces between
  expectScreen(ram, textScreen([{ code: 65, x: 10, y: 10 }, { code: 66, x: 70, y: 10 }], 7), `print(${JSON.stringify(text)}, 10, 10, 7)`)
})

test('print: a code above 255 is also "outside 32–126" — not folded onto a letter', () => {
  // U+0141 is 0x141; its low byte is 0x41, the code of "A"
  const { ram, gpu } = fresh()
  const end = gpu.print('Ł☃', 10, 10, 7)
  assert.equal(end, 22)
  assert.deepEqual(inked(ram), [], 'both characters must be drawn as spaces')
})

test('print: glyph pixels stay inside the 5 × 7 ink area of their cell', () => {
  for (let code = 32; code <= 126; code++) {
    const { ram, gpu } = fresh()
    gpu.print(String.fromCharCode(code), 60, 40, 7)
    for (const p of inked(ram)) {
      const [x, y] = p.split(',').map(Number)
      assert.ok(x >= 60 && x <= 64 && y >= 40 && y <= 46, `${name(code)} printed at (60, 40) lit pixel (${x}, ${y}), outside x 60…64, y 40…46`)
      assert.equal(pixel(ram, x, y), 7)
    }
  }
})

test('print: goes through the pipeline — colour & 15, remap, camera and clip', () => {
  const text = 'Pipeline!'
  {
    const { ram, gpu } = fresh()
    gpu.print(text, 10, 10, 0x17)
    expectScreen(ram, textScreen(layout(text, 10, 10), 7), 'colour 0x17 is drawn as 7')
  }
  {
    const { ram, gpu } = fresh()
    gpu.remap(7, 12)
    gpu.print(text, 10, 10, 7)
    expectScreen(ram, textScreen(layout(text, 10, 10), 12), 'remap(7, 12)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.camera(1000, -300)
    gpu.print(text, 1010, -290, 7)
    expectScreen(ram, textScreen(layout(text, 10, 10), 7), 'camera(1000, -300)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.clip(15, 12, 20, 3)
    gpu.print(text, 10, 10, 7)
    const ink = textScreen(layout(text, 10, 10), 7)
    expectScreen(ram, (x, y) => (x >= 15 && x < 35 && y >= 12 && y < 15 ? ink(x, y) : 0), 'clip(15, 12, 20, 3)')
  }
  {
    // partly off every edge of the screen
    const { ram, gpu } = fresh()
    gpu.print('EDGE', -9, -3, 7)
    gpu.print('EDGE', 180, 124, 7)
    expectScreen(ram, textScreen([...layout('EDGE', -9, -3), ...layout('EDGE', 180, 124)], 7), 'text hanging off the screen')
  }
})

test('print: position beyond 16 bits is clamped like any coordinate', () => {
  // x = 40000 clamps to 32767, which camera(32757, 0) shows at screen x = 10
  const { ram, gpu } = fresh()
  gpu.camera(32757, 0)
  gpu.print('A', 40000, 5, 7)
  expectScreen(ram, textScreen([{ code: 65, x: 10, y: 5 }], 7), 'print("A", 40000, 5, 7) with camera(32757, 0)')
})

test('print: agrees with the model for long, multi-line and odd text under random state', () => {
  agree([call('clear', 2), call('print', 'The quick brown fox\njumps over the lazy dog.\n\n0123456789 !"#$%&\'()*+,-./', 3, 5, 6)])
  agree([pokeCamera(-7, 13), pokeClip(9, 9, 150, 90), pokeRemap([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0]), call('print', '@[\\]^_`{|}~\n:;<=>?', 0, 20, 9)])
  agree([call('print', 'x'.repeat(40) + '\n' + 'y'.repeat(40), -20, 120, 5)])
  agree([call('print', '\n'.repeat(20) + 'deep', 10, -100, 5)])
  agree([call('print', 'far away', 30000, 30000, 5), call('print', 'far away', -30000, -30000, 5)])
  agree([call('print', String.fromCharCode(...Array.from({ length: 256 }, (_, i) => i)), -700, 60, 5)])
})

test('print: draws only into VRAM and tolerates long off-screen text', () => {
  const { ram, gpu } = fresh()
  ram.fill(0x99, MEM.VRAM_SIZE)
  gpu.reset()
  const before = ram.slice(MEM.VRAM_SIZE)
  gpu.print('bottom right corner', 150, 124, 7)
  gpu.print('x'.repeat(5000), -10000, 60, 7)
  gpu.print('y\n'.repeat(3000), 5, -100, 7)
  assert.equal(Buffer.compare(ram.subarray(MEM.VRAM_SIZE), before), 0)
})
