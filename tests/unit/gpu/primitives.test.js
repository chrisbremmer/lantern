// Gpu primitives on a bare Uint8Array(65536): clear, plot, point, line, rect, fill,
// disc, ring — docs/spec/02-graphics.md §1–2. Expected pixels are worked out by hand
// from the spec, not taken from the implementation.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MEM, REG, SCREEN_W, SCREEN_H } from '../../../src/spec/memory.js'
import { fresh, px, lit, grab, countLit, linePoints } from './support.js'

// ----------------------------------------------------------------------- clear

test('clear fills all of VRAM and nothing else', () => {
  const { ram, gpu } = fresh()
  ram[MEM.SPRITES] = 0xab // first byte after VRAM
  gpu.clear(3)
  for (let a = MEM.VRAM; a < MEM.VRAM + MEM.VRAM_SIZE; a++) assert.equal(ram[a], 0x33)
  assert.equal(ram[MEM.SPRITES], 0xab)
})

test('clear masks the colour to 4 bits and defaults to 0', () => {
  const { ram, gpu } = fresh()
  gpu.clear(0x1e)
  assert.equal(px(ram, 0, 0), 14)
  assert.equal(px(ram, 191, 127), 14)
  gpu.clear(-1)
  assert.equal(px(ram, 100, 64), 15)
  gpu.clear()
  assert.equal(countLit(ram), 0)
})

test('clear ignores camera, clip and remap', () => {
  const { ram, gpu } = fresh()
  gpu.camera(50, 50)
  gpu.clip(10, 10, 5, 5)
  gpu.remap(6, 9)
  gpu.clear(6)
  assert.equal(px(ram, 0, 0), 6)
  assert.equal(px(ram, 12, 12), 6)
  assert.equal(px(ram, 191, 127), 6)
})

// ------------------------------------------------------------------------ plot

test('plot: even x is the low nibble, odd x the high nibble', () => {
  const { ram, gpu } = fresh()
  gpu.plot(10, 20, 7)
  assert.equal(ram[20 * 96 + 5], 0x07)
  gpu.plot(11, 20, 9)
  assert.equal(ram[20 * 96 + 5], 0x97)
  gpu.plot(10, 20, 2)
  assert.equal(ram[20 * 96 + 5], 0x92)
  assert.equal(countLit(ram), 2)
})

test('plot reaches all four screen corners and stops one pixel beyond each edge', () => {
  const { ram, gpu } = fresh()
  gpu.plot(0, 0, 1)
  gpu.plot(191, 0, 2)
  gpu.plot(0, 127, 3)
  gpu.plot(191, 127, 4)
  gpu.plot(-1, 5, 5)
  gpu.plot(192, 5, 5)
  gpu.plot(5, -1, 5)
  gpu.plot(5, 128, 5)
  assert.deepEqual(lit(ram), ['0,0:1', '191,0:2', '0,127:3', '191,127:4'])
  // nothing leaked past the end of VRAM
  assert.equal(ram[MEM.SPRITES], 0)
})

test('plot masks the colour to 4 bits', () => {
  const { ram, gpu } = fresh()
  gpu.plot(3, 3, 0x17)
  gpu.plot(4, 3, -1)
  assert.equal(px(ram, 3, 3), 7)
  assert.equal(px(ram, 4, 3), 15)
})

test('plot goes through camera, then clip, then remap', () => {
  const { ram, gpu } = fresh()
  gpu.camera(100, 50)
  gpu.clip(0, 0, 4, 4)
  gpu.remap(7, 12)
  gpu.plot(103, 53, 7) // screen (3, 3): inside
  gpu.plot(104, 53, 7) // screen (4, 3): clipped
  gpu.plot(3, 3, 7) // screen (-97, -47): off screen even though (3, 3) is in the clip box
  assert.deepEqual(lit(ram), ['3,3:12'])
})

test('plot clips on all four sides of the clip rectangle', () => {
  const { ram, gpu } = fresh()
  gpu.clip(10, 20, 3, 2) // x 10…12, y 20…21
  for (let y = 18; y <= 23; y++) for (let x = 8; x <= 14; x++) gpu.plot(x, y, 5)
  assert.deepEqual(grab(ram, 8, 18, 7, 6), ['.......', '.......', '..555..', '..555..', '.......', '.......'])
})

test('coordinates are clamped to −32768 … 32767 before the camera is applied', () => {
  const { ram, gpu } = fresh()
  gpu.camera(32767 - 10, 32767 - 20)
  gpu.plot(100000, 2000000, 6) // clamps to (32767, 32767) → screen (10, 20)
  assert.deepEqual(lit(ram), ['10,20:6'])
  const b = fresh()
  b.gpu.camera(-32768, -32768)
  b.gpu.plot(-999999, -40000, 4) // clamps to (−32768, −32768) → screen (0, 0)
  assert.deepEqual(lit(b.ram), ['0,0:4'])
})

// ----------------------------------------------------------------------- point

test('point reads the screen and returns 0 off screen', () => {
  const { gpu } = fresh()
  gpu.plot(5, 5, 9)
  gpu.plot(191, 127, 3)
  assert.equal(gpu.point(5, 5), 9)
  assert.equal(gpu.point(6, 5), 0)
  assert.equal(gpu.point(191, 127), 3)
  assert.equal(gpu.point(-1, 0), 0)
  assert.equal(gpu.point(192, 0), 0)
  assert.equal(gpu.point(0, -1), 0)
  assert.equal(gpu.point(0, 128), 0)
})

test('point applies the camera but ignores clip and remap', () => {
  const { gpu } = fresh()
  gpu.plot(30, 40, 11)
  gpu.camera(-10, -5)
  gpu.clip(0, 0, 1, 1)
  gpu.remap(11, 2)
  assert.equal(gpu.point(20, 35), 11) // screen (30, 40)
  assert.equal(gpu.point(30, 40), 0) // screen (40, 45)
  assert.equal(gpu.point(-10, -5), 0) // screen (0, 0) is empty, and in range
  assert.equal(gpu.point(-11, -5), 0) // screen (−1, 0)
})

test('point does not read past VRAM for off-screen positions', () => {
  const { ram, gpu } = fresh()
  ram.fill(0xff, MEM.SPRITES, MEM.SPRITES + 96)
  assert.equal(gpu.point(0, 128), 0)
  assert.equal(gpu.point(191, 128), 0)
})

// ------------------------------------------------------------------------ line

/** Lit pixels as a sorted list of "x,y" strings. */
const litSet = (ram) => lit(ram).map((s) => s.split(':')[0])
const asSet = (points) => points.map(([x, y]) => `${x},${y}`)
const sorted = (list) => [...list].sort()

test('line: the worked example from the spec’s stepping rule', () => {
  const { ram, gpu } = fresh()
  gpu.line(0, 10, 4, 12, 4)
  // dx = 4, dy = −2, err = 2: (0,10) → (1,11) → (2,11) → (3,12) → (4,12)
  assert.deepEqual(sorted(litSet(ram)), sorted(['0,10', '1,11', '2,11', '3,12', '4,12']))
})

test('line: drawing it backwards follows the same rule from the other end', () => {
  const { ram, gpu } = fresh()
  gpu.line(4, 12, 0, 10, 4)
  // dx = 4, dy = −2, err = 2 starting at (4,12): (4,12) → (3,11) → (2,11) → (1,10) → (0,10)
  assert.deepEqual(sorted(litSet(ram)), sorted(['4,12', '3,11', '2,11', '1,10', '0,10']))
})

test('line: a single point, horizontals, verticals and diagonals in both directions', () => {
  const cases = [
    [[40, 40, 40, 40], [[40, 40]]],
    [[2, 20, 5, 20], [[2, 20], [3, 20], [4, 20], [5, 20]]],
    [[5, 20, 2, 20], [[2, 20], [3, 20], [4, 20], [5, 20]]],
    [[7, 3, 7, 6], [[7, 3], [7, 4], [7, 5], [7, 6]]],
    [[7, 6, 7, 3], [[7, 3], [7, 4], [7, 5], [7, 6]]],
    [[0, 0, 3, 3], [[0, 0], [1, 1], [2, 2], [3, 3]]],
    [[3, 3, 0, 0], [[0, 0], [1, 1], [2, 2], [3, 3]]],
    [[0, 3, 3, 0], [[0, 3], [1, 2], [2, 1], [3, 0]]],
    [[3, 0, 0, 3], [[0, 3], [1, 2], [2, 1], [3, 0]]],
  ]
  for (const [args, points] of cases) {
    const { ram, gpu } = fresh()
    gpu.line(...args, 8)
    assert.deepEqual(sorted(litSet(ram)), sorted(asSet(points)), `line(${args})`)
  }
})

test('line: a steep line steps y every time (hand-traced)', () => {
  const { ram, gpu } = fresh()
  gpu.line(10, 10, 12, 15, 3)
  // dx = 2, dy = −5, err = −3:
  // (10,10) e2=−6: y → (10,11) err=−1; e2=−2: x,y → (11,12) err=−4; e2=−8: y → (11,13) err=−2;
  // e2=−4: x,y → (12,14) err=−5; e2=−10: y → (12,15)
  assert.deepEqual(sorted(litSet(ram)), sorted(['10,10', '10,11', '11,12', '11,13', '12,14', '12,15']))
})

test('line: every octant matches the spec algorithm pixel for pixel', () => {
  const ends = [
    [30, 3], [30, -3], [-30, 3], [-30, -3], [3, 30], [3, -30], [-3, 30], [-3, -30],
    [17, 17], [17, 16], [16, 17], [25, 1], [1, 25], [24, 12], [12, 24], [7, 5], [5, 7], [9, 0], [0, 9],
  ]
  for (const [ex, ey] of ends) {
    const { ram, gpu } = fresh()
    gpu.line(96, 64, 96 + ex, 64 + ey, 5)
    assert.deepEqual(sorted(litSet(ram)), sorted(asSet(linePoints(96, 64, 96 + ex, 64 + ey))), `to (+${ex}, +${ey})`)
  }
})

test('line: both end points are drawn, in the remapped colour', () => {
  const { ram, gpu } = fresh()
  gpu.remap(1, 14)
  gpu.line(3, 100, 150, 7, 1)
  assert.equal(px(ram, 3, 100), 14)
  assert.equal(px(ram, 150, 7), 14)
})

test('line: clipping on each side keeps exactly the pixels inside the clip rectangle', () => {
  const lines = [
    [-20, 64, 220, 70], // crosses left and right
    [220, 70, -20, 64],
    [90, -30, 100, 160], // crosses top and bottom
    [100, 160, 90, -30],
    [-50, -40, 250, 170], // corner to corner
    [250, -40, -50, 170],
    [10, 20, 40, 5], // cuts across the top-left corner of the clip box
    [160, 115, 180, 100], // cuts across the bottom-right corner
  ]
  for (const args of lines) {
    const { ram, gpu } = fresh()
    gpu.clip(20, 10, 150, 100)
    gpu.line(...args, 7)
    const expected = linePoints(...args).filter(([x, y]) => x >= 20 && x < 170 && y >= 10 && y < 110)
    assert.ok(expected.length > 0, `line(${args}) should be visible`)
    assert.deepEqual(sorted(litSet(ram)), sorted(asSet(expected)), `line(${args})`)
  }
})

test('line: far-away end points light the same on-screen pixels as walking the whole line', () => {
  const lines = [
    [-30000, -30000, 30000, 30000],
    [30000, 30000, -30000, -30000],
    [-32768, -32768, 32767, 32767],
    [-32768, 32767, 32767, -32600],
    [-30000, 60, 30000, 70],
    [100, -30000, 90, 30000],
    [-32768, -20000, 32767, 20010],
    [-17, -32768, 220, 32767],
    [32767, 100, -32768, 13],
    [-31000, -9000, 800, 269],
    [50, 50, 32767, 32767],
    [-32768, 127, 191, 0],
  ]
  for (const args of lines) {
    const { ram, gpu } = fresh()
    gpu.line(...args, 2)
    const expected = linePoints(...args).filter(([x, y]) => x >= 0 && x < SCREEN_W && y >= 0 && y < SCREEN_H)
    assert.ok(expected.length > 0, `line(${args}) should cross the screen`)
    assert.deepEqual(sorted(litSet(ram)), sorted(asSet(expected)), `line(${args})`)
  }
})

test('line: far-away lines also respect the camera', () => {
  const { ram, gpu } = fresh()
  gpu.camera(20000, -15000)
  const args = [-32768, -32768, 32767, -10662]
  gpu.line(...args, 2)
  const expected = linePoints(...args)
    .map(([x, y]) => [x - 20000, y + 15000])
    .filter(([x, y]) => x >= 0 && x < SCREEN_W && y >= 0 && y < SCREEN_H)
  assert.ok(expected.length > 0)
  assert.deepEqual(sorted(litSet(ram)), sorted(asSet(expected)))
})

test('line: a line entirely off screen draws nothing; an empty clip draws nothing', () => {
  const { ram, gpu } = fresh()
  gpu.line(-50, -50, -10, 300, 5)
  gpu.line(200, 0, 300, 127, 5)
  gpu.line(0, -5, 191, -1, 5)
  gpu.line(0, 128, 191, 200, 5)
  gpu.line(-10, 125, 10, 135, 5) // passes just outside the bottom-left corner
  gpu.clip(50, 50, 0, 10)
  gpu.line(0, 0, 191, 127, 5)
  assert.equal(countLit(ram), 0)
})

test('line: end points are clamped to the coordinate range', () => {
  const a = fresh()
  a.gpu.line(-100000, 5, 100000, 5, 6)
  assert.equal(countLit(a.ram), 192)
  assert.deepEqual(grab(a.ram, 0, 4, 4, 3), ['....', '6666', '....'])
  // (40000, 40000) clamps to (32767, 32767): the line is the exact diagonal from (0, 0)
  const b = fresh()
  b.gpu.line(0, 0, 40000, 40000, 6)
  const c = fresh()
  c.gpu.line(0, 0, 32767, 32767, 6)
  assert.deepEqual(lit(b.ram), lit(c.ram))
  assert.equal(px(b.ram, 127, 127), 6)
  assert.equal(countLit(b.ram), 128)
})

// ------------------------------------------------------------------------ fill

test('fill covers x … x+w−1, y … y+h−1 and nothing else', () => {
  const { ram, gpu } = fresh()
  gpu.fill(2, 3, 4, 2, 5)
  assert.deepEqual(grab(ram, 0, 1, 8, 6), ['........', '........', '..5555..', '..5555..', '........', '........'])
  assert.equal(countLit(ram), 8)
})

test('fill handles odd and even edges of the two-pixels-per-byte packing', () => {
  for (const [x, w] of [[0, 1], [1, 1], [0, 2], [1, 2], [1, 3], [2, 3], [3, 7], [4, 8], [5, 9]]) {
    const { ram, gpu } = fresh()
    gpu.clear(9)
    gpu.fill(x, 0, w, 1, 4)
    for (let i = 0; i < 20; i++) assert.equal(px(ram, i, 0), i >= x && i < x + w ? 4 : 9, `x=${x} w=${w} pixel ${i}`)
    assert.equal(px(ram, 0, 1), 9)
  }
})

test('fill draws nothing when w <= 0 or h <= 0', () => {
  const { ram, gpu } = fresh()
  gpu.fill(50, 50, 0, 5, 6)
  gpu.fill(60, 60, 5, 0, 6)
  gpu.fill(60, 60, 5, -1, 6)
  gpu.fill(60, 60, -5, 5, 6)
  assert.equal(countLit(ram), 0)
})

test('fill is clipped to the screen on all four sides', () => {
  const { ram, gpu } = fresh()
  gpu.fill(-5, -5, 8, 8, 1) // top-left: 3 × 3 visible
  gpu.fill(189, 125, 8, 8, 2) // bottom-right: 3 × 3 visible
  gpu.fill(-5, 125, 8, 8, 3) // bottom-left
  gpu.fill(189, -5, 8, 8, 4) // top-right
  assert.deepEqual(grab(ram, 0, 0, 4, 4), ['111.', '111.', '111.', '....'])
  assert.deepEqual(grab(ram, 188, 124, 4, 4), ['....', '.222', '.222', '.222'])
  assert.deepEqual(grab(ram, 0, 124, 4, 4), ['....', '333.', '333.', '333.'])
  assert.deepEqual(grab(ram, 188, 0, 4, 4), ['.444', '.444', '.444', '....'])
  assert.equal(countLit(ram), 36)
  assert.equal(ram[MEM.SPRITES], 0)
})

test('fill is clipped to the clip rectangle on all four sides, with the camera applied first', () => {
  const { ram, gpu } = fresh()
  gpu.camera(100, 200)
  gpu.clip(10, 20, 6, 4) // screen x 10…15, y 20…23
  gpu.fill(100, 200, 192, 128, 7) // the whole visible screen in world space
  assert.equal(countLit(ram), 24)
  assert.deepEqual(grab(ram, 9, 19, 8, 6), ['........', '.777777.', '.777777.', '.777777.', '.777777.', '........'])
})

test('fill: huge rectangles cover exactly the visible part', () => {
  const { ram, gpu } = fresh()
  gpu.fill(-30000, -30000, 30004, 30004, 2)
  assert.equal(px(ram, 3, 3), 2)
  assert.equal(px(ram, 4, 3), 0)
  assert.equal(px(ram, 3, 4), 0)
  assert.equal(countLit(ram), 16)
  gpu.fill(190, 126, 30000, 30000, 3)
  assert.equal(px(ram, 190, 126), 3)
  assert.equal(px(ram, 191, 127), 3)
  assert.equal(px(ram, 189, 127), 0)
  assert.equal(countLit(ram), 20)
  gpu.fill(-32768, -32768, 32767, 32767, 4) // ends at −2: nothing visible
  assert.equal(countLit(ram), 20)
  gpu.fill(-30000, -30000, 32767, 32767, 5) // covers everything
  assert.equal(px(ram, 0, 0), 5)
  assert.equal(px(ram, 191, 127), 5)
})

test('fill: position and size are clamped to the coordinate range', () => {
  const { ram, gpu } = fresh()
  // w clamps to 32767, so the rectangle spans −32768 … −2 and never reaches the screen
  gpu.fill(-32768, 0, 70000, 5, 6)
  assert.equal(countLit(ram), 0)
  // x clamps to −32768; −32768 + 32767 = −1, still off screen
  gpu.fill(-90000, 0, 32767, 5, 6)
  assert.equal(countLit(ram), 0)
  gpu.camera(-32768 + 10, 0)
  gpu.fill(-90000, 3, 4, 1, 6) // clamps to x = −32768 → screen x = −10
  assert.equal(countLit(ram), 0)
  gpu.fill(-90000, 3, 12, 1, 6) // screen x −10 … 1
  assert.deepEqual(lit(ram), ['0,3:6', '1,3:6'])
})

test('fill uses the remapped colour', () => {
  const { ram, gpu } = fresh()
  gpu.remap(5, 10)
  gpu.fill(0, 0, 3, 1, 0x25)
  assert.deepEqual(lit(ram), ['0,0:10', '1,0:10', '2,0:10'])
})

// ------------------------------------------------------------------------ rect

test('rect draws the one-pixel outline of the fill rectangle', () => {
  const { ram, gpu } = fresh()
  gpu.rect(10, 10, 5, 4, 6)
  assert.deepEqual(grab(ram, 9, 9, 7, 6), ['.......', '.66666.', '.6...6.', '.6...6.', '.66666.', '.......'])
  assert.equal(countLit(ram), 14)
})

test('rect: thin rectangles have no interior', () => {
  const shapes = [
    [[30, 30, 1, 1], ['6']],
    [[30, 30, 4, 1], ['6666']],
    [[30, 30, 1, 4], ['6', '6', '6', '6']],
    [[30, 30, 2, 2], ['66', '66']],
    [[30, 30, 4, 2], ['6666', '6666']],
    [[30, 30, 2, 4], ['66', '66', '66', '66']],
    [[30, 30, 3, 3], ['666', '6.6', '666']],
  ]
  for (const [args, rows] of shapes) {
    const { ram, gpu } = fresh()
    gpu.rect(...args, 6)
    assert.deepEqual(grab(ram, 30, 30, args[2], args[3]), rows, `rect(${args})`)
    assert.equal(countLit(ram), rows.join('').replaceAll('.', '').length, `rect(${args}) stray pixels`)
  }
})

test('rect draws nothing when w <= 0 or h <= 0', () => {
  const { ram, gpu } = fresh()
  gpu.rect(50, 50, 0, 5, 6)
  gpu.rect(50, 50, 5, 0, 6)
  gpu.rect(50, 50, -3, 5, 6)
  gpu.rect(50, 50, 5, -3, 6)
  assert.equal(countLit(ram), 0)
})

test('rect is clipped on all four sides', () => {
  const { ram, gpu } = fresh()
  gpu.clip(10, 10, 6, 6) // x 10…15, y 10…15
  gpu.rect(8, 8, 10, 10, 3) // edges at 8 and 17: entirely outside the clip box
  assert.equal(countLit(ram), 0)
  gpu.rect(12, 12, 10, 10, 3) // top-left corner inside
  assert.deepEqual(grab(ram, 10, 10, 6, 6), ['......', '......', '..3333', '..3...', '..3...', '..3...'])
  gpu.clip()
  gpu.clear()
  gpu.clip(10, 10, 6, 6)
  gpu.rect(4, 4, 10, 10, 3) // bottom-right corner inside (edges at 13)
  assert.deepEqual(grab(ram, 10, 10, 6, 6), ['...3..', '...3..', '...3..', '3333..', '......', '......'])
})

test('rect: a huge outline only shows the edges that cross the screen', () => {
  const { ram, gpu } = fresh()
  gpu.rect(-30000, -30000, 30100, 30050, 9) // right edge at x = 99, bottom edge at y = 49
  assert.equal(px(ram, 99, 0), 9)
  assert.equal(px(ram, 99, 49), 9)
  assert.equal(px(ram, 0, 49), 9)
  assert.equal(px(ram, 98, 48), 0)
  assert.equal(px(ram, 100, 49), 0)
  assert.equal(px(ram, 99, 50), 0)
  assert.equal(countLit(ram), 100 + 49)
  gpu.rect(-100, -100, 20000, 20000, 9) // surrounds the screen: no edge visible
  assert.equal(countLit(ram), 149)
})

// ------------------------------------------------------------------------ disc

/** Draw at (20, 20) and return the 9 × 9 area around it. */
function around(method, r, c = 7) {
  const { ram, gpu } = fresh()
  gpu[method](20, 20, r, c)
  return { rows: grab(ram, 16, 16, 9, 9), total: countLit(ram) }
}

test('disc: r < 0 draws nothing, r = 0 one pixel, r = 1 a 3 × 3 block', () => {
  assert.equal(around('disc', -1).total, 0)
  assert.equal(around('disc', -30000).total, 0)
  const r0 = around('disc', 0)
  assert.equal(r0.total, 1)
  assert.equal(r0.rows[4], '....7....')
  const r1 = around('disc', 1) // dx² + dy² <= 2
  assert.deepEqual(r1.rows.slice(3, 6), ['...777...', '...777...', '...777...'])
  assert.equal(r1.total, 9)
})

test('disc: r = 2 and r = 3 follow dx² + dy² <= r² + r exactly', () => {
  assert.deepEqual(around('disc', 2).rows, [
    '.........',
    '.........',
    '...777...',
    '..77777..',
    '..77777..',
    '..77777..',
    '...777...',
    '.........',
    '.........',
  ])
  assert.deepEqual(around('disc', 3).rows, [
    '.........',
    '...777...',
    '..77777..',
    '.7777777.',
    '.7777777.',
    '.7777777.',
    '..77777..',
    '...777...',
    '.........',
  ])
})

test('disc: every radius up to 40 matches the definition', () => {
  for (let r = 0; r <= 40; r++) {
    const { ram, gpu } = fresh()
    gpu.disc(96, 64, r, 5)
    for (let y = 0; y < SCREEN_H; y++) {
      for (let x = 0; x < SCREEN_W; x++) {
        const dx = x - 96
        const dy = y - 64
        const expected = dx * dx + dy * dy <= r * r + r ? 5 : 0
        if (px(ram, x, y) !== expected) assert.fail(`disc r=${r}: pixel (${x}, ${y}) should be ${expected}`)
      }
    }
  }
})

test('disc is clipped on all four sides and by the camera', () => {
  const { ram, gpu } = fresh()
  gpu.camera(1000, 1000)
  gpu.clip(95, 63, 3, 3)
  gpu.disc(1096, 1064, 50, 4)
  assert.equal(countLit(ram), 9)
  assert.deepEqual(grab(ram, 94, 62, 5, 5), ['.....', '.444.', '.444.', '.444.', '.....'])
})

test('disc: a huge disc covers the screen; a huge far-away disc shows its edge', () => {
  const { ram, gpu } = fresh()
  gpu.disc(96, 64, 30000, 3)
  assert.equal(countLit(ram), SCREEN_W * SCREEN_H)
  gpu.clear()
  // centre far to the left: the right-most pixel of row dy = 0 is at dx = r
  gpu.disc(-29900, 64, 30000, 3)
  assert.equal(px(ram, 100, 64), 3)
  assert.equal(px(ram, 101, 64), 0)
  assert.equal(px(ram, 0, 0), 3)
  // dy = 64: dx <= floor(sqrt(30000² + 30000 − 4096)) = 30000 (since 30000² <= that < 30001²)
  assert.equal(px(ram, 100, 0), 3)
  assert.equal(px(ram, 100, 127), 3)
  assert.equal(px(ram, 101, 0), 0)
  gpu.clear()
  gpu.disc(96, 64, 99999, 3) // r clamps to 32767
  assert.equal(countLit(ram), SCREEN_W * SCREEN_H)
})

// ------------------------------------------------------------------------ ring

test('ring: r < 0 draws nothing, r = 0 one pixel, r = 1 a 3 × 3 block without its centre', () => {
  assert.equal(around('ring', -1).total, 0)
  const r0 = around('ring', 0)
  assert.equal(r0.total, 1)
  assert.equal(r0.rows[4], '....7....')
  const r1 = around('ring', 1)
  assert.deepEqual(r1.rows.slice(3, 6), ['...777...', '...7.7...', '...777...'])
  assert.equal(r1.total, 8)
})

test('ring: r = 2 and r = 3 are the disc pixels with a neighbour outside', () => {
  assert.deepEqual(around('ring', 2).rows, [
    '.........',
    '.........',
    '...777...',
    '..7...7..',
    '..7...7..',
    '..7...7..',
    '...777...',
    '.........',
    '.........',
  ])
  assert.deepEqual(around('ring', 3).rows, [
    '.........',
    '...777...',
    '..7...7..',
    '.7.....7.',
    '.7.....7.',
    '.7.....7.',
    '..7...7..',
    '...777...',
    '.........',
  ])
})

test('ring: every radius up to 40 matches the definition', () => {
  for (let r = 0; r <= 40; r++) {
    const { ram, gpu } = fresh()
    gpu.ring(96, 64, r, 5)
    const inside = (dx, dy) => dx * dx + dy * dy <= r * r + r
    for (let y = 0; y < SCREEN_H; y++) {
      for (let x = 0; x < SCREEN_W; x++) {
        const dx = x - 96
        const dy = y - 64
        const edge =
          inside(dx, dy) && (!inside(dx - 1, dy) || !inside(dx + 1, dy) || !inside(dx, dy - 1) || !inside(dx, dy + 1))
        if (px(ram, x, y) !== (edge ? 5 : 0)) assert.fail(`ring r=${r}: pixel (${x}, ${y}) should be ${edge ? 5 : 0}`)
      }
    }
  }
})

test('ring is clipped on all four sides', () => {
  const { ram, gpu } = fresh()
  gpu.clip(18, 18, 5, 5) // the ring of radius 3 at (20, 20) spans 17…23
  gpu.ring(20, 20, 3, 7)
  assert.deepEqual(grab(ram, 16, 16, 9, 9), [
    '.........',
    '.........',
    '..7...7..',
    '.........',
    '.........',
    '.........',
    '..7...7..',
    '.........',
    '.........',
  ])
})

test('ring: a huge ring around the screen draws nothing; its edge is one pixel thick where it crosses', () => {
  const { ram, gpu } = fresh()
  gpu.ring(96, 64, 30000, 3)
  assert.equal(countLit(ram), 0)
  gpu.ring(-29900, 64, 30000, 3)
  // Near dy = 0 the edge of this enormous circle is the vertical run at dx = 30000.
  assert.equal(px(ram, 100, 64), 3)
  assert.equal(px(ram, 99, 64), 0)
  assert.equal(px(ram, 101, 64), 0)
  assert.equal(px(ram, 100, 0), 3)
  assert.equal(px(ram, 100, 127), 3)
  assert.equal(countLit(ram), 128)
})

test('shapes read REMAP at draw time, so a poke works like remap()', () => {
  const { ram, gpu } = fresh()
  ram[REG.REMAP + 2] = 14
  gpu.plot(0, 0, 2)
  gpu.fill(2, 0, 1, 1, 2)
  gpu.rect(4, 0, 1, 1, 2)
  gpu.disc(6, 0, 0, 2)
  gpu.ring(8, 0, 0, 2)
  gpu.line(10, 0, 10, 0, 2)
  assert.deepEqual(lit(ram), ['0,0:14', '2,0:14', '4,0:14', '6,0:14', '8,0:14', '10,0:14'])
  ram[REG.REMAP + 2] = 0xf3 // only the low 4 bits of a remap entry count
  gpu.plot(12, 0, 2)
  assert.equal(px(ram, 12, 0), 3)
})

// ---------------------------------------------- gaps found by mutating gpu.js
// Each of these was caught only by tests/spec/gfx when the matching line of the Gpu
// was broken on purpose (reconcile stage); they pin the same rules down here.

test('point: x and y are clamped, and an off-screen x does not read the neighbouring row', () => {
  // §1: "Coordinate arguments are clamped to the range −32768 … 32767 before use."
  const { ram, gpu } = fresh()
  gpu.plot(10, 20, 9)
  gpu.camera(32767 - 10, 32767 - 20)
  assert.equal(gpu.point(99999, 99999), 9)
  assert.equal(gpu.point(65536 + 32767, 32767), 9)
  assert.equal(gpu.point(32767, 65536 + 32767), 9)
  gpu.camera(0, 0)
  // §2: point "returns the colour at screen position (x − CAMERA_X, y − CAMERA_Y), or 0
  // if that is off screen": x = 192 on row 0 is not x = 0 on row 1, and so on.
  gpu.clear(5)
  assert.equal(gpu.point(192, 0), 0)
  assert.equal(gpu.point(-1, 1), 0)
  assert.equal(gpu.point(192 + 50, 3), 0)
  assert.equal(gpu.point(-192, 127), 0)
})

test('rect, disc and ring: sizes and radii are clamped to the coordinate range', () => {
  // w, h and r are `coord` parameters in src/spec/isa.js, so §1's clamp applies to them
  // (notes/issues/gpu-reconcile.md item 1). 40000 becomes 32767.
  const { ram, gpu } = fresh()
  gpu.rect(-32768, -32768, 40000, 40000, 6) // x and y span −32768 … −2
  gpu.disc(-32768, 0, 40000, 6) // reaches x = −1
  gpu.ring(-32768, 0, 40000, 6)
  gpu.fill(0, -32768, 5, 40000, 6) // y spans −32768 … −2
  assert.equal(countLit(ram), 0)

  gpu.camera(-100, -50) // logical −2 is screen column 98 / row 48
  gpu.rect(-32768, -32768, 40000, 40000, 6)
  assert.equal(px(ram, 98, 0), 6)
  assert.equal(px(ram, 98, 48), 6)
  assert.equal(px(ram, 0, 48), 6)
  assert.equal(countLit(ram), 99 + 48)

  gpu.clear()
  gpu.camera(-100, 0) // the disc's edge column x = −1 is screen column 99
  gpu.ring(-32768, 0, 40000, 6)
  assert.equal(countLit(ram), 128)
  for (let y = 0; y < SCREEN_H; y += 9) assert.equal(px(ram, 99, y), 6)
  gpu.disc(-32768, 0, 40000, 6)
  assert.equal(countLit(ram), 100 * 128)
  assert.equal(px(ram, 100, 64), 0)

  gpu.clear()
  gpu.fill(-100, -32768, 3, 40000, 6) // rows −32768 … −2; nothing on screen rows 0 …
  assert.equal(countLit(ram), 0)
  gpu.camera(-100, -50)
  gpu.fill(-100, -32768, 3, 40000, 6)
  assert.equal(countLit(ram), 3 * 49)
})

test('disc and ring: a shape whose only visible column is the last clip column is drawn', () => {
  // r = 5: dx = −5 is inside for dy² <= 30 − 25, so the leftmost column has |dy| <= 2.
  // r = 3: dx = ±3 is inside for dy² <= 12 − 9, so the end columns have |dy| <= 1.
  const { ram, gpu } = fresh()
  const column191 = ['191,58:7', '191,59:7', '191,60:7', '191,61:7', '191,62:7']
  gpu.ring(191 + 5, 60, 5, 7) // the ring's leftmost column is x = 191
  assert.deepEqual(lit(ram), column191)
  gpu.clear()
  gpu.disc(191 + 5, 60, 5, 7)
  assert.deepEqual(lit(ram), column191)
  gpu.clear()
  gpu.clip(20, 20, 30, 30) // columns 20 … 49
  gpu.ring(49 + 3, 30, 3, 7)
  gpu.ring(20 - 3, 40, 3, 7)
  assert.deepEqual(lit(ram), ['49,29:7', '49,30:7', '49,31:7', '20,39:7', '20,40:7', '20,41:7'])
  gpu.clear()
  gpu.disc(49 + 3, 30, 3, 7)
  gpu.disc(20 - 3, 40, 3, 7)
  assert.deepEqual(lit(ram), ['49,29:7', '49,30:7', '49,31:7', '20,39:7', '20,40:7', '20,41:7'])
})
