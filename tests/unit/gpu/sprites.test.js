// Gpu sprites and the tile map on a bare Uint8Array(65536) —
// docs/spec/02-graphics.md §3–4.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MEM, REG, MAP_W } from '../../../src/spec/memory.js'
import { fresh, px, lit, grab, countLit, setSheet, getSheet } from './support.js'

/** Paint sprite n from 8 strings of hex digits ('.' = colour 0). */
function paint(ram, n, rows) {
  const left = (n % 16) * 8
  const top = (n >> 4) * 8
  rows.forEach((row, j) => {
    for (let i = 0; i < 8; i++) setSheet(ram, left + i, top + j, row[i] === '.' ? 0 : parseInt(row[i], 16))
  })
}

// An asymmetric sprite: no flip of it equals another.
const ARROW = ['12......', '3.......', '........', '...4....', '........', '........', '.......5', '......67']

/** Give every sheet pixel a colour that depends on its position (never 0). */
function paintWholeSheet(ram) {
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) setSheet(ram, x, y, 1 + ((x * 7 + y * 3 + (x >> 3) + (y >> 3) * 5) % 15))
}

const setTile = (ram, mx, my, t) => (ram[MEM.MAP + my * MAP_W + mx] = t)

// --------------------------------------------------------------------- sprite

test('sprite: draws the 8 × 8 cell at (x, y), skipping colour 0', () => {
  const { ram, gpu } = fresh()
  paint(ram, 1, ARROW)
  gpu.clear(9)
  gpu.sprite(1, 100, 50)
  assert.deepEqual(grab(ram, 99, 49, 10, 10), [
    '9999999999',
    '9129999999',
    '9399999999',
    '9999999999',
    '9999499999',
    '9999999999',
    '9999999999',
    '9999999959',
    '9999999679',
    '9999999999',
  ])
})

test('sprite: sheet addressing — sprite n is at column n % 16, row n >> 4', () => {
  const { ram, gpu } = fresh()
  for (const n of [0, 1, 15, 16, 17, 100, 239, 240, 255]) {
    setSheet(ram, (n % 16) * 8, (n >> 4) * 8, 1 + (n % 15)) // top-left pixel
    setSheet(ram, (n % 16) * 8 + 7, (n >> 4) * 8 + 7, 15 - (n % 14)) // bottom-right pixel
  }
  for (const n of [0, 1, 15, 16, 17, 100, 239, 240, 255]) {
    gpu.clear()
    gpu.sprite(n, 40, 40)
    assert.deepEqual(lit(ram), [`40,40:${1 + (n % 15)}`, `47,47:${15 - (n % 14)}`], `sprite ${n}`)
  }
})

test('sprite: the sheet pixel packing is even x = low nibble', () => {
  const { ram, gpu } = fresh()
  ram[MEM.SPRITES + 4] = 0x65 // sheet pixels (8, 0) = 5 and (9, 0) = 6: sprite 1, row 0
  ram[MEM.SPRITES + 64 * 7 + 7] = 0x70 // sheet pixel (15, 7) = 7
  gpu.sprite(1, 0, 0)
  assert.deepEqual(lit(ram), ['0,0:5', '1,0:6', '7,7:7'])
})

test('sprite: n is masked to 0 … 255', () => {
  const { ram, gpu } = fresh()
  paint(ram, 17, ARROW)
  paint(ram, 255, ARROW)
  gpu.sprite(256 + 17, 0, 0)
  gpu.sprite(-1, 20, 0)
  gpu.sprite(-256 + 17, 40, 0)
  assert.equal(px(ram, 0, 0), 1)
  assert.equal(px(ram, 27, 7), 7)
  assert.equal(px(ram, 43, 3), 4)
  assert.equal(countLit(ram), 21)
})

test('sprite: flip bit 0 mirrors horizontally, bit 1 vertically, other bits are ignored', () => {
  for (let flip = 0; flip < 8; flip++) {
    const { ram, gpu } = fresh()
    paint(ram, 5, ARROW)
    gpu.sprite(5, 60, 30, flip)
    for (let py = 0; py < 8; py++) {
      for (let px_ = 0; px_ < 8; px_++) {
        const u = flip & 1 ? 7 - px_ : px_
        const v = flip & 2 ? 7 - py : py
        const expected = ARROW[v][u] === '.' ? 0 : Number(ARROW[v][u])
        assert.equal(px(ram, 60 + px_, 30 + py), expected, `flip ${flip} pixel (${px_}, ${py})`)
      }
    }
    assert.equal(countLit(ram), 7)
  }
})

test('sprite: key 0 is transparent by default; key(-1) draws every pixel; key(c) picks another', () => {
  const { ram, gpu } = fresh()
  paint(ram, 1, ARROW)
  gpu.clear(9)
  gpu.sprite(1, 0, 0)
  assert.equal(px(ram, 2, 0), 9) // source 0: background kept
  gpu.key(-1)
  gpu.sprite(1, 0, 10)
  assert.deepEqual(grab(ram, 0, 10, 8, 2), ['12......', '3.......']) // source 0 drawn as colour 0
  gpu.key(1)
  gpu.sprite(1, 0, 20)
  assert.deepEqual(grab(ram, 0, 20, 8, 2), ['92......', '3.......']) // 1 is transparent now, 0 is not
})

test('sprite: remap applies after the transparency test', () => {
  const { ram, gpu } = fresh()
  paint(ram, 1, ARROW)
  gpu.clear(9)
  gpu.remap(1, 0) // 1 is drawn as 0 — still drawn
  gpu.remap(0, 12) // source 0 stays transparent whatever it would be remapped to
  gpu.remap(2, 14)
  gpu.sprite(1, 0, 0)
  assert.deepEqual(grab(ram, 0, 0, 8, 2), ['.e999999', '39999999'])
  gpu.key(-1) // now source 0 is drawn, through the remap
  gpu.sprite(1, 0, 10)
  assert.deepEqual(grab(ram, 0, 10, 8, 2), ['.ecccccc', '3ccccccc'])
})

test('sprite: remapping a colour onto the key colour does not make it transparent', () => {
  const { ram, gpu } = fresh()
  paint(ram, 1, ARROW)
  gpu.clear(9)
  gpu.key(4)
  gpu.remap(1, 4)
  gpu.sprite(1, 0, 0)
  assert.equal(px(ram, 0, 0), 4) // source 1, drawn as 4
  assert.equal(px(ram, 3, 3), 9) // source 4 is the key: skipped
  assert.equal(px(ram, 2, 0), 0) // source 0 is no longer the key: drawn
})

test('sprite: KEY and REMAP are read from RAM at draw time (poke works like the syscalls)', () => {
  const { ram, gpu } = fresh()
  paint(ram, 1, ARROW)
  gpu.clear(9)
  ram[REG.KEY] = 2
  ram[REG.REMAP + 3] = 0xfb // low nibble only: 11
  gpu.sprite(1, 0, 0)
  assert.deepEqual(grab(ram, 0, 0, 8, 2), ['19......', 'b.......'])
  ram[REG.KEY] = 0x12 // not a colour and not 0xFF: simply matches nothing
  gpu.clear(9)
  gpu.sprite(1, 0, 0)
  assert.deepEqual(grab(ram, 0, 0, 8, 2), ['12......', 'b.......'])
})

test('sprite: w × h blocks copy a rectangle of the sheet', () => {
  const { ram, gpu } = fresh()
  paintWholeSheet(ram)
  gpu.sprite(18, 30, 20, 0, 3, 2) // sheet (16, 8), 24 × 16 pixels
  for (let py = 0; py < 16; py++) {
    for (let px_ = 0; px_ < 24; px_++) assert.equal(px(ram, 30 + px_, 20 + py), getSheet(ram, 16 + px_, 8 + py))
  }
  assert.equal(countLit(ram), 24 * 16)
})

test('sprite: flips mirror the whole block, not each sprite', () => {
  for (const flip of [1, 2, 3]) {
    const { ram, gpu } = fresh()
    paintWholeSheet(ram)
    gpu.sprite(18, 30, 20, flip, 3, 2)
    for (let py = 0; py < 16; py++) {
      for (let px_ = 0; px_ < 24; px_++) {
        const u = 16 + (flip & 1 ? 23 - px_ : px_)
        const v = 8 + (flip & 2 ? 15 - py : py)
        assert.equal(px(ram, 30 + px_, 20 + py), getSheet(ram, u, v), `flip ${flip} pixel (${px_}, ${py})`)
      }
    }
    assert.equal(countLit(ram), 24 * 16)
  }
})

test('sprite: w <= 0 or h <= 0 draws nothing', () => {
  const { ram, gpu } = fresh()
  paintWholeSheet(ram)
  gpu.sprite(0, 10, 10, 0, 0, 1)
  gpu.sprite(0, 10, 10, 0, 1, 0)
  gpu.sprite(0, 10, 10, 0, -1, 1)
  gpu.sprite(0, 10, 10, 3, 2, -5)
  assert.equal(countLit(ram), 0)
})

test('sprite: source pixels right of the sheet are not drawn (and do not wrap to the next row)', () => {
  const { ram, gpu } = fresh()
  paintWholeSheet(ram)
  gpu.sprite(15, 40, 40, 0, 2, 1) // columns 120 … 135: only 120 … 127 exist
  for (let py = 0; py < 8; py++) {
    for (let px_ = 0; px_ < 8; px_++) assert.equal(px(ram, 40 + px_, 40 + py), getSheet(ram, 120 + px_, py))
  }
  assert.equal(countLit(ram), 64)
})

test('sprite: source pixels below the sheet are not drawn (and do not read the map)', () => {
  const { ram, gpu } = fresh()
  paintWholeSheet(ram)
  ram.fill(0x77, MEM.MAP, MEM.MAP + 0x400) // the bytes that follow the sheet in memory
  gpu.sprite(241, 40, 40, 0, 1, 3) // rows 120 … 143: only 120 … 127 exist
  for (let py = 0; py < 8; py++) {
    for (let px_ = 0; px_ < 8; px_++) assert.equal(px(ram, 40 + px_, 40 + py), getSheet(ram, 8 + px_, 120 + py))
  }
  assert.equal(countLit(ram), 64)
})

test('sprite: a flipped block that hangs off the sheet keeps its on-sheet part mirrored', () => {
  const { ram, gpu } = fresh()
  paintWholeSheet(ram)
  gpu.sprite(15, 40, 40, 1, 2, 1) // block is 16 wide; sprite 15 lands on its right half
  for (let py = 0; py < 8; py++) {
    for (let px_ = 0; px_ < 8; px_++) {
      assert.equal(px(ram, 40 + px_, 40 + py), 0, 'left half is the off-sheet part')
      assert.equal(px(ram, 48 + px_, 40 + py), getSheet(ram, 127 - px_, py))
    }
  }
  gpu.clear()
  gpu.sprite(255, 40, 40, 3, 2, 2) // only sprite 255 exists; it lands bottom-right, turned around
  for (let py = 0; py < 8; py++) {
    for (let px_ = 0; px_ < 8; px_++) assert.equal(px(ram, 48 + px_, 48 + py), getSheet(ram, 127 - px_, 127 - py))
  }
  assert.equal(countLit(ram), 64)
})

test('sprite: clipped by the screen on all four sides', () => {
  const corners = [
    [-3, -2, 0, 0, 5, 6, 3, 2],
    [187, -2, 187, 0, 5, 6, 0, 2],
    [-3, 122, 0, 122, 5, 6, 3, 0],
    [187, 122, 187, 122, 5, 6, 0, 0],
  ]
  for (const [x, y, visX, visY, visW, visH, srcX, srcY] of corners) {
    const { ram, gpu } = fresh()
    paintWholeSheet(ram)
    gpu.sprite(0, x, y)
    for (let j = 0; j < visH; j++) {
      for (let i = 0; i < visW; i++) assert.equal(px(ram, visX + i, visY + j), getSheet(ram, srcX + i, srcY + j))
    }
    assert.equal(countLit(ram), visW * visH, `sprite at (${x}, ${y})`)
  }
})

test('sprite: clipped by the clip rectangle on all four sides, after the camera', () => {
  const { ram, gpu } = fresh()
  paintWholeSheet(ram)
  gpu.camera(500, 300)
  gpu.clip(50, 40, 4, 3) // screen x 50 … 53, y 40 … 42
  gpu.sprite(0, 548, 338, 0, 2, 2) // screen (48, 38) … (63, 53)
  for (let y = 38; y < 54; y++) {
    for (let x = 48; x < 64; x++) {
      const inside = x >= 50 && x < 54 && y >= 40 && y < 43
      assert.equal(px(ram, x, y), inside ? getSheet(ram, x - 48, y - 38) : 0)
    }
  }
  assert.equal(countLit(ram), 12)
})

test('sprite: enormous blocks draw just the part of the sheet that exists and is visible', () => {
  const { ram, gpu } = fresh()
  paintWholeSheet(ram)
  gpu.sprite(0, 10, 0, 0, 30000, 30000)
  assert.equal(countLit(ram), 128 * 128)
  assert.equal(px(ram, 10, 0), getSheet(ram, 0, 0))
  assert.equal(px(ram, 137, 127), getSheet(ram, 127, 127))
  gpu.clear()
  gpu.sprite(0, 0, 0, 3, 2000000000, 2000000000) // mirrored: the sheet is ~16 billion pixels away
  assert.equal(countLit(ram), 0)
  // 1000 sprites wide, mirrored: the sheet occupies the last 128 columns of the block
  gpu.sprite(0, -(8000 - 128) + 20, 5, 1, 1000, 1)
  for (let i = 0; i < 128; i++) assert.equal(px(ram, 20 + i, 5), getSheet(ram, 127 - i, 0))
  assert.equal(countLit(ram), 128 * 8)
})

test('sprite: position is clamped to the coordinate range', () => {
  const { ram, gpu } = fresh()
  paint(ram, 1, ARROW)
  gpu.camera(32767 - 30, 32767 - 40)
  gpu.sprite(1, 99999, 99999)
  assert.equal(px(ram, 30, 40), 1)
  assert.equal(px(ram, 37, 47), 7)
})

// ------------------------------------------------------------- tile and flags

test('tile and tileSet read and write map cells', () => {
  const { ram, gpu } = fresh()
  gpu.tileSet(0, 0, 1)
  gpu.tileSet(2, 1, 0x1ff) // stored as t & 255
  gpu.tileSet(127, 63, 42)
  assert.equal(ram[MEM.MAP], 1)
  assert.equal(ram[MEM.MAP + 128 + 2], 0xff)
  assert.equal(ram[MEM.MAP + 63 * 128 + 127], 42)
  assert.equal(gpu.tile(0, 0), 1)
  assert.equal(gpu.tile(2, 1), 255)
  assert.equal(gpu.tile(127, 63), 42)
  assert.equal(gpu.tile(1, 0), 0)
})

test('tile returns 0 and tileSet does nothing outside the 128 × 64 map', () => {
  const { ram, gpu } = fresh()
  ram.fill(7, MEM.MAP, MEM.MAP + MEM.MAP_SIZE)
  ram[MEM.FLAGS] = 99 // the byte after the map
  ram[MEM.MAP - 1] = 0x55 // the byte before the map (end of the sprite sheet)
  for (const [mx, my] of [[-1, 0], [128, 0], [0, -1], [0, 64], [200, 0], [-128, 1], [5, 70], [65536, 0], [0, 65536], [-2147483648, 0]]) {
    assert.equal(gpu.tile(mx, my), 0, `tile(${mx}, ${my})`)
    gpu.tileSet(mx, my, 1)
  }
  for (let a = MEM.MAP; a < MEM.MAP + MEM.MAP_SIZE; a++) assert.equal(ram[a], 7)
  assert.equal(ram[MEM.FLAGS], 99)
  assert.equal(ram[MEM.MAP - 1], 0x55)
})

test('flag and flagSet mask the sprite number and the value', () => {
  const { ram, gpu } = fresh()
  gpu.flagSet(1, 0x181)
  assert.equal(ram[MEM.FLAGS + 1], 0x81)
  assert.equal(gpu.flag(1), 0x81)
  assert.equal(gpu.flag(257), 0x81)
  gpu.flagSet(-1, 3)
  assert.equal(ram[MEM.FLAGS + 255], 3)
  assert.equal(gpu.flag(255), 3)
  const firstRegister = ram[MEM.REGS]
  gpu.flagSet(256, 9)
  assert.equal(ram[MEM.FLAGS], 9)
  assert.equal(ram[MEM.REGS], firstRegister) // the byte after the flags is untouched
  assert.equal(gpu.flag(2), 0)
})

// ---------------------------------------------------------------------- tiles

test('tiles draws each cell’s sprite at (x + 8·col, y + 8·row)', () => {
  const { ram, gpu } = fresh()
  paint(ram, 1, ARROW)
  setTile(ram, 0, 0, 1)
  setTile(ram, 2, 1, 1)
  gpu.tiles(0, 0, 16, 16, 4, 2)
  assert.equal(px(ram, 16, 16), 1)
  assert.equal(px(ram, 17, 16), 2)
  assert.equal(px(ram, 23, 23), 7)
  assert.equal(px(ram, 32, 24), 1)
  assert.equal(px(ram, 39, 31), 7)
  assert.equal(countLit(ram), 14)
})

test('tiles: the region can start anywhere in the map', () => {
  const { ram, gpu } = fresh()
  paint(ram, 3, ARROW)
  setTile(ram, 100, 50, 3)
  gpu.tiles(99, 48, 0, 0, 3, 3) // cell (100, 50) is column 1, row 2
  assert.equal(px(ram, 8, 16), 1)
  assert.equal(countLit(ram), 7)
  gpu.clear()
  gpu.tiles(101, 50, 0, 0, 3, 3) // region starts to the right of it
  gpu.tiles(99, 48, 0, 0, 1, 3) // too narrow
  gpu.tiles(99, 48, 0, 0, 3, 2) // too short
  assert.equal(countLit(ram), 0)
})

test('tiles skips tile 0 even when sprite 0 has pixels', () => {
  const { ram, gpu } = fresh()
  paint(ram, 0, ['ffffffff', 'ffffffff', 'ffffffff', 'ffffffff', 'ffffffff', 'ffffffff', 'ffffffff', 'ffffffff'])
  gpu.tiles(0, 0, 0, 0, 24, 16)
  assert.equal(countLit(ram), 0)
  gpu.sprite(0, 0, 0)
  assert.equal(countLit(ram), 64)
})

test('tiles skips cells outside the map', () => {
  const { ram, gpu } = fresh()
  paint(ram, 1, ARROW)
  ram.fill(1, MEM.MAP, MEM.MAP + MEM.MAP_SIZE) // every cell is tile 1
  ram.fill(1, MEM.FLAGS, MEM.FLAGS + 256) // bytes after the map must not be read as cells
  ram.fill(0x11, MEM.MAP - 256, MEM.MAP) // nor the bytes before it
  gpu.tiles(-2, -1, 0, 0, 4, 3) // cells (−2…1, −1…1): four of them are in the map
  assert.equal(countLit(ram), 7 * 4)
  assert.equal(px(ram, 16, 8), 1)
  assert.equal(px(ram, 24, 16), 1)
  gpu.clear()
  gpu.tiles(126, 62, 0, 0, 4, 4) // cells (126…129, 62…65): four in the map
  assert.equal(countLit(ram), 7 * 4)
  assert.equal(px(ram, 8, 8), 1)
  assert.equal(px(ram, 16, 0), 0)
  assert.equal(px(ram, 0, 16), 0)
  gpu.clear()
  gpu.tiles(128, 0, 0, 0, 4, 4)
  gpu.tiles(0, 64, 0, 0, 4, 4)
  gpu.tiles(-4, 0, 0, 0, 4, 4)
  gpu.tiles(0, -4, 0, 0, 4, 4)
  assert.equal(countLit(ram), 0)
})

test('tiles: mask selects tiles whose flags share a bit with it', () => {
  const { ram, gpu } = fresh()
  paint(ram, 1, ARROW)
  paint(ram, 2, ['4.......', '........', '........', '........', '........', '........', '........', '........'])
  setTile(ram, 0, 0, 1)
  setTile(ram, 1, 0, 2)
  gpu.flagSet(1, 0b0001)
  gpu.flagSet(2, 0b0110)
  gpu.tiles(0, 0, 0, 0, 2, 1, 0b0010)
  assert.deepEqual(lit(ram), ['8,0:4'])
  gpu.clear()
  gpu.tiles(0, 0, 0, 0, 2, 1, 0b0001)
  assert.equal(px(ram, 0, 0), 1)
  assert.equal(px(ram, 8, 0), 0)
  gpu.clear()
  gpu.tiles(0, 0, 0, 0, 2, 1, 0b1000) // nobody has bit 3
  assert.equal(countLit(ram), 0)
  gpu.tiles(0, 0, 0, 0, 2, 1, 0b0101) // any shared bit is enough
  assert.equal(px(ram, 0, 0), 1)
  assert.equal(px(ram, 8, 0), 4)
  gpu.clear()
  gpu.tiles(0, 0, 0, 0, 2, 1, 0) // mask 0 draws everything
  assert.equal(px(ram, 0, 0), 1)
  assert.equal(px(ram, 8, 0), 4)
  gpu.clear()
  gpu.tiles(0, 0, 0, 0, 2, 1) // and it is the default
  assert.equal(countLit(ram), 8)
  gpu.clear()
  gpu.tiles(0, 0, 0, 0, 2, 1, 0x100) // a mask with no bit in the flag byte's range matches nothing
  assert.equal(countLit(ram), 0)
})

test('tiles draws like sprite(): key, remap, camera and clip all apply', () => {
  const { ram, gpu } = fresh()
  paint(ram, 1, ARROW)
  setTile(ram, 0, 0, 1)
  setTile(ram, 1, 0, 1)
  gpu.clear(9)
  gpu.camera(100, 100)
  gpu.remap(2, 14)
  gpu.key(1)
  gpu.clip(0, 0, 12, 8)
  gpu.tiles(0, 0, 100, 100, 2, 1)
  // first cell at screen (0, 0): 1 is transparent, 0 is drawn, 2 → 14
  assert.deepEqual(grab(ram, 0, 0, 16, 2), ['9e......9e..9999', '3.......3...9999'])
  assert.equal(px(ram, 12, 3), 9)
})

test('tiles: cells partly outside the clip rectangle are cut pixel-exactly', () => {
  const { ram, gpu } = fresh()
  paintWholeSheet(ram)
  for (let my = 0; my < 20; my++) for (let mx = 0; mx < 30; mx++) setTile(ram, mx, my, 1 + ((mx + my * 16) % 255))
  gpu.clip(13, 11, 50, 30)
  gpu.tiles(0, 0, -5, -3, 30, 20)
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 192; x++) {
      let expected = 0
      if (x >= 13 && x < 63 && y >= 11 && y < 41) {
        const col = Math.floor((x + 5) / 8)
        const row = Math.floor((y + 3) / 8)
        const t = 1 + ((col + row * 16) % 255)
        expected = getSheet(ram, (t % 16) * 8 + ((x + 5) % 8), (t >> 4) * 8 + ((y + 3) % 8))
      }
      if (px(ram, x, y) !== expected) assert.fail(`pixel (${x}, ${y}) should be ${expected}, got ${px(ram, x, y)}`)
    }
  }
})

test('tiles: w <= 0 or h <= 0 draws nothing', () => {
  const { ram, gpu } = fresh()
  paint(ram, 1, ARROW)
  ram.fill(1, MEM.MAP, MEM.MAP + MEM.MAP_SIZE)
  gpu.tiles(0, 0, 0, 0, 0, 5)
  gpu.tiles(0, 0, 0, 0, 5, 0)
  gpu.tiles(0, 0, 0, 0, -1, 5)
  gpu.tiles(0, 0, 0, 0, 5, -1)
  assert.equal(countLit(ram), 0)
})

test('tiles: enormous regions draw just the visible cells', () => {
  const { ram, gpu } = fresh()
  paint(ram, 1, ARROW)
  ram.fill(1, MEM.MAP, MEM.MAP + MEM.MAP_SIZE)
  gpu.tiles(0, 0, 0, 0, 30000, 30000)
  assert.equal(countLit(ram), 24 * 16 * 7)
  gpu.clear()
  // region starts 1000 cells up and left of the map; map cell (0, 0) lands on screen (0, 0)
  gpu.tiles(-1000, -1000, -8000, -8000, 2000000000, 2000000000)
  assert.equal(countLit(ram), 24 * 16 * 7)
  assert.equal(px(ram, 0, 0), 1)
  gpu.clear()
  gpu.tiles(-2000000000, -2000000000, 0, 0, 2000000000, 2000000000) // ends before the map starts
  assert.equal(countLit(ram), 0)
})

test('tiles: cells past 32767 keep their 8-pixel spacing (only the x and y arguments are clamped)', () => {
  // 02-graphics.md §1: "Coordinate arguments are clamped to the range −32768 … 32767
  // before use." A cell position x + 8·col is worked out from the clamped argument and is
  // not clamped again — otherwise every later cell would pile up at 32767.
  const { ram, gpu } = fresh()
  gpu.key(-1)
  for (let t = 1; t <= 3; t++) {
    paint(ram, t, Array(8).fill(String(t).repeat(8)))
    setTile(ram, t - 1, 0, t)
    setTile(ram, 0, t - 1, t)
  }
  gpu.camera(32767 - 100, 0) // logical 32767 is screen x = 100
  gpu.tiles(0, 0, 32760, 0, 3, 1) // cells at 32760, 32768, 32776 → screen 93, 101, 109
  assert.deepEqual(grab(ram, 92, 0, 26, 1), ['.' + '1'.repeat(8) + '2'.repeat(8) + '3'.repeat(8) + '.'])
  assert.equal(countLit(ram), 3 * 64)

  gpu.clear(0)
  gpu.camera(0, 32767 - 100)
  gpu.tiles(0, 0, 0, 99999, 1, 3) // y clamps to 32767 → screen rows 100, 108, 116
  assert.equal(px(ram, 0, 99), 0)
  for (let j = 0; j < 24; j++) assert.equal(px(ram, 0, 100 + j), 1 + (j >> 3), `row ${100 + j}`)
  assert.equal(px(ram, 0, 124), 0)
  assert.equal(countLit(ram), 3 * 64)
})

test('tileSet and tile: every side of the map is closed', () => {
  // §4: tile_set "does nothing outside the map"; tile returns 0 there.
  const { ram, gpu } = fresh()
  const before = ram.slice()
  for (const [mx, my] of [[0, -1], [5, -1], [-1, 0], [-1, 5], [128, 0], [0, 64], [127, 64], [128, 63], [-128, 1], [0, -64]]) {
    gpu.tileSet(mx, my, 9)
    assert.deepEqual(ram, before, `tileSet(${mx}, ${my}, 9) must not write anywhere`)
  }
  ram.fill(7, MEM.MAP - 256, MEM.MAP) // bytes just before the map (the sheet's last rows)
  ram.fill(7, MEM.MAP + MEM.MAP_SIZE, MEM.MAP + MEM.MAP_SIZE + 256) // and just after (flags)
  ram.fill(3, MEM.MAP, MEM.MAP + MEM.MAP_SIZE)
  for (const [mx, my] of [[0, -1], [-1, 0], [-1, 1], [128, 0], [128, 62], [0, 64], [127, 64]]) {
    assert.equal(gpu.tile(mx, my), 0, `tile(${mx}, ${my})`)
  }
})
