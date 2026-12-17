// Renders a cart's art for inspection: the 128 × 128 sprite sheet with sprite numbers
// along its edges, the used part of the tile map drawn with those sprites, and the
// palette. Used by `lantern sheet`.

import { FONT } from '../machine/font.js'
import {
  DEFAULT_PALETTE,
  SHEET_W,
  SHEET_H,
  SHEET_STRIDE,
  SPRITE_COUNT,
  SPRITE_SIZE,
  MAP_W,
  MAP_H,
  FONT_W,
  FONT_H,
} from '../spec/memory.js'

const BACKDROP = [0x1a, 0x1a, 0x1f]
const GRID = [0x45, 0x40, 0x58]
const LABEL = [0xd8, 0xd8, 0xe0]
const DIM_LABEL = [0x8c, 0x8c, 0x98]
const EMPTY_CELL = [0x13, 0x11, 0x20] // a map cell that holds tile 0
const SPRITES_PER_ROW = SHEET_W / SPRITE_SIZE

/** A small RGBA drawing surface. */
export class Canvas {
  /**
   * @param {number} width
   * @param {number} height
   * @param {number[]} [background] [r, g, b]
   */
  constructor(width, height, background = [0, 0, 0]) {
    this.width = width
    this.height = height
    this.rgba = new Uint8Array(width * height * 4)
    this.fill(0, 0, width, height, background)
  }

  /** Fill a rectangle (clipped to the canvas) with an [r, g, b] colour. */
  fill(x, y, w, h, colour) {
    const x0 = Math.max(0, x)
    const y0 = Math.max(0, y)
    const x1 = Math.min(this.width, x + w)
    const y1 = Math.min(this.height, y + h)
    for (let py = y0; py < y1; py++) {
      let o = (py * this.width + x0) * 4
      for (let px = x0; px < x1; px++, o += 4) {
        this.rgba[o] = colour[0]
        this.rgba[o + 1] = colour[1]
        this.rgba[o + 2] = colour[2]
        this.rgba[o + 3] = 255
      }
    }
  }

  /**
   * Draw text with the console's built-in font; each font pixel is `scale` × `scale`.
   * @returns {number} the x position after the last character
   */
  text(string, x, y, colour, scale = 1) {
    let pen = x
    for (let i = 0; i < string.length; i++) {
      const code = string.charCodeAt(i)
      if (code > 32 && code < 127) {
        const glyph = (code - 32) * FONT_H
        for (let row = 0; row < FONT_H; row++) {
          const bits = FONT[glyph + row]
          for (let col = 0; col < FONT_W; col++) {
            if (bits & (32 >> col)) this.fill(pen + col * scale, y + row * scale, scale, scale, colour)
          }
        }
      }
      pen += FONT_W * scale
    }
    return pen
  }
}

/** Width in pixels of `string` drawn by `Canvas.text` at `scale`. */
export function textWidth(string, scale = 1) {
  return string.length * FONT_W * scale
}

/** Colour index of sheet pixel (sx, sy) in a 8,192-byte sprite section. */
function sheetPixel(sprites, sx, sy) {
  const byte = sprites[sy * SHEET_STRIDE + (sx >> 1)] ?? 0
  return sx & 1 ? byte >> 4 : byte & 15
}

/**
 * What a cart's art contains.
 *
 * @param {{ sprites?: Uint8Array, flags?: Uint8Array, map?: Uint8Array }} cart cart or ROM object
 * @returns {{
 *   usedSprites: number[],
 *   flags: { sprite: number, value: number }[],
 *   map: null | { x: number, y: number, w: number, h: number, cells: number, tiles: number[] },
 * }} `usedSprites`: sprites with at least one non-zero pixel; `map`: the bounding box of
 *   the non-zero cells, how many there are, and which tile numbers appear (ascending)
 */
export function inspectArt(cart) {
  const sprites = cart.sprites ?? new Uint8Array(0)
  const flagBytes = cart.flags ?? new Uint8Array(0)
  const mapBytes = cart.map ?? new Uint8Array(0)

  const usedSprites = []
  for (let n = 0; n < SPRITE_COUNT; n++) {
    const left = (n % SPRITES_PER_ROW) * SPRITE_SIZE
    const top = Math.floor(n / SPRITES_PER_ROW) * SPRITE_SIZE
    let used = false
    for (let y = 0; y < SPRITE_SIZE && !used; y++) {
      for (let b = 0; b < SPRITE_SIZE / 2; b++) {
        if (sprites[(top + y) * SHEET_STRIDE + (left >> 1) + b]) {
          used = true
          break
        }
      }
    }
    if (used) usedSprites.push(n)
  }

  const flags = []
  for (let n = 0; n < SPRITE_COUNT; n++) {
    if (flagBytes[n]) flags.push({ sprite: n, value: flagBytes[n] })
  }

  let x0 = MAP_W
  let y0 = MAP_H
  let x1 = -1
  let y1 = -1
  let cells = 0
  const seen = new Set()
  for (let my = 0; my < MAP_H; my++) {
    for (let mx = 0; mx < MAP_W; mx++) {
      const t = mapBytes[my * MAP_W + mx]
      if (!t) continue
      cells++
      seen.add(t)
      if (mx < x0) x0 = mx
      if (mx > x1) x1 = mx
      if (my < y0) y0 = my
      if (my > y1) y1 = my
    }
  }
  const map =
    cells === 0
      ? null
      : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, cells, tiles: [...seen].sort((a, b) => a - b) }
  return { usedSprites, flags, map }
}

/**
 * Render the sprite sheet, the used part of the tile map and the palette as one image.
 *
 * - The sheet is drawn `scale` times enlarged with a thin grid between sprites; the
 *   numbers along the top are the column (0–15) and those down the side are the number
 *   of the first sprite in each row, so sprite n = row label + column label.
 * - The map panel shows the bounding box of the non-zero cells, each drawn with its
 *   sprite; colour 0 is transparent there (as with the default `key`), and empty cells
 *   are a shade darker than colour 0. Tile coordinates run along its top and left.
 * - Colours come from `palette` (default: Lantern-16), because a cart's palette changes
 *   only happen at run time.
 *
 * @param {{ sprites?: Uint8Array, flags?: Uint8Array, map?: Uint8Array }} cart cart or ROM object
 * @param {{ scale?: number, palette?: number[][], map?: boolean }} [opts]
 *   scale: sheet enlargement, 1–16 (default 4); map: false leaves the map panel out
 * @returns {{ rgba: Uint8Array, width: number, height: number, mapScale: number,
 *   info: ReturnType<typeof inspectArt> }}
 */
export function renderSheet(cart, opts = {}) {
  const scale = opts.scale ?? 4
  if (!Number.isInteger(scale) || scale < 1 || scale > 16) {
    throw new RangeError(`renderSheet: scale must be a whole number from 1 to 16 (got ${scale})`)
  }
  const palette = opts.palette ?? DEFAULT_PALETTE
  const sprites = cart.sprites ?? new Uint8Array(0)
  const mapBytes = cart.map ?? new Uint8Array(0)
  const info = inspectArt(cart)
  const box = opts.map === false ? null : info.map

  const margin = 8
  const labelScale = scale >= 4 ? 2 : 1
  const titleH = FONT_H * labelScale + 6
  const columnLabelH = FONT_H * labelScale + 4
  const rowLabelW = textWidth('240', labelScale) + 6

  // Sheet panel: 16 × 16 cells of (8 × scale) pixels with one-pixel grid lines around each.
  const cell = SPRITE_SIZE * scale
  const pitch = cell + 1
  const sheetPx = SPRITES_PER_ROW * pitch + 1
  const sheetX = margin + rowLabelW
  const sheetY = margin + titleH + columnLabelH

  // Map panel: as large as fits beside the sheet, never larger than the sheet's scale.
  let mapScale = 0
  let mapW = 0
  let mapH = 0
  let mapStep = 1
  const mapLabelW = textWidth('127', 1) + 6
  const mapLabelH = FONT_H + 4
  if (box) {
    mapScale = Math.max(
      1,
      Math.min(scale, Math.floor(1024 / (box.w * SPRITE_SIZE)), Math.floor(sheetPx / (box.h * SPRITE_SIZE)))
    )
    mapW = box.w * SPRITE_SIZE * mapScale
    mapH = box.h * SPRITE_SIZE * mapScale
    while (mapStep * SPRITE_SIZE * mapScale < textWidth('127', 1) + 6) mapStep *= 2
  }
  const mapX = sheetX + sheetPx + 24 + mapLabelW
  const mapY = margin + titleH + mapLabelH
  const mapTitle = box
    ? `MAP ${box.w}x${box.h} tiles at (${box.x},${box.y})` + (mapScale !== scale ? `  x${mapScale}` : '')
    : ''

  // Palette strip under the panels.
  const swatchW = 14 * labelScale + 8
  const swatchH = 10 * labelScale
  const paletteY = Math.max(sheetY + sheetPx, box ? mapY + mapH : 0) + 12
  const paletteH = FONT_H * labelScale + 4 + swatchH + 2 + FONT_H * labelScale

  const width =
    Math.max(
      sheetX + sheetPx,
      box ? Math.max(mapX + mapW, mapX - mapLabelW + textWidth(mapTitle, labelScale)) : 0,
      sheetX + 16 * swatchW
    ) + margin
  const height = paletteY + paletteH + margin
  const canvas = new Canvas(width, height, BACKDROP)

  // --- sheet ---
  canvas.text(`SPRITES  x${scale}`, sheetX, margin, LABEL, labelScale)
  canvas.fill(sheetX, sheetY, sheetPx, sheetPx, GRID)
  for (let col = 0; col < SPRITES_PER_ROW; col++) {
    const label = String(col)
    const x = sheetX + 1 + col * pitch + Math.floor((cell - textWidth(label, labelScale)) / 2)
    canvas.text(label, x, sheetY - columnLabelH + 2, DIM_LABEL, labelScale)
  }
  for (let row = 0; row < SHEET_H / SPRITE_SIZE; row++) {
    const label = String(row * SPRITES_PER_ROW)
    const y = sheetY + 1 + row * pitch + Math.floor((cell - FONT_H * labelScale) / 2)
    canvas.text(label, sheetX - 4 - textWidth(label, labelScale), y, DIM_LABEL, labelScale)
  }
  for (let n = 0; n < SPRITE_COUNT; n++) {
    const col = n % SPRITES_PER_ROW
    const row = Math.floor(n / SPRITES_PER_ROW)
    const ox = sheetX + 1 + col * pitch
    const oy = sheetY + 1 + row * pitch
    for (let y = 0; y < SPRITE_SIZE; y++) {
      for (let x = 0; x < SPRITE_SIZE; x++) {
        const c = sheetPixel(sprites, col * SPRITE_SIZE + x, row * SPRITE_SIZE + y)
        canvas.fill(ox + x * scale, oy + y * scale, scale, scale, palette[c])
      }
    }
  }

  // --- map ---
  if (box) {
    canvas.text(mapTitle, mapX - mapLabelW, margin, LABEL, labelScale)
    canvas.fill(mapX - 1, mapY - 1, mapW + 2, mapH + 2, GRID)
    canvas.fill(mapX, mapY, mapW, mapH, EMPTY_CELL)
    const tilePx = SPRITE_SIZE * mapScale
    // Tile coordinates along the top and left, every `mapStep` cells from the box's corner.
    for (let col = 0; col < box.w; col += mapStep) {
      canvas.text(String(box.x + col), mapX + col * tilePx, mapY - mapLabelH + 1, DIM_LABEL, 1)
    }
    let rowStep = 1
    while (rowStep * tilePx < FONT_H + 2) rowStep *= 2
    for (let row = 0; row < box.h; row += rowStep) {
      const label = String(box.y + row)
      const y = mapY + row * tilePx + Math.max(0, Math.floor((tilePx - FONT_H) / 2))
      canvas.text(label, mapX - 4 - textWidth(label, 1), y, DIM_LABEL, 1)
    }
    for (let row = 0; row < box.h; row++) {
      for (let col = 0; col < box.w; col++) {
        const t = mapBytes[(box.y + row) * MAP_W + box.x + col]
        if (!t) continue
        const left = (t % SPRITES_PER_ROW) * SPRITE_SIZE
        const top = Math.floor(t / SPRITES_PER_ROW) * SPRITE_SIZE
        const ox = mapX + col * tilePx
        const oy = mapY + row * tilePx
        canvas.fill(ox, oy, tilePx, tilePx, palette[0])
        for (let y = 0; y < SPRITE_SIZE; y++) {
          for (let x = 0; x < SPRITE_SIZE; x++) {
            const c = sheetPixel(sprites, left + x, top + y)
            if (c !== 0) canvas.fill(ox + x * mapScale, oy + y * mapScale, mapScale, mapScale, palette[c])
          }
        }
      }
    }
  }

  // --- palette ---
  canvas.text('PALETTE', sheetX, paletteY, LABEL, labelScale)
  const swatchY = paletteY + FONT_H * labelScale + 4
  for (let c = 0; c < 16; c++) {
    const x = sheetX + c * swatchW
    canvas.fill(x, swatchY, swatchW - 2, swatchH, GRID)
    canvas.fill(x + 1, swatchY + 1, swatchW - 4, swatchH - 2, palette[c])
    const label = String(c)
    canvas.text(label, x + Math.floor((swatchW - 2 - textWidth(label, labelScale)) / 2), swatchY + swatchH + 2, DIM_LABEL, labelScale)
  }

  return { rgba: canvas.rgba, width, height, mapScale, info }
}
