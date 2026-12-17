// Lantern graphics hardware (docs/spec/02-graphics.md, 07-interfaces.md §2).
//
// The Gpu owns no state of its own: every drawing call reads CAMERA, CLIP, REMAP and
// KEY from the registers in RAM, so a poke behaves exactly like the matching syscall.
// The underscore fields below are scratch copies latched at the start of each call.
//
// Every shape is intersected with the clip rectangle before any pixel loop runs, so
// the cost of a call is bounded by the screen, never by the size of its arguments.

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

export class Gpu {
  /** @param {Uint8Array} ram the machine's 64 KB address space; drawn into and read from */
  constructor(ram) {
    this.ram = ram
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

  /** Clipped horizontal run of screen pixels xa…xb (inclusive) on row sy. */
  _hspan(xa, xb, sy, ink) {
    if (sy < this._cy0 || sy >= this._cy1) return
    if (xa < this._cx0) xa = this._cx0
    if (xb >= this._cx1) xb = this._cx1 - 1
    if (xa > xb) return
    const ram = this.ram
    const row = MEM.VRAM + sy * VRAM_STRIDE
    if (xa & 1) {
      const a = row + (xa >> 1)
      ram[a] = (ram[a] & 0x0f) | (ink << 4)
      xa++
      if (xa > xb) return
    }
    if (!(xb & 1)) {
      const a = row + (xb >> 1)
      ram[a] = (ram[a] & 0xf0) | ink
      xb--
    }
    if (xa <= xb) ram.fill(ink * 0x11, row + (xa >> 1), row + (xb >> 1) + 1)
  }

  /** Clipped vertical run of screen pixels ya…yb (inclusive) on column sx. */
  _vspan(sx, ya, yb, ink) {
    if (sx < this._cx0 || sx >= this._cx1) return
    if (ya < this._cy0) ya = this._cy0
    if (yb >= this._cy1) yb = this._cy1 - 1
    const ram = this.ram
    const shift = (sx & 1) << 2
    const keep = 0xf0 >> shift
    const bits = ink << shift
    let a = MEM.VRAM + ya * VRAM_STRIDE + (sx >> 1)
    for (let sy = ya; sy <= yb; sy++, a += VRAM_STRIDE) ram[a] = (ram[a] & keep) | bits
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

  /** Fill all of VRAM with colour c & 15. Ignores camera, clip and remap. */
  clear(c = 0) {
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
   * of the algorithm in 02-graphics.md §2.
   *
   * That algorithm's error term is a pure function of how far it has stepped: after
   * i steps in x and j steps in y, err = (j + 1)·dx − (i + 1)·|dy|. Along the major
   * axis it steps every iteration, and the minor-axis position after k major steps
   * is floor((2·k·minor + major) / (2·major)). So instead of walking in from a far
   * away end point we jump straight to the first step whose major coordinate is
   * inside the clip rectangle, rebuild err there, and run the loop as written for
   * at most one screen's worth of steps.
   */
  line(x0, y0, x1, y1, c) {
    this._latch()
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
    const ink = this._ink(c)
    let i // steps taken in x
    let j // steps taken in y
    let last // value of the major step counter at the final visible pixel

    if (dx >= ady) {
      let lo = sx > 0 ? cx0 - ax : ax - (cx1 - 1)
      let hi = sx > 0 ? cx1 - 1 - ax : ax - cx0
      if (lo < 0) lo = 0
      if (hi > dx) hi = dx
      if (lo > hi) return
      i = lo
      j = dx === 0 ? 0 : Math.floor((2 * lo * ady + dx) / (2 * dx))
      last = hi
    } else {
      let lo = sy > 0 ? cy0 - ay : ay - (cy1 - 1)
      let hi = sy > 0 ? cy1 - 1 - ay : ay - cy0
      if (lo < 0) lo = 0
      if (hi > ady) hi = ady
      if (lo > hi) return
      j = lo
      i = Math.floor((2 * lo * dx + ady) / (2 * ady))
      last = hi
    }

    const xMajor = dx >= ady
    let x = ax + sx * i
    let y = ay + sy * j
    let err = (j + 1) * dx - (i + 1) * ady
    for (;;) {
      if (x >= cx0 && x < cx1 && y >= cy0 && y < cy1) this._put(x, y, ink)
      if ((xMajor ? i : j) === last) return
      const e2 = 2 * err
      if (e2 >= -ady) {
        err -= ady
        x += sx
        i++
      }
      if (e2 <= dx) {
        err += dx
        y += sy
        j++
      }
    }
  }

  /** One-pixel outline of the rectangle x…x+w−1, y…y+h−1. */
  rect(x, y, w, h, c) {
    this._latch()
    w = coord(w)
    h = coord(h)
    if (w <= 0 || h <= 0) return
    const xa = coord(x) - this._camX
    const ya = coord(y) - this._camY
    const xb = xa + w - 1
    const yb = ya + h - 1
    const ink = this._ink(c)
    this._hspan(xa, xb, ya, ink)
    if (yb > ya) this._hspan(xa, xb, yb, ink)
    if (h > 2) {
      this._vspan(xa, ya + 1, yb - 1, ink)
      if (xb > xa) this._vspan(xb, ya + 1, yb - 1, ink)
    }
  }

  /** Filled rectangle x…x+w−1, y…y+h−1. Nothing if w <= 0 or h <= 0. */
  fill(x, y, w, h, c) {
    this._latch()
    w = coord(w)
    h = coord(h)
    if (w <= 0 || h <= 0) return
    const xa = coord(x) - this._camX
    const xb = xa + w - 1
    let ya = coord(y) - this._camY
    let yb = ya + h - 1
    if (ya < this._cy0) ya = this._cy0
    if (yb >= this._cy1) yb = this._cy1 - 1
    const ink = this._ink(c)
    for (let sy = ya; sy <= yb; sy++) this._hspan(xa, xb, sy, ink)
  }

  /** Outline of the disc: its pixels with an orthogonal neighbour outside the disc. */
  ring(x, y, r, c) {
    this._latch()
    r = coord(r)
    if (r < 0) return
    const mx = coord(x) - this._camX
    const my = coord(y) - this._camY
    if (mx + r < this._cx0 || mx - r >= this._cx1) return
    const limit = r * r + r
    let ya = my - r
    let yb = my + r
    if (ya < this._cy0) ya = this._cy0
    if (yb >= this._cy1) yb = this._cy1 - 1
    const ink = this._ink(c)
    for (let sy = ya; sy <= yb; sy++) {
      const d = sy < my ? my - sy : sy - my
      const half = isqrt(limit - d * d)
      // Half-width of the next row out from the centre (−1 beyond the disc). Columns
      // further out than that have a vertical neighbour outside; the two end columns
      // have a horizontal one.
      const outer = d < r ? isqrt(limit - (d + 1) * (d + 1)) : -1
      const inner = outer + 1 < half ? outer + 1 : half
      if (inner <= 0) {
        this._hspan(mx - half, mx + half, sy, ink)
      } else {
        this._hspan(mx - half, mx - inner, sy, ink)
        this._hspan(mx + inner, mx + half, sy, ink)
      }
    }
  }

  /** Filled disc: every pixel (x+dx, y+dy) with dx² + dy² <= r² + r. */
  disc(x, y, r, c) {
    this._latch()
    r = coord(r)
    if (r < 0) return
    const mx = coord(x) - this._camX
    const my = coord(y) - this._camY
    if (mx + r < this._cx0 || mx - r >= this._cx1) return
    const limit = r * r + r
    let ya = my - r
    let yb = my + r
    if (ya < this._cy0) ya = this._cy0
    if (yb >= this._cy1) yb = this._cy1 - 1
    const ink = this._ink(c)
    for (let sy = ya; sy <= yb; sy++) {
      const d = sy - my
      const half = isqrt(limit - d * d)
      this._hspan(mx - half, mx + half, sy, ink)
    }
  }

  // ------------------------------------------------------------------ sprites

  /**
   * Draw a w × h block of sprites starting at sprite n & 255, top-left at (x, y).
   * flip bit 0 mirrors the whole block horizontally, bit 1 vertically. Pixels equal
   * to KEY are skipped; the rest go through REMAP.
   */
  sprite(n, x, y, flip = 0, w = 1, h = 1) {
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
   * flags share no bit with mask.
   */
  tiles(mx, my, x, y, w, h, mask = 0) {
    mx |= 0
    my |= 0
    w |= 0
    h |= 0
    mask |= 0
    if (w <= 0 || h <= 0) return
    this._latch()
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
   * @param {string} text
   * @returns {number} the pen's x after the last character, in the space of `x`
   */
  print(text, x, y, c) {
    this._latch()
    if (typeof text !== 'string') text = String(text)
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
