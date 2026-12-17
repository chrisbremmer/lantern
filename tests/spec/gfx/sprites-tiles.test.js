// Black-box tests of sprite(), tiles(), tile(), tileSet(), flag() and flagSet()
// (docs/spec/02-graphics.md §3 and §4; memory layout from 01-machine.md §1).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MEM, REG, SHEET_W, SHEET_H, MAP_W, MAP_H } from '../../../src/spec/memory.js'
import { fresh, pixel, expectScreen, inked, agree, call, poke, pokeKey, pokeCamera, pokeClip, randomPixels, randomBytes } from './harness.js'

const INT_MAX = 2147483647
const INT_MIN = -2147483648

/** Set one sheet pixel (two pixels per byte, even x in the low nibble). */
function setSheet(ram, sx, sy, c) {
  const a = MEM.SPRITES + sy * 64 + (sx >> 1)
  ram[a] = sx & 1 ? (ram[a] & 0x0f) | (c << 4) : (ram[a] & 0xf0) | c
}

/** A sheet with no transparent (0) pixel and no symmetry: colour 1 … 15 from position. */
const inkAt = (sx, sy) => 1 + ((sx * 7 + sy * 11 + (sx >> 3) * 3 + (sy >> 3) * 5) % 15)

function paintSheet(ram) {
  for (let sy = 0; sy < SHEET_H; sy++) {
    for (let sx = 0; sx < SHEET_W; sx++) setSheet(ram, sx, sy, inkAt(sx, sy))
  }
}

const mapAddr = (mx, my) => MEM.MAP + my * MAP_W + mx

// ---- sprite: where the pixels come from -----------------------------------------------------

test('sprite: sprite n comes from sheet pixels ((n % 16)·8, (n >> 4)·8), for all 256 sprites', () => {
  const { ram, gpu } = fresh()
  // one marker pixel per sprite; position and colour together identify n
  const marker = (n) => ({ lx: n & 7, ly: (n >> 3) & 7, c: (n >> 6) + 1 })
  for (let n = 0; n < 256; n++) {
    const { lx, ly, c } = marker(n)
    setSheet(ram, (n % 16) * 8 + lx, (n >> 4) * 8 + ly, c)
  }
  for (let n = 0; n < 256; n++) {
    const { lx, ly, c } = marker(n)
    gpu.clear(0)
    gpu.sprite(n, 20, 30, 0, 1, 1)
    assert.deepEqual(inked(ram), [`${20 + lx},${30 + ly}`], `sprite(${n}, 20, 30) should draw only its marker pixel`)
    assert.equal(pixel(ram, 20 + lx, 30 + ly), c, `sprite ${n} marker colour`)
  }
})

test('sprite: n is taken & 255', () => {
  const cases = [[256 + 5, 5], [-1, 255], [-256, 0], [0x1234, 0x34], [511, 255], [INT_MIN, 0], [INT_MAX, 255], [-251, 5]]
  for (const [n, same] of cases) {
    const a = fresh()
    const b = fresh()
    paintSheet(a.ram)
    paintSheet(b.ram)
    a.gpu.sprite(n, 40, 40, 0, 1, 1)
    b.gpu.sprite(same, 40, 40, 0, 1, 1)
    assert.equal(Buffer.compare(a.ram, b.ram), 0, `sprite(${n}) must draw sprite ${same}`)
    expectScreen(
      a.ram,
      (x, y) => (x >= 40 && x < 48 && y >= 40 && y < 48 ? inkAt((same % 16) * 8 + x - 40, (same >> 4) * 8 + y - 40) : 0),
      `sprite(${n}, 40, 40)`
    )
  }
})

test('sprite: all 64 pixels land at (x + i, y + j); nothing else is drawn', () => {
  const { ram, gpu } = fresh()
  paintSheet(ram)
  gpu.clear(0)
  gpu.sprite(37, 51, 60, 0, 1, 1) // sprite 37: sheet (40, 16); odd x on purpose
  expectScreen(ram, (x, y) => (x >= 51 && x < 59 && y >= 60 && y < 68 ? inkAt(40 + x - 51, 16 + y - 60) : 0), 'sprite(37, 51, 60)')
})

test('sprite: flip bit 0 mirrors horizontally, bit 1 vertically; other bits are ignored', () => {
  for (const flip of [0, 1, 2, 3, 4, 5, 6, 7, -1, -2, 0x102, 0x101, 256]) {
    const { ram, gpu } = fresh()
    paintSheet(ram)
    gpu.sprite(37, 50, 60, flip, 1, 1)
    expectScreen(
      ram,
      (x, y) => {
        if (x < 50 || x >= 58 || y < 60 || y >= 68) return 0
        const i = flip & 1 ? 7 - (x - 50) : x - 50
        const j = flip & 2 ? 7 - (y - 60) : y - 60
        return inkAt(40 + i, 16 + j)
      },
      `sprite(37, 50, 60, ${flip})`
    )
  }
})

test('sprite: a w × h block copies an 8w × 8h piece of the sheet, and flips mirror the whole block', () => {
  for (const flip of [0, 1, 2, 3]) {
    const { ram, gpu } = fresh()
    paintSheet(ram)
    gpu.sprite(18, 30, 20, flip, 3, 2) // sprite 18: sheet (16, 8); block is 24 × 16
    expectScreen(
      ram,
      (x, y) => {
        if (x < 30 || x >= 54 || y < 20 || y >= 36) return 0
        const i = flip & 1 ? 23 - (x - 30) : x - 30
        const j = flip & 2 ? 15 - (y - 20) : y - 20
        return inkAt(16 + i, 8 + j)
      },
      `sprite(18, 30, 20, ${flip}, 3, 2)`
    )
  }
})

test('sprite: w <= 0 or h <= 0 draws nothing', () => {
  for (const [w, h] of [[0, 1], [1, 0], [0, 0], [-1, 1], [1, -1], [-3, -3], [INT_MIN, 1], [1, INT_MIN], [0, 5], [5, 0]]) {
    for (const flip of [0, 3]) {
      const { ram, gpu } = fresh()
      paintSheet(ram)
      gpu.sprite(18, 30, 20, flip, w, h)
      assert.deepEqual(inked(ram), [], `sprite(18, 30, 20, ${flip}, ${w}, ${h})`)
    }
  }
})

// ---- sprite: the sheet edge -------------------------------------------------------------------

/** Paint the sheet and make the memory after it non-zero, so any wrapped read would show. */
function sheetWithTraps() {
  const f = fresh()
  paintSheet(f.ram)
  f.ram.fill(0x77, MEM.MAP, MEM.MAP + MEM.MAP_SIZE)
  f.ram.fill(0x77, MEM.FLAGS, MEM.FLAGS + MEM.FLAGS_SIZE)
  return f
}

test('sprite: source pixels right of the sheet are not drawn (no wrap to the next row or column 0)', () => {
  {
    const { ram, gpu } = sheetWithTraps()
    gpu.sprite(15, 30, 20, 0, 2, 1) // sheet x 120 … 135: only 120 … 127 exist
    expectScreen(ram, (x, y) => (x >= 30 && x < 38 && y >= 20 && y < 28 ? inkAt(120 + x - 30, y - 20) : 0), 'sprite(15, 30, 20, 0, 2, 1)')
  }
  {
    // mirrored: source column i lands at x + 15 − i, so the 8 real columns fill the right half
    const { ram, gpu } = sheetWithTraps()
    gpu.sprite(15, 30, 20, 1, 2, 1)
    expectScreen(ram, (x, y) => (x >= 38 && x < 46 && y >= 20 && y < 28 ? inkAt(120 + 15 - (x - 30), y - 20) : 0), 'sprite(15, 30, 20, 1, 2, 1)')
  }
  {
    const { ram, gpu } = sheetWithTraps()
    gpu.sprite(31, 30, 20, 0, 4, 1) // row 1, last column
    expectScreen(ram, (x, y) => (x >= 30 && x < 38 && y >= 20 && y < 28 ? inkAt(120 + x - 30, 8 + y - 20) : 0), 'sprite(31, 30, 20, 0, 4, 1)')
  }
})

test('sprite: source pixels below the sheet are not drawn (no read from the tile map)', () => {
  {
    const { ram, gpu } = sheetWithTraps()
    gpu.sprite(240, 30, 20, 0, 1, 2) // sheet y 120 … 135: only 120 … 127 exist
    expectScreen(ram, (x, y) => (x >= 30 && x < 38 && y >= 20 && y < 28 ? inkAt(x - 30, 120 + y - 20) : 0), 'sprite(240, 30, 20, 0, 1, 2)')
  }
  {
    const { ram, gpu } = sheetWithTraps()
    gpu.sprite(240, 30, 20, 2, 1, 2) // mirrored vertically: the real rows fill the lower half
    expectScreen(ram, (x, y) => (x >= 30 && x < 38 && y >= 28 && y < 36 ? inkAt(x - 30, 120 + 15 - (y - 20)) : 0), 'sprite(240, 30, 20, 2, 1, 2)')
  }
  {
    const { ram, gpu } = sheetWithTraps()
    gpu.sprite(255, 30, 20, 0, 3, 3) // the last sprite: only itself exists
    expectScreen(ram, (x, y) => (x >= 30 && x < 38 && y >= 20 && y < 28 ? inkAt(120 + x - 30, 120 + y - 20) : 0), 'sprite(255, 30, 20, 0, 3, 3)')
  }
  {
    const { ram, gpu } = sheetWithTraps()
    gpu.sprite(255, 30, 20, 3, 3, 3) // both mirrors of a 24 × 24 block: it lands in the far corner
    expectScreen(
      ram,
      (x, y) => (x >= 46 && x < 54 && y >= 36 && y < 44 ? inkAt(120 + 23 - (x - 30), 120 + 23 - (y - 20)) : 0),
      'sprite(255, 30, 20, 3, 3, 3)'
    )
  }
})

test('sprite: blocks larger than the sheet draw the part that exists', () => {
  agree([randomPixels(MEM.SPRITES, MEM.SPRITES_SIZE, 0x51, 0, 'sprite sheet'), pokeKey(0xff), call('sprite', 0, 0, 0, 0, 16, 16)])
  agree([randomPixels(MEM.SPRITES, MEM.SPRITES_SIZE, 0x52, 0, 'sprite sheet'), pokeKey(0xff), call('sprite', 0, 20, -10, 0, 1000, 1000)])
  agree([randomPixels(MEM.SPRITES, MEM.SPRITES_SIZE, 0x53, 0, 'sprite sheet'), pokeKey(0xff), call('sprite', 100, -30, -40, 0, 32767, 32767)])
  // mirrored, the sheet's pixels are at the far end of an enormous block
  agree([randomPixels(MEM.SPRITES, MEM.SPRITES_SIZE, 0x54, 0, 'sprite sheet'), pokeKey(0xff), call('sprite', 0, 150 - 8 * 1000, 100 - 8 * 1000, 3, 1000, 1000)])
  agree([randomPixels(MEM.SPRITES, MEM.SPRITES_SIZE, 0x55, 0, 'sprite sheet'), pokeKey(0xff), call('sprite', 0, 150 - 8 * 20, 10, 1, 20, 2)])
})

// ---- sprite: transparency and remap --------------------------------------------------------------

/** Sprite 2 with all sixteen colours: row 0 is 0 … 7, row 1 is 8 … 15; the rest is colour 0. */
function sixteenColours() {
  const f = fresh()
  for (let c = 0; c < 16; c++) setSheet(f.ram, 16 + (c & 7), c >> 3, c)
  return f
}

/** What sprite 2 should leave on screen at (40, 40): show(source colour) or `paper`. */
function expectSixteen(ram, paper, show, what) {
  expectScreen(
    ram,
    (x, y) => {
      if (x < 40 || x >= 48 || y < 40 || y >= 48) return paper
      const s = y - 40 < 2 ? (y - 40) * 8 + (x - 40) : 0
      const out = show(s)
      return out === null ? paper : out
    },
    what
  )
}

test('sprite: KEY is transparent; key(-1) means no colour is; the test is on the source colour', () => {
  for (const paper of [14, 1]) {
    {
      const { ram, gpu } = sixteenColours()
      gpu.clear(paper)
      gpu.sprite(2, 40, 40, 0, 1, 1) // KEY = 0 after reset
      expectSixteen(ram, paper, (s) => (s === 0 ? null : s), `default key, paper ${paper}`)
    }
    {
      const { ram, gpu } = sixteenColours()
      gpu.clear(paper)
      gpu.key(-1)
      gpu.sprite(2, 40, 40, 0, 1, 1)
      expectSixteen(ram, paper, (s) => s, `key(-1), paper ${paper}`)
    }
    {
      const { ram, gpu } = sixteenColours()
      gpu.clear(paper)
      gpu.key(5)
      gpu.sprite(2, 40, 40, 0, 1, 1)
      expectSixteen(ram, paper, (s) => (s === 5 ? null : s), `key(5), paper ${paper}`)
    }
    {
      const { ram, gpu } = sixteenColours()
      gpu.clear(paper)
      gpu.key(15)
      gpu.sprite(2, 40, 40, 0, 1, 1)
      expectSixteen(ram, paper, (s) => (s === 15 ? null : s), `key(15), paper ${paper}`)
    }
  }
})

test('sprite: a poked KEY that is not a colour (16 … 255) makes nothing transparent', () => {
  for (const key of [0xff, 0x15, 0x10, 0xf0, 0x80]) {
    const { ram, gpu } = sixteenColours()
    gpu.clear(14)
    ram[REG.KEY] = key
    gpu.sprite(2, 40, 40, 0, 1, 1)
    expectSixteen(ram, 14, (s) => s, `KEY = 0x${key.toString(16)} (poked)`)
  }
  // and a poke wins over an earlier key() call
  const { ram, gpu } = sixteenColours()
  gpu.clear(14)
  gpu.key(5)
  ram[REG.KEY] = 6
  gpu.sprite(2, 40, 40, 0, 1, 1)
  expectSixteen(ram, 14, (s) => (s === 6 ? null : s), 'key(5) then KEY poked to 6')
})

test('sprite: REMAP applies after the transparency test', () => {
  {
    const { ram, gpu } = sixteenColours()
    gpu.clear(14)
    gpu.remap(0, 9) // source 0 is still transparent
    gpu.remap(5, 0) // source 5 is drawn, as colour 0
    gpu.remap(6, 5)
    expectSixteenAfter(ram, gpu, 14, (s) => (s === 0 ? null : s === 5 ? 0 : s === 6 ? 5 : s), 'key 0, remap(0,9) remap(5,0) remap(6,5)')
  }
  {
    const { ram, gpu } = sixteenColours()
    gpu.clear(14)
    gpu.key(5)
    gpu.remap(6, 5) // drawn as 5: not transparent, the test was on the source colour 6
    gpu.remap(5, 7) // source 5 is skipped whatever it maps to
    gpu.remap(0, 3)
    expectSixteenAfter(ram, gpu, 14, (s) => (s === 5 ? null : s === 6 ? 5 : s === 0 ? 3 : s), 'key 5, remap(6,5) remap(5,7) remap(0,3)')
  }
})

function expectSixteenAfter(ram, gpu, paper, show, what) {
  gpu.sprite(2, 40, 40, 0, 1, 1)
  expectSixteen(ram, paper, show, what)
}

// ---- sprite: pipeline ---------------------------------------------------------------------------

test('sprite: clipped by the screen edges, the clip rectangle and moved by the camera', () => {
  {
    const { ram, gpu } = fresh()
    paintSheet(ram)
    gpu.sprite(37, -3, -2, 0, 1, 1)
    expectScreen(ram, (x, y) => (x < 5 && y < 6 ? inkAt(40 + x + 3, 16 + y + 2) : 0), 'sprite(37, -3, -2)')
  }
  {
    const { ram, gpu } = fresh()
    paintSheet(ram)
    const before = ram.slice(MEM.VRAM_SIZE)
    gpu.sprite(37, 188, 124, 0, 1, 1)
    expectScreen(ram, (x, y) => (x >= 188 && y >= 124 ? inkAt(40 + x - 188, 16 + y - 124) : 0), 'sprite(37, 188, 124)')
    assert.equal(Buffer.compare(ram.subarray(MEM.VRAM_SIZE), before), 0, 'a sprite at the bottom-right corner must not write past VRAM')
  }
  {
    const { ram, gpu } = fresh()
    paintSheet(ram)
    gpu.camera(1000, -500)
    gpu.clip(52, 61, 3, 4)
    gpu.sprite(37, 1050, -440, 3, 1, 1) // screen (50, 60), mirrored both ways
    expectScreen(
      ram,
      (x, y) => (x >= 52 && x < 55 && y >= 61 && y < 65 ? inkAt(40 + 7 - (x - 50), 16 + 7 - (y - 60)) : 0),
      'sprite under camera(1000, -500) and clip(52, 61, 3, 4)'
    )
  }
  {
    const { ram, gpu } = fresh()
    paintSheet(ram)
    for (const [x, y] of [[-8, 0], [192, 0], [0, -8], [0, 128], [-100, -100], [5000, 5000]]) gpu.sprite(37, x, y, 0, 1, 1)
    assert.deepEqual(inked(ram), [], 'sprites entirely off screen draw nothing')
  }
})

test('sprite: reads the sheet, never writes it', () => {
  const { ram, gpu } = fresh()
  paintSheet(ram)
  const before = ram.slice(MEM.VRAM_SIZE)
  for (let n = 0; n < 256; n += 7) gpu.sprite(n, n - 20, 150 - n, n & 3, 1 + (n % 3), 1 + (n % 2))
  assert.equal(Buffer.compare(ram.subarray(MEM.VRAM_SIZE), before), 0)
})

// ---- tile, tileSet, flag, flagSet ------------------------------------------------------------------

test('tile: reads byte 0x5000 + my·128 + mx; 0 for any cell outside the 128 × 64 map', () => {
  const { ram, gpu } = fresh()
  ram.fill(0x33, MEM.SPRITES, MEM.SPRITES + MEM.SPRITES_SIZE) // traps on both sides of the map
  ram.fill(0x11, MEM.MAP, MEM.MAP + MEM.MAP_SIZE)
  ram.fill(0x22, MEM.FLAGS, MEM.FLAGS + MEM.FLAGS_SIZE)
  ram[0x5000] = 1
  ram[0x507f] = 2
  ram[0x5080] = 3
  ram[0x5000 + 63 * 128] = 4
  ram[0x6fff] = 5
  ram[0x5000 + 10 * 128 + 20] = 200
  assert.equal(gpu.tile(0, 0), 1)
  assert.equal(gpu.tile(127, 0), 2)
  assert.equal(gpu.tile(0, 1), 3)
  assert.equal(gpu.tile(0, 63), 4)
  assert.equal(gpu.tile(127, 63), 5)
  assert.equal(gpu.tile(20, 10), 200)
  assert.equal(gpu.tile(64, 32), 0x11)
  const outside = [
    [128, 0], // would alias cell (0, 1)
    [-1, 1], // would alias cell (127, 0)
    [0, 64], // would read the flags
    [0, -1], // would read the sprite sheet
    [-1, 0], [127, 64], [128, 63], [-1, -1], [128, 64], [256, 0], [0, 256], [20, 10 + 64], [20 + 128, 10],
    [65536, 0], [0, 65536], [65536 + 20, 10], [20, 65536 + 10], [-128, 0], [0, -64],
    [INT_MAX, 0], [INT_MIN, 0], [0, INT_MAX], [0, INT_MIN], [INT_MIN, INT_MIN],
  ]
  for (const [mx, my] of outside) assert.equal(gpu.tile(mx, my), 0, `tile(${mx}, ${my}) is outside the map`)
})

test('tileSet: stores t & 255 in the cell; does nothing outside the map', () => {
  const { ram, gpu } = fresh()
  gpu.tileSet(0, 0, 1)
  gpu.tileSet(127, 0, 2)
  gpu.tileSet(2, 1, 3)
  gpu.tileSet(127, 63, 4)
  gpu.tileSet(5, 5, 256) // 0
  gpu.tileSet(6, 5, 0x1ff) // 255
  gpu.tileSet(7, 5, -1) // 255
  gpu.tileSet(8, 5, 0x1234) // 0x34
  assert.equal(ram[0x5000], 1)
  assert.equal(ram[0x507f], 2)
  assert.equal(ram[0x5000 + 128 + 2], 3)
  assert.equal(ram[0x6fff], 4)
  assert.deepEqual([...ram.slice(mapAddr(5, 5), mapAddr(9, 5))], [0, 255, 255, 0x34])
  ram[mapAddr(5, 5)] = 9
  gpu.tileSet(5, 5, 0)
  assert.equal(ram[mapAddr(5, 5)], 0, 'tileSet can store 0')
  assert.equal(gpu.tile(6, 5), 255)

  const before = ram.slice()
  const outside = [[128, 0], [-1, 1], [0, 64], [0, -1], [200, 0], [0, 100], [256, 0], [65536, 0], [0, 65536], [-128, 0], [INT_MAX, 0], [0, INT_MIN], [128, 63], [127, 64]]
  for (const [mx, my] of outside) {
    gpu.tileSet(mx, my, 0x5a)
    assert.equal(Buffer.compare(ram, before), 0, `tileSet(${mx}, ${my}, 0x5a) is outside the map and must change nothing`)
  }
})

test('flag and flagSet: FLAGS[n & 255], values & 255', () => {
  const { ram, gpu } = fresh()
  gpu.flagSet(1, 0x181)
  assert.equal(ram[0x7001], 0x81)
  assert.equal(gpu.flag(1), 129)
  gpu.flagSet(256 + 7, 5)
  assert.equal(ram[0x7007], 5)
  gpu.flagSet(-1, 9)
  assert.equal(ram[0x70ff], 9)
  gpu.flagSet(0, -1)
  assert.equal(ram[0x7000], 255)
  gpu.flagSet(255, 0x100)
  assert.equal(ram[0x70ff], 0)
  assert.equal(gpu.flag(0x107), 5)
  assert.equal(gpu.flag(-255), 0x81) // −255 & 255 = 1
  assert.equal(gpu.flag(-256), 255)
  ram[0x70fe] = 0xc4 // poked
  assert.equal(gpu.flag(254), 0xc4)
  assert.equal(gpu.flag(-2), 0xc4)
  assert.equal(gpu.flag(INT_MAX), 0)
  assert.equal(gpu.flag(INT_MIN), 255)
  // neighbours of the flags area are untouched
  assert.equal(ram[0x6fff], 0)
  assert.equal(ram[0x7100], 0x0d, 'PALETTE[0] red')
})

// ---- tiles ---------------------------------------------------------------------------------------

/** The screen that tiles(mx, my, x, y, w, h, mask) should give, straight from §4, on a painted sheet. */
function expectTiles(ram, [mx, my, x, y, w, h, mask], what) {
  expectScreen(
    ram,
    (px, py) => {
      const col = Math.floor((px - x) / 8)
      const row = Math.floor((py - y) / 8)
      if (col < 0 || col >= w || row < 0 || row >= h) return 0
      const cx = mx + col
      const cy = my + row
      if (cx < 0 || cx >= MAP_W || cy < 0 || cy >= MAP_H) return 0
      const t = ram[mapAddr(cx, cy)]
      if (t === 0) return 0
      if (mask !== 0 && (ram[MEM.FLAGS + t] & mask) === 0) return 0
      return inkAt((t % 16) * 8 + (px - x - 8 * col), (t >> 4) * 8 + (py - y - 8 * row))
    },
    what
  )
}

function tilesCheck(setup, args) {
  const { ram, gpu } = fresh()
  paintSheet(ram)
  setup(ram, gpu)
  gpu.tiles(...args)
  expectTiles(ram, args, `tiles(${args.join(', ')})`)
  return ram
}

test('tiles: draws each cell of the region as its sprite at (x + 8·col, y + 8·row)', () => {
  const ram = tilesCheck(
    (ram) => {
      ram[mapAddr(2, 3)] = 17
      ram[mapAddr(3, 3)] = 200
      ram[mapAddr(5, 3)] = 255
      ram[mapAddr(2, 5)] = 1
      ram[mapAddr(4, 4)] = 36
      ram[mapAddr(6, 3)] = 99 // just outside the 4 × 3 region
      ram[mapAddr(2, 6)] = 99
      ram[mapAddr(1, 3)] = 99
      ram[mapAddr(2, 2)] = 99
    },
    [2, 3, 10, 21, 4, 3, 0]
  )
  // spot checks by hand: tile 17 is sheet (8, 8); cell (2,3) is the region's first cell
  assert.equal(pixel(ram, 10, 21), inkAt(8, 8))
  // tile 36 is sheet (32, 16); cell (4,4) is col 2, row 1 → screen (26, 29)
  assert.equal(pixel(ram, 26 + 7, 29 + 7), inkAt(39, 23))
  assert.equal(pixel(ram, 18 + 8, 21), 0, 'cell (4, 3) is empty')
  assert.equal(inked(ram).length, 5 * 64)
})

test('tiles: tile 0 is empty even when sprite 0 has pixels', () => {
  const { ram, gpu } = fresh()
  paintSheet(ram) // sprite 0 is fully painted
  gpu.tiles(0, 0, 0, 0, 24, 16, 0) // the map is all zeros
  assert.deepEqual(inked(ram), [])
  gpu.key(-1)
  gpu.tiles(0, 0, 0, 0, 24, 16, 0)
  assert.deepEqual(inked(ram), [], 'still nothing with transparency off')
})

test('tiles: cells outside the map are skipped — no wrap to the next row, the flags or the sheet', () => {
  const everywhere = (ram) => {
    ram.fill(0x21, MEM.MAP, MEM.MAP + MEM.MAP_SIZE) // every cell holds tile 0x21
    ram.fill(0x21, MEM.FLAGS, MEM.FLAGS + MEM.FLAGS_SIZE) // and so would a read past the map
  }
  tilesCheck(everywhere, [-1, -1, 0, 0, 3, 3, 0]) // only cells (0,0) (1,0) (0,1) (1,1) exist
  tilesCheck(everywhere, [126, 62, 0, 0, 4, 4, 0]) // only the last 2 × 2 cells exist
  tilesCheck(everywhere, [127, 0, 40, 40, 3, 1, 0]) // cell (128, 0) is not cell (0, 1)
  tilesCheck(everywhere, [0, 63, 40, 40, 1, 3, 0]) // cell (0, 64) is not FLAGS[0]
  tilesCheck(everywhere, [-3, 10, 0, 0, 6, 2, 0])
  tilesCheck(everywhere, [10, -3, 0, 0, 2, 6, 0])
  for (const args of [
    [128, 0, 0, 0, 4, 4, 0],
    [0, 64, 0, 0, 4, 4, 0],
    [-4, 0, 0, 0, 4, 4, 0],
    [0, -4, 0, 0, 4, 4, 0],
    [256, 0, 0, 0, 4, 4, 0],
    [65536, 0, 0, 0, 4, 4, 0],
    [0, 65536, 0, 0, 4, 4, 0],
    [INT_MAX, 0, 0, 0, 4, 4, 0],
    [INT_MIN, INT_MIN, 0, 0, 4, 4, 0],
  ]) {
    const ram = tilesCheck(everywhere, args)
    assert.deepEqual(inked(ram), [], `tiles(${args.join(', ')}) lies entirely outside the map`)
  }
})

test('tiles: w <= 0 or h <= 0 draws nothing', () => {
  for (const [w, h] of [[0, 4], [4, 0], [0, 0], [-1, 4], [4, -1], [-4, -4], [INT_MIN, 4]]) {
    const ram = tilesCheck((ram) => ram.fill(0x21, MEM.MAP, MEM.MAP + MEM.MAP_SIZE), [0, 0, 0, 0, w, h, 0])
    assert.deepEqual(inked(ram), [], `w=${w} h=${h}`)
  }
})

test('tiles: mask keeps the cells whose tile has (FLAGS[t] & mask) != 0; mask 0 keeps all', () => {
  const setup = (ram) => {
    ram[mapAddr(0, 0)] = 1
    ram[mapAddr(1, 0)] = 2
    ram[mapAddr(2, 0)] = 3
    ram[mapAddr(3, 0)] = 4
    ram[mapAddr(4, 0)] = 2 // the flag belongs to the tile number, not to the cell
    ram[MEM.FLAGS + 1] = 0x01
    ram[MEM.FLAGS + 2] = 0x02
    ram[MEM.FLAGS + 3] = 0x83
    ram[MEM.FLAGS + 4] = 0x00
    ram[MEM.FLAGS + 0] = 0xff // tile 0 stays empty whatever its flag says
  }
  const drawn = (mask) => {
    const ram = tilesCheck(setup, [0, 0, 0, 0, 6, 1, mask])
    return [0, 1, 2, 3, 4, 5].filter((col) => pixel(ram, col * 8, 0) !== 0)
  }
  assert.deepEqual(drawn(0), [0, 1, 2, 3, 4])
  assert.deepEqual(drawn(1), [0, 2])
  assert.deepEqual(drawn(2), [1, 2, 4])
  assert.deepEqual(drawn(3), [0, 1, 2, 4])
  assert.deepEqual(drawn(4), [])
  assert.deepEqual(drawn(0x80), [2])
  assert.deepEqual(drawn(0xff), [0, 1, 2, 4])
  assert.deepEqual(drawn(-1), [0, 1, 2, 4])
  assert.deepEqual(drawn(0x100), [], 'no flag byte has bit 8')
  assert.deepEqual(drawn(0x102), [1, 2, 4])
})

test('tiles: each cell is drawn exactly as sprite() would — key, remap, clip, camera', () => {
  const world = [
    randomPixels(MEM.SPRITES, MEM.SPRITES_SIZE, 0x71, 0.4, 'sprite sheet'),
    randomBytes(MEM.MAP, MEM.MAP_SIZE, 0x72, 0.3, 'tile map'),
    randomBytes(MEM.FLAGS, MEM.FLAGS_SIZE, 0x73, 0.2, 'sprite flags'),
    call('clear', 3),
  ]
  agree([...world, call('tiles', 0, 0, 0, 0, 24, 16, 0)])
  agree([...world, call('tiles', 5, 7, -3, -5, 25, 17, 0)])
  agree([...world, call('key', -1), call('tiles', 100, 50, 7, 9, 30, 20, 0)])
  agree([...world, call('key', 9), call('remap', 4, 9), call('remap', 9, 0), call('tiles', 0, 0, 0, 0, 24, 16, 0)])
  agree([...world, call('camera', 400, 200), call('tiles', 0, 0, 0, 0, 128, 64, 0)])
  agree([...world, call('camera', 400, 200), call('clip', 20, 30, 77, 41), call('tiles', 0, 0, 0, 0, 128, 64, 4)])
  agree([...world, pokeCamera(-13, -7), pokeClip(1, 1, 190, 126), pokeKey(0x42), call('tiles', -2, -2, -29, -23, 40, 30, 0x18)])
  agree([...world, poke(REG.REMAP, [15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0], 'REMAP'), call('tiles', 120, 60, 100, 90, 20, 20, 0)])
})

test('tiles: regions far larger than the map', () => {
  const world = [
    randomPixels(MEM.SPRITES, MEM.SPRITES_SIZE, 0x81, 0.4, 'sprite sheet'),
    randomBytes(MEM.MAP, MEM.MAP_SIZE, 0x82, 0.3, 'tile map'),
  ]
  agree([...world, call('tiles', 0, 0, 0, 0, 32767, 32767, 0)])
  agree([...world, call('tiles', -1000, -1000, -8000 + 5, -8000 + 3, 30000, 30000, 0)])
  agree([...world, call('camera', 900, 400), call('tiles', -5, -5, -40, -40, 1000, 1000, 0)])
})

test('tiles: reads the map, sheet and flags, never writes them', () => {
  const { ram, gpu } = fresh()
  paintSheet(ram)
  ram.fill(0x21, MEM.MAP, MEM.MAP + MEM.MAP_SIZE)
  const before = ram.slice(MEM.VRAM_SIZE)
  gpu.tiles(0, 0, -4, -4, 30, 20, 0)
  gpu.tiles(120, 60, 100, 100, 30, 20, 1)
  assert.equal(Buffer.compare(ram.subarray(MEM.VRAM_SIZE), before), 0)
})
