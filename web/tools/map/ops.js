// Operations on the tile map: the 8192 bytes of a cart's `map` section, 128 cells
// wide and 64 tall, one sprite number per cell, row by row (docs/spec/06-cart.md §2).
//
// No DOM. Everything here works on a plain Uint8Array, so the map tool's behaviour is
// tested in Node (tests/unit/web/tool-map/). Functions that change a map change it in
// place and return how many cells they changed.
//
// A *brush* is a small block of tiles: { w, h, tiles: Uint8Array(w * h) }, row by row.
// A *rect* is { x, y, w, h } in cells.

export const MAP_W = 128
export const MAP_H = 64
export const MAP_SIZE = MAP_W * MAP_H

/** Cells in one screen: 192 × 128 pixels of 8 × 8 tiles. */
export const SCREEN_TILES_W = 24
export const SCREEN_TILES_H = 16

/** Sprites in one row of the sheet. */
export const SHEET_COLS = 16
export const SHEET_ROWS = 16

/**
 * @typedef {{ w: number, h: number, tiles: Uint8Array }} Brush
 * @typedef {{ x: number, y: number, w: number, h: number }} Rect
 */

/**
 * Is cell (x, y) on the map?
 * @param {number} x
 * @param {number} y
 */
export function inMap(x, y) {
  return x >= 0 && y >= 0 && x < MAP_W && y < MAP_H
}

/**
 * The tile at a cell, or 0 outside the map (as the console's `tile()` does).
 * @param {Uint8Array} map
 * @param {number} x
 * @param {number} y
 */
export function getTile(map, x, y) {
  return inMap(x, y) ? map[y * MAP_W + x] : 0
}

/**
 * Store a tile; nothing happens outside the map.
 * @param {Uint8Array} map
 * @param {number} x
 * @param {number} y
 * @param {number} tile
 * @returns {number} 1 if the cell changed, else 0
 */
export function setTile(map, x, y, tile) {
  if (!inMap(x, y)) return 0
  const at = y * MAP_W + x
  const value = tile & 255
  if (map[at] === value) return 0
  map[at] = value
  return 1
}

/**
 * The rectangle that spans two cells, in either order, both included.
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @returns {Rect}
 */
export function rectFromPoints(x0, y0, x1, y1) {
  const x = Math.min(x0, x1)
  const y = Math.min(y0, y1)
  return { x, y, w: Math.abs(x1 - x0) + 1, h: Math.abs(y1 - y0) + 1 }
}

/**
 * The part of a rectangle that is on the map, or null when none of it is.
 * @param {Rect} rect
 * @param {number} [width]   bounds; default the map
 * @param {number} [height]
 * @returns {Rect | null}
 */
export function clipRect(rect, width = MAP_W, height = MAP_H) {
  const x0 = Math.max(0, rect.x)
  const y0 = Math.max(0, rect.y)
  const x1 = Math.min(width, rect.x + rect.w)
  const y1 = Math.min(height, rect.y + rect.h)
  if (x1 <= x0 || y1 <= y0) return null
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/**
 * Is the cell inside the rectangle?
 * @param {Rect | null} rect
 * @param {number} x
 * @param {number} y
 */
export function rectContains(rect, x, y) {
  return Boolean(rect) && x >= rect.x && y >= rect.y && x < rect.x + rect.w && y < rect.y + rect.h
}

/**
 * A brush of one tile.
 * @param {number} tile
 * @returns {Brush}
 */
export function singleBrush(tile) {
  return { w: 1, h: 1, tiles: Uint8Array.of(tile & 255) }
}

/**
 * A brush from a block of the sprite sheet: the sprites in sheet cells
 * (col0, row0) … (col1, row1), in either order, clipped to the 16 × 16 sheet.
 * @param {number} col0
 * @param {number} row0
 * @param {number} [col1]
 * @param {number} [row1]
 * @returns {Brush}
 */
export function brushFromSheet(col0, row0, col1 = col0, row1 = row0) {
  const clamp = (v, max) => Math.min(max - 1, Math.max(0, v | 0))
  const rect = rectFromPoints(clamp(col0, SHEET_COLS), clamp(row0, SHEET_ROWS), clamp(col1, SHEET_COLS), clamp(row1, SHEET_ROWS))
  const tiles = new Uint8Array(rect.w * rect.h)
  for (let j = 0; j < rect.h; j++) {
    for (let i = 0; i < rect.w; i++) tiles[j * rect.w + i] = (rect.y + j) * SHEET_COLS + rect.x + i
  }
  return { w: rect.w, h: rect.h, tiles }
}

/**
 * Where on the sheet a brush came from, if its tiles are one unbroken block of the
 * sheet (what `brushFromSheet` makes): { col, row, w, h }. Otherwise null.
 * @param {Brush} brush
 * @returns {{ col: number, row: number, w: number, h: number } | null}
 */
export function sheetBlockOf(brush) {
  const first = brush.tiles[0]
  const col = first % SHEET_COLS
  const row = first >> 4
  if (col + brush.w > SHEET_COLS || row + brush.h > SHEET_ROWS) return null
  for (let j = 0; j < brush.h; j++) {
    for (let i = 0; i < brush.w; i++) {
      if (brush.tiles[j * brush.w + i] !== (row + j) * SHEET_COLS + col + i) return null
    }
  }
  return { col, row, w: brush.w, h: brush.h }
}

/**
 * Copy a block of the map into a brush. The rectangle is clipped to the map first;
 * returns null when none of it is on the map.
 * @param {Uint8Array} map
 * @param {Rect} rect
 * @returns {Brush | null}
 */
export function copyRegion(map, rect) {
  const r = clipRect(rect)
  if (!r) return null
  const tiles = new Uint8Array(r.w * r.h)
  for (let j = 0; j < r.h; j++) {
    const from = (r.y + j) * MAP_W + r.x
    tiles.set(map.subarray(from, from + r.w), j * r.w)
  }
  return { w: r.w, h: r.h, tiles }
}

/**
 * Write a brush with its top-left cell at (x, y). Cells off the map are left out.
 * @param {Uint8Array} map
 * @param {number} x
 * @param {number} y
 * @param {Brush} brush
 * @returns {number} cells changed
 */
export function stamp(map, x, y, brush) {
  let changed = 0
  for (let j = 0; j < brush.h; j++) {
    const my = y + j
    if (my < 0 || my >= MAP_H) continue
    for (let i = 0; i < brush.w; i++) {
      const mx = x + i
      if (mx < 0 || mx >= MAP_W) continue
      const at = my * MAP_W + mx
      const tile = brush.tiles[j * brush.w + i]
      if (map[at] !== tile) {
        map[at] = tile
        changed++
      }
    }
  }
  return changed
}

/**
 * Where a stamp lands while the pointer is dragged: the brush is laid like bricks in
 * a grid that starts at the cell where the drag began, so a 2 × 2 brush dragged across
 * the map makes a clean repeat instead of a smear.
 * @param {number} anchor  the cell where the drag began (one axis)
 * @param {number} cell    the cell under the pointer (same axis)
 * @param {number} size    the brush's size on that axis
 * @returns {number} the cell where the brush's first tile goes
 */
export function snapToBrush(anchor, cell, size) {
  return anchor + Math.floor((cell - anchor) / size) * size
}

/**
 * Stamp along the straight line of cells from (x0, y0) to (x1, y1), both ends
 * included, snapping each stamp to the brush grid that starts at (ax, ay). A pointer
 * that moves several cells between two events still leaves an unbroken stroke.
 * @param {Uint8Array} map
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {Brush} brush
 * @param {number} [ax]  brush grid origin; default (x0, y0)
 * @param {number} [ay]
 * @returns {number} cells changed
 */
export function stampLine(map, x0, y0, x1, y1, brush, ax = x0, ay = y0) {
  let changed = 0
  let lastX = NaN
  let lastY = NaN
  forEachLineCell(x0, y0, x1, y1, (x, y) => {
    const sx = snapToBrush(ax, x, brush.w)
    const sy = snapToBrush(ay, y, brush.h)
    if (sx === lastX && sy === lastY) return
    lastX = sx
    lastY = sy
    changed += stamp(map, sx, sy, brush)
  })
  return changed
}

/**
 * Call `visit(x, y)` for every cell of the line between two cells (the same walk as
 * the console's `line`, docs/spec/02-graphics.md §2).
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {(x: number, y: number) => void} visit
 */
export function forEachLineCell(x0, y0, x1, y1, visit) {
  const dx = Math.abs(x1 - x0)
  const sx = x0 < x1 ? 1 : -1
  const dy = -Math.abs(y1 - y0)
  const sy = y0 < y1 ? 1 : -1
  let err = dx + dy
  for (;;) {
    visit(x0, y0)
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
 * The tile a brush puts at cell (x, y) when it is repeated as a pattern whose first
 * tile sits at (ox, oy).
 * @param {Brush} brush
 * @param {number} x
 * @param {number} y
 * @param {number} ox
 * @param {number} oy
 */
export function patternTile(brush, x, y, ox, oy) {
  const i = (((x - ox) % brush.w) + brush.w) % brush.w
  const j = (((y - oy) % brush.h) + brush.h) % brush.h
  return brush.tiles[j * brush.w + i]
}

/**
 * Fill a rectangle with a brush, repeated as a pattern from the rectangle's top-left
 * corner (or from (ox, oy) when given). The rectangle is clipped to the map.
 * @param {Uint8Array} map
 * @param {Rect} rect
 * @param {Brush} brush
 * @param {number} [ox]
 * @param {number} [oy]
 * @returns {number} cells changed
 */
export function fillRect(map, rect, brush, ox = rect.x, oy = rect.y) {
  const r = clipRect(rect)
  if (!r) return 0
  let changed = 0
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      const at = y * MAP_W + x
      const tile = patternTile(brush, x, y, ox, oy)
      if (map[at] !== tile) {
        map[at] = tile
        changed++
      }
    }
  }
  return changed
}

/**
 * Set every cell of a rectangle to one tile (0 = empty).
 * @param {Uint8Array} map
 * @param {Rect} rect
 * @param {number} [tile]
 * @returns {number} cells changed
 */
export function clearRect(map, rect, tile = 0) {
  return fillRect(map, rect, singleBrush(tile))
}

/**
 * Flood fill: every cell that holds the same tile as (x, y) and can be reached from it
 * through such cells by steps up, down, left and right is replaced by the brush,
 * repeated as a pattern whose first tile sits at (x, y). `bounds` keeps the fill
 * inside a rectangle (a selection); the default is the whole map.
 * @param {Uint8Array} map
 * @param {number} x
 * @param {number} y
 * @param {Brush} brush
 * @param {Rect | null} [bounds]
 * @returns {number} cells changed
 */
export function floodFill(map, x, y, brush, bounds = null) {
  const area = clipRect(bounds ?? { x: 0, y: 0, w: MAP_W, h: MAP_H })
  if (!area || !rectContains(area, x, y)) return 0
  const target = map[y * MAP_W + x]
  const x0 = area.x
  const x1 = area.x + area.w - 1
  const y0 = area.y
  const y1 = area.y + area.h - 1

  // The cells to change are found first and written afterwards, so a brush that
  // contains the target tile cannot send the search round in circles.
  const seen = new Uint8Array(MAP_SIZE)
  const stack = new Int32Array(MAP_SIZE)
  let top = 0
  stack[top++] = y * MAP_W + x
  seen[y * MAP_W + x] = 1
  let changed = 0
  while (top > 0) {
    const at = stack[--top]
    const cx = at % MAP_W
    const cy = (at - cx) / MAP_W
    if (cx > x0 && !seen[at - 1] && map[at - 1] === target) {
      seen[at - 1] = 1
      stack[top++] = at - 1
    }
    if (cx < x1 && !seen[at + 1] && map[at + 1] === target) {
      seen[at + 1] = 1
      stack[top++] = at + 1
    }
    if (cy > y0 && !seen[at - MAP_W] && map[at - MAP_W] === target) {
      seen[at - MAP_W] = 1
      stack[top++] = at - MAP_W
    }
    if (cy < y1 && !seen[at + MAP_W] && map[at + MAP_W] === target) {
      seen[at + MAP_W] = 1
      stack[top++] = at + MAP_W
    }
  }
  for (let at = 0; at < MAP_SIZE; at++) {
    if (!seen[at]) continue
    const cx = at % MAP_W
    const cy = (at - cx) / MAP_W
    const tile = patternTile(brush, cx, cy, x, y)
    if (map[at] !== tile) {
      map[at] = tile
      changed++
    }
  }
  return changed
}

/**
 * Keep a rectangle of this size wholly on the map: the nearest position to (x, y)
 * where it fits. (A rectangle larger than the map is put at 0.)
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @returns {{ x: number, y: number }}
 */
export function clampPosition(x, y, w, h) {
  return {
    x: Math.max(0, Math.min(MAP_W - w, x)),
    y: Math.max(0, Math.min(MAP_H - h, y)),
  }
}

/**
 * Move (or copy) a block of the map. The tiles of `from` are lifted, the place they
 * came from is emptied (unless `copy`), and they are put down with their top-left
 * cell at (toX, toY). `source` is the map as it was before the move started and is
 * not changed; `map` receives the result, so the function can be called again and
 * again while the block is dragged.
 * @param {Uint8Array} map      receives the result
 * @param {Uint8Array} source   the map before the move
 * @param {Rect} from
 * @param {number} toX
 * @param {number} toY
 * @param {{ copy?: boolean }} [options]
 * @returns {Rect | null} where the block is now (clipped to the map)
 */
export function moveRegion(map, source, from, toX, toY, { copy = false } = {}) {
  if (map !== source) map.set(source)
  const lifted = copyRegion(source, from)
  const origin = clipRect(from)
  if (!lifted || !origin) return null
  if (!copy) clearRect(map, origin)
  stamp(map, toX, toY, lifted)
  return clipRect({ x: toX, y: toY, w: lifted.w, h: lifted.h })
}

/**
 * How many cells differ between two maps.
 * @param {Uint8Array} a
 * @param {Uint8Array} b
 */
export function countDifferences(a, b) {
  let count = 0
  for (let i = 0; i < MAP_SIZE; i++) if (a[i] !== b[i]) count++
  return count
}

/**
 * The smallest rectangle that holds every non-empty cell, or null for an empty map.
 * @param {Uint8Array} map
 * @returns {Rect | null}
 */
export function usedBounds(map) {
  let x0 = MAP_W
  let y0 = MAP_H
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      if (map[y * MAP_W + x] === 0) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/**
 * A brush as text for the clipboard: the rows of the cart's map section
 * (docs/spec/06-cart.md §1), two hex digits per cell and `..` for 0.
 * @param {Brush} brush
 * @returns {string}
 */
export function brushToText(brush) {
  const rows = []
  for (let j = 0; j < brush.h; j++) {
    let row = ''
    for (let i = 0; i < brush.w; i++) {
      const tile = brush.tiles[j * brush.w + i]
      row += tile === 0 ? '..' : tile.toString(16).padStart(2, '0')
    }
    rows.push(row)
  }
  return rows.join('\n')
}

/**
 * Read back what `brushToText` wrote (spaces between cells are allowed). Returns null
 * for text that is not a block of map rows of equal length that fits on the map.
 * @param {string} text
 * @returns {Brush | null}
 */
export function brushFromText(text) {
  if (typeof text !== 'string') return null
  const rows = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ''))
    .filter((line) => line !== '')
  if (rows.length === 0 || rows.length > MAP_H) return null
  const w = rows[0].length / 2
  if (!Number.isInteger(w) || w < 1 || w > MAP_W) return null
  const tiles = new Uint8Array(w * rows.length)
  for (let j = 0; j < rows.length; j++) {
    const row = rows[j]
    if (row.length !== w * 2) return null
    for (let i = 0; i < w; i++) {
      const cell = row.slice(i * 2, i * 2 + 2)
      if (cell === '..') continue
      if (!/^[0-9a-fA-F]{2}$/.test(cell)) return null
      tiles[j * w + i] = parseInt(cell, 16)
    }
  }
  return { w, h: rows.length, tiles }
}
