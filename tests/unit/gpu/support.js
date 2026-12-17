// Shared support for the Gpu unit tests: a fresh machine-less Gpu, pixel helpers,
// a tiny deterministic random source, and SlowGpu — a deliberately naive model that
// follows docs/spec/02-graphics.md one pixel at a time with no clipping shortcuts.
// The real Gpu must light exactly the pixels the model lights.
import assert from 'node:assert/strict'
import { Gpu } from '../../../src/machine/gpu.js'
import { FONT } from '../../../src/machine/font.js'
import {
  SCREEN_W,
  SCREEN_H,
  VRAM_STRIDE,
  SHEET_W,
  SHEET_H,
  SHEET_STRIDE,
  MAP_W,
  MAP_H,
  MEM,
  REG,
} from '../../../src/spec/memory.js'

/** A Gpu on its own zeroed 64 KB of RAM, with boot register values. */
export function fresh() {
  const ram = new Uint8Array(65536)
  const gpu = new Gpu(ram)
  gpu.reset()
  return { ram, gpu }
}

/** Colour of screen pixel (x, y) read straight from VRAM. */
export function px(ram, x, y) {
  assert.ok(x >= 0 && x < SCREEN_W && y >= 0 && y < SCREEN_H, `px(${x}, ${y}) is off screen`)
  const b = ram[MEM.VRAM + y * VRAM_STRIDE + (x >> 1)]
  return x & 1 ? b >> 4 : b & 15
}

/** Write one sprite-sheet pixel. */
export function setSheet(ram, sx, sy, c) {
  const a = MEM.SPRITES + sy * SHEET_STRIDE + (sx >> 1)
  ram[a] = sx & 1 ? (ram[a] & 0x0f) | (c << 4) : (ram[a] & 0xf0) | c
}

/** Read one sprite-sheet pixel. */
export function getSheet(ram, sx, sy) {
  const b = ram[MEM.SPRITES + sy * SHEET_STRIDE + (sx >> 1)]
  return sx & 1 ? b >> 4 : b & 15
}

/** All lit (non-zero) screen pixels as sorted "x,y:c" strings. */
export function lit(ram) {
  const out = []
  for (let y = 0; y < SCREEN_H; y++) {
    for (let x = 0; x < SCREEN_W; x++) {
      const c = px(ram, x, y)
      if (c !== 0) out.push(`${x},${y}:${c}`)
    }
  }
  return out
}

/** The screen region [x, x+w) × [y, y+h) as rows of hex digits ('.' for colour 0). */
export function grab(ram, x, y, w, h) {
  const rows = []
  for (let j = 0; j < h; j++) {
    let row = ''
    for (let i = 0; i < w; i++) {
      const c = px(ram, x + i, y + j)
      row += c === 0 ? '.' : c.toString(16)
    }
    rows.push(row)
  }
  return rows
}

/** Number of non-zero screen pixels. */
export function countLit(ram) {
  let n = 0
  for (let y = 0; y < SCREEN_H; y++) for (let x = 0; x < SCREEN_W; x++) if (px(ram, x, y) !== 0) n++
  return n
}

/** Assert two RAM images are identical; on failure name the first differing byte/pixel. */
export function assertSameRam(actual, expected, label) {
  for (let a = 0; a < 65536; a++) {
    if (actual[a] === expected[a]) continue
    let where = `address 0x${a.toString(16)}`
    if (a < MEM.VRAM + MEM.VRAM_SIZE) {
      const y = Math.floor(a / VRAM_STRIDE)
      const x = (a % VRAM_STRIDE) * 2
      const lowDiffers = (actual[a] & 15) !== (expected[a] & 15)
      const sx = lowDiffers ? x : x + 1
      where = `screen pixel (${sx}, ${y}): got ${px(actual, sx, y)}, expected ${px(expected, sx, y)}`
    }
    assert.fail(`${label}: RAM differs at ${where}`)
  }
}

/** Deterministic xorshift32 random source for the fuzz tests. */
export function rng(seed) {
  let s = seed >>> 0 || 1
  const next = () => {
    s ^= s << 13
    s >>>= 0
    s ^= s >>> 17
    s ^= s << 5
    s >>>= 0
    return s
  }
  return {
    /** integer in [lo, hi] */
    int: (lo, hi) => lo + (next() % (hi - lo + 1)),
    /** true with probability 1/n */
    oneIn: (n) => next() % n === 0,
    pick: (list) => list[next() % list.length],
  }
}

const clampCoord = (v) => Math.max(-32768, Math.min(32767, v))

/** The calls that set gpu.cost (07-interfaces.md §2). */
export const COSTED = ['clear', 'line', 'rect', 'fill', 'ring', 'disc', 'sprite', 'tiles', 'print']

/**
 * The slow, literal model of 02-graphics.md. Every drawn pixel goes through put(),
 * which is the three-step pipeline of §1 and nothing else. Shapes loop over their
 * whole extent, so only call it with modest sizes.
 *
 * It also models gpu.cost (01-machine.md §2) the slow way: put() remembers which
 * screen pixels a call reached, and the shape's cost is worked out from how many.
 */
export class SlowGpu {
  constructor(ram) {
    this.ram = ram
    this.cost = 0
    /** Screen pixels reached by the call in progress, as y * SCREEN_W + x. */
    this.reached = new Set()
  }

  s16(addr) {
    const v = this.ram[addr] | (this.ram[addr + 1] << 8)
    return v >= 0x8000 ? v - 0x10000 : v
  }

  /** Does logical (x, y) land inside the clip rectangle (and the screen)? */
  shows(x, y) {
    const ram = this.ram
    const sx = x - this.s16(REG.CAMERA_X)
    const sy = y - this.s16(REG.CAMERA_Y)
    const clipX = ram[REG.CLIP_X]
    const clipY = ram[REG.CLIP_Y]
    if (sx < clipX || sx >= clipX + ram[REG.CLIP_W] || sy < clipY || sy >= clipY + ram[REG.CLIP_H]) return false
    return sx >= 0 && sx < SCREEN_W && sy >= 0 && sy < SCREEN_H
  }

  /** Is any pixel of the 8 × 8 cell at logical (x, y) inside the clip rectangle? */
  cellShows(x, y) {
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) if (this.shows(x + i, y + j)) return true
    return false
  }

  /** §1: camera, clip (and screen), remap. */
  put(x, y, c) {
    const ram = this.ram
    if (!this.shows(x, y)) return
    const sx = x - this.s16(REG.CAMERA_X)
    const sy = y - this.s16(REG.CAMERA_Y)
    this.reached.add(sy * SCREEN_W + sx)
    const ink = ram[REG.REMAP + (c & 15)] & 15
    const a = MEM.VRAM + sy * VRAM_STRIDE + (sx >> 1)
    ram[a] = sx & 1 ? (ram[a] & 0x0f) | (ink << 4) : (ram[a] & 0xf0) | ink
  }

  plot(x, y, c) {
    this.put(clampCoord(x), clampCoord(y), c)
  }

  clear(c) {
    this.ram.fill((c & 15) * 0x11, MEM.VRAM, MEM.VRAM + MEM.VRAM_SIZE)
    this.cost = 768
  }

  line(x0, y0, x1, y1, c) {
    x0 = clampCoord(x0)
    y0 = clampCoord(y0)
    x1 = clampCoord(x1)
    y1 = clampCoord(y1)
    const dx = Math.abs(x1 - x0)
    const sx = x0 < x1 ? 1 : -1
    const dy = -Math.abs(y1 - y0)
    const sy = y0 < y1 ? 1 : -1
    let err = dx + dy
    this.reached.clear()
    for (;;) {
      this.put(x0, y0, c)
      if (x0 === x1 && y0 === y1) break
      const e2 = 2 * err
      if (e2 >= dy) {
        err += dy
        x0 += sx
      }
      if (e2 <= dx) {
        err += dx
        y0 += sy
      }
    }
    this.cost = this.reached.size
  }

  fill(x, y, w, h, c) {
    x = clampCoord(x)
    y = clampCoord(y)
    w = clampCoord(w)
    h = clampCoord(h)
    this.reached.clear()
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.put(x + i, y + j, c)
    this.cost = Math.floor(this.reached.size / 32)
  }

  rect(x, y, w, h, c) {
    x = clampCoord(x)
    y = clampCoord(y)
    w = clampCoord(w)
    h = clampCoord(h)
    this.reached.clear()
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        if (i === 0 || j === 0 || i === w - 1 || j === h - 1) this.put(x + i, y + j, c)
      }
    }
    this.cost = this.reached.size
  }

  disc(x, y, r, c) {
    x = clampCoord(x)
    y = clampCoord(y)
    r = clampCoord(r)
    const inside = (dx, dy) => dx * dx + dy * dy <= r * r + r
    this.reached.clear()
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (inside(dx, dy)) this.put(x + dx, y + dy, c)
    this.cost = Math.floor(this.reached.size / 32)
  }

  ring(x, y, r, c) {
    x = clampCoord(x)
    y = clampCoord(y)
    r = clampCoord(r)
    const inside = (dx, dy) => dx * dx + dy * dy <= r * r + r
    this.reached.clear()
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (!inside(dx, dy)) continue
        if (!inside(dx - 1, dy) || !inside(dx + 1, dy) || !inside(dx, dy - 1) || !inside(dx, dy + 1)) {
          this.put(x + dx, y + dy, c)
        }
      }
    }
    this.cost = this.reached.size
  }

  sprite(n, x, y, flip, w, h) {
    x = clampCoord(x)
    y = clampCoord(y)
    this.spriteAt(n, x, y, flip, w, h)
    // 32 for each cell of the block that is on the sheet and shows at all. Block cell
    // (i, j), as drawn, comes from the sheet cell the flips map it to.
    let cells = 0
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const column = ((n & 255) % 16) + (flip & 1 ? w - 1 - i : i)
        const row = ((n & 255) >> 4) + (flip & 2 ? h - 1 - j : j)
        if (column < 16 && row < 16 && this.cellShows(x + 8 * i, y + 8 * j)) cells++
      }
    }
    this.cost = 32 * cells
  }

  /** sprite() once its position arguments have been clamped. */
  spriteAt(n, x, y, flip, w, h) {
    n &= 255
    const left = (n % 16) * 8
    const top = (n >> 4) * 8
    const key = this.ram[REG.KEY]
    for (let py = 0; py < 8 * h; py++) {
      for (let px = 0; px < 8 * w; px++) {
        const u = left + (flip & 1 ? 8 * w - 1 - px : px)
        const v = top + (flip & 2 ? 8 * h - 1 - py : py)
        if (u >= SHEET_W || v >= SHEET_H) continue
        const s = getSheet(this.ram, u, v)
        if (s === key) continue
        this.put(x + px, y + py, s)
      }
    }
  }

  tiles(mx, my, x, y, w, h, mask) {
    x = clampCoord(x)
    y = clampCoord(y)
    this.cost = 0
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const cx = mx + col
        const cy = my + row
        if (cx < 0 || cx >= MAP_W || cy < 0 || cy >= MAP_H) continue
        // charged for every cell on the map that shows at all, drawn or not
        if (this.cellShows(x + 8 * col, y + 8 * row)) this.cost += 32
        const t = this.ram[MEM.MAP + cy * MAP_W + cx]
        if (t === 0) continue
        if (mask !== 0 && (this.ram[MEM.FLAGS + t] & mask) === 0) continue
        // §1: "Coordinate arguments are clamped" — x and y above. The cell position
        // x + 8·col is derived, not an argument, so it is not clamped a second time
        // (notes/issues/gpu-reconcile.md item 2).
        this.spriteAt(t, x + 8 * col, y + 8 * row, 0, 1, 1)
      }
    }
  }

  print(text, x, y, c) {
    const startX = clampCoord(x)
    let penX = startX
    let penY = clampCoord(y)
    this.cost = 16 * text.length
    for (let k = 0; k < text.length; k++) {
      const code = text.charCodeAt(k) // one cell per UTF-16 code unit
      if (code === 10) {
        penX = startX
        penY += 8
        continue
      }
      if (code >= 32 && code <= 126) {
        for (let row = 0; row < 8; row++) {
          for (let col = 0; col < 6; col++) {
            if (FONT[(code - 32) * 8 + row] & (32 >> col)) this.put(penX + col, penY + row, c)
          }
        }
      }
      penX += 6
    }
    return penX
  }
}

/** The points the spec's line algorithm visits, in order, as [x, y] pairs. */
export function linePoints(x0, y0, x1, y1) {
  const out = []
  const dx = Math.abs(x1 - x0)
  const sx = x0 < x1 ? 1 : -1
  const dy = -Math.abs(y1 - y0)
  const sy = y0 < y1 ? 1 : -1
  let err = dx + dy
  for (;;) {
    out.push([x0, y0])
    if (x0 === x1 && y0 === y1) break
    const e2 = 2 * err
    if (e2 >= dy) {
      err += dy
      x0 += sx
    }
    if (e2 <= dx) {
      err += dx
      y0 += sy
    }
  }
  return out
}
