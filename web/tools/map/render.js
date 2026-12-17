// Drawing the map tool's canvases. Everything here takes a 2D context and plain data;
// it reads nothing from the page, so the page decides when to draw and with what.
// All coordinates are device pixels of the canvas being drawn.

import { MAP_W, MAP_H, SCREEN_TILES_W, SCREEN_TILES_H } from './ops.js'
import { TILE, visibleTiles, visibleScreens, tileRect, visibleFraction } from './view.js'

/**
 * @typedef {object} Paints  CSS colours, read from the design tokens by the page
 * @property {string} offMap      the room around the map
 * @property {string} mapBg       an empty cell (the cart's colour 0)
 * @property {string} edge        the line around the map
 * @property {string} grid        tile grid lines
 * @property {string} screen      screen boundary lines
 * @property {string} label       screen label text
 * @property {string} labelBg     behind a screen label
 * @property {string} accent      selection, brush ghost, keyboard cursor
 * @property {string} ink         a dark line under the accent so it shows on any tile
 * @property {string} paper       a rectangle being dragged
 * @property {string} flagOn      tint of tiles that have the overlay's flag bit
 * @property {string} flagOff     dimming of tiles that do not
 * @property {string} font        CSS font for labels, without the size
 */

/**
 * Draw the visible part of the map and its overlays.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} s
 * @param {import('./view.js').View} s.view
 * @param {Uint8Array} s.map
 * @param {Uint8Array} s.flags
 * @param {CanvasImageSource} s.sheet       the 128 × 128 sheet, transparent where the cart is
 * @param {Paints} s.paints
 * @param {boolean} s.grid
 * @param {boolean} s.screens
 * @param {number} s.flagBit                 −1 for no flag overlay
 * @param {import('./ops.js').Rect | null} [s.selection]
 * @param {import('./ops.js').Rect | null} [s.dragRect]  a rectangle or pick being dragged
 * @param {{ rect: import('./ops.js').Rect, brush: import('./ops.js').Brush } | null} [s.ghost]
 * @param {{ x: number, y: number } | null} [s.cursor]   the keyboard cursor
 * @param {boolean} [s.marching]  selection outline phase (alternates the dash)
 */
export function drawMapView(ctx, s) {
  const { view, map, flags, sheet, paints } = s
  const size = TILE * view.scale
  const unit = view.unit
  ctx.imageSmoothingEnabled = false
  ctx.globalAlpha = 1

  ctx.fillStyle = paints.offMap
  ctx.fillRect(0, 0, view.width, view.height)
  const whole = tileRect(view, 0, 0, MAP_W, MAP_H)
  ctx.fillStyle = paints.mapBg
  ctx.fillRect(whole.x, whole.y, whole.w, whole.h)

  const cells = visibleTiles(view)
  for (let y = cells.y0; y < cells.y1; y++) {
    const dy = y * size - view.y
    const row = y * MAP_W
    for (let x = cells.x0; x < cells.x1; x++) {
      const tile = map[row + x]
      if (tile === 0) continue
      ctx.drawImage(sheet, (tile & 15) * TILE, (tile >> 4) * TILE, TILE, TILE, x * size - view.x, dy, size, size)
    }
  }

  if (s.flagBit >= 0) {
    const bit = 1 << s.flagBit
    for (let y = cells.y0; y < cells.y1; y++) {
      const dy = y * size - view.y
      for (let x = cells.x0; x < cells.x1; x++) {
        const tile = map[y * MAP_W + x]
        if (tile === 0) continue
        ctx.fillStyle = flags[tile] & bit ? paints.flagOn : paints.flagOff
        ctx.fillRect(x * size - view.x, dy, size, size)
      }
    }
  }

  if (s.grid && size >= 6) {
    ctx.fillStyle = paints.grid
    const top = Math.max(whole.y, 0)
    const bottom = Math.min(whole.y + whole.h, view.height)
    const left = Math.max(whole.x, 0)
    const right = Math.min(whole.x + whole.w, view.width)
    for (let x = cells.x0 + 1; x < cells.x1; x++) ctx.fillRect(x * size - view.x, top, 1, bottom - top)
    for (let y = cells.y0 + 1; y < cells.y1; y++) ctx.fillRect(left, y * size - view.y, right - left, 1)
  }

  if (s.screens) drawScreens(ctx, view, paints, cells)

  // The edge of the map.
  ctx.strokeStyle = paints.edge
  ctx.lineWidth = unit
  ctx.strokeRect(whole.x - unit / 2, whole.y - unit / 2, whole.w + unit, whole.h + unit)

  if (s.ghost) {
    const { rect, brush } = s.ghost
    const at = tileRect(view, rect.x, rect.y, rect.w, rect.h)
    ctx.globalAlpha = 0.6
    for (let j = 0; j < brush.h; j++) {
      for (let i = 0; i < brush.w; i++) {
        const tile = brush.tiles[j * brush.w + i]
        const cx = at.x + i * size
        const cy = at.y + j * size
        if (tile === 0) {
          ctx.fillStyle = paints.mapBg
          ctx.fillRect(cx, cy, size, size)
        } else {
          ctx.drawImage(sheet, (tile & 15) * TILE, (tile >> 4) * TILE, TILE, TILE, cx, cy, size, size)
        }
      }
    }
    ctx.globalAlpha = 1
    outline(ctx, at, paints.accent, paints.ink, unit, false)
  }

  if (s.dragRect) outline(ctx, tileRect(view, s.dragRect.x, s.dragRect.y, s.dragRect.w, s.dragRect.h), paints.paper, paints.ink, unit, true)
  if (s.selection) outline(ctx, tileRect(view, s.selection.x, s.selection.y, s.selection.w, s.selection.h), paints.accent, paints.ink, unit, true, s.marching)
  if (s.cursor) outline(ctx, tileRect(view, s.cursor.x, s.cursor.y), paints.accent, paints.ink, unit, false)
}

function drawScreens(ctx, view, paints, cells) {
  const unit = view.unit
  const size = TILE * view.scale
  const whole = tileRect(view, 0, 0, MAP_W, MAP_H)
  ctx.fillStyle = paints.screen
  const line = Math.max(1, unit)
  for (let sx = Math.ceil(cells.x0 / SCREEN_TILES_W) * SCREEN_TILES_W; sx <= cells.x1; sx += SCREEN_TILES_W) {
    if (sx <= 0 || sx >= MAP_W) continue
    ctx.fillRect(sx * size - view.x - (line >> 1), Math.max(0, whole.y), line, Math.min(view.height, whole.y + whole.h) - Math.max(0, whole.y))
  }
  for (let sy = Math.ceil(cells.y0 / SCREEN_TILES_H) * SCREEN_TILES_H; sy <= cells.y1; sy += SCREEN_TILES_H) {
    if (sy <= 0 || sy >= MAP_H) continue
    ctx.fillRect(Math.max(0, whole.x), sy * size - view.y - (line >> 1), Math.min(view.width, whole.x + whole.w) - Math.max(0, whole.x), line)
  }
  // A label in the top-left corner of each screen, kept in view while any of it shows.
  const fontPx = 11 * unit
  ctx.font = `${fontPx}px ${paints.font}`
  ctx.textBaseline = 'top'
  const pad = 3 * unit
  for (const screen of visibleScreens(view)) {
    const box = tileRect(view, screen.x, screen.y, SCREEN_TILES_W, SCREEN_TILES_H)
    const text = `${screen.sx},${screen.sy}`
    const width = Math.ceil(ctx.measureText(text).width) + pad * 2
    const height = fontPx + pad * 2
    const x = Math.min(Math.max(box.x, 0), box.x + box.w - width)
    const y = Math.min(Math.max(box.y, 0), box.y + box.h - height)
    if (box.w < width * 2 || box.h < height * 2) continue
    ctx.fillStyle = paints.labelBg
    ctx.fillRect(x + line, y + line, width, height)
    ctx.fillStyle = paints.label
    ctx.fillText(text, x + line + pad, y + line + pad + unit)
  }
}

/**
 * A two-tone rectangle outline (accent over a dark line) so it shows on any tile.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ x: number, y: number, w: number, h: number }} r
 * @param {string} color
 * @param {string} under
 * @param {number} unit
 * @param {boolean} dashed
 * @param {boolean} [phase]
 */
function outline(ctx, r, color, under, unit, dashed, phase = false) {
  const w = 2 * unit
  ctx.lineWidth = w
  ctx.setLineDash([])
  ctx.strokeStyle = under
  ctx.strokeRect(r.x + w / 2, r.y + w / 2, r.w - w, r.h - w)
  if (dashed) {
    ctx.setLineDash([4 * unit, 4 * unit])
    ctx.lineDashOffset = phase ? 4 * unit : 0
  }
  ctx.strokeStyle = color
  ctx.strokeRect(r.x + w / 2, r.y + w / 2, r.w - w, r.h - w)
  ctx.setLineDash([])
  ctx.lineDashOffset = 0
}

/**
 * Draw the sprite picker: the sheet, a grid of sprite cells, the brush's block and the
 * cell under the pointer.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} s
 * @param {CanvasImageSource} s.sheet     opaque 128 × 128 sheet
 * @param {number} s.scale                device pixels per sheet pixel
 * @param {number} s.unit                 device pixels per CSS pixel (whole)
 * @param {Paints} s.paints
 * @param {{ col: number, row: number, w: number, h: number } | null} s.block   the brush's block
 * @param {{ col: number, row: number } | null} s.hover
 */
export function drawSheet(ctx, s) {
  const { scale, paints, unit } = s
  const cell = 8 * scale
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(s.sheet, 0, 0, 128, 128, 0, 0, 128 * scale, 128 * scale)
  ctx.fillStyle = paints.grid
  for (let i = 1; i < 16; i++) {
    ctx.fillRect(i * cell, 0, 1, 128 * scale)
    ctx.fillRect(0, i * cell, 128 * scale, 1)
  }
  if (s.hover) outline(ctx, { x: s.hover.col * cell, y: s.hover.row * cell, w: cell, h: cell }, paints.paper, paints.ink, unit, false)
  if (s.block) outline(ctx, { x: s.block.col * cell, y: s.block.row * cell, w: s.block.w * cell, h: s.block.h * cell }, paints.accent, paints.ink, unit, false)
}

/**
 * Draw a brush, scaled to fit a box.
 * @param {CanvasRenderingContext2D} ctx
 * @param {import('./ops.js').Brush} brush
 * @param {CanvasImageSource} sheet   transparent sheet
 * @param {number} size              device pixels per tile
 * @param {string} background
 */
export function drawBrush(ctx, brush, sheet, size, background) {
  ctx.imageSmoothingEnabled = false
  ctx.fillStyle = background
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  for (let j = 0; j < brush.h; j++) {
    for (let i = 0; i < brush.w; i++) {
      const tile = brush.tiles[j * brush.w + i]
      if (tile !== 0) ctx.drawImage(sheet, (tile & 15) * TILE, (tile >> 4) * TILE, TILE, TILE, i * size, j * size, size, size)
    }
  }
}

/**
 * Draw the minimap: the map at one pixel per cell, scaled, with the screens and a
 * frame round the part the view shows.
 * @param {CanvasRenderingContext2D} ctx
 * @param {CanvasImageSource} image  128 × 64
 * @param {number} scale             device pixels per cell
 * @param {number} unit
 * @param {import('./view.js').View} view
 * @param {Paints} paints
 */
export function drawMinimap(ctx, image, scale, unit, view, paints) {
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(image, 0, 0, MAP_W, MAP_H, 0, 0, MAP_W * scale, MAP_H * scale)
  ctx.fillStyle = paints.grid
  for (let x = SCREEN_TILES_W; x < MAP_W; x += SCREEN_TILES_W) ctx.fillRect(x * scale, 0, 1, MAP_H * scale)
  for (let y = SCREEN_TILES_H; y < MAP_H; y += SCREEN_TILES_H) ctx.fillRect(0, y * scale, MAP_W * scale, 1)
  const f = visibleFraction(view)
  if (f.w <= 0 || f.h <= 0) return
  const r = { x: Math.round(f.x * MAP_W * scale), y: Math.round(f.y * MAP_H * scale), w: Math.round(f.w * MAP_W * scale), h: Math.round(f.h * MAP_H * scale) }
  outline(ctx, r, paints.accent, paints.ink, unit, false)
}
