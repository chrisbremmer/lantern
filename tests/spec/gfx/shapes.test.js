// Black-box tests of line, fill, rect, disc and ring (docs/spec/02-graphics.md §2).
// Expected pixels are worked out by hand from the spec; every test checks the whole
// screen, so a stray pixel anywhere fails it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MEM } from '../../../src/spec/memory.js'
import { fresh, pixel, expectScreen, picture, inked, agree, call } from './harness.js'

const sorted = (points) => points.map(([x, y]) => `${x},${y}`).sort()

// ---- line ---------------------------------------------------------------------------------

test('line: exact pixels of hand-traced lines, including direction', () => {
  const cases = [
    [[0, 10, 4, 12], [[0, 10], [1, 11], [2, 11], [3, 12], [4, 12]]],
    // drawn the other way round the algorithm picks different pixels — end points must not be swapped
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
    const { ram, gpu } = fresh()
    gpu.line(...args, 8)
    assert.deepEqual(inked(ram).sort(), sorted(points), `line(${args.join(', ')}, 8)`)
    for (const [x, y] of points) assert.equal(pixel(ram, x, y), 8)
  }
})

test('line: the same traces hold anywhere on screen and under a camera', () => {
  // (0,10) → (4,12) moved by (100, 50), drawn with camera (−20, 7)
  const { ram, gpu } = fresh()
  gpu.camera(-20, 7)
  gpu.line(100, 60, 104, 62, 3)
  const screen = [[0, 10], [1, 11], [2, 11], [3, 12], [4, 12]].map(([x, y]) => [x + 100 + 20, y + 50 - 7])
  assert.deepEqual(inked(ram).sort(), sorted(screen))
})

test('line: horizontal, vertical and diagonal lines cover exactly their pixels', () => {
  {
    const { ram, gpu } = fresh()
    gpu.line(0, 0, 191, 0, 5)
    gpu.line(191, 127, 0, 127, 6)
    gpu.line(0, 1, 0, 126, 7)
    gpu.line(191, 126, 191, 1, 8)
    expectScreen(ram, (x, y) => (y === 0 ? 5 : y === 127 ? 6 : x === 0 ? 7 : x === 191 ? 8 : 0), 'a frame of four lines')
  }
  {
    const { ram, gpu } = fresh()
    gpu.line(0, 0, 127, 127, 4)
    expectScreen(ram, (x, y) => (x === y ? 4 : 0), 'line(0, 0, 127, 127)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.line(127, 0, 0, 127, 4)
    expectScreen(ram, (x, y) => (x + y === 127 ? 4 : 0), 'line(127, 0, 0, 127)')
  }
})

test('line: parts off the screen are dropped, the rest is unchanged', () => {
  {
    const { ram, gpu } = fresh()
    gpu.line(-1000, -1000, 1000, 1000, 4)
    expectScreen(ram, (x, y) => (x === y ? 4 : 0), 'line(-1000, -1000, 1000, 1000)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.line(-32768, 64, 32767, 64, 9)
    gpu.line(96, 32767, 96, -32768, 2)
    expectScreen(ram, (x, y) => (x === 96 ? 2 : y === 64 ? 9 : 0), 'two lines across the whole 16-bit range')
  }
  {
    const { ram, gpu } = fresh()
    gpu.line(-5, 200, 300, 200, 9) // entirely below the screen
    gpu.line(-10, -10, -1, 127, 9) // entirely left of it
    assert.deepEqual(inked(ram), [])
  }
})

test('line: goes through clip and remap', () => {
  const { ram, gpu } = fresh()
  gpu.clip(10, 0, 20, 128)
  gpu.remap(3, 11)
  gpu.line(0, 5, 191, 5, 3)
  expectScreen(ram, (x, y) => (y === 5 && x >= 10 && x < 30 ? 11 : 0), 'line under clip(10, 0, 20, 128) and remap(3, 11)')
})

test('line: long shallow and steep lines match the spec algorithm pixel for pixel', () => {
  agree([call('line', 0, 0, 191, 127, 5)])
  agree([call('line', 191, 127, 0, 0, 5)])
  agree([call('line', 191, 0, 0, 127, 5)])
  agree([call('line', 0, 127, 191, 0, 5)])
  agree([call('line', 3, 0, 5, 127, 5)])
  agree([call('line', 5, 127, 3, 0, 5)])
  agree([call('line', 0, 3, 191, 5, 5)])
  agree([call('line', 191, 5, 0, 3, 5)])
  agree([call('line', -300, 17, 500, 90, 5)])
  agree([call('line', 500, 90, -300, 17, 5)])
  agree([call('line', -32768, -32768, 32767, 32767, 5)])
  agree([call('line', -32768, 0, 32767, 127, 5)])
  agree([call('line', 32767, 0, -32768, 127, 5)])
  agree([call('line', 10, -32768, 180, 32767, 5)])
})

// ---- fill ---------------------------------------------------------------------------------

test('fill: covers x … x+w−1, y … y+h−1 and nothing else', () => {
  const { ram, gpu } = fresh()
  gpu.fill(2, 3, 4, 2, 5)
  expectScreen(ram, (x, y) => (x >= 2 && x <= 5 && y >= 3 && y <= 4 ? 5 : 0), 'fill(2, 3, 4, 2, 5)')
  gpu.fill(100, 100, 1, 1, 6)
  gpu.fill(191, 127, 1, 1, 7)
  assert.equal(pixel(ram, 100, 100), 6)
  assert.equal(pixel(ram, 191, 127), 7)
  assert.equal(inked(ram).length, 8 + 2)
})

test('fill: zero and negative sizes draw nothing (a negative size is not a rectangle the other way)', () => {
  const sizes = [[0, 5], [5, 0], [0, 0], [-1, 5], [5, -1], [-5, -5], [-32768, 10], [10, -32768], [0, 32767], [32767, 0]]
  for (const [w, h] of sizes) {
    const { ram, gpu } = fresh()
    gpu.fill(50, 50, w, h, 6)
    assert.deepEqual(inked(ram), [], `fill(50, 50, ${w}, ${h}, 6)`)
  }
})

test('fill: is cut at the screen edges', () => {
  {
    const { ram, gpu } = fresh()
    gpu.fill(-3, -2, 5, 4, 5) // x −3…1, y −2…1
    expectScreen(ram, (x, y) => (x <= 1 && y <= 1 ? 5 : 0), 'fill(-3, -2, 5, 4, 5)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.fill(190, 126, 30000, 30000, 3)
    expectScreen(ram, (x, y) => (x >= 190 && y >= 126 ? 3 : 0), 'fill(190, 126, 30000, 30000, 3)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.fill(-30000, -30000, 30004, 30004, 2)
    expectScreen(ram, (x, y) => (x <= 3 && y <= 3 ? 2 : 0), 'fill(-30000, -30000, 30004, 30004, 2)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.fill(-5, -5, 1000, 1000, 9)
    expectScreen(ram, () => 9, 'fill(-5, -5, 1000, 1000, 9)')
    gpu.fill(0, 0, 192, 128, 4)
    expectScreen(ram, () => 4, 'fill(0, 0, 192, 128, 4)')
  }
  {
    const { ram, gpu } = fresh()
    const before = ram.slice()
    gpu.fill(192, 0, 50, 50, 5)
    gpu.fill(0, 128, 50, 50, 5)
    gpu.fill(-50, 0, 50, 50, 5) // ends at x = −1
    gpu.fill(0, -50, 50, 50, 5)
    gpu.fill(-32768, -32768, 32767, 32767, 5) // ends at −2
    assert.equal(Buffer.compare(ram, before), 0, 'rectangles that miss the screen change nothing')
  }
})

test('fill: odd edges keep the neighbouring pixel of a shared byte', () => {
  const { ram, gpu } = fresh()
  gpu.clear(0xa)
  gpu.fill(1, 0, 3, 1, 5) // pixels 1, 2, 3 of row 0
  assert.deepEqual([ram[0], ram[1], ram[2]], [0x5a, 0x55, 0xaa])
  gpu.fill(4, 1, 3, 1, 6) // pixels 4, 5, 6 of row 1
  assert.deepEqual([ram[96 + 1], ram[96 + 2], ram[96 + 3], ram[96 + 4]], [0xaa, 0x66, 0xa6, 0xaa])
})

test('fill: camera, clip and remap', () => {
  const { ram, gpu } = fresh()
  gpu.camera(100, 50)
  gpu.clip(10, 10, 5, 5)
  gpu.remap(2, 13)
  gpu.fill(105, 55, 8, 100, 2) // screen x 5…12, y 5…
  expectScreen(ram, (x, y) => (x >= 10 && x <= 12 && y >= 10 && y <= 14 ? 13 : 0), 'fill under camera, clip and remap')
})

// ---- rect ---------------------------------------------------------------------------------

test('rect: one-pixel outline of the fill rectangle', () => {
  const { ram, gpu } = fresh()
  gpu.rect(10, 10, 4, 3, 6)
  expectScreen(
    ram,
    picture(
      `####
       #..#
       ####`,
      10,
      10,
      6
    ),
    'rect(10, 10, 4, 3, 6)'
  )
})

test('rect: thin and tiny rectangles', () => {
  const cases = [
    [[1, 1], ['#']],
    [[2, 2], ['##', '##']],
    [[1, 5], ['#', '#', '#', '#', '#']],
    [[5, 1], ['#####']],
    [[2, 5], ['##', '##', '##', '##', '##']],
    [[5, 2], ['#####', '#####']],
    [[3, 3], ['###', '#.#', '###']],
    [[6, 4], ['######', '#....#', '#....#', '######']],
  ]
  for (const [[w, h], rows] of cases) {
    const { ram, gpu } = fresh()
    gpu.rect(40, 30, w, h, 7)
    expectScreen(ram, picture(rows.join('\n'), 40, 30, 7), `rect(40, 30, ${w}, ${h}, 7)`)
  }
})

test('rect: zero and negative sizes draw nothing', () => {
  for (const [w, h] of [[0, 5], [5, 0], [0, 0], [-1, 5], [5, -1], [-5, -5], [-32768, 3], [1, 0], [0, 1]]) {
    const { ram, gpu } = fresh()
    gpu.rect(50, 50, w, h, 6)
    assert.deepEqual(inked(ram), [], `rect(50, 50, ${w}, ${h}, 6)`)
  }
})

test('rect: the outline is clipped, not re-drawn along the screen or clip edge', () => {
  {
    // edges at x = −2 and 3, y = −2 and 3: only the right and bottom edges show
    const { ram, gpu } = fresh()
    gpu.rect(-2, -2, 6, 6, 5)
    expectScreen(ram, (x, y) => ((x === 3 && y <= 3) || (y === 3 && x <= 3) ? 5 : 0), 'rect(-2, -2, 6, 6, 5)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.rect(-1, -1, 194, 130, 5) // the outline runs just outside the screen
    gpu.rect(-10000, -10000, 20000, 20000, 5)
    assert.deepEqual(inked(ram), [], 'a rectangle that encloses the screen shows nothing')
  }
  {
    const { ram, gpu } = fresh()
    gpu.rect(0, 0, 192, 128, 5)
    expectScreen(ram, (x, y) => (x === 0 || x === 191 || y === 0 || y === 127 ? 5 : 0), 'rect(0, 0, 192, 128, 5)')
  }
  {
    // top edge y = 10 and bottom edge y = 14 cross the screen; the sides are far away
    const { ram, gpu } = fresh()
    gpu.rect(-10000, 10, 20000, 5, 5)
    expectScreen(ram, (x, y) => (y === 10 || y === 14 ? 5 : 0), 'rect(-10000, 10, 20000, 5, 5)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.rect(96, -10000, 3, 20000, 5)
    expectScreen(ram, (x) => (x === 96 || x === 98 ? 5 : 0), 'rect(96, -10000, 3, 20000, 5)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.clip(0, 0, 10, 10)
    gpu.rect(5, 5, 20, 20, 5)
    expectScreen(ram, (x, y) => (x < 10 && y < 10 && ((y === 5 && x >= 5) || (x === 5 && y >= 5)) ? 5 : 0), 'rect(5, 5, 20, 20) under clip(0, 0, 10, 10)')
  }
})

test('rect: far corner at the 16-bit limit', () => {
  // x … x + w − 1 = −32575 … 191 and y … y + h − 1 = −32639 … 127: the right and bottom
  // edges are the last column and row of the screen.
  const { ram, gpu } = fresh()
  gpu.rect(-32575, -32639, 32767, 32767, 4)
  expectScreen(ram, (x, y) => (x === 191 || y === 127 ? 4 : 0), 'rect(-32575, -32639, 32767, 32767, 4)')
})

// ---- disc and ring ------------------------------------------------------------------------

const DISCS = {
  0: `#`,
  1: `###
      ###
      ###`,
  2: `.###.
      #####
      #####
      #####
      .###.`,
  3: `..###..
      .#####.
      #######
      #######
      #######
      .#####.
      ..###..`,
  4: `..#####..
      .#######.
      #########
      #########
      #########
      #########
      #########
      .#######.
      ..#####..`,
  5: `...#####...
      ..#######..
      .#########.
      ###########
      ###########
      ###########
      ###########
      ###########
      .#########.
      ..#######..
      ...#####...`,
}

const RINGS = {
  0: `#`,
  1: `###
      #.#
      ###`,
  2: `.###.
      #...#
      #...#
      #...#
      .###.`,
  3: `..###..
      .#...#.
      #.....#
      #.....#
      #.....#
      .#...#.
      ..###..`,
  4: `..#####..
      .#.....#.
      #.......#
      #.......#
      #.......#
      #.......#
      #.......#
      .#.....#.
      ..#####..`,
  5: `...#####...
      ..#.....#..
      .#.......#.
      #.........#
      #.........#
      #.........#
      #.........#
      #.........#
      .#.......#.
      ..#.....#..
      ...#####...`,
}

test('disc: dx² + dy² <= r² + r, for r = 0 … 5', () => {
  for (let r = 0; r <= 5; r++) {
    const { ram, gpu } = fresh()
    gpu.clear(1)
    gpu.disc(60, 40, r, 7)
    expectScreen(ram, picture(DISCS[r], 60 - r, 40 - r, 7, 1), `disc(60, 40, ${r}, 7)`)
  }
})

test('ring: disc pixels with an orthogonal neighbour outside the disc, for r = 0 … 5', () => {
  for (let r = 0; r <= 5; r++) {
    const { ram, gpu } = fresh()
    gpu.clear(1)
    gpu.ring(60, 40, r, 7)
    expectScreen(ram, picture(RINGS[r], 60 - r, 40 - r, 7, 1), `ring(60, 40, ${r}, 7)`)
  }
})

test('disc and ring: a negative radius draws nothing', () => {
  for (const r of [-1, -2, -100, -32768]) {
    const { ram, gpu } = fresh()
    gpu.disc(60, 40, r, 7)
    gpu.ring(100, 40, r, 7)
    assert.deepEqual(inked(ram), [], `r = ${r}`)
  }
})

test('disc and ring: cut by the screen corner', () => {
  {
    const { ram, gpu } = fresh()
    gpu.disc(0, 0, 2, 7) // the lower-right quarter of the r = 2 picture
    expectScreen(ram, picture('###\n###\n##.', 0, 0, 7), 'disc(0, 0, 2, 7)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.ring(0, 0, 2, 7)
    // "outside the disc" is about the shape, not the screen: the pixels along the
    // screen edge are interior pixels and stay undrawn
    expectScreen(ram, picture('..#\n..#\n##.', 0, 0, 7), 'ring(0, 0, 2, 7)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.disc(191, 127, 3, 7) // upper-left quarter of the r = 3 picture
    expectScreen(ram, picture('..##\n.###\n####\n####', 188, 124, 7), 'disc(191, 127, 3, 7)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.ring(191, 127, 3, 7)
    expectScreen(ram, picture('..##\n.#..\n#...\n#...', 188, 124, 7), 'ring(191, 127, 3, 7)')
  }
})

test('ring: the clip rectangle does not create an outline either', () => {
  const { ram, gpu } = fresh()
  gpu.clip(60, 0, 132, 128) // keeps the right half of a ring centred on x = 60
  gpu.ring(60, 40, 3, 7)
  // columns dx = 0 … 3 of the r = 3 ring picture
  expectScreen(ram, picture('##..\n..#.\n...#\n...#\n...#\n..#.\n##..', 60, 37, 7), 'ring(60, 40, 3) under clip(60, 0, 132, 128)')
})

test('disc: big discs — the edge is exactly where the inequality puts it', () => {
  // centre (−1000, 64), r = 1010: r² + r = 1,021,110.
  // On row 64 (dy = 0) dx <= 1010, so x <= 10.
  // On row 0 (dy = −64) dx² <= 1,021,110 − 4,096 = 1,017,014, so dx <= 1008 and x <= 8.
  const { ram, gpu } = fresh()
  gpu.disc(-1000, 64, 1010, 7)
  assert.equal(pixel(ram, 10, 64), 7)
  assert.equal(pixel(ram, 11, 64), 0)
  assert.equal(pixel(ram, 8, 0), 7)
  assert.equal(pixel(ram, 9, 0), 0)
  assert.equal(pixel(ram, 0, 0), 7)
  agree([call('disc', -1000, 64, 1010, 7)])
  agree([call('ring', -1000, 64, 1010, 7)])
})

test('disc and ring: a disc that swallows the screen; its ring shows nothing', () => {
  const { ram, gpu } = fresh()
  gpu.disc(96, 64, 300, 3)
  expectScreen(ram, () => 3, 'disc(96, 64, 300, 3)')
  gpu.ring(96, 64, 300, 9)
  expectScreen(ram, () => 3, 'ring(96, 64, 300, 9) lies entirely off screen')
  gpu.disc(96, 64, 32767, 5)
  expectScreen(ram, () => 5, 'disc(96, 64, 32767, 5)')
  gpu.ring(96, 64, 32767, 9)
  expectScreen(ram, () => 5, 'ring(96, 64, 32767, 9)')
})

test('disc and ring: far-away shapes draw nothing (no overflow in dx² + dy²)', () => {
  // The centre is 65,344 pixels left of the screen and the radius is 32,767, so the disc
  // ends 32,577 pixels short. dx² is about 4.27e9 here, which does not fit in 32 bits.
  const { ram, gpu } = fresh()
  gpu.camera(32576, 0)
  gpu.disc(-32768, 64, 32767, 7)
  gpu.ring(-32768, 64, 32767, 7)
  assert.deepEqual(inked(ram), [], 'disc/ring(-32768, 64, 32767) with camera(32576, 0)')
  gpu.camera(32576, 32640)
  gpu.disc(-32768, -32768, 32767, 7)
  gpu.ring(-32768, -32768, 32767, 7)
  assert.deepEqual(inked(ram), [], 'disc/ring(-32768, -32768, 32767) with camera(32576, 32640)')
})

test('disc and ring: radius 32767 with the edge on screen', () => {
  // centre (−32768 + 191 … ) is chosen so that the right-hand edge crosses the screen
  agree([call('disc', -32700, 64, 32767, 7)])
  agree([call('ring', -32700, 64, 32767, 7)])
  agree([call('camera', 32767 - 100, 32767 - 60), call('disc', 0, 32767, 32767, 7)])
  agree([call('camera', 32767 - 100, 32767 - 60), call('ring', 0, 32767, 32767, 7)])
  agree([call('camera', -32768, -32768), call('disc', 32767, 32767, 32767, 7)])
})

test('disc and ring: camera, clip and remap', () => {
  const { ram, gpu } = fresh()
  gpu.camera(-10, -10)
  gpu.clip(0, 0, 51, 128)
  gpu.remap(7, 12)
  gpu.disc(40, 30, 2, 7) // screen centre (50, 40); the clip keeps x <= 50
  expectScreen(ram, picture('.##\n###\n###\n###\n.##', 48, 38, 12), 'disc under camera(-10, -10), clip(0, 0, 51, 128), remap(7, 12)')
})

test('shapes do not write outside VRAM', () => {
  const { ram, gpu } = fresh()
  ram.fill(0x99, MEM.VRAM_SIZE)
  gpu.reset()
  const before = ram.slice(MEM.VRAM_SIZE)
  gpu.fill(-10, 120, 400, 400, 5)
  gpu.rect(-10, 100, 400, 400, 5)
  gpu.disc(96, 127, 50, 5)
  gpu.ring(96, 127, 50, 5)
  gpu.line(0, 0, 300, 300, 5)
  gpu.line(100, 100, 100, 5000, 5)
  assert.equal(Buffer.compare(ram.subarray(MEM.VRAM_SIZE), before), 0)
})
