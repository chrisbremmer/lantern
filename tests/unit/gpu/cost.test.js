// gpu.cost — the extra cycles of each drawing call (01-machine.md §2, 07-interfaces.md §2)
// — against a brute-force count.
//
// The count here knows nothing about clipping arithmetic: for every one of the screen's
// 24,576 pixels it asks "is this pixel inside the clip rectangle, and is the logical
// position the camera puts there part of the shape?". Shapes are given as predicates
// straight from 02-graphics.md §2, so they work for any size of shape, including the
// enormous ones the Gpu has to clip before it loops.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MEM, REG, SCREEN_W, SCREEN_H, MAP_W, MAP_H } from '../../../src/spec/memory.js'
import { fresh, rng, linePoints } from './support.js'

const clampCoord = (v) => Math.max(-32768, Math.min(32767, v))
const INT_MAX = 2147483647
const INT_MIN = -2147483648

/** The camera and the clip rectangle (∩ the screen) as the registers hold them. */
function registers(ram) {
  const s16 = (a) => ((ram[a] | (ram[a + 1] << 8)) << 16) >> 16
  return {
    camX: s16(REG.CAMERA_X),
    camY: s16(REG.CAMERA_Y),
    x0: ram[REG.CLIP_X],
    y0: ram[REG.CLIP_Y],
    x1: Math.min(SCREEN_W, ram[REG.CLIP_X] + ram[REG.CLIP_W]),
    y1: Math.min(SCREEN_H, ram[REG.CLIP_Y] + ram[REG.CLIP_H]),
  }
}

/** Number of screen pixels inside the clip rectangle whose logical position satisfies `has`. */
function countPixels(ram, has) {
  const reg = registers(ram)
  let n = 0
  for (let sy = 0; sy < SCREEN_H; sy++) {
    for (let sx = 0; sx < SCREEN_W; sx++) {
      if (sx < reg.x0 || sx >= reg.x1 || sy < reg.y0 || sy >= reg.y1) continue
      if (has(sx + reg.camX, sy + reg.camY)) n++
    }
  }
  return n
}

/** Does the 8 × 8 cell with its top-left at logical (x, y) have a pixel inside the clip rectangle? */
function cellShows(ram, x, y) {
  const reg = registers(ram)
  for (let j = 0; j < 8; j++) {
    for (let i = 0; i < 8; i++) {
      const sx = x + i - reg.camX
      const sy = y + j - reg.camY
      if (sx >= reg.x0 && sx < reg.x1 && sy >= reg.y0 && sy < reg.y1) return true
    }
  }
  return false
}

const inDisc = (dx, dy, r) => dx * dx + dy * dy <= r * r + r
const onRing = (dx, dy, r) =>
  inDisc(dx, dy, r) && !(inDisc(dx - 1, dy, r) && inDisc(dx + 1, dy, r) && inDisc(dx, dy - 1, r) && inDisc(dx, dy + 1, r))

// Brute-force extra cycles of each call, from the table in 01-machine.md §2.
const expected = {
  fill(ram, x, y, w, h) {
    x = clampCoord(x)
    y = clampCoord(y)
    w = clampCoord(w)
    h = clampCoord(h)
    return Math.floor(countPixels(ram, (px, py) => px >= x && px < x + w && py >= y && py < y + h) / 32)
  },
  rect(ram, x, y, w, h) {
    x = clampCoord(x)
    y = clampCoord(y)
    w = clampCoord(w)
    h = clampCoord(h)
    return countPixels(ram, (px, py) => {
      if (px < x || px >= x + w || py < y || py >= y + h) return false
      return px === x || px === x + w - 1 || py === y || py === y + h - 1
    })
  },
  disc(ram, x, y, r) {
    x = clampCoord(x)
    y = clampCoord(y)
    r = clampCoord(r)
    return Math.floor(countPixels(ram, (px, py) => r >= 0 && inDisc(px - x, py - y, r)) / 32)
  },
  ring(ram, x, y, r) {
    x = clampCoord(x)
    y = clampCoord(y)
    r = clampCoord(r)
    return countPixels(ram, (px, py) => r >= 0 && onRing(px - x, py - y, r))
  },
  line(ram, x0, y0, x1, y1) {
    // Logical positions the camera can show reach past ±32768 (a camera at 32767 shows
    // y up to 32894), so the key must not let (x, 32768) alias (x + 1, −32768).
    const key = (px, py) => (px + 70000) * 140000 + (py + 70000)
    const points = new Set()
    for (const [px, py] of linePoints(clampCoord(x0), clampCoord(y0), clampCoord(x1), clampCoord(y1))) {
      points.add(key(px, py))
    }
    return countPixels(ram, (px, py) => points.has(key(px, py)))
  },
  sprite(ram, n, x, y, flip, w, h) {
    x = clampCoord(x)
    y = clampCoord(y)
    const column = (n & 255) % 16
    const row = (n & 255) >> 4
    let cells = 0
    // Only the cells that are on the sheet can count: at most 16 × 16 of them.
    for (let j = 0; j < h && row + j < 16; j++) {
      for (let i = 0; i < w && column + i < 16; i++) {
        const di = flip & 1 ? w - 1 - i : i // where the flips draw sheet cell (i, j) of the block
        const dj = flip & 2 ? h - 1 - j : j
        if (cellShows(ram, x + 8 * di, y + 8 * dj)) cells++
      }
    }
    return 32 * cells
  },
  tiles(ram, mx, my, x, y, w, h) {
    x = clampCoord(x)
    y = clampCoord(y)
    let cells = 0
    for (let cy = 0; cy < MAP_H; cy++) {
      for (let cx = 0; cx < MAP_W; cx++) {
        const col = cx - mx
        const row = cy - my
        if (col < 0 || col >= w || row < 0 || row >= h) continue
        if (cellShows(ram, x + 8 * col, y + 8 * row)) cells++
      }
    }
    return 32 * cells
  },
}

/** Register set-ups every shape is tried under: [label, apply(gpu, ram)]. */
const SETUPS = [
  ['boot registers', () => {}],
  ['camera (37, −21)', (gpu) => gpu.camera(37, -21)],
  ['a one-pixel clip', (gpu) => gpu.clip(100, 77, 1, 1)],
  ['a one-pixel clip in the corner', (gpu) => gpu.clip(191, 127, 1, 1)],
  ['an empty clip', (gpu) => gpu.clip(50, 50, 0, 0)],
  ['a one-column clip', (gpu) => gpu.clip(101, 0, 1, 128)],
  ['a two-column clip on an odd pixel', (gpu) => gpu.clip(99, 3, 2, 120)],
  ['a one-row clip', (gpu) => gpu.clip(0, 63, 192, 1)],
  ['a small clip and a camera', (gpu) => (gpu.clip(13, 9, 21, 30), gpu.camera(-5, 11))],
  ['camera at (32767, 32767)', (gpu) => gpu.camera(32767, 32767)],
  ['camera at (−32768, −32768)', (gpu) => gpu.camera(-32768, -32768)],
  ['camera at (32767, −32768) with a clip', (gpu) => (gpu.camera(32767, -32768), gpu.clip(7, 7, 100, 50))],
  ['a poked clip that reaches past the screen', (gpu, ram) => ram.set([180, 120, 255, 255], REG.CLIP_X)],
  ['a poked clip that starts off the screen', (gpu, ram) => ram.set([200, 10, 30, 30], REG.CLIP_X)],
]

/** Assert gpu.cost for one call under every set-up. */
function checkEverywhere(name, args) {
  for (const [label, apply] of SETUPS) {
    const { ram, gpu } = fresh()
    apply(gpu, ram)
    gpu[name](...args)
    const want = expected[name](ram, ...args)
    assert.equal(gpu.cost, want, `gpu.cost after ${name}(${args.join(', ')}) with ${label}`)
  }
}

/** Seeded random register values, sometimes hostile, sometimes extreme. */
function randomRegisters(r, gpu, ram) {
  gpu.reset()
  const roll = r.int(0, 9)
  if (roll < 5) gpu.camera(r.int(-70, 70), r.int(-70, 70))
  else if (roll < 7) gpu.camera(r.pick([-32768, 32767, 32000, -32700]), r.pick([-32768, 32767, 0, 31000]))
  const clip = r.int(0, 9)
  if (clip < 4) gpu.clip(r.int(-20, 190), r.int(-20, 126), r.int(-3, 220), r.int(-3, 150))
  else if (clip < 6) gpu.clip(r.int(0, 191), r.int(0, 127), r.int(1, 3), r.int(1, 3))
  else if (clip < 7) ram.set([r.int(0, 255), r.int(0, 255), r.int(0, 255), r.int(0, 255)], REG.CLIP_X)
}

function fuzz(name, seed, rounds, makeArgs) {
  const r = rng(seed)
  const { ram, gpu } = fresh()
  for (let i = 0; i < rounds; i++) {
    randomRegisters(r, gpu, ram)
    const args = makeArgs(r, registers(ram))
    gpu[name](...args)
    const want = expected[name](ram, ...args)
    if (gpu.cost !== want) {
      const reg = registers(ram)
      assert.fail(
        `gpu.cost is ${gpu.cost}, brute force says ${want}, after ${name}(${args.join(', ')}) with ` +
          `camera (${reg.camX}, ${reg.camY}) and clip registers [${[...ram.subarray(REG.CLIP_X, REG.CLIP_X + 4)].join(', ')}] (round ${i}, seed ${seed})`,
      )
    }
  }
}

/** A coordinate that is usually on or near what the camera shows, sometimes far away. */
const near = (r, cam, size) => {
  const roll = r.int(0, 9)
  if (roll < 7) return cam + r.int(-40, size + 40)
  if (roll < 9) return cam + r.int(-3000, 3000)
  return r.pick([-32768, 32767, INT_MIN, INT_MAX, 0])
}

// ------------------------------------------------------------------ fixed costs

test('cost: clear is 768 whatever the registers say, and a new Gpu starts at 0', () => {
  const { ram, gpu } = fresh()
  assert.equal(gpu.cost, 0)
  gpu.clear(3)
  assert.equal(gpu.cost, 768)
  gpu.clip(5, 5, 1, 1)
  gpu.camera(900, 900)
  gpu.fill(0, 0, 1, 1, 1)
  assert.equal(gpu.cost, 0)
  gpu.clear(0)
  assert.equal(gpu.cost, 768)
  assert.equal(ram[MEM.VRAM], 0)
})

test('cost: reset() puts it back to 0', () => {
  const { gpu } = fresh()
  gpu.clear(1)
  gpu.reset()
  assert.equal(gpu.cost, 0)
})

test('cost: the calls that are free leave the last cost alone', () => {
  const { gpu } = fresh()
  gpu.rect(10, 10, 4, 4, 7)
  assert.equal(gpu.cost, 12)
  gpu.plot(1, 1, 3)
  gpu.point(1, 1)
  gpu.tile(0, 0)
  gpu.tileSet(0, 0, 5)
  gpu.flag(1)
  gpu.flagSet(1, 2)
  gpu.camera(3, 3)
  gpu.clip(0, 0, 50, 50)
  gpu.remap(1, 2)
  gpu.key(3)
  gpu.palette(1, 2, 3, 4)
  assert.equal(gpu.cost, 12, 'only clear, line, rect, fill, ring, disc, sprite, tiles and print set gpu.cost')
})

test('cost: the examples of the specification', () => {
  const { gpu } = fresh()
  const cost = (name, ...args) => (gpu[name](...args), gpu.cost)
  assert.equal(cost('fill', 0, 0, 192, 128, 1), 768)
  assert.equal(cost('fill', 0, 0, 10, 10, 1), 3, '100 pixels')
  assert.equal(cost('fill', 187, 0, 10, 10, 1), 1, '50 pixels on screen')
  assert.equal(cost('fill', 0, 0, 8, 3, 1), 0, '24 pixels: under one cycle')
  assert.equal(cost('fill', 0, 0, 8, 4, 1), 1, '32 pixels')
  assert.equal(cost('fill', 500, 500, 10, 10, 1), 0)
  assert.equal(cost('fill', 0, 0, 0, 5, 1), 0)
  assert.equal(cost('fill', 0, 0, 5, -1, 1), 0)
  assert.equal(cost('line', 0, 0, 9, 0, 1), 10)
  assert.equal(cost('line', 182, 3, 201, 3, 1), 10)
  assert.equal(cost('line', 5, 5, 5, 5, 1), 1)
  assert.equal(cost('line', -5, -5, -1, -1, 1), 0)
  assert.equal(cost('rect', 10, 10, 4, 4, 1), 12, 'corners count once')
  assert.equal(cost('rect', 10, 10, 1, 1, 1), 1)
  assert.equal(cost('rect', 10, 10, 2, 2, 1), 4)
  assert.equal(cost('rect', 10, 10, 1, 9, 1), 9)
  assert.equal(cost('rect', 10, 10, 9, 1, 1), 9)
  assert.equal(cost('rect', 10, 10, 9, 2, 1), 18)
  assert.equal(cost('rect', 10, 10, 0, 9, 1), 0)
  assert.equal(cost('ring', 50, 50, 0, 1), 1)
  assert.equal(cost('ring', 50, 50, 1, 1), 8)
  assert.equal(cost('ring', 50, 50, -1, 1), 0)
  assert.equal(cost('disc', 50, 50, 3, 1), 1, '37 pixels')
  assert.equal(cost('disc', 50, 50, 0, 1), 0, 'one pixel')
  assert.equal(cost('disc', 50, 50, -1, 1), 0)
  assert.equal(cost('disc', 96, 64, 2000, 1), 768, 'the whole screen')
})

// ----------------------------------------------------------------------- shapes

test('cost: fill is ⌊p / 32⌋ of the pixels inside the clip rectangle', () => {
  for (const args of [
    [0, 0, 192, 128, 1],
    [-10, -10, 20, 20, 1],
    [100, 77, 1, 1, 1],
    [99, 0, 3, 128, 1],
    [0, 0, 32767, 32767, 1],
    [-32768, -32768, 32767, 32767, 1],
    [INT_MIN, INT_MIN, INT_MAX, INT_MAX, 1],
    [32767, 32767, 5, 5, 1],
    [32760, 32760, 100, 100, 1],
    [50, 60, 0, 10, 1],
    [50, 60, 10, -4, 1],
  ]) {
    checkEverywhere('fill', args)
  }
  fuzz('fill', 101, 1500, (r, reg) => [near(r, reg.camX, 192), near(r, reg.camY, 128), r.pick([r.int(-2, 40), r.int(0, 300), 32767, INT_MAX]), r.pick([r.int(-2, 40), r.int(0, 200), 32767]), r.int(0, 15)])
})

test('cost: rect is the outline pixels inside the clip rectangle, each counted once', () => {
  for (const args of [
    [0, 0, 192, 128, 1],
    [-1, -1, 194, 130, 1],
    [100, 77, 1, 1, 1],
    [100, 70, 1, 20, 1],
    [90, 77, 30, 1, 1],
    [99, 76, 2, 2, 1],
    [98, 75, 3, 3, 1],
    [-32768, -32768, 32767, 32767, 1],
    [0, 0, 32767, 32767, 1],
    [32766, 32766, 5, 5, 1],
    [50, 60, 0, 10, 1],
  ]) {
    checkEverywhere('rect', args)
  }
  fuzz('rect', 102, 1500, (r, reg) => [near(r, reg.camX, 192), near(r, reg.camY, 128), r.pick([r.int(-2, 40), r.int(0, 300), 32767]), r.pick([r.int(-2, 40), r.int(0, 200), 32767, INT_MAX]), r.int(0, 15)])
})

test('cost: line is the pixels of the spec’s walk inside the clip rectangle', () => {
  for (const args of [
    [0, 0, 191, 127, 1],
    [191, 127, 0, 0, 1],
    [0, 127, 191, 0, 1],
    [100, 77, 100, 77, 1],
    [100, 0, 100, 127, 1],
    [0, 77, 191, 77, 1],
    [-50, 77, 300, 78, 1],
    [101, -40, 99, 300, 1],
    [-32768, -32768, 32767, 32767, 1],
    [32767, -32768, -32768, 32767, 1],
    [-32768, 77, 32767, 78, 1],
    [100, -32768, 101, 32767, 1],
    [-3000, -1900, 3100, 2050, 1],
    [32767, 32767, 32700, 32600, 1],
  ]) {
    checkEverywhere('line', args)
  }
  fuzz('line', 103, 700, (r, reg) => [near(r, reg.camX, 192), near(r, reg.camY, 128), near(r, reg.camX, 192), near(r, reg.camY, 128), r.int(0, 15)])
  // Lines aimed through the clip rectangle from far away, at every slope.
  fuzz('line', 104, 500, (r, reg) => {
    const tx = reg.camX + r.int(reg.x0 - 2, reg.x1 + 2)
    const ty = reg.camY + r.int(reg.y0 - 2, reg.y1 + 2)
    const dx = r.int(-400, 400)
    const dy = r.int(-400, 400)
    const k = r.int(1, 30)
    return [tx - dx * k, ty - dy * k, tx + dx * r.int(0, 30), ty + dy * r.int(0, 30), 1]
  })
})

test('cost: ring is the outline pixels inside the clip rectangle', () => {
  for (const args of [
    [96, 64, 0, 1],
    [96, 64, 1, 1],
    [96, 64, 2, 1],
    [96, 64, 5, 1],
    [96, 64, 63, 1],
    [96, 64, 64, 1],
    [96, 64, 200, 1],
    [100, 77, 0, 1],
    [100, 70, 7, 1],
    [93, 77, 7, 1],
    [0, 0, 32767, 1],
    [96, 32767, 32767, 1],
    [-23075, -23075, 32767, 1],
    [32767, 32767, 3, 1],
    [96, 64, -1, 1],
    [96, 64, INT_MAX, 1],
  ]) {
    checkEverywhere('ring', args)
  }
  fuzz('ring', 105, 1200, (r, reg) => [near(r, reg.camX, 192), near(r, reg.camY, 128), r.pick([r.int(-1, 12), r.int(0, 70), r.int(0, 400), 32767]), r.int(0, 15)])
  // Huge rings whose outline passes through or just beside the clip rectangle.
  fuzz('ring', 106, 1200, (r, reg) => {
    const radius = r.pick([r.int(300, 3000), r.int(3000, 32767), 32767])
    const tx = reg.camX + r.int(reg.x0 - 3, reg.x1 + 3)
    const ty = reg.camY + r.int(reg.y0 - 3, reg.y1 + 3)
    // a centre `radius` away from (tx, ty) in a random direction, give or take a pixel
    const a = r.int(0, 6283) / 1000
    return [Math.round(tx + Math.cos(a) * radius) + r.int(-2, 2), Math.round(ty + Math.sin(a) * radius) + r.int(-2, 2), radius, 1]
  })
})

test('cost: disc is ⌊p / 32⌋ of the pixels inside the clip rectangle', () => {
  for (const args of [
    [96, 64, 0, 1],
    [96, 64, 1, 1],
    [96, 64, 2, 1],
    [96, 64, 3, 1],
    [96, 64, 8, 1],
    [96, 64, 63, 1],
    [96, 64, 64, 1],
    [96, 64, 200, 1],
    [100, 77, 0, 1],
    [0, 0, 9, 1],
    [0, 64, 100, 1],
    [0, 0, 32767, 1],
    [96, 32767, 32767, 1],
    [-23075, -23075, 32767, 1],
    [32767, 32767, 3, 1],
    [96, 64, -1, 1],
    [96, 64, INT_MAX, 1],
  ]) {
    checkEverywhere('disc', args)
  }
  fuzz('disc', 107, 1500, (r, reg) => [near(r, reg.camX, 192), near(r, reg.camY, 128), r.pick([r.int(-1, 12), r.int(0, 70), r.int(0, 400), 32767]), r.int(0, 15)])
  // Huge discs whose edge crosses the clip rectangle: thin slivers and cut corners.
  fuzz('disc', 108, 1500, (r, reg) => {
    const radius = r.pick([r.int(64, 300), r.int(300, 3000), r.int(3000, 32767), 32767])
    const tx = reg.camX + r.int(reg.x0 - 3, reg.x1 + 3)
    const ty = reg.camY + r.int(reg.y0 - 3, reg.y1 + 3)
    const a = r.int(0, 6283) / 1000
    return [Math.round(tx + Math.cos(a) * radius) + r.int(-2, 2), Math.round(ty + Math.sin(a) * radius) + r.int(-2, 2), radius, 1]
  })
})

test('cost: disc and ring draw exactly the pixels they are charged for', () => {
  // The same brute-force predicate, checked against the screen as well as the cost.
  const r = rng(109)
  for (let i = 0; i < 300; i++) {
    const { ram, gpu } = fresh()
    randomRegisters(r, gpu, ram)
    const reg = registers(ram)
    const radius = r.pick([r.int(0, 20), r.int(20, 200), r.int(200, 32767)])
    const tx = reg.camX + r.int(reg.x0 - 3, reg.x1 + 3)
    const ty = reg.camY + r.int(reg.y0 - 3, reg.y1 + 3)
    const a = r.int(0, 6283) / 1000
    const x = clampCoord(Math.round(tx + Math.cos(a) * radius * r.pick([0, 0.5, 1, 1])))
    const y = clampCoord(Math.round(ty + Math.sin(a) * radius * r.pick([0, 0.5, 1, 1])))
    for (const [name, has] of [
      ['disc', (px, py) => inDisc(px - x, py - y, radius)],
      ['ring', (px, py) => onRing(px - x, py - y, radius)],
    ]) {
      ram.fill(0, MEM.VRAM, MEM.VRAM + MEM.VRAM_SIZE)
      gpu[name](x, y, radius, 5)
      let lit = 0
      for (let a2 = MEM.VRAM; a2 < MEM.VRAM + MEM.VRAM_SIZE; a2++) lit += (ram[a2] & 15 ? 1 : 0) + (ram[a2] >> 4 ? 1 : 0)
      assert.equal(lit, countPixels(ram, has), `${name}(${x}, ${y}, ${radius}) lit pixels, camera (${reg.camX}, ${reg.camY}), clip ${[...ram.subarray(REG.CLIP_X, REG.CLIP_X + 4)]}`)
    }
  }
})

test('cost: discs in narrow clips, every alignment, drawn and charged exactly', () => {
  // The tall, narrow parts are written a word column (or two) at a time, farthest
  // column first; sweep clip widths and offsets across word boundaries and centres on
  // either side, inside, and at the edges of the clip.
  const { ram, gpu } = fresh()
  for (const radius of [1, 2, 5, 13, 63, 200, 32767]) {
    for (let width = 1; width <= 18; width += width < 4 ? 1 : 5) {
      for (let x0 = 96; x0 < 112; x0++) {
        for (const dx of [-radius, -radius + 1, -3, -1, 0, 1, 2, width, width + 4, radius - 1, radius]) {
          gpu.reset()
          gpu.clip(x0, 0, width, 128)
          const cx = x0 + dx
          const cy = 64 + (radius % 7)
          ram.fill(0, MEM.VRAM, MEM.VRAM + MEM.VRAM_SIZE)
          gpu.disc(cx, cy, radius, 5)
          const has = (px, py) => inDisc(px - cx, py - cy, radius)
          const want = countPixels(ram, has)
          let lit = 0
          let stray = 0
          for (let sy = 0; sy < SCREEN_H; sy++) {
            for (let sx = 0; sx < SCREEN_W; sx++) {
              const b = ram[MEM.VRAM + sy * 96 + (sx >> 1)]
              if ((sx & 1 ? b >> 4 : b & 15) === 0) continue
              lit++
              if (sx < x0 || sx >= x0 + width || !has(sx, sy)) stray++
            }
          }
          const what = `disc(${cx}, ${cy}, ${radius}) in clip(${x0}, 0, ${width}, 128)`
          assert.equal(stray, 0, `${what}: pixels outside the disc or the clip`)
          assert.equal(lit, want, `${what}: pixels lit`)
          assert.equal(gpu.cost, Math.floor(want / 32), `${what}: cost`)
        }
      }
    }
  }
})

// --------------------------------------------------------------- sprites, tiles

test('cost: sprite is 32 for each cell on the sheet that is at least partly inside the clip rectangle', () => {
  for (const args of [
    [0, 0, 0, 0, 1, 1],
    [0, 96, 60, 0, 2, 2],
    [0, 184, 0, 0, 2, 2],
    [0, 177, 0, 0, 2, 2],
    [0, -7, -7, 0, 1, 1],
    [0, -8, 0, 0, 1, 1],
    [15, 0, 0, 0, 2, 1],
    [15, 0, 0, 1, 2, 1],
    [240, 0, 0, 0, 1, 2],
    [240, 0, 0, 2, 1, 2],
    [255, 100, 70, 3, 4, 4],
    [0, 0, 0, 0, 16, 16],
    [0, 0, 0, 3, 16, 16],
    [0, 0, 0, 0, 0, 5],
    [0, 0, 0, 0, 5, -1],
    [0, 0, 0, 0, INT_MAX, INT_MAX],
    [0, 0, 0, 3, INT_MAX, INT_MAX],
    [17, -32768, -32768, 0, INT_MAX, INT_MAX],
    [0, 32767, 32767, 0, 3, 3],
    [0, 32700, 32700, 3, 30, 30],
    [300, 95, 70, 1, 3, 2],
  ]) {
    checkEverywhere('sprite', args)
  }
  fuzz('sprite', 110, 2500, (r, reg) => [
    r.int(0, 255),
    near(r, reg.camX, 192),
    near(r, reg.camY, 128),
    r.int(0, 3),
    r.pick([1, 2, r.int(0, 6), r.int(0, 40), INT_MAX, -1]),
    r.pick([1, 2, r.int(0, 6), r.int(0, 40), INT_MAX]),
  ])
  // Flipped blocks so large that only their far end lands on the screen.
  fuzz('sprite', 111, 800, (r, reg) => {
    const w = r.int(1, 20)
    const h = r.int(1, 20)
    return [r.int(0, 255), reg.camX + r.int(-8 * w, 192), reg.camY + r.int(-8 * h, 128), r.int(0, 3), w, h]
  })
})

test('cost: tiles is 32 for each map cell of the request that shows at all, drawn or not', () => {
  for (const args of [
    [0, 0, 0, 0, 24, 16, 0],
    [0, 0, 0, 0, 128, 64, 0],
    [0, 0, 4, 0, 1, 1, 0],
    [126, 0, 0, 0, 5, 1, 0],
    [0, 62, 0, 0, 3, 5, 0],
    [-2, -2, 0, 0, 5, 5, 0],
    [0, 0, -7, -7, 25, 17, 0],
    [0, 0, 0, 0, 24, 16, 0x80],
    [0, 0, 0, 0, 0, 5, 0],
    [0, 0, 0, 0, 5, -3, 0],
    [0, 0, 0, 0, INT_MAX, INT_MAX, 0],
    [INT_MIN, INT_MIN, 0, 0, INT_MAX, INT_MAX, 0],
    [-5, -5, -32768, -32768, INT_MAX, INT_MAX, 0],
    [100, 50, 32767, 32767, 4, 4, 0],
    [0, 0, 32000, 32000, 128, 64, 0],
    [127, 63, 96, 64, 9, 9, 0],
    [200, 0, 0, 0, 3, 3, 0],
  ]) {
    checkEverywhere('tiles', args)
  }
  // An empty map and a full one cost the same: the charge is for looking, not drawing.
  const { ram, gpu } = fresh()
  gpu.tiles(0, 0, 0, 0, 24, 16, 0)
  const empty = gpu.cost
  ram.fill(7, MEM.MAP, MEM.MAP + MEM.MAP_SIZE)
  gpu.tiles(0, 0, 0, 0, 24, 16, 0)
  assert.equal(gpu.cost, empty)
  assert.equal(empty, 32 * 24 * 16)
  gpu.tiles(0, 0, 0, 0, 24, 16, 0x40) // no tile has that flag: nothing drawn, same charge
  assert.equal(gpu.cost, empty)

  fuzz('tiles', 112, 900, (r, reg) => [
    r.pick([0, r.int(-3, 130), r.int(-3, 130), INT_MIN, 127]),
    r.pick([0, r.int(-3, 66), r.int(-3, 66), 63]),
    near(r, reg.camX, 192),
    near(r, reg.camY, 128),
    r.pick([r.int(-1, 30), r.int(0, 140), INT_MAX]),
    r.pick([r.int(-1, 20), r.int(0, 70), INT_MAX]),
    r.pick([0, 0, 1, 0xff]),
  ])
})

// ------------------------------------------------------------------------- text

test('cost: print is 16 for each character, spaces and newlines included, drawn or not', () => {
  const { gpu } = fresh()
  const cost = (text, x = 0, y = 0) => (gpu.print(text, x, y, 7), gpu.cost)
  assert.equal(cost(''), 0)
  assert.equal(cost('A'), 16)
  assert.equal(cost('HELLO'), 80)
  assert.equal(cost('A B\nC'), 80)
  assert.equal(cost('     '), 80)
  assert.equal(cost('\n\n\n'), 48)
  assert.equal(cost('é\u0001\u007f'), 48, 'codes outside 32–126 are spaces, and cost the same')
  assert.equal(cost('HELLO', 5000, 5000), 80, 'off screen')
  assert.equal(cost('x'.repeat(1000)), 16000)
  gpu.clip(0, 0, 0, 0)
  assert.equal(cost('HELLO'), 80, 'clipped away')
  gpu.camera(32767, -32768)
  assert.equal(cost('HELLO', -32768, 32767), 80)
})
