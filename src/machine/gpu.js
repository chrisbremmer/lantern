// Lantern graphics hardware (docs/spec/02-graphics.md, 07-interfaces.md §2).
//
// The Gpu owns no state of its own: every drawing call reads CAMERA, CLIP, REMAP and
// KEY from the registers in RAM, so a poke behaves exactly like the matching syscall.
// The underscore fields below are scratch copies latched at the start of each call.
//
// Cycle costs (01-machine.md §2): every drawing call leaves its extra cycles in `cost`,
// worked out with integer arithmetic from the clipped geometry. The machine charges
// them, and 07-interfaces.md §1 asks for the other half of the bargain: a call may do
// host work only in proportion to what it is charged, plus a small constant. So every
// shape is cut down to the clip rectangle *before* any loop runs, and the loops visit
// only rows, columns, cells or steps that hold at least one pixel inside it. fill and
// disc are charged for 32 pixels per cycle, which rules out touching their pixels one
// at a time: they are written as blocks, several bytes per store.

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
} from '../spec/memory.js'
import { FONT } from './font.js'

const COORD_MIN = -32768
const COORD_MAX = 32767
const FIRST_GLYPH = 32
const LAST_GLYPH = 126
const NEWLINE = 10
const KEY_NONE = 0xff
const SHEET_COLUMNS = SHEET_W / SPRITE_SIZE

// Extra cycles (01-machine.md §2).
const COST_CLEAR = 768
const COST_PER_CELL = 32 // sprite and tiles: each visible cell
const COST_PER_CHAR = 16 // print: each character
const AREA_SHIFT = 5 // fill and disc: one cycle per 32 pixels

/**
 * A disc whose visible part is taller than wide and at most this many columns wide is
 * drawn column by column instead of row by row (see disc()).
 */
const NARROW = 24

/** Blocks of fewer rows than this are written row by row, taller ones column by column. */
const BLOCK_ROWS = 4

/** Clamp a coordinate argument to the signed 16-bit range (02-graphics.md §1). */
function coord(v) {
  return v < COORD_MIN ? COORD_MIN : v > COORD_MAX ? COORD_MAX : v | 0
}

/** Largest integer h with h*h <= v, for 0 <= v < 2^31. */
function isqrt(v) {
  let h = Math.floor(Math.sqrt(v))
  while (h * h > v) h--
  while ((h + 1) * (h + 1) <= v) h++
  return h
}

// A disc is walked one row (or column) at a time, and the half-width of the next row is
// nearly always within a step or two of the last one. These three follow it with a few
// multiplications and fall back to a square root when it jumps (the flat top and bottom
// of a large disc). `rem` is r² + r − d² for the new row; all return isqrt(rem).

/** isqrt(rem), given h <= isqrt(rem). */
function widen(h, rem) {
  let n = h + 1
  if (n * n > rem) return h
  n++
  if (n * n > rem) return n - 1
  n++
  if (n * n > rem) return n - 1
  return isqrt(rem)
}

/** isqrt(rem), given h >= isqrt(rem). */
function narrow(h, rem) {
  if (h * h <= rem) return h
  h--
  if (h * h <= rem) return h
  h--
  if (h * h <= rem) return h
  return isqrt(rem)
}

/** isqrt(rem), starting from the previous row's value h >= 0. */
function follow(h, rem) {
  return h * h > rem ? narrow(h, rem) : widen(h, rem)
}

export class Gpu {
  /** @param {Uint8Array} ram the machine's 64 KB address space; drawn into and read from */
  constructor(ram) {
    this.ram = ram
    /**
     * Extra cycles of the most recent clear / line / rect / fill / ring / disc / sprite /
     * tiles / print call (01-machine.md §2). Other calls leave it alone.
     * @type {number}
     */
    this.cost = 0
    // The same bytes, for writing four or two screen bytes in one store.
    this._view = new DataView(ram.buffer, ram.byteOffset, ram.byteLength)
    // Latched per call by _latch(): camera, and the clip rectangle ∩ screen as
    // [x0, x1) × [y0, y1) in screen space.
    this._camX = 0
    this._camY = 0
    this._cx0 = 0
    this._cy0 = 0
    this._cx1 = SCREEN_W
    this._cy1 = SCREEN_H
  }

  /** Restore the boot values of PALETTE, REMAP, KEY, CAMERA and CLIP. */
  reset() {
    this.palette(-1, 0, 0, 0)
    this.remap(-1, 0)
    this.key(0)
    this.camera(0, 0)
    this.clip(0, 0, SCREEN_W, SCREEN_H)
    this.cost = 0
  }

  // ---------------------------------------------------------------- internals

  /** Read CAMERA and CLIP from the registers into the scratch fields. */
  _latch() {
    const ram = this.ram
    const cx = ram[REG.CAMERA_X] | (ram[REG.CAMERA_X + 1] << 8)
    const cy = ram[REG.CAMERA_Y] | (ram[REG.CAMERA_Y + 1] << 8)
    this._camX = cx & 0x8000 ? cx - 0x10000 : cx
    this._camY = cy & 0x8000 ? cy - 0x10000 : cy
    const x0 = ram[REG.CLIP_X]
    const y0 = ram[REG.CLIP_Y]
    const x1 = x0 + ram[REG.CLIP_W]
    const y1 = y0 + ram[REG.CLIP_H]
    this._cx0 = x0
    this._cy0 = y0
    this._cx1 = x1 < SCREEN_W ? x1 : SCREEN_W
    this._cy1 = y1 < SCREEN_H ? y1 : SCREEN_H
  }

  /** The colour actually written for draw colour c: REMAP[c & 15] & 15. */
  _ink(c) {
    return this.ram[REG.REMAP + (c & 15)] & 15
  }

  /** Write one screen pixel. The caller guarantees it is inside the clip rectangle. */
  _put(sx, sy, ink) {
    const ram = this.ram
    const a = MEM.VRAM + sy * VRAM_STRIDE + (sx >> 1)
    ram[a] = sx & 1 ? (ram[a] & 0x0f) | (ink << 4) : (ram[a] & 0xf0) | ink
  }

  // The writers below take pixels that are already inside the clip rectangle; they do
  // no clipping of their own. Empty ranges (xa > xb, ya > yb) write nothing.

  /** Screen pixels xa…xb (inclusive) of row sy. */
  _hrun(xa, xb, sy, ink) {
    if (xa > xb) return
    const ram = this.ram
    let a = MEM.VRAM + sy * VRAM_STRIDE + (xa >> 1)
    if (xa & 1) {
      ram[a] = (ram[a] & 0x0f) | (ink << 4)
      if (xa === xb) return
      xa++
      a++
    }
    const pixels = xb - xa + 1
    const bytes = pixels >> 1
    if (bytes !== 0) {
      const fill = Math.imul(ink, 0x11111111)
      if (bytes >= 4) {
        const view = this._view
        for (let k = bytes >> 2; k > 0; k--, a += 4) view.setUint32(a, fill, true)
      }
      if (bytes & 2) {
        ram[a] = fill
        ram[a + 1] = fill
        a += 2
      }
      if (bytes & 1) ram[a++] = fill
    }
    if (pixels & 1) ram[a] = (ram[a] & 0xf0) | ink
  }

  /** Screen pixels ya…yb (inclusive) of column sx. */
  _vrun(sx, ya, yb, ink) {
    const ram = this.ram
    const shift = (sx & 1) << 2
    const keep = 0xf0 >> shift
    const bits = ink << shift
    let a = MEM.VRAM + ya * VRAM_STRIDE + (sx >> 1)
    for (let sy = ya; sy <= yb; sy++, a += VRAM_STRIDE) ram[a] = (ram[a] & keep) | bits
  }

  /**
   * Two neighbouring columns that share a screen byte: rows ya…yb of the even column
   * sx and rows yc…yd of column sx + 1. Rows that hold both pixels take one store.
   */
  _vpair(sx, ya, yb, yc, yd, ink) {
    const top = ya > yc ? ya : yc
    const bottom = yb < yd ? yb : yd
    if (top > bottom) {
      this._vrun(sx, ya, yb, ink)
      this._vrun(sx + 1, yc, yd, ink)
      return
    }
    const ram = this.ram
    const both = ink * 0x11
    let a = MEM.VRAM + top * VRAM_STRIDE + (sx >> 1)
    for (let sy = top; sy <= bottom; sy++, a += VRAM_STRIDE) ram[a] = both
    if (ya < top) this._vrun(sx, ya, top - 1, ink)
    if (yb > bottom) this._vrun(sx, bottom + 1, yb, ink)
    if (yc < top) this._vrun(sx + 1, yc, top - 1, ink)
    if (yd > bottom) this._vrun(sx + 1, bottom + 1, yd, ink)
  }

  /**
   * The rectangle of screen pixels xa…xb × ya…yb (inclusive).
   *
   * A tall block is written one byte column at a time — the ragged left and right
   * pixel columns first, then the whole bytes between them four, two or one per store
   * — because a loop over rows with a loop over bytes inside costs more per row than a
   * narrow row is charged for.
   */
  _block(xa, xb, ya, yb, ink) {
    if (xa > xb) return
    const rows = yb - ya + 1
    if (rows < BLOCK_ROWS) {
      for (let sy = ya; sy <= yb; sy++) this._hrun(xa, xb, sy, ink)
      return
    }
    const ram = this.ram
    const top = MEM.VRAM + ya * VRAM_STRIDE
    const height = rows * VRAM_STRIDE
    if (xa & 1) {
      const bits = ink << 4
      for (let a = top + (xa >> 1), end = a + height; a < end; a += VRAM_STRIDE) ram[a] = (ram[a] & 0x0f) | bits
      xa++
    }
    if (xa <= xb && !(xb & 1)) {
      for (let a = top + (xb >> 1), end = a + height; a < end; a += VRAM_STRIDE) ram[a] = (ram[a] & 0xf0) | ink
      xb--
    }
    if (xa > xb) return
    let column = top + (xa >> 1)
    const bytes = (xb - xa + 1) >> 1
    const fill = Math.imul(ink, 0x11111111)
    if (bytes === VRAM_STRIDE) {
      ram.fill(fill & 0xff, column, column + height) // whole rows: one run of memory
      return
    }
    const view = this._view
    for (let k = bytes >> 2; k > 0; k--, column += 4) {
      for (let a = column, end = a + height; a < end; a += VRAM_STRIDE) view.setUint32(a, fill, true)
    }
    if (bytes & 2) {
      for (let a = column, end = a + height; a < end; a += VRAM_STRIDE) view.setUint16(a, fill & 0xffff, true)
      column += 2
    }
    if (bytes & 1) {
      for (let a = column, end = a + height; a < end; a += VRAM_STRIDE) ram[a] = fill
    }
  }

  /**
   * Draw one 8 × 8 sprite, unflipped, with its top-left at screen position (ox, oy).
   * Uses the already latched clip rectangle. Shared by tiles().
   */
  _cell(n, ox, oy) {
    let px0 = this._cx0 - ox
    let px1 = this._cx1 - ox
    let py0 = this._cy0 - oy
    let py1 = this._cy1 - oy
    if (px0 < 0) px0 = 0
    if (py0 < 0) py0 = 0
    if (px1 > SPRITE_SIZE) px1 = SPRITE_SIZE
    if (py1 > SPRITE_SIZE) py1 = SPRITE_SIZE
    if (px0 >= px1 || py0 >= py1) return
    const ram = this.ram
    const key = ram[REG.KEY]
    const left = (n % SHEET_COLUMNS) * SPRITE_SIZE
    const top = (n >> 4) * SPRITE_SIZE
    for (let py = py0; py < py1; py++) {
      const src = MEM.SPRITES + (top + py) * SHEET_STRIDE
      const dst = MEM.VRAM + (oy + py) * VRAM_STRIDE
      for (let px = px0; px < px1; px++) {
        const u = left + px
        const s = u & 1 ? ram[src + (u >> 1)] >> 4 : ram[src + (u >> 1)] & 15
        if (s === key) continue
        const ink = ram[REG.REMAP + s] & 15
        const sx = ox + px
        const a = dst + (sx >> 1)
        ram[a] = sx & 1 ? (ram[a] & 0x0f) | (ink << 4) : (ram[a] & 0xf0) | ink
      }
    }
  }

  // --------------------------------------------------------------- primitives

  /** Fill all of VRAM with colour c & 15. Ignores camera, clip and remap. Costs 768 cycles. */
  clear(c = 0) {
    this.cost = COST_CLEAR
    this.ram.fill((c & 15) * 0x11, MEM.VRAM, MEM.VRAM + MEM.VRAM_SIZE)
  }

  /** Draw one pixel. */
  plot(x, y, c) {
    this._latch()
    const sx = coord(x) - this._camX
    const sy = coord(y) - this._camY
    if (sx < this._cx0 || sx >= this._cx1 || sy < this._cy0 || sy >= this._cy1) return
    this._put(sx, sy, this._ink(c))
  }

  /** Colour at (x − CAMERA_X, y − CAMERA_Y), or 0 off screen. Ignores clip and remap. */
  point(x, y) {
    this._latch()
    const sx = coord(x) - this._camX
    const sy = coord(y) - this._camY
    if (sx < 0 || sx >= SCREEN_W || sy < 0 || sy >= SCREEN_H) return 0
    const b = this.ram[MEM.VRAM + sy * VRAM_STRIDE + (sx >> 1)]
    return sx & 1 ? b >> 4 : b & 15
  }

  /**
   * Line from (x0, y0) to (x1, y1), both ends included, lighting exactly the pixels
   * of the algorithm in 02-graphics.md §2. Costs one cycle per pixel inside the clip
   * rectangle, and walks only those pixels.
   *
   * That algorithm's error term is a pure function of how far it has stepped: after
   * i steps in x and j steps in y, err = (j + 1)·dx − (i + 1)·|dy|. Along the major
   * axis it steps every iteration, and the minor-axis position after k major steps
   * is floor((2·k·minor + major) / (2·major)), which never goes back. So the steps
   * whose pixel is inside the clip rectangle are one unbroken range lo…hi: the major
   * axis bounds it directly, and the minor axis by inverting that formula. We jump to
   * step lo, rebuild err there, and run the loop as written for hi − lo + 1 pixels.
   * (All of this is exact in doubles: the largest product is below 2^36.)
   */
  line(x0, y0, x1, y1, c) {
    this._latch()
    this.cost = 0
    const ax = coord(x0) - this._camX
    const ay = coord(y0) - this._camY
    const bx = coord(x1) - this._camX
    const by = coord(y1) - this._camY
    const cx0 = this._cx0
    const cy0 = this._cy0
    const cx1 = this._cx1
    const cy1 = this._cy1
    if (cx0 >= cx1 || cy0 >= cy1) return
    if ((ax < cx0 && bx < cx0) || (ax >= cx1 && bx >= cx1)) return
    if ((ay < cy0 && by < cy0) || (ay >= cy1 && by >= cy1)) return

    const dx = Math.abs(bx - ax)
    const ady = Math.abs(by - ay)
    const sx = ax < bx ? 1 : -1
    const sy = ay < by ? 1 : -1
    const xMajor = dx >= ady
    const major = xMajor ? dx : ady
    const minor = xMajor ? ady : dx

    // Steps along each axis, counted from the first end point, that are inside the clip.
    let xLo = sx > 0 ? cx0 - ax : ax - (cx1 - 1)
    let xHi = sx > 0 ? cx1 - 1 - ax : ax - cx0
    let yLo = sy > 0 ? cy0 - ay : ay - (cy1 - 1)
    let yHi = sy > 0 ? cy1 - 1 - ay : ay - cy0
    if (xLo < 0) xLo = 0
    if (yLo < 0) yLo = 0
    if (xHi > dx) xHi = dx
    if (yHi > ady) yHi = ady
    if (xLo > xHi || yLo > yHi) return

    let lo = xMajor ? xLo : yLo
    let hi = xMajor ? xHi : yHi
    const minorLo = xMajor ? yLo : xLo
    const minorHi = xMajor ? yHi : xHi
    // minor(k) >= minorLo  ⇔  k >= (2·major·minorLo − major) / (2·minor)
    if (minorLo > 0) {
      const first = Math.ceil((2 * major * minorLo - major) / (2 * minor))
      if (first > lo) lo = first
    }
    // minor(k) <= minorHi  ⇔  k < (2·major·(minorHi + 1) − major) / (2·minor)
    if (minorHi < minor) {
      const last = Math.ceil((2 * major * (minorHi + 1) - major) / (2 * minor)) - 1
      if (last < hi) hi = last
    }
    if (lo > hi) return

    let pixels = hi - lo + 1
    this.cost = pixels
    const across = major === 0 ? 0 : Math.floor((2 * lo * minor + major) / (2 * major))
    const i = xMajor ? lo : across // steps taken in x
    const j = xMajor ? across : lo // steps taken in y
    let px = ax + sx * i
    let py = ay + sy * j
    let err = (j + 1) * dx - (i + 1) * ady
    const ram = this.ram
    const ink = this._ink(c)
    const high = ink << 4
    for (;;) {
      const a = MEM.VRAM + py * VRAM_STRIDE + (px >> 1)
      ram[a] = px & 1 ? (ram[a] & 0x0f) | high : (ram[a] & 0xf0) | ink
      if (--pixels === 0) return
      const e2 = 2 * err
      if (e2 >= -ady) {
        err -= ady
        px += sx
      }
      if (e2 <= dx) {
        err += dx
        py += sy
      }
    }
  }

  /**
   * One-pixel outline of the rectangle x…x+w−1, y…y+h−1. Costs one cycle per outline
   * pixel inside the clip rectangle (a corner counts once).
   */
  rect(x, y, w, h, c) {
    this._latch()
    this.cost = 0
    w = coord(w)
    h = coord(h)
    if (w <= 0 || h <= 0) return
    const xa = coord(x) - this._camX
    const ya = coord(y) - this._camY
    const xb = xa + w - 1
    const yb = ya + h - 1
    const cx0 = this._cx0
    const cy0 = this._cy0
    const cx1 = this._cx1
    const cy1 = this._cy1
    const ink = this._ink(c)
    let pixels = 0
    // Top and bottom edges: the visible columns of the rectangle.
    const left = xa > cx0 ? xa : cx0
    const right = xb < cx1 ? xb : cx1 - 1
    if (left <= right) {
      if (ya >= cy0 && ya < cy1) {
        pixels += right - left + 1
        this._hrun(left, right, ya, ink)
      }
      if (yb > ya && yb >= cy0 && yb < cy1) {
        pixels += right - left + 1
        this._hrun(left, right, yb, ink)
      }
    }
    // Left and right edges: the visible rows strictly between top and bottom.
    const top = ya + 1 > cy0 ? ya + 1 : cy0
    const bottom = yb - 1 < cy1 ? yb - 1 : cy1 - 1
    if (top <= bottom) {
      if (xa >= cx0 && xa < cx1) {
        pixels += bottom - top + 1
        this._vrun(xa, top, bottom, ink)
      }
      if (xb > xa && xb >= cx0 && xb < cx1) {
        pixels += bottom - top + 1
        this._vrun(xb, top, bottom, ink)
      }
    }
    this.cost = pixels
  }

  /**
   * Filled rectangle x…x+w−1, y…y+h−1. Nothing if w <= 0 or h <= 0. Costs one cycle
   * per 32 pixels inside the clip rectangle.
   */
  fill(x, y, w, h, c) {
    this._latch()
    this.cost = 0
    w = coord(w)
    h = coord(h)
    if (w <= 0 || h <= 0) return
    let xa = coord(x) - this._camX
    let ya = coord(y) - this._camY
    let xb = xa + w - 1
    let yb = ya + h - 1
    if (xa < this._cx0) xa = this._cx0
    if (ya < this._cy0) ya = this._cy0
    if (xb >= this._cx1) xb = this._cx1 - 1
    if (yb >= this._cy1) yb = this._cy1 - 1
    if (xa > xb || ya > yb) return
    this.cost = ((xb - xa + 1) * (yb - ya + 1)) >> AREA_SHIFT
    this._block(xa, xb, ya, yb, this._ink(c))
  }

  /**
   * Outline of the disc: its pixels with an orthogonal neighbour outside the disc.
   * Costs one cycle per outline pixel inside the clip rectangle.
   *
   * Row d of the disc (d rows from the centre) is the chord of half-width
   * H(|d|) = isqrt(r² + r − d²). Its outline pixels are the two ends of the chord and
   * every pixel that sticks out past the next row outward: the columns inner…H on
   * each side of the centre, with inner = min(H(|d| + 1) + 1, H(|d|)). The left arc
   * takes the centre column where the two meet (the top and bottom rows), so no pixel
   * is counted twice.
   */
  ring(x, y, r, c) {
    this._latch()
    this.cost = 0
    r = coord(r)
    if (r < 0) return
    const mx = coord(x) - this._camX
    const my = coord(y) - this._camY
    const cx0 = this._cx0
    const cy0 = this._cy0
    const cx1 = this._cx1
    const cy1 = this._cy1
    if (cx0 >= cx1 || cy0 >= cy1) return
    if (mx + r < cx0 || mx - r >= cx1 || my + r < cy0 || my - r >= cy1) return
    const ink = this._ink(c)
    if (r === 0) {
      this.cost = 1
      this._put(mx, my, ink)
      return
    }
    const limit = r * r + r
    const first = cy0 - my // the clip rows, as distances from the centre row
    const last = cy1 - 1 - my
    this.cost =
      this._arcs(mx, my, r, limit, mx - (cx1 - 1), mx - cx0, 0, first, last, ink, false) +
      this._arcs(mx, my, r, limit, cx0 - mx, cx1 - 1 - mx, 1, first, last, ink, true)
  }

  /**
   * Draw one side of a ring (the left arc, or the right one when `right`) on the rows
   * first…last, and return its number of visible pixels.
   *
   * `near` and `far` are the clip rectangle's first and last columns seen from the
   * centre, as distances toward this side. The arc of row d spans the distances
   * inner(|d|)…H(|d|) (see ring()), so it is visible when H(|d|) >= near and
   * inner(|d|) <= far. Both tests are monotonic in |d|, which gives the rows that hold
   * a visible pixel of this arc as lo <= |d| <= hi without looking at any of them: a
   * huge ring that only crosses a corner of the screen costs a few square roots and
   * then one loop turn for each of its visible rows.
   */
  _arcs(mx, my, r, limit, near, far, least, first, last, ink, right) {
    if (far < least) return 0
    // H(k) >= near  ⇔  k² <= limit − near²
    let hi = r
    if (near > 0) {
      const n2 = near * near
      if (n2 > limit) return 0
      hi = isqrt(limit - n2)
    }
    // inner(k) <= far  ⇔  H(k) <= far  or  H(k + 1) <= far − 1
    //                  ⇔  k > isqrt(limit − (far + 1)²)  or  k >= isqrt(limit − far²)
    let lo = 0
    if (far < r) {
      const byChord = isqrt(limit - (far + 1) * (far + 1)) + 1
      const byNext = isqrt(limit - far * far)
      lo = byChord < byNext ? byChord : byNext
    }
    if (lo > hi) return 0
    if (lo === 0) {
      return this._arc(mx, my, r, limit, -hi > first ? -hi : first, hi < last ? hi : last, ink, right)
    }
    return (
      this._arc(mx, my, r, limit, -hi > first ? -hi : first, -lo < last ? -lo : last, ink, right) +
      this._arc(mx, my, r, limit, lo > first ? lo : first, hi < last ? hi : last, ink, right)
    )
  }

  /** One side of a ring on the rows my + d0 … my + d1; returns its visible pixels. */
  _arc(mx, my, r, limit, d0, d1, ink, right) {
    if (d0 > d1) return 0
    const cx0 = this._cx0
    const cx1 = this._cx1
    const ram = this.ram
    let pixels = 0
    let d = d0
    let k = d < 0 ? -d : d
    let half = isqrt(limit - k * k) // H(k)
    let outer = k < r ? isqrt(limit - (k + 1) * (k + 1)) : -1 // H(k + 1); −1 beyond the disc
    for (;;) {
      const inner = outer + 1 < half ? outer + 1 : half
      let xa = right ? mx + (inner > 0 ? inner : 1) : mx - half
      let xb = right ? mx + half : mx - inner
      if (xa < cx0) xa = cx0
      if (xb >= cx1) xb = cx1 - 1
      if (xa === xb) {
        pixels++
        const a = MEM.VRAM + (my + d) * VRAM_STRIDE + (xa >> 1)
        ram[a] = xa & 1 ? (ram[a] & 0x0f) | (ink << 4) : (ram[a] & 0xf0) | ink
      } else if (xa < xb) {
        pixels += xb - xa + 1
        this._hrun(xa, xb, my + d, ink)
      }
      if (d === d1) return pixels
      d++
      if (d > 0) {
        // one row further from the centre
        k = d
        half = outer
        outer = k < r ? narrow(outer, limit - (k + 1) * (k + 1)) : -1
      } else {
        // one row nearer to it
        k = -d
        outer = half
        half = widen(half, limit - k * k)
      }
    }
  }

  /**
   * Filled disc: every pixel (x+dx, y+dy) with dx² + dy² <= r² + r. Costs one cycle per
   * 32 pixels inside the clip rectangle.
   *
   * At that price the visible part has to be found without visiting rows that show
   * nothing, and written without a loop turn per pixel:
   *  - the bounding box of the visible part is worked out first (two square roots at
   *    most), so every row and column that is walked holds at least one pixel;
   *  - the rows whose chord covers every visible column are one rectangle, written as
   *    a block;
   *  - the remaining rows are followed chord by chord. When the visible part is tall
   *    and narrow (the side of a large disc in a slim clip rectangle) rows would mean
   *    a loop turn for every pixel or two, so it is walked by columns instead, two
   *    columns to a byte.
   */
  disc(x, y, r, c) {
    this._latch()
    this.cost = 0
    r = coord(r)
    if (r < 0) return
    const mx = coord(x) - this._camX
    const my = coord(y) - this._camY
    let xa = mx - r
    let xb = mx + r
    let ya = my - r
    let yb = my + r
    if (xa < this._cx0) xa = this._cx0
    if (xb >= this._cx1) xb = this._cx1 - 1
    if (ya < this._cy0) ya = this._cy0
    if (yb >= this._cy1) yb = this._cy1 - 1
    if (xa > xb || ya > yb) return
    const limit = r * r + r
    // The visible pixel nearest the centre is nx columns and ny rows away from it.
    const nx = mx < xa ? xa - mx : mx > xb ? mx - xb : 0
    const ny = my < ya ? ya - my : my > yb ? my - yb : 0
    if (nx * nx + ny * ny > limit) return
    // Only rows that reach the nearest visible column show anything; likewise columns.
    if (nx !== 0) {
      const reach = isqrt(limit - nx * nx)
      if (ya < my - reach) ya = my - reach
      if (yb > my + reach) yb = my + reach
    }
    if (ny !== 0) {
      const reach = isqrt(limit - ny * ny)
      if (xa < mx - reach) xa = mx - reach
      if (xb > mx + reach) xb = mx + reach
    }
    const ink = this._ink(c)
    const w = xb - xa + 1
    const h = yb - ya + 1
    let pixels = 0

    if (h <= w || w > NARROW) {
      // Row by row. Rows within `reach` of the centre row cover xa…xb entirely.
      const fx = mx - xa > xb - mx ? mx - xa : xb - mx
      let fullTop = 1
      let fullBottom = 0
      if (fx * fx <= limit) {
        const reach = isqrt(limit - fx * fx)
        fullTop = ya > my - reach ? ya : my - reach
        fullBottom = yb < my + reach ? yb : my + reach
        if (fullTop <= fullBottom) {
          pixels += w * (fullBottom - fullTop + 1)
          this._block(xa, xb, fullTop, fullBottom, ink)
        }
      }
      const banded = fullTop <= fullBottom
      let half = 0
      for (let sy = ya; sy <= yb; sy++) {
        if (banded && sy === fullTop) {
          sy = fullBottom
          continue
        }
        const d = sy - my
        half = follow(half, limit - d * d)
        const x0 = mx - half > xa ? mx - half : xa
        const x1 = mx + half < xb ? mx + half : xb
        if (x0 > x1) continue
        pixels += x1 - x0 + 1
        this._hrun(x0, x1, sy, ink)
      }
    } else {
      // Column by column: the same with the axes exchanged.
      const fy = my - ya > yb - my ? my - ya : yb - my
      let fullLeft = 1
      let fullRight = 0
      if (fy * fy <= limit) {
        const reach = isqrt(limit - fy * fy)
        fullLeft = xa > mx - reach ? xa : mx - reach
        fullRight = xb < mx + reach ? xb : mx + reach
        if (fullLeft <= fullRight) {
          pixels += h * (fullRight - fullLeft + 1)
          this._block(fullLeft, fullRight, ya, yb, ink)
        }
      }
      const banded = fullLeft <= fullRight
      let half = 0
      for (let sx = xa; sx <= xb; sx++) {
        if (banded && sx === fullLeft) {
          sx = fullRight
          continue
        }
        const d = sx - mx
        half = follow(half, limit - d * d)
        const y0 = my - half > ya ? my - half : ya
        const y1 = my + half < yb ? my + half : yb
        if (y0 > y1) continue
        pixels += y1 - y0 + 1
        if ((sx & 1) === 0 && sx < xb && !(banded && sx + 1 === fullLeft)) {
          // The next column lives in the same byte: write the two together.
          sx++
          half = follow(half, limit - (d + 1) * (d + 1))
          const y2 = my - half > ya ? my - half : ya
          const y3 = my + half < yb ? my + half : yb
          if (y2 <= y3) pixels += y3 - y2 + 1
          this._vpair(sx - 1, y0, y1, y2, y3, ink)
        } else {
          this._vrun(sx, y0, y1, ink)
        }
      }
    }
    this.cost = pixels >> AREA_SHIFT
  }

  // ------------------------------------------------------------------ sprites

  /**
   * Draw a w × h block of sprites starting at sprite n & 255, top-left at (x, y).
   * flip bit 0 mirrors the whole block horizontally, bit 1 vertically. Pixels equal
   * to KEY are skipped; the rest go through REMAP. Costs 32 cycles for each cell of
   * the block that is on the sheet and at least partly inside the clip rectangle.
   */
  sprite(n, x, y, flip = 0, w = 1, h = 1) {
    this.cost = 0
    w |= 0
    h |= 0
    if (w <= 0 || h <= 0) return
    this._latch()
    n &= 255
    const left = (n % SHEET_COLUMNS) * SPRITE_SIZE
    const top = (n >> 4) * SPRITE_SIZE
    const ox = coord(x) - this._camX
    const oy = coord(y) - this._camY
    const flipX = (flip & 1) !== 0
    const flipY = (flip & 2) !== 0
    // Block sizes can be far larger than int32 allows, so keep them as plain numbers
    // until they have been cut down to the visible part.
    const bw = w * SPRITE_SIZE
    const bh = h * SPRITE_SIZE
    const sheetW = SHEET_W - left // source columns that exist on the sheet
    const sheetH = SHEET_H - top

    // Block columns [px0, px1) whose source pixel is on the sheet and whose
    // destination is inside the clip rectangle; likewise rows [py0, py1).
    let px0 = flipX ? bw - sheetW : 0
    let px1 = flipX ? bw : sheetW
    let py0 = flipY ? bh - sheetH : 0
    let py1 = flipY ? bh : sheetH
    if (px0 < this._cx0 - ox) px0 = this._cx0 - ox
    if (py0 < this._cy0 - oy) py0 = this._cy0 - oy
    if (px0 < 0) px0 = 0
    if (py0 < 0) py0 = 0
    if (px1 > bw) px1 = bw
    if (py1 > bh) py1 = bh
    if (px1 > this._cx1 - ox) px1 = this._cx1 - ox
    if (py1 > this._cy1 - oy) py1 = this._cy1 - oy
    if (px0 >= px1 || py0 >= py1) return

    // Cells are 8 block pixels wide and high whichever way the block is flipped, and
    // the part of the block that is on the sheet is a whole number of them.
    const cellsAcross = Math.floor((px1 - 1) / SPRITE_SIZE) - Math.floor(px0 / SPRITE_SIZE) + 1
    const cellsDown = Math.floor((py1 - 1) / SPRITE_SIZE) - Math.floor(py0 / SPRITE_SIZE) + 1
    this.cost = COST_PER_CELL * cellsAcross * cellsDown

    const ram = this.ram
    const key = ram[REG.KEY]
    for (let py = py0; py < py1; py++) {
      const v = top + (flipY ? bh - 1 - py : py)
      const src = MEM.SPRITES + v * SHEET_STRIDE
      const dst = MEM.VRAM + (oy + py) * VRAM_STRIDE
      for (let px = px0; px < px1; px++) {
        const u = left + (flipX ? bw - 1 - px : px)
        const s = u & 1 ? ram[src + (u >> 1)] >> 4 : ram[src + (u >> 1)] & 15
        if (s === key) continue
        const ink = ram[REG.REMAP + s] & 15
        const sx = ox + px
        const a = dst + (sx >> 1)
        ram[a] = sx & 1 ? (ram[a] & 0x0f) | (ink << 4) : (ram[a] & 0xf0) | ink
      }
    }
  }

  // ----------------------------------------------------------------- tile map

  /**
   * Draw a w × h cell region of the map, top-left cell (mx, my), top-left pixel at
   * (x, y). Skips cells outside the map, tile 0, and (when mask != 0) tiles whose
   * flags share no bit with mask. Costs 32 cycles for each cell of the region that is
   * on the map and at least partly inside the clip rectangle, drawn or not.
   */
  tiles(mx, my, x, y, w, h, mask = 0) {
    this.cost = 0
    mx |= 0
    my |= 0
    w |= 0
    h |= 0
    mask |= 0
    if (w <= 0 || h <= 0) return
    this._latch()
    if (this._cx0 >= this._cx1 || this._cy0 >= this._cy1) return
    const ox = coord(x) - this._camX
    const oy = coord(y) - this._camY
    // Region columns/rows that are in the map and touch the clip rectangle.
    let c0 = Math.ceil((this._cx0 - ox - (SPRITE_SIZE - 1)) / SPRITE_SIZE)
    let c1 = Math.floor((this._cx1 - 1 - ox) / SPRITE_SIZE)
    let r0 = Math.ceil((this._cy0 - oy - (SPRITE_SIZE - 1)) / SPRITE_SIZE)
    let r1 = Math.floor((this._cy1 - 1 - oy) / SPRITE_SIZE)
    if (c0 < 0) c0 = 0
    if (r0 < 0) r0 = 0
    if (c0 < -mx) c0 = -mx
    if (r0 < -my) r0 = -my
    if (c1 > w - 1) c1 = w - 1
    if (r1 > h - 1) r1 = h - 1
    if (c1 > MAP_W - 1 - mx) c1 = MAP_W - 1 - mx
    if (r1 > MAP_H - 1 - my) r1 = MAP_H - 1 - my
    if (c0 > c1 || r0 > r1) return
    this.cost = COST_PER_CELL * (c1 - c0 + 1) * (r1 - r0 + 1)
    const ram = this.ram
    for (let row = r0; row <= r1; row++) {
      const cells = MEM.MAP + (my + row) * MAP_W + mx
      for (let col = c0; col <= c1; col++) {
        const t = ram[cells + col]
        if (t === 0) continue
        if (mask !== 0 && (ram[MEM.FLAGS + t] & mask) === 0) continue
        this._cell(t, ox + col * SPRITE_SIZE, oy + row * SPRITE_SIZE)
      }
    }
  }

  /** Tile at map cell (mx, my), or 0 outside the map. */
  tile(mx, my) {
    if (mx < 0 || mx >= MAP_W || my < 0 || my >= MAP_H) return 0
    return this.ram[MEM.MAP + (my | 0) * MAP_W + (mx | 0)]
  }

  /** Store t & 255 at map cell (mx, my); does nothing outside the map. */
  tileSet(mx, my, t) {
    if (mx < 0 || mx >= MAP_W || my < 0 || my >= MAP_H) return
    this.ram[MEM.MAP + (my | 0) * MAP_W + (mx | 0)] = t & 255
  }

  /** Flag byte of sprite n & 255. */
  flag(n) {
    return this.ram[MEM.FLAGS + (n & 255)]
  }

  /** Set the flag byte of sprite n & 255 to v & 255. */
  flagSet(n, v) {
    this.ram[MEM.FLAGS + (n & 255)] = v & 255
  }

  // --------------------------------------------------------------------- text

  /**
   * Draw text in the built-in font with the first cell's top-left at (x, y). Only
   * the glyphs' "on" pixels are drawn. Newline (code 10) returns the pen to the
   * starting x and moves it down one cell; any other code outside 32–126 is a space.
   * Costs 16 cycles for each character, drawn or not.
   * @param {string} text
   * @returns {number} the pen's x after the last character, in the space of `x`
   */
  print(text, x, y, c) {
    this._latch()
    if (typeof text !== 'string') text = String(text)
    this.cost = COST_PER_CHAR * text.length
    const startX = coord(x)
    let penX = startX
    let penY = coord(y)
    const cx0 = this._cx0
    const cy0 = this._cy0
    const cx1 = this._cx1
    const cy1 = this._cy1
    const ink = this._ink(c)
    const ram = this.ram
    for (let k = 0; k < text.length; k++) {
      const code = text.charCodeAt(k)
      if (code === NEWLINE) {
        penX = startX
        penY += FONT_H
        continue
      }
      const ox = penX - this._camX
      const oy = penY - this._camY
      penX += FONT_W
      if (code <= FIRST_GLYPH || code > LAST_GLYPH) continue
      if (ox >= cx1 || ox + FONT_W <= cx0 || oy >= cy1 || oy + FONT_H <= cy0) continue
      const glyph = (code - FIRST_GLYPH) * FONT_H
      for (let row = 0; row < FONT_H; row++) {
        const bits = FONT[glyph + row]
        const sy = oy + row
        if (bits === 0 || sy < cy0 || sy >= cy1) continue
        const dst = MEM.VRAM + sy * VRAM_STRIDE
        for (let col = 0; col < FONT_W; col++) {
          if ((bits & (0x20 >> col)) === 0) continue
          const sx = ox + col
          if (sx < cx0 || sx >= cx1) continue
          const a = dst + (sx >> 1)
          ram[a] = sx & 1 ? (ram[a] & 0x0f) | (ink << 4) : (ram[a] & 0xf0) | ink
        }
      }
    }
    return penX
  }

  // -------------------------------------------------------------------- state

  /** Set CAMERA_X/Y (clamped to −32768 … 32767). */
  camera(x = 0, y = 0) {
    const ram = this.ram
    x = coord(x)
    y = coord(y)
    ram[REG.CAMERA_X] = x & 0xff
    ram[REG.CAMERA_X + 1] = (x >> 8) & 0xff
    ram[REG.CAMERA_Y] = y & 0xff
    ram[REG.CAMERA_Y + 1] = (y >> 8) & 0xff
  }

  /** Set the clip rectangle to the given rectangle ∩ the screen (screen space). */
  clip(x = 0, y = 0, w = SCREEN_W, h = SCREEN_H) {
    const ram = this.ram
    const x0 = x < 0 ? 0 : x > SCREEN_W ? SCREEN_W : x
    const y0 = y < 0 ? 0 : y > SCREEN_H ? SCREEN_H : y
    const xe = x + w
    const ye = y + h
    const x1 = xe < x0 ? x0 : xe > SCREEN_W ? SCREEN_W : xe
    const y1 = ye < y0 ? y0 : ye > SCREEN_H ? SCREEN_H : ye
    ram[REG.CLIP_X] = x0
    ram[REG.CLIP_Y] = y0
    ram[REG.CLIP_W] = x1 - x0
    ram[REG.CLIP_H] = y1 - y0
  }

  /** from < 0 resets REMAP to identity; otherwise REMAP[from & 15] = to & 15. */
  remap(from = -1, to = 0) {
    const ram = this.ram
    if (from < 0) {
      for (let i = 0; i < 16; i++) ram[REG.REMAP + i] = i
    } else {
      ram[REG.REMAP + (from & 15)] = to & 15
    }
  }

  /** c < 0 turns transparency off (KEY = 0xFF); otherwise KEY = c & 15. */
  key(c = 0) {
    this.ram[REG.KEY] = c < 0 ? KEY_NONE : c & 15
  }

  /** i < 0 restores the default palette; otherwise entry i & 15 becomes (r, g, b) & 255. */
  palette(i = -1, r = 0, g = 0, b = 0) {
    const ram = this.ram
    if (i < 0) {
      for (let k = 0; k < 16; k++) {
        const rgb = DEFAULT_PALETTE[k]
        ram[REG.PALETTE + k * 3] = rgb[0]
        ram[REG.PALETTE + k * 3 + 1] = rgb[1]
        ram[REG.PALETTE + k * 3 + 2] = rgb[2]
      }
    } else {
      const a = REG.PALETTE + (i & 15) * 3
      ram[a] = r & 255
      ram[a + 1] = g & 255
      ram[a + 2] = b & 255
    }
  }
}
