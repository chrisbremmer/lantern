// Text in the console's own font, as a bitmap. No DOM: `pixelText` in dom.js paints
// the result on a canvas.
//
// The font is the machine's firmware font (src/machine/font.js): 6 × 8 cells, glyphs
// in the left 5 columns and top 7 rows. A character outside printable ASCII is drawn
// as '?'. '\n' starts a new line.

import { FONT } from '../../../src/machine/font.js'

export const GLYPH_W = 6
export const GLYPH_H = 8
/** Rows a glyph can use; the eighth is always blank, so a single line is 7 tall. */
export const GLYPH_INK_H = 7

/**
 * The size, in font pixels, of the bitmap `rasterizePixelText` makes for this text.
 * The blank column after the last character of the longest line and the blank row
 * under the last line are left off, so the bitmap hugs the ink.
 * @param {string} text
 * @returns {{ width: number, height: number, lines: string[] }}
 */
export function measurePixelText(text) {
  const lines = String(text).split('\n')
  const longest = lines.reduce((n, line) => Math.max(n, line.length), 0)
  return {
    width: Math.max(1, longest * GLYPH_W - 1),
    height: (lines.length - 1) * GLYPH_H + GLYPH_INK_H,
    lines,
  }
}

/**
 * Draw text into a one-byte-per-pixel bitmap (1 = ink, 0 = background).
 * @param {string} text
 * @returns {{ width: number, height: number, data: Uint8Array }}
 */
export function rasterizePixelText(text) {
  const { width, height, lines } = measurePixelText(text)
  const data = new Uint8Array(width * height)
  for (let l = 0; l < lines.length; l++) {
    const line = lines[l]
    for (let i = 0; i < line.length; i++) {
      let code = line.charCodeAt(i)
      if (code < 32 || code > 126) code = 63 // '?'
      const glyph = (code - 32) * GLYPH_H
      for (let row = 0; row < GLYPH_INK_H; row++) {
        const bits = FONT[glyph + row]
        if (bits === 0) continue
        const y = l * GLYPH_H + row
        for (let col = 0; col < GLYPH_W; col++) {
          if (bits & (0x20 >> col)) {
            const x = i * GLYPH_W + col
            if (x < width) data[y * width + x] = 1
          }
        }
      }
    }
  }
  return { width, height, data }
}

/**
 * Horizontal runs of ink, so a painter can fill one rectangle per run instead of one
 * per pixel: [x, y, length] triples.
 * @param {{ width: number, height: number, data: Uint8Array }} bitmap
 * @returns {number[][]}
 */
export function bitmapRuns({ width, height, data }) {
  const runs = []
  for (let y = 0; y < height; y++) {
    let x = 0
    while (x < width) {
      if (!data[y * width + x]) {
        x++
        continue
      }
      let end = x
      while (end < width && data[y * width + end]) end++
      runs.push([x, y, end - x])
      x = end
    }
  }
  return runs
}
