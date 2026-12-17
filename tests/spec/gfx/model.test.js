// The reference model must itself be right before anything is compared with it. These
// tests check the model against values worked out by hand from docs/spec/02-graphics.md
// and against the expectations of the architect's golden tests. They never touch Gpu.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SCREEN_W, SCREEN_H, MEM, REG } from '../../../src/spec/memory.js'
import { Model, makeRng, fillRandomBytes, fillRandomNibbles, inDisc, onRing, clamp16 } from './model.js'

const at = (m, x, y) => m.screen[y * SCREEN_W + x]

/** Screen positions that are not colour 0, as "x,y" strings in row order. */
function inked(m) {
  const out = []
  for (let y = 0; y < SCREEN_H; y++) {
    for (let x = 0; x < SCREEN_W; x++) if (at(m, x, y) !== 0) out.push(`${x},${y}`)
  }
  return out
}

const sorted = (points) => points.map(([x, y]) => `${x},${y}`).sort()

/** ASCII art for the model's screen in the box (x0, y0) … size w × h; '#' for non-zero. */
function art(m, x0, y0, w, h) {
  const rows = []
  for (let y = y0; y < y0 + h; y++) {
    let row = ''
    for (let x = x0; x < x0 + w; x++) row += at(m, x, y) ? '#' : '.'
    rows.push(row)
  }
  return rows
}

test('model: pipeline — camera, then clip in screen space, then remap', () => {
  const m = new Model()
  m.put(5, 6, 7)
  assert.equal(at(m, 5, 6), 7)
  m.camera(10, -3)
  m.put(10, -3, 4) // camera maps (10, −3) to screen (0, 0)
  assert.equal(at(m, 0, 0), 4)
  m.clip(0, 0, 4, 4)
  m.put(13, 0, 9) // screen (3, 3): inside
  m.put(14, 0, 9) // screen (4, 3): outside
  assert.equal(at(m, 3, 3), 9)
  assert.equal(at(m, 4, 3), 0)
  m.clip(0, 0, 192, 128)
  m.remap(9, 2)
  m.put(20, 0, 9)
  m.put(21, 0, 0x19) // colour is masked before the lookup
  assert.equal(at(m, 10, 3), 2)
  assert.equal(at(m, 11, 3), 2)
  m.mem[REG.REMAP + 1] = 0xab // a poked table entry is masked after the lookup
  m.put(22, 0, 1)
  assert.equal(at(m, 12, 3), 0xb)
})

test('model: off-screen positions are dropped on all four sides', () => {
  const m = new Model()
  for (const [x, y] of [[-1, 0], [192, 0], [0, -1], [0, 128], [192, 127], [-1, 127], [65536, 0]]) m.put(x, y, 5)
  assert.deepEqual(inked(m), [])
  m.put(191, 127, 5)
  m.put(0, 0, 5)
  assert.deepEqual(inked(m), ['0,0', '191,127'])
})

test('model: packing and poke agree with 01-machine.md §1', () => {
  const m = new Model()
  m.put(10, 20, 7)
  m.put(11, 20, 3)
  m.put(191, 127, 0xf)
  const image = m.image()
  assert.equal(image[20 * 96 + 5], 0x37) // even x low nibble, odd x high nibble
  assert.equal(image[127 * 96 + 95], 0xf0)
  m.poke(2 * 96 + 1, [0xc4]) // row 2, pixels x = 2 and 3
  assert.equal(at(m, 2, 2), 4)
  assert.equal(at(m, 3, 2), 0xc)
  assert.equal(m.image()[2 * 96 + 1], 0xc4)
})

test('model: line follows the pseudocode (hand-traced examples)', () => {
  const cases = [
    // golden test example
    [[0, 10, 4, 12], [[0, 10], [1, 11], [2, 11], [3, 12], [4, 12]]],
    // the same segment drawn backwards visits different pixels
    [[4, 12, 0, 10], [[4, 12], [3, 11], [2, 11], [1, 10], [0, 10]]],
    [[0, 0, 5, 2], [[0, 0], [1, 0], [2, 1], [3, 1], [4, 2], [5, 2]]],
    [[0, 0, 2, 5], [[0, 0], [0, 1], [1, 2], [1, 3], [2, 4], [2, 5]]],
    [[0, 0, 7, 1], [[0, 0], [1, 0], [2, 0], [3, 0], [4, 1], [5, 1], [6, 1], [7, 1]]],
    [[0, 0, 3, 1], [[0, 0], [1, 0], [2, 1], [3, 1]]],
    [[3, 3, 3, 3], [[3, 3]]],
    [[5, 20, 2, 20], [[2, 20], [3, 20], [4, 20], [5, 20]]],
    [[9, 9, 9, 6], [[9, 6], [9, 7], [9, 8], [9, 9]]],
    [[3, 0, 0, 3], [[3, 0], [2, 1], [1, 2], [0, 3]]],
  ]
  for (const [args, points] of cases) {
    const m = new Model()
    m.line(...args, 8)
    assert.deepEqual(inked(m).sort(), sorted(points), `line(${args.join(', ')})`)
  }
})

const DISCS = {
  0: ['#'],
  1: ['###', '###', '###'],
  2: ['.###.', '#####', '#####', '#####', '.###.'],
  3: ['..###..', '.#####.', '#######', '#######', '#######', '.#####.', '..###..'],
  4: [
    '..#####..',
    '.#######.',
    '#########',
    '#########',
    '#########',
    '#########',
    '#########',
    '.#######.',
    '..#####..',
  ],
  5: [
    '...#####...',
    '..#######..',
    '.#########.',
    '###########',
    '###########',
    '###########',
    '###########',
    '###########',
    '.#########.',
    '..#######..',
    '...#####...',
  ],
}

const RINGS = {
  0: ['#'],
  1: ['###', '#.#', '###'],
  2: ['.###.', '#...#', '#...#', '#...#', '.###.'],
  3: ['..###..', '.#...#.', '#.....#', '#.....#', '#.....#', '.#...#.', '..###..'],
  4: [
    '..#####..',
    '.#.....#.',
    '#.......#',
    '#.......#',
    '#.......#',
    '#.......#',
    '#.......#',
    '.#.....#.',
    '..#####..',
  ],
  5: [
    '...#####...',
    '..#.....#..',
    '.#.......#.',
    '#.........#',
    '#.........#',
    '#.........#',
    '#.........#',
    '#.........#',
    '.#.......#.',
    '..#.....#..',
    '...#####...',
  ],
}

test('model: disc and ring match pictures worked out by hand for r = 0 … 5', () => {
  for (let r = 0; r <= 5; r++) {
    const d = new Model()
    d.disc(50, 40, r, 6)
    assert.deepEqual(art(d, 50 - r, 40 - r, 2 * r + 1, 2 * r + 1), DISCS[r], `disc r=${r}`)
    assert.equal(inked(d).length, DISCS[r].join('').split('#').length - 1, `disc r=${r} has no stray pixels`)
    const g = new Model()
    g.ring(50, 40, r, 6)
    assert.deepEqual(art(g, 50 - r, 40 - r, 2 * r + 1, 2 * r + 1), RINGS[r], `ring r=${r}`)
    assert.equal(inked(g).length, RINGS[r].join('').split('#').length - 1, `ring r=${r} has no stray pixels`)
  }
  const none = new Model()
  none.disc(50, 40, -1, 6)
  none.ring(50, 40, -1, 6)
  assert.deepEqual(inked(none), [])
})

test('model: disc inequality at its edge', () => {
  assert.equal(inDisc(2, 1, 2), true) // 5 <= 6
  assert.equal(inDisc(2, 2, 2), false) // 8 > 6
  assert.equal(inDisc(3, 0, 2), false)
  assert.equal(inDisc(0, 0, 0), true)
  assert.equal(inDisc(1, 0, 0), false)
  assert.equal(inDisc(0, 0, -1), false)
  assert.equal(onRing(0, 0, 0), true)
  assert.equal(onRing(0, 0, 1), false)
  assert.equal(onRing(1, 1, 1), true)
})

test('model: fill and rect by hand', () => {
  const m = new Model()
  m.fill(2, 3, 4, 2, 5)
  assert.deepEqual(inked(m), ['2,3', '3,3', '4,3', '5,3', '2,4', '3,4', '4,4', '5,4'])
  const r = new Model()
  r.rect(10, 10, 4, 3, 6)
  assert.deepEqual(art(r, 9, 9, 6, 5), ['......', '.####.', '.#..#.', '.####.', '......'])
  for (const [w, h] of [[0, 5], [5, 0], [-1, 5], [5, -1], [0, 0], [-3, -3]]) {
    const e = new Model()
    e.fill(20, 20, w, h, 7)
    e.rect(60, 60, w, h, 7)
    assert.deepEqual(inked(e), [], `w=${w} h=${h}`)
  }
})

test('model: the "each visible position" shapes equal plain loops over the shape', () => {
  const rng = makeRng(0x51a9e5)
  for (let i = 0; i < 400; i++) {
    const a = new Model()
    const b = new Model()
    const camX = rng.pick([0, 0, rng.int(-40, 40), 32767 - rng.int(0, 191), -32768])
    const camY = rng.pick([0, 0, rng.int(-40, 40), 32767 - rng.int(0, 127), -32768])
    const clip = rng.chance(0.5) ? [0, 0, 192, 128] : [rng.int(-10, 150), rng.int(-10, 100), rng.int(-5, 120), rng.int(-5, 90)]
    for (const m of [a, b]) {
      m.camera(camX, camY)
      m.clip(...clip)
      m.remap(3, 9)
    }
    const x = camX + rng.int(-30, 220)
    const y = camY + rng.int(-30, 160)
    const w = rng.int(-2, 60)
    const h = rng.int(-2, 60)
    const r = rng.int(-2, 40)
    const c = rng.int(1, 15)
    const which = i % 4
    if (which === 0) {
      a.fill(x, y, w, h, c)
      b.fillLoops(x, y, w, h, c)
    } else if (which === 1) {
      a.rect(x, y, w, h, c)
      b.rectLoops(x, y, w, h, c)
    } else if (which === 2) {
      a.disc(x, y, r, c)
      b.discLoops(x, y, r, c)
    } else {
      a.ring(x, y, r, c)
      b.ringLoops(x, y, r, c)
    }
    assert.deepEqual(
      a.screen,
      b.screen,
      `${['fill', 'rect', 'disc', 'ring'][which]} x=${x} y=${y} w=${w} h=${h} r=${r} camera=(${camX},${camY}) clip=${clip}`
    )
  }
})

// The golden tests' sprite 1: sheet pixel (8,0) = 5, (9,0) = 6, (15,7) = 7.
function withSprite1(m) {
  m.poke(0x3004, [0x65])
  m.poke(0x3004 + 64 * 7 + 3, [0x70])
  return m
}

test('model: sprites agree with the golden tests (position, key, flips, blocks)', () => {
  const m = withSprite1(new Model())
  m.clear(2)
  m.sprite(1, 100, 50, 0, 1, 1)
  assert.deepEqual([at(m, 100, 50), at(m, 101, 50), at(m, 102, 50), at(m, 107, 57), at(m, 108, 57)], [5, 6, 2, 7, 2])

  const f = withSprite1(new Model())
  f.sprite(1, 100, 60, 1, 1, 1)
  f.sprite(1, 120, 60, 2, 1, 1)
  f.sprite(1, 140, 60, 3, 1, 1)
  assert.deepEqual([at(f, 107, 60), at(f, 106, 60), at(f, 100, 67)], [5, 6, 7])
  assert.deepEqual([at(f, 120, 67), at(f, 121, 67), at(f, 127, 60)], [5, 6, 7])
  assert.deepEqual([at(f, 147, 67), at(f, 140, 60)], [5, 7])

  const k = withSprite1(new Model())
  k.clear(2)
  k.key(-1)
  k.sprite(1, 100, 70, 0, 1, 1)
  k.key(5)
  k.sprite(1, 100, 90, 0, 1, 1)
  assert.deepEqual([at(k, 102, 70), at(k, 100, 70), at(k, 100, 90), at(k, 101, 90), at(k, 102, 90)], [0, 5, 2, 6, 0])

  const r = withSprite1(new Model())
  r.clear(2)
  r.remap(5, 0)
  r.remap(0, 9)
  r.sprite(1, 10, 10, 0, 1, 1)
  assert.deepEqual([at(r, 10, 10), at(r, 12, 10)], [0, 2])

  const b = withSprite1(new Model())
  b.poke(0x3000, [0x03])
  b.sprite(0, 20, 20, 0, 2, 1)
  b.sprite(0, 20, 40, 1, 2, 1)
  assert.deepEqual([at(b, 20, 20), at(b, 28, 20), at(b, 35, 40), at(b, 27, 40)], [3, 5, 3, 5])
})

test('model: source pixels beyond the sheet edge are not drawn (no wrap)', () => {
  const m = new Model()
  fillRandomNibbles(m.mem.subarray(MEM.SPRITES, MEM.SPRITES + MEM.SPRITES_SIZE), 7)
  m.mem.fill(0xff, MEM.MAP, MEM.MAP + MEM.MAP_SIZE) // what a wrapped read past the bottom would see
  m.key(-1)
  m.clear(0)
  m.remap(0, 1) // make every drawn pixel visible, including colour 0
  for (let c = 1; c < 16; c++) m.remap(c, 1)
  m.sprite(255, 40, 40, 0, 3, 3)
  assert.deepEqual(art(m, 39, 39, 26, 2), ['..........................', '.########.................'])
  assert.equal(inked(m).length, 64)
})

test('model: tile map agrees with the golden tests', () => {
  const m = withSprite1(new Model())
  m.tileSet(0, 0, 1)
  m.tileSet(2, 1, 1)
  m.tileSet(200, 0, 1)
  assert.deepEqual([m.tile(0, 0), m.tile(1, 0), m.tile(-1, 0), m.tile(128, 0)], [1, 0, 0, 0])
  m.flagSet(1, 0x181)
  assert.equal(m.flag(1), 129)
  m.tiles(0, 0, 16, 16, 4, 2, 0)
  assert.deepEqual([at(m, 16, 16), at(m, 17, 16), at(m, 32, 24), at(m, 24, 16)], [5, 6, 5, 0])

  const k = withSprite1(new Model())
  k.poke(0x3008, [0x04])
  k.tileSet(0, 0, 1)
  k.tileSet(1, 0, 2)
  k.flagSet(1, 1)
  k.flagSet(2, 2)
  k.tiles(0, 0, 0, 0, 2, 1, 2)
  k.tiles(0, 0, 0, 20, 2, 1, 1)
  k.tiles(0, 0, 0, 40, 2, 1, 4)
  assert.deepEqual([at(k, 0, 0), at(k, 8, 0), at(k, 0, 20), at(k, 8, 20), at(k, 0, 40), at(k, 8, 40)], [0, 4, 5, 0, 0, 0])
})

test('model: clip is the intersection with the screen (hand-computed rows)', () => {
  const rows = [
    [[0, 0, 192, 128], [0, 0, 192, 128]],
    [[10, 20, 30, 40], [10, 20, 30, 40]],
    [[-10, 120, 50, 50], [0, 120, 40, 8]],
    [[-10, -10, 5, 5], [0, 0, 0, 0]],
    [[190, 126, 100, 100], [190, 126, 2, 2]],
    [[300, 300, 10, 10], [192, 128, 0, 0]],
    [[50, 50, -10, -10], [50, 50, 0, 0]],
    [[-5, -5, 10, 10], [0, 0, 5, 5]],
  ]
  for (const [args, bytes] of rows) {
    const m = new Model()
    m.clip(...args)
    assert.deepEqual([m.clipX, m.clipY, m.clipW, m.clipH], bytes, `clip(${args.join(', ')})`)
  }
})

test('model: state registers', () => {
  const m = new Model()
  m.camera(-2, 300)
  assert.deepEqual([...m.mem.slice(0x7142, 0x7146)], [0xfe, 0xff, 300 & 255, 300 >> 8])
  assert.deepEqual([m.camX, m.camY], [-2, 300])
  m.camera(99999, -99999)
  assert.deepEqual([m.camX, m.camY], [32767, -32768])
  m.remap(3, 12)
  assert.equal(m.mem[0x7133], 12)
  m.remap(-1, 0)
  assert.equal(m.mem[0x7133], 3)
  m.key(-1)
  assert.equal(m.mem[0x7140], 0xff)
  m.key(21)
  assert.equal(m.mem[0x7140], 5)
  m.palette(1, 255, 0, 128)
  assert.deepEqual([...m.mem.slice(0x7103, 0x7106)], [255, 0, 128])
  m.palette(-1, 0, 0, 0)
  assert.deepEqual([...m.mem.slice(0x7103, 0x7106)], [0x2b, 0x21, 0x40])
  assert.equal(clamp16(32768), 32767)
  assert.equal(clamp16(-32769), -32768)
})

test('model: print — pen, newline, unknown codes and glyph bit order (with a tiny test font)', () => {
  const font = new Uint8Array(95 * 8)
  font[('A'.charCodeAt(0) - 32) * 8 + 0] = 0b100000 // top-left pixel of the cell
  font[('A'.charCodeAt(0) - 32) * 8 + 6] = 0b000010 // column 4, row 6
  font[('B'.charCodeAt(0) - 32) * 8 + 1] = 0b010000 // column 1, row 1
  const m = new Model(font)
  assert.equal(m.print('AB', 10, 20, 7), 22)
  assert.deepEqual(inked(m), ['10,20', '17,21', '14,26'])
  assert.equal(m.print('', 9, 0, 7), 9)
  assert.equal(m.print('AB\nC', 5, 70, 7), 11)
  assert.equal(at(m, 5, 70), 7)
  const n = new Model(font)
  // newline, then five characters: A, three codes outside 32–126 (spaces), A
  assert.equal(n.print('\nA\x01\x7f\xffA', 30, 40, 3), 30 + 5 * 6)
  assert.deepEqual(inked(n), ['30,48', '54,48', '34,54', '58,54'])
})

test('model: seeded generators are repeatable', () => {
  const a = makeRng(42)
  const b = makeRng(42)
  for (let i = 0; i < 100; i++) assert.equal(a.next(), b.next())
  const r = makeRng(7)
  for (let i = 0; i < 2000; i++) {
    const v = r.int(-5, 5)
    assert.ok(v >= -5 && v <= 5)
    const wide = r.int(-2147483648, 2147483647)
    assert.ok(wide >= -2147483648 && wide <= 2147483647 && Number.isInteger(wide))
  }
  assert.deepEqual(fillRandomBytes(new Uint8Array(64), 9, 0.3), fillRandomBytes(new Uint8Array(64), 9, 0.3))
  assert.notDeepEqual(fillRandomBytes(new Uint8Array(64), 9), fillRandomBytes(new Uint8Array(64), 10))
})
