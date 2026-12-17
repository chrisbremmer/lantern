// Reference model of the Lantern graphics hardware, written from docs/spec/02-graphics.md
// and docs/spec/01-machine.md §1 and §2 only. It is deliberately slow and literal: every
// shape is "for each position, does the spec say this pixel is drawn?", and every pixel
// goes through one `put` that is the pipeline of 02-graphics.md §1, step by step.
//
// Extra cycles (01-machine.md §2, 07-interfaces.md §2 `gpu.cost`) are counted, never
// calculated: `put` notes every distinct pixel that reaches the clip rectangle, and the
// sprite and tile costs ask of each cell's 64 pixels in turn whether one is inside it.
//
// It never looks at src/machine/gpu.js. The black-box tests in this directory compare
// the real Gpu against it.
import { FONT } from '../../../src/machine/font.js'
import {
  SCREEN_W,
  SCREEN_H,
  VRAM_STRIDE,
  SHEET_W,
  SHEET_H,
  SHEET_STRIDE,
  SPRITE_SIZE,
  MAP_W,
  MAP_H,
  FONT_W,
  FONT_H,
  MEM,
  REG,
  DEFAULT_PALETTE,
} from '../../../src/spec/memory.js'

/**
 * 02-graphics.md §1: "Coordinate arguments are clamped to the range −32768 … 32767
 * before use."
 *
 * Which arguments: every parameter whose kind is `coord` in src/spec/isa.js (05-syscalls.md
 * names `coord` as the kind of "coordinate arguments"). That is the positions of every
 * drawing call and also `w`, `h` of fill/rect and `r` of disc/ring. `int`-kind parameters
 * (sprite's w/h, everything of tiles but x/y, all of clip) are used as given.
 *
 * Only arguments are clamped. Positions worked out from them — the far edge of a fill, the
 * later sprites of a block, the later cells of tiles(), print's pen — are not clamped again.
 * (Settled in notes/issues/gpu-reconcile.md, items 1 and 2.)
 */
export const clamp16 = (v) => Math.max(-32768, Math.min(32767, v))

/** 01-machine.md §5: clamp(x, lo, hi) = max(lo, min(x, hi)). */
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi))

function readI16(mem, addr) {
  const v = mem[addr] | (mem[addr + 1] << 8)
  return v >= 0x8000 ? v - 0x10000 : v
}

function writeI16(mem, addr, v) {
  mem[addr] = v & 0xff
  mem[addr + 1] = (v >> 8) & 0xff
}

export class Model {
  /** @param {Uint8Array} font  95 × 8 glyph rows (07-interfaces.md §2) */
  constructor(font = FONT) {
    this.font = font
    /** Sheet, map, flags and registers live at their machine addresses. VRAM is `screen`. */
    this.mem = new Uint8Array(0x10000)
    /** The screen as a plain array: one colour (0–15) per pixel, row by row. */
    this.screen = new Uint8Array(SCREEN_W * SCREEN_H)
    /**
     * 07-interfaces.md §2: "extra cycles of the most recent clear / line / rect / fill /
     * ring / disc / sprite / tiles / print call". Other calls leave it alone.
     */
    this.cost = 0
    // Which screen pixels the call in progress has reached (see beginShape).
    this.reached = new Uint8Array(SCREEN_W * SCREEN_H)
    this.pixels = 0
    this.reset()
  }

  // ---- registers: read from memory on every use ("the registers are the truth") ----

  get camX() {
    return readI16(this.mem, REG.CAMERA_X)
  }
  get camY() {
    return readI16(this.mem, REG.CAMERA_Y)
  }
  get clipX() {
    return this.mem[REG.CLIP_X]
  }
  get clipY() {
    return this.mem[REG.CLIP_Y]
  }
  get clipW() {
    return this.mem[REG.CLIP_W]
  }
  get clipH() {
    return this.mem[REG.CLIP_H]
  }
  get keyColour() {
    return this.mem[REG.KEY]
  }

  /** Defaults of 01-machine.md §1 "Boot state" for the graphics registers. */
  reset() {
    DEFAULT_PALETTE.forEach(([r, g, b], i) => this.mem.set([r, g, b], REG.PALETTE + 3 * i))
    for (let i = 0; i < 16; i++) this.mem[REG.REMAP + i] = i
    this.mem[REG.KEY] = 0
    writeI16(this.mem, REG.CAMERA_X, 0)
    writeI16(this.mem, REG.CAMERA_Y, 0)
    this.mem[REG.CLIP_X] = 0
    this.mem[REG.CLIP_Y] = 0
    this.mem[REG.CLIP_W] = SCREEN_W
    this.mem[REG.CLIP_H] = SCREEN_H
  }

  // ---- the pixel pipeline (02-graphics.md §1) ----

  /**
   * Pipeline steps 1 and 2 for logical position (x, y): the index of the screen pixel
   * it lands on, or −1 when the clip rectangle (or the screen) drops it.
   *
   * 01-machine.md §2 counts pixels and cells "inside the clip rectangle". A pixel is a
   * thing on the screen, so a CLIP register poked to reach past the screen's edge adds
   * nothing: "inside" here is exactly "would be drawn".
   */
  landing(x, y) {
    const sx = x - this.camX
    const sy = y - this.camY
    if (sx < this.clipX || sx >= this.clipX + this.clipW) return -1
    if (sy < this.clipY || sy >= this.clipY + this.clipH) return -1
    if (sx < 0 || sx >= SCREEN_W || sy < 0 || sy >= SCREEN_H) return -1
    return sy * SCREEN_W + sx
  }

  /** Draw one pixel at logical (x, y) with colour c: camera, clip, remap. */
  put(x, y, c) {
    const at = this.landing(x, y)
    if (at < 0) return
    // "the distinct pixels the shape consists of ..., counted whether or not they change"
    if (!this.reached[at]) {
      this.reached[at] = 1
      this.pixels++
    }
    this.screen[at] = this.mem[REG.REMAP + (c & 15)] & 15
  }

  /** Start counting the distinct pixels of one shape inside the clip rectangle. */
  beginShape() {
    this.reached.fill(0)
    this.pixels = 0
  }

  /** Is any pixel of the 8 × 8 cell with its top-left at logical (x, y) inside the clip rectangle? */
  cellShows(x, y) {
    for (let j = 0; j < SPRITE_SIZE; j++) {
      for (let i = 0; i < SPRITE_SIZE; i++) if (this.landing(x + i, y + j) >= 0) return true
    }
    return false
  }

  /**
   * Call visit(x, y) for every logical position that the camera maps onto the screen.
   * Positions that are not visited can never be drawn (pipeline step 2), so a shape may
   * be drawn by asking, for each visited position, whether the shape contains it.
   */
  eachVisible(visit) {
    const camX = this.camX
    const camY = this.camY
    for (let sy = 0; sy < SCREEN_H; sy++) {
      for (let sx = 0; sx < SCREEN_W; sx++) visit(sx + camX, sy + camY)
    }
  }

  // ---- primitives (02-graphics.md §2) ----

  clear(c) {
    this.screen.fill(c & 15)
    this.cost = 768
  }

  plot(x, y, c) {
    this.put(clamp16(x), clamp16(y), c)
  }

  point(x, y) {
    const sx = clamp16(x) - this.camX
    const sy = clamp16(y) - this.camY
    if (sx < 0 || sx >= SCREEN_W || sy < 0 || sy >= SCREEN_H) return 0
    return this.screen[sy * SCREEN_W + sx]
  }

  /** The pseudocode of the spec, line for line. */
  line(x0, y0, x1, y1, c) {
    x0 = clamp16(x0)
    y0 = clamp16(y0)
    x1 = clamp16(x1)
    y1 = clamp16(y1)
    const dx = Math.abs(x1 - x0)
    const sx = x0 < x1 ? 1 : -1
    const dy = -Math.abs(y1 - y0)
    const sy = y0 < y1 ? 1 : -1
    let err = dx + dy
    this.beginShape()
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
    this.cost = this.pixels // line: p
  }

  fill(x, y, w, h, c) {
    x = clamp16(x)
    y = clamp16(y)
    w = clamp16(w) // w and h are `coord` parameters too
    h = clamp16(h)
    this.beginShape()
    if (w > 0 && h > 0) {
      this.eachVisible((px, py) => {
        if (px >= x && px <= x + w - 1 && py >= y && py <= y + h - 1) this.put(px, py, c)
      })
    }
    this.cost = Math.floor(this.pixels / 32) // fill: ⌊p / 32⌋
  }

  rect(x, y, w, h, c) {
    x = clamp16(x)
    y = clamp16(y)
    w = clamp16(w)
    h = clamp16(h)
    this.beginShape()
    if (w > 0 && h > 0) {
      this.eachVisible((px, py) => {
        const inside = px >= x && px <= x + w - 1 && py >= y && py <= y + h - 1
        const onEdge = px === x || px === x + w - 1 || py === y || py === y + h - 1
        if (inside && onEdge) this.put(px, py, c)
      })
    }
    this.cost = this.pixels // rect: p
  }

  disc(x, y, r, c) {
    x = clamp16(x)
    y = clamp16(y)
    r = clamp16(r) // r is a `coord` parameter too
    this.beginShape()
    if (r >= 0) {
      this.eachVisible((px, py) => {
        if (inDisc(px - x, py - y, r)) this.put(px, py, c)
      })
    }
    this.cost = Math.floor(this.pixels / 32) // disc: ⌊p / 32⌋
  }

  ring(x, y, r, c) {
    x = clamp16(x)
    y = clamp16(y)
    r = clamp16(r)
    this.beginShape()
    if (r >= 0) {
      this.eachVisible((px, py) => {
        if (onRing(px - x, py - y, r)) this.put(px, py, c)
      })
    }
    this.cost = this.pixels // ring: p
  }

  // ---- the same shapes as plain loops over the shape itself (small sizes only) ----
  // Used to cross-check the "for each visible position" forms above.

  fillLoops(x, y, w, h, c) {
    x = clamp16(x)
    y = clamp16(y)
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) this.put(x + i, y + j, c)
    }
  }

  rectLoops(x, y, w, h, c) {
    x = clamp16(x)
    y = clamp16(y)
    if (w <= 0 || h <= 0) return
    for (let i = 0; i < w; i++) {
      this.put(x + i, y, c)
      this.put(x + i, y + h - 1, c)
    }
    for (let j = 0; j < h; j++) {
      this.put(x, y + j, c)
      this.put(x + w - 1, y + j, c)
    }
  }

  discLoops(x, y, r, c) {
    x = clamp16(x)
    y = clamp16(y)
    // dx² <= r² + r < (r + 1)², so the disc fits in −r … r on both axes.
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (inDisc(dx, dy, r)) this.put(x + dx, y + dy, c)
      }
    }
  }

  ringLoops(x, y, r, c) {
    x = clamp16(x)
    y = clamp16(y)
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (onRing(dx, dy, r)) this.put(x + dx, y + dy, c)
      }
    }
  }

  // ---- sprites (02-graphics.md §3) ----

  /** Colour of sheet pixel (sx, sy): two pixels per byte, even x in the low nibble. */
  sheetPixel(sx, sy) {
    const byte = this.mem[MEM.SPRITES + sy * SHEET_STRIDE + (sx >> 1)]
    return sx & 1 ? byte >> 4 : byte & 15
  }

  sprite(n, x, y, flip, w, h) {
    x = clamp16(x)
    y = clamp16(y)
    this.spriteAt(n, x, y, flip, w, h)
    // "32 for each sprite cell of the block that is on the sheet and at least partly
    // inside the clip rectangle". Cell (i, j) of the block is sprite column (n % 16) + i,
    // row (n >> 4) + j of the sheet; the flips move where it is drawn, not what it is.
    let cells = 0
    const column = (n & 255) % 16
    const row = (n & 255) >> 4
    for (let j = 0; j < h && row + j < SHEET_H / SPRITE_SIZE; j++) {
      for (let i = 0; i < w && column + i < SHEET_W / SPRITE_SIZE; i++) {
        const di = flip & 1 ? w - 1 - i : i
        const dj = flip & 2 ? h - 1 - j : j
        if (this.cellShows(x + SPRITE_SIZE * di, y + SPRITE_SIZE * dj)) cells++
      }
    }
    this.cost = 32 * cells
  }

  /** sprite() after its position arguments have been clamped. */
  spriteAt(n, x, y, flip, w, h) {
    if (w <= 0 || h <= 0) return
    n &= 255
    const left = (n % 16) * SPRITE_SIZE
    const top = (n >> 4) * SPRITE_SIZE
    const blockW = SPRITE_SIZE * w
    const blockH = SPRITE_SIZE * h
    // (i, j) walks the source rectangle. Source pixels outside the sheet are not drawn,
    // so the walk stops at the sheet's right and bottom edges.
    for (let j = 0; j < blockH && top + j < SHEET_H; j++) {
      for (let i = 0; i < blockW && left + i < SHEET_W; i++) {
        const s = this.sheetPixel(left + i, top + j)
        if (s === this.keyColour) continue
        const dx = flip & 1 ? blockW - 1 - i : i
        const dy = flip & 2 ? blockH - 1 - j : j
        this.put(x + dx, y + dy, s)
      }
    }
  }

  // ---- tile map (02-graphics.md §4) ----

  tile(mx, my) {
    if (mx < 0 || mx >= MAP_W || my < 0 || my >= MAP_H) return 0
    return this.mem[MEM.MAP + my * MAP_W + mx]
  }

  tileSet(mx, my, t) {
    if (mx < 0 || mx >= MAP_W || my < 0 || my >= MAP_H) return
    this.mem[MEM.MAP + my * MAP_W + mx] = t & 255
  }

  flag(n) {
    return this.mem[MEM.FLAGS + (n & 255)]
  }

  flagSet(n, v) {
    this.mem[MEM.FLAGS + (n & 255)] = v & 255
  }

  tiles(mx, my, x, y, w, h, mask) {
    x = clamp16(x)
    y = clamp16(y)
    let cells = 0
    this.cost = 0
    // Cells outside the map are skipped, so visit the map's cells and keep the ones
    // that belong to the requested w × h region.
    for (let cellY = 0; cellY < MAP_H; cellY++) {
      for (let cellX = 0; cellX < MAP_W; cellX++) {
        const col = cellX - mx
        const row = cellY - my
        if (col < 0 || col >= w || row < 0 || row >= h) continue
        // "32 for each map cell of the request that is on the map and at least partly
        // inside the clip rectangle, whether or not it is drawn"
        if (this.cellShows(x + SPRITE_SIZE * col, y + SPRITE_SIZE * row)) this.cost = 32 * ++cells
        const t = this.mem[MEM.MAP + cellY * MAP_W + cellX]
        if (t === 0) continue
        if (mask !== 0 && (this.mem[MEM.FLAGS + t] & mask) === 0) continue
        // "sprite `t` is drawn at (x + 8·col, y + 8·row) exactly as sprite(t, …) would":
        // same key test, remap and pipeline. The cell position is derived from the
        // already clamped x and y; it is not an argument and is not clamped a second
        // time, so cells keep their 8-pixel spacing past 32767.
        this.spriteAt(t, x + SPRITE_SIZE * col, y + SPRITE_SIZE * row, 0, 1, 1)
      }
    }
  }

  // ---- text (02-graphics.md §5) ----

  print(text, x, y, c) {
    x = clamp16(x)
    y = clamp16(y)
    let penX = x
    let penY = y
    this.cost = 16 * text.length // "16 for each character of the text (spaces and newlines included)"
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i)
      if (code === 10) {
        penX = x
        penY += FONT_H
        continue
      }
      const glyph = code >= 32 && code <= 126 ? code - 32 : 0
      for (let row = 0; row < FONT_H; row++) {
        const bits = this.font[glyph * 8 + row]
        for (let col = 0; col < FONT_W; col++) {
          // bit 5 is the leftmost of the 6 columns
          if (bits & (0x20 >> col)) this.put(penX + col, penY + row, c)
        }
      }
      penX += FONT_W
    }
    return penX
  }

  // ---- state syscalls (02-graphics.md §6) ----

  camera(x, y) {
    writeI16(this.mem, REG.CAMERA_X, clamp16(x))
    writeI16(this.mem, REG.CAMERA_Y, clamp16(y))
  }

  clip(x, y, w, h) {
    const x0 = clamp(x, 0, SCREEN_W)
    const y0 = clamp(y, 0, SCREEN_H)
    const x1 = clamp(x + w, x0, SCREEN_W)
    const y1 = clamp(y + h, y0, SCREEN_H)
    this.mem[REG.CLIP_X] = x0
    this.mem[REG.CLIP_Y] = y0
    this.mem[REG.CLIP_W] = x1 - x0
    this.mem[REG.CLIP_H] = y1 - y0
  }

  remap(from, to) {
    if (from < 0) {
      for (let i = 0; i < 16; i++) this.mem[REG.REMAP + i] = i
    } else {
      this.mem[REG.REMAP + (from & 15)] = to & 15
    }
  }

  key(c) {
    this.mem[REG.KEY] = c < 0 ? 0xff : c & 15
  }

  palette(i, r, g, b) {
    if (i < 0) {
      DEFAULT_PALETTE.forEach(([dr, dg, db], n) => this.mem.set([dr, dg, db], REG.PALETTE + 3 * n))
    } else {
      this.mem.set([r & 255, g & 255, b & 255], REG.PALETTE + 3 * (i & 15))
    }
  }

  // ---- talking to the outside ----

  /** Write bytes at a machine address (a `poke`). VRAM bytes land on `screen`. */
  poke(addr, bytes) {
    for (let i = 0; i < bytes.length; i++) {
      const a = (addr + i) & 0xffff
      const b = bytes[i] & 255
      this.mem[a] = b
      if (a < MEM.VRAM_SIZE) {
        const y = Math.floor(a / VRAM_STRIDE)
        const x = (a % VRAM_STRIDE) * 2
        this.screen[y * SCREEN_W + x] = b & 15 // even x: low nibble
        this.screen[y * SCREEN_W + x + 1] = b >> 4 // odd x: high nibble
      }
    }
  }

  /** The 64 KB image the machine's RAM should equal: `mem` with `screen` packed into VRAM. */
  image() {
    for (let y = 0; y < SCREEN_H; y++) {
      for (let x = 0; x < SCREEN_W; x += 2) {
        const lo = this.screen[y * SCREEN_W + x]
        const hi = this.screen[y * SCREEN_W + x + 1]
        this.mem[MEM.VRAM + y * VRAM_STRIDE + (x >> 1)] = lo | (hi << 4)
      }
    }
    return this.mem
  }
}

/** 02-graphics.md §2: the disc of radius r contains offset (dx, dy) when dx² + dy² <= r² + r. */
export function inDisc(dx, dy, r) {
  return r >= 0 && dx * dx + dy * dy <= r * r + r
}

/** A disc pixel with at least one of its four orthogonal neighbours outside the disc. */
export function onRing(dx, dy, r) {
  if (!inDisc(dx, dy, r)) return false
  return !inDisc(dx - 1, dy, r) || !inDisc(dx + 1, dy, r) || !inDisc(dx, dy - 1, r) || !inDisc(dx, dy + 1, r)
}

// ---- seeded pseudo-random numbers (xorshift32), so every case can be regenerated ----

export function makeRng(seed) {
  let s = seed >>> 0 || 0x9e3779b9
  const next = () => {
    s ^= s << 13
    s >>>= 0
    s ^= s >>> 17
    s ^= s << 5
    s >>>= 0
    return s
  }
  // xorshift32's first outputs are weak for small seeds; stir a little.
  for (let i = 0; i < 8; i++) next()
  return {
    next,
    /** Integer in lo … hi inclusive (the range may be as wide as 2³²). */
    int: (lo, hi) => lo + (next() % (hi - lo + 1)),
    chance: (p) => next() < p * 4294967296,
    pick: (list) => list[next() % list.length],
  }
}

/** Random bytes from a seed; each byte is 0 with probability zeroChance. */
export function fillRandomBytes(bytes, seed, zeroChance = 0) {
  const rng = makeRng(seed)
  for (let i = 0; i < bytes.length; i++) {
    const v = rng.next() & 255
    bytes[i] = zeroChance > 0 && rng.chance(zeroChance) ? 0 : v
  }
  return bytes
}

/** Random pixel pairs from a seed; each 4-bit pixel is 0 with probability zeroChance. */
export function fillRandomNibbles(bytes, seed, zeroChance = 0) {
  const rng = makeRng(seed)
  for (let i = 0; i < bytes.length; i++) {
    const lo = zeroChance > 0 && rng.chance(zeroChance) ? 0 : rng.next() & 15
    const hi = zeroChance > 0 && rng.chance(zeroChance) ? 0 : rng.next() & 15
    bytes[i] = lo | (hi << 4)
  }
  return bytes
}
