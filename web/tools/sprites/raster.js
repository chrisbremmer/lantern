// Pixel operations on a region: w × h colour indices, one byte per pixel, row by row.
// No DOM. The sprite editor reads a region from the sheet (sheet.js), changes it here
// and writes it back in one workspace edit.
//
// Shape functions call `plot(x, y)` for every pixel of the shape; coordinates may lie
// outside the region (a drag that leaves the canvas), and `paint` clips them.

/**
 * @typedef {{ w: number, h: number, data: Uint8Array }} Grid
 * @typedef {(x: number, y: number) => void} Plot
 */

/**
 * A grid of w × h pixels.
 * @param {number} w
 * @param {number} h
 * @param {ArrayLike<number>} [data] copied when given
 * @returns {Grid}
 */
export function grid(w, h, data) {
  const out = new Uint8Array(w * h)
  if (data) out.set(data)
  return { w, h, data: out }
}

/** @param {Grid} g */
export function cloneGrid(g) {
  return { w: g.w, h: g.h, data: g.data.slice() }
}

/**
 * A plot function that writes colour `c` into the grid and ignores points outside it.
 * @param {Grid} g
 * @param {number} c
 * @returns {Plot}
 */
export function painter(g, c) {
  const v = c & 15
  return (x, y) => {
    if (x >= 0 && y >= 0 && x < g.w && y < g.h) g.data[y * g.w + x] = v
  }
}

/**
 * The line of docs/spec/02-graphics.md §2, so lines drawn in the editor match `line()`
 * in a game pixel for pixel.
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {Plot} plot
 */
export function line(x0, y0, x1, y1, plot) {
  const dx = Math.abs(x1 - x0)
  const sx = x0 < x1 ? 1 : -1
  const dy = -Math.abs(y1 - y0)
  const sy = y0 < y1 ? 1 : -1
  let err = dx + dy
  for (;;) {
    plot(x0, y0)
    if (x0 === x1 && y0 === y1) return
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
}

/**
 * The rectangle with corners (x0, y0) and (x1, y1), both included, in any order.
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {boolean} filled
 * @param {Plot} plot
 */
export function rect(x0, y0, x1, y1, filled, plot) {
  const left = Math.min(x0, x1)
  const right = Math.max(x0, x1)
  const top = Math.min(y0, y1)
  const bottom = Math.max(y0, y1)
  for (let y = top; y <= bottom; y++) {
    if (filled || y === top || y === bottom) {
      for (let x = left; x <= right; x++) plot(x, y)
    } else {
      plot(left, y)
      if (right !== left) plot(right, y)
    }
  }
}

/**
 * The ellipse that fits the box with corners (x0, y0) and (x1, y1), both included.
 * Any box size works, odd or even, down to one pixel; a box one pixel wide or tall is a
 * line. Each pixel is plotted once.
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {boolean} filled
 * @param {Plot} plot
 */
export function ellipse(x0, y0, x1, y1, filled, plot) {
  /** @type {Map<number, [number, number]>} row → [min x, max x] */
  const spans = new Map()
  /** @type {Set<string>} */
  const outline = new Set()
  const mark = (x, y) => {
    outline.add(`${x},${y}`)
    const span = spans.get(y)
    if (span) {
      if (x < span[0]) span[0] = x
      if (x > span[1]) span[1] = x
    } else spans.set(y, [x, x])
  }
  // Integer ellipse inside a rectangle (after A. Zingl, "A Rasterizing Algorithm for
  // Drawing Curves", 2012).
  let a = Math.abs(x1 - x0)
  const b = Math.abs(y1 - y0)
  let b1 = b & 1
  let dx = 4 * (1 - a) * b * b
  let dy = 4 * (b1 + 1) * a * a
  let err = dx + dy + b1 * a * a
  if (x0 > x1) {
    x0 = x1
    x1 += a
  }
  if (y0 > y1) y0 = y1
  y0 += (b + 1) >> 1
  y1 = y0 - b1
  a = 8 * a * a
  b1 = 8 * b * b
  do {
    mark(x1, y0)
    mark(x0, y0)
    mark(x0, y1)
    mark(x1, y1)
    const e2 = 2 * err
    if (e2 <= dy) {
      y0++
      y1--
      dy += a
      err += dy
    }
    if (e2 >= dx || 2 * err > dy) {
      x0++
      x1--
      dx += b1
      err += dx
    }
  } while (x0 <= x1)
  while (y0 - y1 <= b) {
    // A very flat ellipse: finish the pointed ends.
    mark(x0 - 1, y0)
    mark(x1 + 1, y0++)
    mark(x0 - 1, y1)
    mark(x1 + 1, y1--)
  }
  if (filled) {
    for (const [y, [from, to]] of spans) for (let x = from; x <= to; x++) plot(x, y)
  } else {
    for (const key of outline) {
      const comma = key.indexOf(',')
      plot(Number(key.slice(0, comma)), Number(key.slice(comma + 1)))
    }
  }
}

/**
 * With Shift held: a line snaps to the nearest multiple of 45°, a box becomes a square.
 * @param {'line' | 'box'} kind
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @returns {{ x: number, y: number }} the constrained end point
 */
export function constrain(kind, x0, y0, x1, y1) {
  const dx = x1 - x0
  const dy = y1 - y0
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  if (kind === 'line') {
    if (ax > 2 * ay) return { x: x1, y: y0 }
    if (ay > 2 * ax) return { x: x0, y: y1 }
  }
  const side = Math.max(ax, ay)
  return { x: x0 + (dx < 0 ? -side : side), y: y0 + (dy < 0 ? -side : side) }
}

/**
 * Fill the 4-connected area of the colour at (x, y) with `c`.
 * @param {Grid} g changed in place
 * @param {number} x
 * @param {number} y
 * @param {number} c
 * @returns {number} how many pixels changed
 */
export function floodFill(g, x, y, c) {
  if (x < 0 || y < 0 || x >= g.w || y >= g.h) return 0
  const v = c & 15
  const target = g.data[y * g.w + x]
  if (target === v) return 0
  const stack = [y * g.w + x]
  let changed = 0
  while (stack.length > 0) {
    const i = /** @type {number} */ (stack.pop())
    if (g.data[i] !== target) continue
    g.data[i] = v
    changed++
    const px = i % g.w
    if (px > 0) stack.push(i - 1)
    if (px < g.w - 1) stack.push(i + 1)
    if (i >= g.w) stack.push(i - g.w)
    if (i < g.data.length - g.w) stack.push(i + g.w)
  }
  return changed
}

/** @param {Grid} g @returns {Grid} mirrored left to right */
export function flipH(g) {
  const out = grid(g.w, g.h)
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) out.data[y * g.w + x] = g.data[y * g.w + (g.w - 1 - x)]
  return out
}

/** @param {Grid} g @returns {Grid} mirrored top to bottom */
export function flipV(g) {
  const out = grid(g.w, g.h)
  for (let y = 0; y < g.h; y++) out.data.set(g.data.subarray((g.h - 1 - y) * g.w, (g.h - y) * g.w), y * g.w)
  return out
}

/**
 * Turn a quarter clockwise (or anticlockwise). A w × h grid becomes h × w.
 * @param {Grid} g
 * @param {boolean} [anticlockwise]
 * @returns {Grid}
 */
export function rotate(g, anticlockwise = false) {
  const out = grid(g.h, g.w)
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      // clockwise: (x, y) → (h − 1 − y, x); anticlockwise: (x, y) → (y, w − 1 − x)
      const nx = anticlockwise ? y : g.h - 1 - y
      const ny = anticlockwise ? g.w - 1 - x : x
      out.data[ny * out.w + nx] = g.data[y * g.w + x]
    }
  }
  return out
}

/**
 * Move every pixel by (dx, dy); what falls off one edge comes back on the other.
 * @param {Grid} g
 * @param {number} dx
 * @param {number} dy
 * @returns {Grid}
 */
export function shift(g, dx, dy) {
  const out = grid(g.w, g.h)
  const ox = ((dx % g.w) + g.w) % g.w
  const oy = ((dy % g.h) + g.h) % g.h
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) out.data[((y + oy) % g.h) * g.w + ((x + ox) % g.w)] = g.data[y * g.w + x]
  }
  return out
}

/**
 * A rectangle of a grid.
 * @param {Grid} g
 * @param {{ x: number, y: number, w: number, h: number }} r
 * @returns {Grid} pixels outside g read as 0
 */
export function crop(g, r) {
  const out = grid(r.w, r.h)
  for (let y = 0; y < r.h; y++) {
    for (let x = 0; x < r.w; x++) {
      const sx = r.x + x
      const sy = r.y + y
      if (sx >= 0 && sy >= 0 && sx < g.w && sy < g.h) out.data[y * r.w + x] = g.data[sy * g.w + sx]
    }
  }
  return out
}

/**
 * Draw `src` onto `dst` with its top-left at (x, y), clipped to `dst`.
 * @param {Grid} dst changed in place
 * @param {Grid} src
 * @param {number} x
 * @param {number} y
 * @param {number} [skip] a colour of src that is not copied (transparent paste); -1 for none
 */
export function blit(dst, src, x, y, skip = -1) {
  for (let sy = 0; sy < src.h; sy++) {
    const ty = y + sy
    if (ty < 0 || ty >= dst.h) continue
    for (let sx = 0; sx < src.w; sx++) {
      const tx = x + sx
      if (tx < 0 || tx >= dst.w) continue
      const c = src.data[sy * src.w + sx]
      if (c !== skip) dst.data[ty * dst.w + tx] = c
    }
  }
}

/**
 * Fill a rectangle of the grid with one colour, clipped to the grid.
 * @param {Grid} g changed in place
 * @param {{ x: number, y: number, w: number, h: number }} r
 * @param {number} c
 */
export function fillRect(g, r, c) {
  if (r.w <= 0 || r.h <= 0) return
  rect(r.x, r.y, r.x + r.w - 1, r.y + r.h - 1, true, painter(g, c))
}

/**
 * The box with corners (x0, y0) and (x1, y1), both included, cut to a w × h grid.
 * @returns {{ x: number, y: number, w: number, h: number } | null} null when nothing is left
 */
export function boxBetween(x0, y0, x1, y1, w, h) {
  const left = Math.max(0, Math.min(x0, x1))
  const top = Math.max(0, Math.min(y0, y1))
  const right = Math.min(w - 1, Math.max(x0, x1))
  const bottom = Math.min(h - 1, Math.max(y0, y1))
  if (right < left || bottom < top) return null
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 }
}

/** Are two grids the same size and pixels? */
export function sameGrid(a, b) {
  if (a.w !== b.w || a.h !== b.h) return false
  for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false
  return true
}
