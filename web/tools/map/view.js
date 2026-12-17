// The map tool's viewport: which part of the 1024 × 512 pixel map is on screen, at
// which zoom. No DOM; all numbers are in *view pixels* (the pixels of the canvas the
// map is drawn on), so drawing never lands between two pixels.
//
// A view is a plain object:
//   { width, height }   size of the viewport in view pixels
//   zoom                the zoom level the user chose: one of ZOOM_LEVELS
//   unit                view pixels per map pixel at zoom 1: 1 on an ordinary display,
//                       2 on a double-density one (a whole number)
//   scale               zoom × unit: view pixels per map pixel, a whole number, so
//                       tiles stay crisp
//   x, y                the view pixel of the (scaled) map that sits in the viewport's
//                       top-left corner; whole numbers, may be negative (a margin)
//
// Functions return a new view and never change the one they are given.

import { MAP_W, MAP_H, SCREEN_TILES_W, SCREEN_TILES_H } from './ops.js'

export const TILE = 8

/** The zoom levels on offer: screen pixels per map pixel. */
export const ZOOM_LEVELS = Object.freeze([1, 2, 3, 4, 6, 8])

/**
 * @typedef {{ width: number, height: number, zoom: number, unit: number, scale: number, x: number, y: number }} View
 */

/**
 * @param {{ width?: number, height?: number, zoom?: number, unit?: number, x?: number, y?: number }} [o]
 * @returns {View}
 */
export function createView({ width = 0, height = 0, zoom = 2, unit = 1, x = 0, y = 0 } = {}) {
  const level = nearestZoom(zoom)
  const perPixel = Math.max(1, Math.round(unit))
  return clampView({ width, height, zoom: level, unit: perPixel, scale: level * perPixel, x: Math.round(x), y: Math.round(y) })
}

/**
 * The zoom level nearest to a wanted one (anything that is not a number gives 2).
 * @param {number} zoom
 */
export function nearestZoom(zoom) {
  if (!Number.isFinite(zoom)) return 2
  let best = ZOOM_LEVELS[0]
  for (const level of ZOOM_LEVELS) if (Math.abs(level - zoom) < Math.abs(best - zoom)) best = level
  return best
}

/**
 * The next zoom level up (+1) or down (−1); the same level at either end.
 * @param {number} zoom
 * @param {number} direction
 */
export function stepZoom(zoom, direction) {
  const at = ZOOM_LEVELS.indexOf(nearestZoom(zoom))
  return ZOOM_LEVELS[Math.max(0, Math.min(ZOOM_LEVELS.length - 1, at + Math.sign(direction)))]
}

/**
 * The same view on a display of another density: what is in the middle stays there.
 * @param {View} view
 * @param {number} unit  view pixels per map pixel at zoom 1
 */
export function withUnit(view, unit) {
  const perPixel = Math.max(1, Math.round(unit))
  if (perPixel === view.unit) return view
  const factor = perPixel / view.unit
  return clampView({ ...view, unit: perPixel, scale: view.zoom * perPixel, x: Math.round(view.x * factor), y: Math.round(view.y * factor) })
}

/** Size of the whole map in view pixels at this view's zoom. */
export function mapSize(view) {
  return { width: MAP_W * TILE * view.scale, height: MAP_H * TILE * view.scale }
}

/**
 * Keep the map from being scrolled away. A map smaller than the viewport is centred
 * on that axis; a larger one may be pulled in by up to four tiles past each edge (so
 * the map's corner can be worked on away from the corner of the pane), no further.
 * @param {View} view
 * @returns {View}
 */
export function clampView(view) {
  const size = mapSize(view)
  return { ...view, x: clampAxis(view.x, size.width, view.width, view.scale), y: clampAxis(view.y, size.height, view.height, view.scale) }
}

function clampAxis(position, content, viewport, scale) {
  if (viewport <= 0) return Math.round(position)
  if (content <= viewport) return -Math.floor((viewport - content) / 2)
  const margin = Math.min(4 * TILE * scale, Math.floor(viewport / 4))
  return Math.max(-margin, Math.min(content - viewport + margin, Math.round(position)))
}

/**
 * A view of a different size (the pane was resized), keeping the same top-left.
 * @param {View} view
 * @param {number} width
 * @param {number} height
 */
export function resizeView(view, width, height) {
  return clampView({ ...view, width: Math.max(0, Math.floor(width)), height: Math.max(0, Math.floor(height)) })
}

/**
 * Scroll by a number of view pixels.
 * @param {View} view
 * @param {number} dx  positive moves the map left (shows what is further right)
 * @param {number} dy
 */
export function panBy(view, dx, dy) {
  return clampView({ ...view, x: Math.round(view.x + dx), y: Math.round(view.y + dy) })
}

/**
 * Change the zoom so that the map point under view pixel (vx, vy) stays under it.
 * @param {View} view
 * @param {number} zoom   the wanted level (snapped to a zoom level)
 * @param {number} [vx]   default: the middle of the viewport
 * @param {number} [vy]
 */
export function zoomAt(view, zoom, vx = view.width / 2, vy = view.height / 2) {
  const level = nearestZoom(zoom)
  if (level === view.zoom) return view
  const next = level * view.unit
  const mapX = (view.x + vx) / view.scale
  const mapY = (view.y + vy) / view.scale
  return clampView({ ...view, zoom: level, scale: next, x: Math.round(mapX * next - vx), y: Math.round(mapY * next - vy) })
}

/**
 * Put the middle of a block of cells in the middle of the viewport.
 * @param {View} view
 * @param {number} tx
 * @param {number} ty
 * @param {number} [w]
 * @param {number} [h]
 * @param {{ inside?: boolean }} [o]  inside: on an axis where the map is larger than the
 *   viewport, stop at the map's edge instead of showing the margin past it
 */
export function centerOn(view, tx, ty, w = 1, h = 1, { inside = false } = {}) {
  const size = TILE * view.scale
  let x = Math.round((tx + w / 2) * size - view.width / 2)
  let y = Math.round((ty + h / 2) * size - view.height / 2)
  if (inside) {
    const whole = mapSize(view)
    if (whole.width > view.width) x = Math.max(0, Math.min(whole.width - view.width, x))
    if (whole.height > view.height) y = Math.max(0, Math.min(whole.height - view.height, y))
  }
  return clampView({ ...view, x, y })
}

/**
 * Scroll as little as needed to bring a block of cells wholly into the viewport.
 * @param {View} view
 * @param {number} tx
 * @param {number} ty
 * @param {number} [w]
 * @param {number} [h]
 */
export function scrollIntoView(view, tx, ty, w = 1, h = 1) {
  const size = TILE * view.scale
  const nudge = (position, start, extent, viewport) => {
    if (extent >= viewport) return start
    if (start < position) return start
    if (start + extent > position + viewport) return start + extent - viewport
    return position
  }
  return clampView({ ...view, x: nudge(view.x, tx * size, w * size, view.width), y: nudge(view.y, ty * size, h * size, view.height) })
}

/**
 * The cell under a view pixel. `inside` is false when that is off the map (x and y
 * are then still the cell coordinates the pixel would have: negative, or past the end).
 * @param {View} view
 * @param {number} vx
 * @param {number} vy
 * @returns {{ x: number, y: number, inside: boolean }}
 */
export function tileAt(view, vx, vy) {
  const size = TILE * view.scale
  const x = Math.floor((view.x + vx) / size)
  const y = Math.floor((view.y + vy) / size)
  return { x, y, inside: x >= 0 && y >= 0 && x < MAP_W && y < MAP_H }
}

/**
 * Where a block of cells is in the viewport, in view pixels.
 * @param {View} view
 * @param {number} tx
 * @param {number} ty
 * @param {number} [w]
 * @param {number} [h]
 * @returns {{ x: number, y: number, w: number, h: number }}
 */
export function tileRect(view, tx, ty, w = 1, h = 1) {
  const size = TILE * view.scale
  return { x: tx * size - view.x, y: ty * size - view.y, w: w * size, h: h * size }
}

/**
 * The cells that are at least partly visible: x0 ≤ x < x1, y0 ≤ y < y1, clipped to
 * the map. Empty (x1 ≤ x0) when the viewport has no size.
 * @param {View} view
 * @returns {{ x0: number, y0: number, x1: number, y1: number }}
 */
export function visibleTiles(view) {
  const size = TILE * view.scale
  if (view.width <= 0 || view.height <= 0) return { x0: 0, y0: 0, x1: 0, y1: 0 }
  return {
    x0: Math.max(0, Math.floor(view.x / size)),
    y0: Math.max(0, Math.floor(view.y / size)),
    x1: Math.min(MAP_W, Math.ceil((view.x + view.width) / size)),
    y1: Math.min(MAP_H, Math.ceil((view.y + view.height) / size)),
  }
}

/**
 * The part of the map the viewport shows, as fractions of the whole map (0 … 1), for
 * the minimap's frame. Clipped to the map.
 * @param {View} view
 * @returns {{ x: number, y: number, w: number, h: number }}
 */
export function visibleFraction(view) {
  const size = mapSize(view)
  const x0 = Math.max(0, view.x) / size.width
  const y0 = Math.max(0, view.y) / size.height
  const x1 = Math.min(size.width, view.x + view.width) / size.width
  const y1 = Math.min(size.height, view.y + view.height) / size.height
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) }
}

/**
 * Which 24 × 16 screen a cell is on, and where on it.
 * @param {number} tx
 * @param {number} ty
 * @returns {{ sx: number, sy: number, cx: number, cy: number }}
 */
export function screenOf(tx, ty) {
  const sx = Math.floor(tx / SCREEN_TILES_W)
  const sy = Math.floor(ty / SCREEN_TILES_H)
  return { sx, sy, cx: tx - sx * SCREEN_TILES_W, cy: ty - sy * SCREEN_TILES_H }
}

/**
 * The screens that are at least partly visible, for drawing their boundaries and
 * labels: [{ sx, sy, x, y }] with the screen's top-left cell.
 * @param {View} view
 * @returns {{ sx: number, sy: number, x: number, y: number }[]}
 */
export function visibleScreens(view) {
  const cells = visibleTiles(view)
  const out = []
  if (cells.x1 <= cells.x0 || cells.y1 <= cells.y0) return out
  for (let sy = Math.floor(cells.y0 / SCREEN_TILES_H); sy * SCREEN_TILES_H < cells.y1; sy++) {
    for (let sx = Math.floor(cells.x0 / SCREEN_TILES_W); sx * SCREEN_TILES_W < cells.x1; sx++) {
      out.push({ sx, sy, x: sx * SCREEN_TILES_W, y: sy * SCREEN_TILES_H })
    }
  }
  return out
}

/**
 * The largest zoom level at which a block of cells fits in the viewport (the smallest
 * level when it never does).
 * @param {View} view
 * @param {number} [w]     cells; default the whole map
 * @param {number} [h]
 */
export function fitZoom(view, w = MAP_W, h = MAP_H) {
  let best = ZOOM_LEVELS[0]
  for (const level of ZOOM_LEVELS) {
    if (w * TILE * level * view.unit <= view.width && h * TILE * level * view.unit <= view.height) best = level
  }
  return best
}
