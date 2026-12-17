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
// at a time: the screen is written a word at a time. A row of VRAM is 24 32-bit words
// of eight pixels each; read little-endian, pixel x is bits 4·(x & 7) … 4·(x & 7) + 3
// of word x >> 3, and a run of pixels is a mask over one or more of those words.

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
/** The 48 bytes of the default palette, as PALETTE holds them, for palette(-1). */
const DEFAULT_PALETTE_BYTES = Uint8Array.from(DEFAULT_PALETTE.flat())
/** REMAP's identity, for remap(-1). */
const IDENTITY_REMAP = Uint8Array.from({ length: 16 }, (_, i) => i)

// Extra cycles (01-machine.md §2).
const COST_CLEAR = 768
const COST_PER_CELL = 32 // sprite and tiles: each visible cell
const COST_PER_CHAR = 16 // print: each character
const AREA_SHIFT = 5 // fill and disc: one cycle per 32 pixels

/** Blocks of fewer rows than this are written row by row, taller ones a word column at a time. */
const BLOCK_ROWS = 4
const ALL = -1 // the mask of all eight pixels of a word
const ROW_WORDS = VRAM_STRIDE >> 2
const VRAM_WORD = MEM.VRAM >> 2

// Masks are worked out for little-endian words; a big-endian host sees the same four
// bytes in the opposite order, so there every mask has its bytes swapped before use.
// (The ink needs no swap: it is the same in every nibble.)
const BIG_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 0

/** A little-endian pixel mask as this host's Uint32Array needs it. */
function hostMask(mask) {
  if (!BIG_ENDIAN) return mask
  return ((mask & 0xff) << 24) | ((mask & 0xff00) << 8) | ((mask >> 8) & 0xff00) | ((mask >> 24) & 0xff)
}

/** Clamp a coordinate argument to the signed 16-bit range (02-graphics.md §1). */
function coord(v) {
  return v < COORD_MIN ? COORD_MIN : v > COORD_MAX ? COORD_MAX : v | 0
}

/** isqrt() of 0 … 4095, which covers every disc and ring of radius 63 or less. */
const SMALL_ROOTS = new Uint8Array(4096)
for (let v = 0, h = 0; v < SMALL_ROOTS.length; v++) {
  if ((h + 1) * (h + 1) <= v) h++
  SMALL_ROOTS[v] = h
}

/**
 * Largest integer h with h*h <= v, for 0 <= v < 2^31.
 *
 * The hardware root of an integer this small, rounded down, is already the answer; the
 * two corrections (which never branch) only guard against a host whose Math.sqrt is
 * off by a unit in the last place.
 */
function isqrt(v) {
  if (v < 4096) return SMALL_ROOTS[v]
  let h = Math.sqrt(v) | 0
  h -= (h * h > v) | 0
  h += ((h + 1) * (h + 1) <= v) | 0
  return h
}

// A disc is walked one row (or column) at a time, and the half-width of the next row is
// nearly always within a step or two of the last one. These three follow it with a few
// multiplications and fall back to a square root when it jumps (the flat top and bottom
// of a large disc); small discs just look it up. `rem` is r² + r − d² for the new row;
// all return isqrt(rem).

/** isqrt(rem), given h <= isqrt(rem). */
function widen(h, rem) {
  if (rem < 4096) return SMALL_ROOTS[rem]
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
  if (rem < 4096) return SMALL_ROOTS[rem]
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
    if (ram.byteOffset % 4 !== 0 || ram.byteLength % 4 !== 0 || MEM.VRAM % 4 !== 0) {
      throw new Error('Gpu: the RAM must start and end on a 4-byte boundary of its buffer; pass a whole Uint8Array, not an odd slice of one')
    }
    // The same bytes as 32-bit words, for writing eight pixels in one store.
    this._words = new Uint32Array(ram.buffer, ram.byteOffset, ram.byteLength >> 2)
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
  // no clipping of their own. `fill` is the ink in all eight pixels of a word.

  /** Screen pixels x0…x1 (inclusive, x0 <= x1) of row sy. */
  _span(x0, x1, sy, fill) {
    const words = this._words
    const row = VRAM_WORD + sy * ROW_WORDS
    let i = row + (x0 >> 3)
    const last = row + (x1 >> 3)
    let mask = ALL << ((x0 & 7) << 2) // pixels x0 & 7 … 7 of the first word
    if (i !== last) {
      mask = hostMask(mask)
      words[i] = (words[i] & ~mask) | (fill & mask)
      for (i++; i < last; i++) words[i] = fill
      mask = ALL
    }
    mask = hostMask(mask & ~(-16 << ((x1 & 7) << 2))) // pixels 0 … x1 & 7 of the last word
    words[last] = (words[last] & ~mask) | (fill & mask)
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
   * The pixels `mask` of one word in each row, from word index `i` down the screen to
   * (not including) index `end`.
   */
  _column(i, end, mask, fill) {
    const words = this._words
    if (mask === ALL) {
      for (; i < end; i += ROW_WORDS) words[i] = fill
      return
    }
    mask = hostMask(mask)
    const bits = fill & mask
    const keep = ~mask
    for (; i < end; i += ROW_WORDS) words[i] = (words[i] & keep) | bits
  }

  /**
   * The pixels `left` of word index `i` and `right` of the word after it, in each row
   * from `i` down the screen to (not including) index `end`.
   */
  _columns2(i, end, left, right, fill) {
    const words = this._words
    left = hostMask(left)
    right = hostMask(right)
    const leftBits = fill & left
    const rightBits = fill & right
    const leftKeep = ~left
    const rightKeep = ~right
    for (; i < end; i += ROW_WORDS) {
      words[i] = (words[i] & leftKeep) | leftBits
      words[i + 1] = (words[i + 1] & rightKeep) | rightBits
    }
  }

  /**
   * The rectangle of screen pixels xa…xb × ya…yb (inclusive, not empty).
   *
   * A block of some height is written one word column at a time: going down a column
   * the mask stays the same, so a row costs one store, where going along rows would
   * cost a loop set-up for every row — more than a narrow row is charged for.
   */
  _block(xa, xb, ya, yb, fill) {
    if (xa === 0 && xb === SCREEN_W - 1) {
      // whole rows: one run of memory
      this.ram.fill(fill & 0xff, MEM.VRAM + ya * VRAM_STRIDE, MEM.VRAM + (yb + 1) * VRAM_STRIDE)
      return
    }
    if (yb - ya + 1 < BLOCK_ROWS) {
      for (let sy = ya; sy <= yb; sy++) this._span(xa, xb, sy, fill)
      return
    }
    const first = xa >> 3
    const last = xb >> 3
    const top = VRAM_WORD + ya * ROW_WORDS
    const bottom = VRAM_WORD + (yb + 1) * ROW_WORDS
    const head = ALL << ((xa & 7) << 2)
    const tail = ~(-16 << ((xb & 7) << 2))
    if (last === first + 1) {
      // Two words: a narrow block across a word boundary is a store per pixel or two,
      // so both go in one pass down the screen.
      this._columns2(top + first, bottom + first, head, tail, fill)
      return
    }
    for (let w = first; w <= last; w++) {
      let mask = ALL
      if (w === first) mask &= head
      if (w === last) mask &= tail
      this._column(top + w, bottom + w, mask, fill)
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
      const fill = Math.imul(ink, 0x11111111)
      if (ya >= cy0 && ya < cy1) {
        pixels += right - left + 1
        this._span(left, right, ya, fill)
      }
      if (yb > ya && yb >= cy0 && yb < cy1) {
        pixels += right - left + 1
        this._span(left, right, yb, fill)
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
    this._block(xa, xb, ya, yb, Math.imul(this._ink(c), 0x11111111))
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
    // The clip rectangle seen from the centre: its nearest and farthest pixel.
    const nx = mx < cx0 ? cx0 - mx : mx >= cx1 ? mx - cx1 + 1 : 0
    const ny = my < cy0 ? cy0 - my : my >= cy1 ? my - cy1 + 1 : 0
    const limit = r * r + r
    if (nx * nx + ny * ny > limit) return // wholly outside the disc
    const fx = mx - cx0 > cx1 - 1 - mx ? mx - cx0 : cx1 - 1 - mx
    const fy = my - cy0 > cy1 - 1 - my ? my - cy0 : cy1 - 1 - my
    // Wholly inside it, neighbours and all: no outline in sight. (Between these two
    // tests the rectangle holds a pixel of the disc and a pixel that is not interior,
    // so somewhere between them it holds a pixel of the outline.)
    if ((fx + 1) * (fx + 1) + fy * fy <= limit && fx * fx + (fy + 1) * (fy + 1) <= limit) return
    const ink = this._ink(c)
    if (r === 0) {
      this.cost = 1
      this._put(mx, my, ink)
      return
    }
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
    const fill = Math.imul(ink, 0x11111111)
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
        this._span(xa, xb, my + d, fill)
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
   *  - a wide part is walked by rows: the rows whose chord covers every visible column
   *    are one rectangle, written as a block, the others a masked run each;
   *  - a tall or narrow part (the side of a large disc in a slim clip rectangle) would
   *    be a loop turn for every pixel or two that way, so it is walked by columns
   *    instead, eight to a word (see _chords()).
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
    if (r === 0) {
      this._put(mx, my, this._ink(c)) // one pixel: no charge
      return
    }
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
    const fill = Math.imul(this._ink(c), 0x11111111)
    const w = xb - xa + 1
    const h = yb - ya + 1
    const firstWord = xa >> 3
    const lastWord = xb >> 3
    const words = lastWord - firstWord + 1
    let pixels = 0

    // Rows within `reach` of the centre row cover xa…xb entirely: one block.
    let bandTop = 1
    let bandBottom = 0
    if (words > 2) {
      const fx = mx - xa > xb - mx ? mx - xa : xb - mx
      if (fx * fx <= limit) {
        const reach = isqrt(limit - fx * fx)
        bandTop = ya > my - reach ? ya : my - reach
        bandBottom = yb < my + reach ? yb : my + reach
      }
    }
    // By columns unless the part is wide and low or mostly that block; measured, not
    // derived (scripts/bench.js, the disc rows of the worst-case table).
    const byColumns = words > 2 ? h * 3 > w && (bandBottom - bandTop + 1) * 2 < h : h * 2 > w * 3

    if (byColumns) {
      // Two words at a time: a pass down the screen costs a loop turn per row, and a
      // narrow part across a word boundary would otherwise take two passes.
      for (let word = firstWord; word <= lastWord; word += 2) {
        const lo = word === firstWord ? xa : word << 3
        const hi = word + 1 >= lastWord ? xb : (word << 3) + 15
        pixels += this._chords(lo, hi, mx, my, ya, yb, limit, fill)
      }
    } else if (words <= 2) {
      // Every row is a mask over the same one or two words: no loop along the row.
      // p0…p1 are the row's pixels counted from the first word's first pixel, 0…15.
      const store = this._words
      const two = words === 2
      const left = firstWord << 3
      let i = VRAM_WORD + ya * ROW_WORDS + firstWord
      let half = isqrt(limit - (ya - my) * (ya - my))
      for (let sy = ya; sy <= yb; sy++, i += ROW_WORDS) {
        const d = sy - my
        half = follow(half, limit - d * d)
        const p0 = (mx - half > xa ? mx - half : xa) - left
        const p1 = (mx + half < xb ? mx + half : xb) - left
        pixels += p1 - p0 + 1
        let mask = hostMask((p0 < 8 ? ALL << (p0 << 2) : 0) & (p1 < 7 ? ~(-16 << (p1 << 2)) : ALL))
        store[i] = (store[i] & ~mask) | (fill & mask)
        if (two) {
          mask = hostMask((p0 > 8 ? ALL << ((p0 - 8) << 2) : ALL) & (p1 >= 8 ? ~(-16 << ((p1 - 8) << 2)) : 0))
          store[i + 1] = (store[i + 1] & ~mask) | (fill & mask)
        }
      }
    } else {
      const banded = bandTop <= bandBottom
      if (banded) {
        pixels += w * (bandBottom - bandTop + 1)
        this._block(xa, xb, bandTop, bandBottom, fill)
      }
      let half = isqrt(limit - (ya - my) * (ya - my))
      for (let sy = ya; sy <= yb; sy++) {
        if (banded && sy === bandTop) {
          sy = bandBottom
          continue
        }
        const d = sy - my
        half = follow(half, limit - d * d)
        const x0 = mx - half > xa ? mx - half : xa
        const x1 = mx + half < xb ? mx + half : xb
        pixels += x1 - x0 + 1
        this._span(x0, x1, sy, fill)
      }
    }
    this.cost = pixels >> AREA_SHIFT
  }

  /**
   * The disc's columns lo … hi, which lie in one VRAM word or two neighbouring ones,
   * on rows ya…yb only. Returns the number of pixels.
   *
   * Every column's chord is centred on row my, and a column's chord is longer the
   * nearer the column is to the centre column mx (columns at the same distance on
   * either side have the same chord). So the columns are taken farthest first: the
   * first one's rows have every column lit; the rows the next distance adds have all
   * but the columns already done; and so on. Each of those is one mask (a pair of
   * masks over two words) written straight down the screen, so a word costs a store
   * per row however many of its eight pixels are lit.
   */
  _chords(lo, hi, mx, my, ya, yb, limit, fill) {
    const left = lo >> 3 // the first word; the second, if any, is left + 1
    const two = hi >> 3 !== left
    // masks over the first and second word
    let maskA = (ALL << ((lo & 7) << 2)) & (two ? ALL : ~(-16 << ((hi & 7) << 2)))
    let maskB = two ? ~(-16 << ((hi & 7) << 2)) : 0
    const base = VRAM_WORD + left
    const dLo = mx - lo // distance of each end from the centre column, signed
    const dHi = hi - mx
    const far = dLo > dHi ? dLo : dHi
    const near = lo <= mx && mx <= hi ? 0 : dLo < 0 ? -dLo : -dHi
    let half = isqrt(limit - far * far)
    let top = my - half > ya ? my - half : ya
    let bottom = my + half < yb ? my + half : yb
    let pixels = 0
    let rows = bottom - top + 1
    this._pair(base + top * ROW_WORDS, base + (bottom + 1) * ROW_WORDS, maskA, maskB, fill)
    for (let d = far; ; d--) {
      // the columns at distance d: lit on the rows so far, dark on the rows to come
      const a = mx - d
      const b = mx + d
      if (a >= lo && a <= hi) {
        pixels += rows
        if (a >> 3 === left) maskA &= ~(15 << ((a & 7) << 2))
        else maskB &= ~(15 << ((a & 7) << 2))
      }
      if (d !== 0 && b >= lo && b <= hi) {
        pixels += rows
        if (b >> 3 === left) maskA &= ~(15 << ((b & 7) << 2))
        else maskB &= ~(15 << ((b & 7) << 2))
      }
      if (d === near) return pixels
      half = widen(half, limit - (d - 1) * (d - 1))
      const t = my - half > ya ? my - half : ya
      const btm = my + half < yb ? my + half : yb
      rows = btm - t + 1
      if (t < top) this._pair(base + t * ROW_WORDS, base + top * ROW_WORDS, maskA, maskB, fill)
      if (btm > bottom) this._pair(base + (bottom + 1) * ROW_WORDS, base + (btm + 1) * ROW_WORDS, maskA, maskB, fill)
      top = t
      bottom = btm
    }
  }

  /** _column() of word index `i` with `maskA` and, unless it is 0, of the next word with `maskB`. */
  _pair(i, end, maskA, maskB, fill) {
    if (maskB === 0) this._column(i, end, maskA, fill)
    else if (maskA === 0) this._column(i + 1, end + 1, maskB, fill)
    else this._columns2(i, end, maskA, maskB, fill)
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
      ram.set(IDENTITY_REMAP, REG.REMAP)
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
      // A free call, so one block move rather than 48 stores through nested arrays.
      ram.set(DEFAULT_PALETTE_BYTES, REG.PALETTE)
    } else {
      const a = REG.PALETTE + (i & 15) * 3
      ram[a] = r & 255
      ram[a + 1] = g & 255
      ram[a + 2] = b & 255
    }
  }
}
