// What exactly is clamped to 16 bits, and what is not.
//
// docs/spec/02-graphics.md §1 says only: "Coordinate arguments are clamped to the range
// −32768 … 32767 before use." The implementer and the black-box test writer read the
// open corners of that sentence differently; notes/issues/gpu-reconcile.md (items 1–3)
// settles them, and this file pins the settled readings down with hand-derived pictures:
//
//   1. "Coordinate arguments" are the parameters of kind `coord` in src/spec/isa.js —
//      positions, and also w/h of fill and rect and r of disc and ring.
//   2. Only arguments are clamped. Pixels and positions derived from them may lie past
//      32767: the far part of a fill, the later sprites of a block, the later cells of
//      tiles(), the later characters of print().
//   3. print() returns clamp(x) + 6 per character on the last line, not clamped again.
//
// A camera parked next to an end of the range brings these places onto the screen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SYSCALLS } from '../../../src/spec/isa.js'
import { FONT } from '../../../src/machine/font.js'
import { MEM, SHEET_STRIDE, MAP_W } from '../../../src/spec/memory.js'
import { fresh, expectScreen, inked } from './harness.js'

const INT_MAX = 2147483647
const INT_MIN = -2147483648

/** Make sprite n a solid 8 × 8 block of colour c (sheet packing of 01-machine.md §1). */
function solidSprite(ram, n, c) {
  const left = (n % 16) * 8
  const top = (n >> 4) * 8
  for (let row = 0; row < 8; row++) {
    ram.fill(c * 0x11, MEM.SPRITES + (top + row) * SHEET_STRIDE + (left >> 1), MEM.SPRITES + (top + row) * SHEET_STRIDE + (left >> 1) + 4)
  }
}

/** Is pixel (col, row) of the glyph for `char` on? Bit 5 is the leftmost column. */
function glyphOn(char, col, row) {
  if (col < 0 || col > 5 || row < 0 || row > 7) return false
  return (FONT[(char.charCodeAt(0) - 32) * 8 + row] & (0x20 >> col)) !== 0
}

// ---- 1. which arguments are clamped ---------------------------------------------------

test('clamping: the table of syscalls marks the sizes of fill/rect and the radii of disc/ring as coordinates', () => {
  // The reading below rests on this normative table; if it ever changes, so must the tests.
  const kinds = (name) => SYSCALLS.find((s) => s.name === name).params.map((p) => `${p.name}:${p.kind}`).join(' ')
  assert.equal(kinds('fill'), 'x:coord y:coord w:coord h:coord c:int')
  assert.equal(kinds('rect'), 'x:coord y:coord w:coord h:coord c:int')
  assert.equal(kinds('disc'), 'x:coord y:coord r:coord c:int')
  assert.equal(kinds('ring'), 'x:coord y:coord r:coord c:int')
  assert.equal(kinds('sprite'), 'n:int x:coord y:coord flip:int w:int h:int')
  assert.equal(kinds('tiles'), 'mx:int my:int x:coord y:coord w:int h:int mask:int')
})

test('clamping: fill sizes beyond 16 bits are clamped to 32767, not used as given and not wrapped', () => {
  {
    // w = 40000 → 32767: the rectangle is x = −32768 … −2 and never reaches the screen.
    // (Used as given it would reach x = 7231 and cover row 0.)
    const { ram, gpu } = fresh()
    gpu.fill(-32768, 0, 40000, 1, 6)
    gpu.fill(0, -32768, 1, 40000, 6)
    gpu.fill(-32768, -32768, INT_MAX, INT_MAX, 6)
    assert.deepEqual(inked(ram), [], 'a clamped size starting at −32768 ends at −2')
  }
  {
    // The clamped far edge, brought on screen: logical x = −2 is screen x = 98 under
    // camera(−100, 0), logical y = −2 is screen y = 48 under camera(0, −50).
    const { ram, gpu } = fresh()
    gpu.camera(-100, -50)
    gpu.fill(-32768, -32768, 65536, 100000, 6)
    expectScreen(ram, (x, y) => (x <= 98 && y <= 48 ? 6 : 0), 'fill(-32768, -32768, 65536, 100000) under camera(-100, -50)')
  }
  {
    // 65536 + 3 is not 3: it is 32767, which covers all of row 5 from x = 4 on.
    const { ram, gpu } = fresh()
    gpu.fill(4, 5, 65536 + 3, 1, 6)
    expectScreen(ram, (x, y) => (y === 5 && x >= 4 ? 6 : 0), 'fill(4, 5, 65539, 1)')
  }
  {
    // Negative sizes beyond 16 bits clamp to −32768 and draw nothing (−65536 + 3 is not 3).
    const { ram, gpu } = fresh()
    gpu.fill(10, 10, -65536 + 3, 4, 6)
    gpu.fill(10, 10, 4, -65536 + 3, 6)
    gpu.fill(10, 10, INT_MIN, INT_MIN, 6)
    assert.deepEqual(inked(ram), [], 'sizes below −32768')
  }
})

test('clamping: rect sizes beyond 16 bits are clamped to 32767', () => {
  {
    // The outline of x = −32768 … −2, y = −32768 … −2. Under camera(−100, −50) its right
    // edge is screen column 98 and its bottom edge screen row 48; the other two edges
    // are far away.
    const { ram, gpu } = fresh()
    gpu.camera(-100, -50)
    gpu.rect(-32768, -32768, 65536, INT_MAX, 6)
    expectScreen(
      ram,
      (x, y) => ((x === 98 && y <= 48) || (y === 48 && x <= 98) ? 6 : 0),
      'rect(-32768, -32768, 65536, 2147483647) under camera(-100, -50)'
    )
  }
  {
    // 65536 + 3 wide is not 3 wide: only the top-left corner's two edges are on screen.
    const { ram, gpu } = fresh()
    gpu.rect(4, 5, 65536 + 3, 65536 + 3, 6)
    expectScreen(ram, (x, y) => ((y === 5 && x >= 4) || (x === 4 && y >= 5) ? 6 : 0), 'rect(4, 5, 65539, 65539)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.rect(10, 10, -65536 + 3, 4, 6)
    gpu.rect(10, 10, 4, INT_MIN, 6)
    assert.deepEqual(inked(ram), [], 'sizes below −32768')
  }
})

test('clamping: disc and ring radii beyond 16 bits are clamped to 32767', () => {
  // Centre (−32768, 0), r clamped to 32767. On the rows near the centre (|dy| <= 181,
  // because 181² = 32761 <= r and 182² > r) the disc reaches exactly dx = 32767:
  //   32767² + dy² <= 32767² + 32767   but   32768² = 32767² + 65535 > 32767² + 32767.
  // So its right edge is logical x = −1 on every row the screen shows.
  // (Used as given, r = 40000 would reach x = 7232 and cover the screen.)
  {
    const { ram, gpu } = fresh()
    gpu.disc(-32768, 0, 40000, 6)
    gpu.ring(-32768, 0, 40000, 6)
    gpu.disc(-32768, 0, INT_MAX, 6)
    assert.deepEqual(inked(ram), [], 'a clamped radius around x = −32768 ends at x = −1')
  }
  {
    // camera(−100, 0) puts logical x = −1 at screen column 99.
    const { ram, gpu } = fresh()
    gpu.camera(-100, 0)
    gpu.disc(-32768, 0, 65536, 6)
    expectScreen(ram, (x) => (x <= 99 ? 6 : 0), 'disc(-32768, 0, 65536) under camera(-100, 0)')
  }
  {
    // The ring there is the single edge column: every pixel in it has its right-hand
    // neighbour outside; every pixel left of it has all four neighbours inside.
    const { ram, gpu } = fresh()
    gpu.camera(-100, 0)
    gpu.ring(-32768, 0, 65536, 6)
    expectScreen(ram, (x) => (x === 99 ? 6 : 0), 'ring(-32768, 0, 65536) under camera(-100, 0)')
  }
  {
    // 65536 + 2 is not 2: it is 32767, which swallows the screen (and its ring is far away).
    const { ram, gpu } = fresh()
    gpu.disc(50, 50, 65536 + 2, 6)
    gpu.ring(50, 50, 65536 + 2, 9)
    expectScreen(ram, () => 6, 'disc(50, 50, 65538) then ring(50, 50, 65538)')
  }
  {
    // Below −32768: still negative, so nothing (−65536 + 5 is not 5).
    const { ram, gpu } = fresh()
    gpu.disc(50, 50, -65536 + 5, 6)
    gpu.ring(50, 50, -65536 + 5, 6)
    gpu.disc(50, 50, INT_MIN, 6)
    gpu.ring(50, 50, INT_MIN, 6)
    assert.deepEqual(inked(ram), [], 'radii below −32768')
  }
})

test('clamping: sprite and tiles block counts are plain integers — they are not clamped or wrapped', () => {
  // w = 65537 sprites is not w = 1: the block is the whole width of the sheet from
  // sprite 0, i.e. 128 pixels. (Clamping to 32767 would look the same, wrapping would not.)
  const { ram, gpu } = fresh()
  gpu.key(-1)
  for (let n = 0; n < 16; n++) solidSprite(ram, n, n === 0 ? 3 : 5)
  gpu.sprite(0, 0, 0, 0, 65537, 1)
  expectScreen(ram, (x, y) => (y < 8 && x < 128 ? (x < 8 ? 3 : 5) : 0), 'sprite(0, 0, 0, 0, 65537, 1)')
})

// ---- 2. only arguments are clamped ----------------------------------------------------

test('clamping: pixels past 32767 are still drawn — the clamp is on arguments, not on pixels', () => {
  // camera(32667, 32667): logical 32767 is screen 100.
  {
    const { ram, gpu } = fresh()
    gpu.camera(32667, 32667)
    gpu.fill(32767, 32767, 10, 3, 6) // logical x 32767 … 32776, y 32767 … 32769
    expectScreen(ram, (x, y) => (x >= 100 && x <= 109 && y >= 100 && y <= 102 ? 6 : 0), 'fill(32767, 32767, 10, 3)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.camera(32667, 32667)
    gpu.disc(99999, 99999, 2, 6) // centre clamps to (32767, 32767) = screen (100, 100)
    const art = ['.###.', '#####', '#####', '#####', '.###.']
    expectScreen(ram, (x, y) => (art[y - 98]?.[x - 98] === '#' ? 6 : 0), 'disc(99999, 99999, 2)')
  }
  {
    // A 2 × 2 block at (32767, 32767): its second column and row start at logical 32775.
    const { ram, gpu } = fresh()
    gpu.key(-1)
    solidSprite(ram, 0, 1)
    solidSprite(ram, 1, 2)
    solidSprite(ram, 16, 3)
    solidSprite(ram, 17, 4)
    gpu.camera(32667, 32667)
    gpu.sprite(0, 40000, 40000, 0, 2, 2)
    expectScreen(
      ram,
      (x, y) => {
        if (x < 100 || x > 115 || y < 100 || y > 115) return 0
        return 1 + (x >= 108 ? 1 : 0) + (y >= 108 ? 2 : 0)
      },
      'sprite(0, 40000, 40000, 0, 2, 2)'
    )
  }
})

test('clamping: tiles() cells keep their 8-pixel spacing past 32767 — a cell position is not an argument', () => {
  // "sprite t is drawn at (x + 8·col, y + 8·row) exactly as sprite(t, …) would": the same
  // key test, remap and pipeline. It does not mean the cell position is clamped again,
  // which would pile every later cell up on top of the one at 32767.
  const setup = () => {
    const { ram, gpu } = fresh()
    gpu.key(-1)
    for (let t = 1; t <= 6; t++) solidSprite(ram, t, t)
    // map rows 0 and 1: tiles 1 2 3 / 4 5 6
    ram.set([1, 2, 3], MEM.MAP)
    ram.set([4, 5, 6], MEM.MAP + MAP_W)
    return { ram, gpu }
  }
  {
    // camera(32667, 0). Cells at logical x = 32760, 32768, 32776 → screen 93, 101, 109.
    const { ram, gpu } = setup()
    gpu.camera(32667, 0)
    gpu.tiles(0, 0, 32760, 0, 3, 1, 0)
    expectScreen(
      ram,
      (x, y) => (y < 8 && x >= 93 && x <= 116 ? 1 + Math.floor((x - 93) / 8) : 0),
      'tiles(0, 0, 32760, 0, 3, 1) under camera(32667, 0)'
    )
  }
  {
    // The same downwards, and with x and y arguments that are themselves clamped first:
    // (99999, 99999) → (32767, 32767) = screen (100, 100); cells every 8 pixels from there.
    const { ram, gpu } = setup()
    gpu.camera(32667, 32667)
    gpu.tiles(0, 0, 99999, 99999, 3, 2, 0)
    expectScreen(
      ram,
      (x, y) => {
        if (x < 100 || x > 123 || y < 100 || y > 115) return 0
        return 1 + Math.floor((x - 100) / 8) + 3 * Math.floor((y - 100) / 8)
      },
      'tiles(0, 0, 99999, 99999, 3, 2) under camera(32667, 32667)'
    )
  }
  {
    // At the other end nothing can pass the limit (cells only go right and down), but the
    // clamped start must be honoured: x = −99999 → −32768 = screen −8 under
    // camera(−32760, 0), so the first cell is off the left edge and the next two show.
    const { ram, gpu } = setup()
    gpu.camera(-32760, 0)
    gpu.tiles(0, 0, -99999, 0, 3, 1, 0)
    expectScreen(ram, (x, y) => (y < 8 && x <= 15 ? 2 + Math.floor(x / 8) : 0), 'tiles(0, 0, -99999, 0, 3, 1) under camera(-32760, 0)')
  }
})

// ---- 3. print ---------------------------------------------------------------------------

test('clamping: print clamps its x and y arguments; the pen then runs past 32767 and is returned as it is', () => {
  {
    // camera(32667, 0): "AB" at x = 32764 → cells at screen x = 97 and 103; the second
    // cell starts at logical 32770. Result: 32764 + 12.
    const { ram, gpu } = fresh()
    gpu.camera(32667, 0)
    assert.equal(gpu.print('AB', 32764, 0, 7), 32776, 'print("AB", 32764, 0, 7)')
    expectScreen(ram, (x, y) => (glyphOn('A', x - 97, y) || glyphOn('B', x - 103, y) ? 7 : 0), 'print("AB", 32764, 0, 7)')
  }
  {
    // x = 40000 → 32767 = screen 100. The result is the clamped x plus 12, not 40012
    // and not clamped back to 32767.
    const { ram, gpu } = fresh()
    gpu.camera(32667, 0)
    assert.equal(gpu.print('AB', 40000, 0, 7), 32779, 'print("AB", 40000, 0, 7)')
    expectScreen(ram, (x, y) => (glyphOn('A', x - 100, y) || glyphOn('B', x - 106, y) ? 7 : 0), 'print("AB", 40000, 0, 7)')
  }
  {
    // A newline goes back to the clamped starting x, and down 8 from the clamped y
    // (to logical y = 32775, past the limit).
    const { ram, gpu } = fresh()
    gpu.camera(32667, 32667)
    assert.equal(gpu.print('A\nB', INT_MAX, INT_MAX, 7), 32773, 'print("A\\nB", INT_MAX, INT_MAX, 7)')
    expectScreen(
      ram,
      (x, y) => (glyphOn('A', x - 100, y - 100) || glyphOn('B', x - 100, y - 108) ? 7 : 0),
      'print("A\\nB", 2147483647, 2147483647, 7)'
    )
  }
  {
    // The low end: x = −100000 → −32768.
    const { ram, gpu } = fresh()
    gpu.camera(-32768, -32768)
    assert.equal(gpu.print('AB', -100000, INT_MIN, 7), -32756, 'print("AB", -100000, INT_MIN, 7)')
    expectScreen(ram, (x, y) => (glyphOn('A', x, y) || glyphOn('B', x - 6, y) ? 7 : 0), 'print("AB", -100000, INT_MIN, 7)')
  }
  {
    // Nothing visible, same arithmetic.
    const { ram, gpu } = fresh()
    assert.equal(gpu.print('', 99999, 0, 7), 32767)
    assert.equal(gpu.print('x'.repeat(100), 32767, 0, 7), 33367)
    assert.equal(gpu.print('x'.repeat(100) + '\n', 32767, 0, 7), 32767)
    assert.deepEqual(inked(ram), [])
  }
})
