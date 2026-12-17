// Turning cart bytes into pictures for the map tool: the sprite sheet as RGBA, one
// colour per sprite for the minimap, and the minimap itself. No DOM: the results are
// plain typed arrays that the tool hands to `ImageData`.
//
// Sprite sheet bytes (docs/spec/01-machine.md §1): 128 × 128 pixels, 4 bits each, 64
// bytes per row; the pixel with the even x is the low nibble of its byte.

import { MAP_W, MAP_H, MAP_SIZE } from './ops.js'

export const SHEET_PX = 128
export const SHEET_STRIDE = 64
export const SPRITE_PX = 8

/**
 * The colour (0–15) of one pixel of the sheet.
 * @param {Uint8Array} sprites  8192 bytes
 * @param {number} x  0–127
 * @param {number} y  0–127
 */
export function sheetPixel(sprites, x, y) {
  const byte = sprites[y * SHEET_STRIDE + (x >> 1)]
  return x & 1 ? byte >> 4 : byte & 15
}

/**
 * The sprite sheet as 128 × 128 RGBA pixels. Pixels of the transparent colour get
 * alpha 0, as the console skips them when it draws a sprite or a tile; pass `key` −1
 * (or 255, the register's "none") to make every pixel opaque.
 * @param {Uint8Array} sprites   8192 bytes
 * @param {ArrayLike<ArrayLike<number>>} palette  16 × [r, g, b]
 * @param {number} [key]         transparent colour; default 0, the console's default
 * @param {Uint8ClampedArray} [out]  reuse this buffer (65,536 bytes)
 * @returns {Uint8ClampedArray}
 */
export function sheetToRgba(sprites, palette, key = 0, out = new Uint8ClampedArray(SHEET_PX * SHEET_PX * 4)) {
  let o = 0
  for (let i = 0; i < SHEET_STRIDE * SHEET_PX; i++) {
    const byte = sprites[i]
    for (let half = 0; half < 2; half++) {
      const colour = half === 0 ? byte & 15 : byte >> 4
      const rgb = palette[colour]
      out[o] = rgb[0]
      out[o + 1] = rgb[1]
      out[o + 2] = rgb[2]
      out[o + 3] = colour === key ? 0 : 255
      o += 4
    }
  }
  return out
}

/**
 * One colour per sprite for the minimap: the average of the sprite's visible pixels,
 * as 256 × [r, g, b, a] bytes. A sprite with no visible pixel gets alpha 0; so does
 * sprite 0, because tile 0 is the empty tile and is never drawn (02-graphics.md §4).
 * The alpha of the others says how much of the tile is covered (at least 96, so a
 * tile with a few pixels still shows).
 * @param {Uint8Array} sprites
 * @param {ArrayLike<ArrayLike<number>>} palette
 * @param {number} [key]
 * @param {Uint8Array} [out]  1024 bytes
 * @returns {Uint8Array}
 */
export function spriteColors(sprites, palette, key = 0, out = new Uint8Array(256 * 4)) {
  out.fill(0)
  for (let n = 1; n < 256; n++) {
    const left = (n & 15) * SPRITE_PX
    const top = (n >> 4) * SPRITE_PX
    let r = 0
    let g = 0
    let b = 0
    let count = 0
    for (let y = 0; y < SPRITE_PX; y++) {
      for (let x = 0; x < SPRITE_PX; x++) {
        const colour = sheetPixel(sprites, left + x, top + y)
        if (colour === key) continue
        const rgb = palette[colour]
        r += rgb[0]
        g += rgb[1]
        b += rgb[2]
        count++
      }
    }
    if (count === 0) continue
    out[n * 4] = Math.round(r / count)
    out[n * 4 + 1] = Math.round(g / count)
    out[n * 4 + 2] = Math.round(b / count)
    out[n * 4 + 3] = Math.max(96, Math.round((count * 255) / (SPRITE_PX * SPRITE_PX)))
  }
  return out
}

/**
 * The minimap: one pixel per cell, 128 × 64 RGBA. A cell shows its sprite's colour
 * blended over `background` by the colour's alpha; an empty cell shows `background`.
 * @param {Uint8Array} map          8192 bytes
 * @param {Uint8Array} colors       from `spriteColors`
 * @param {ArrayLike<number>} background  [r, g, b]
 * @param {Uint8ClampedArray} [out] 32,768 bytes
 * @returns {Uint8ClampedArray}
 */
export function minimapRgba(map, colors, background, out = new Uint8ClampedArray(MAP_W * MAP_H * 4)) {
  for (let i = 0; i < MAP_SIZE; i++) {
    const c = map[i] * 4
    const a = colors[c + 3]
    const o = i * 4
    out[o] = blend(background[0], colors[c], a)
    out[o + 1] = blend(background[1], colors[c + 1], a)
    out[o + 2] = blend(background[2], colors[c + 2], a)
    out[o + 3] = 255
  }
  return out
}

function blend(under, over, alpha) {
  return Math.round((under * (255 - alpha) + over * alpha) / 255)
}

/**
 * '#rrggbb' or 'rgb(r, g, b)' → [r, g, b]. Anything else gives `fallback`.
 * @param {string} css
 * @param {number[]} [fallback]
 * @returns {number[]}
 */
export function parseColor(css, fallback = [0, 0, 0]) {
  const text = String(css ?? '').trim()
  let m = /^#([0-9a-f]{6})$/i.exec(text)
  if (m) {
    const n = parseInt(m[1], 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(text)
  if (m) return [parseInt(m[1] + m[1], 16), parseInt(m[2] + m[2], 16), parseInt(m[3] + m[3], 16)]
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(text)
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])]
  return fallback
}
