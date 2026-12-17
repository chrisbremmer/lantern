// Presented frames (one colour index per pixel + 48 palette bytes) → RGBA pixels.
// No DOM: these work on typed arrays, so they are the same in a page, a worker and Node.

import { SCREEN_W, SCREEN_H, DEFAULT_PALETTE } from '../../../src/spec/memory.js'

export { SCREEN_W, SCREEN_H }

/** Pixels on the screen. */
export const PIXELS = SCREEN_W * SCREEN_H

/** Bytes of one frame as RGBA. */
export const RGBA_BYTES = PIXELS * 4

/** The Lantern-16 palette as 48 bytes, the form `machine.frontPalette` has. */
export const DEFAULT_PALETTE_BYTES = Uint8Array.from(DEFAULT_PALETTE.flat())

const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1

/**
 * Fill a 16-entry table with the palette's colours as 32-bit words that, written
 * through a Uint32Array, land in memory as R, G, B, 255.
 *
 * @param {Uint8Array} palette 48 bytes, 16 × (R, G, B)
 * @param {Uint32Array} lut 16 entries, filled in place
 * @returns {Uint32Array} `lut`
 */
export function paletteWords(palette, lut) {
  for (let i = 0, p = 0; i < 16; i++, p += 3) {
    const r = palette[p]
    const g = palette[p + 1]
    const b = palette[p + 2]
    lut[i] = LITTLE_ENDIAN
      ? (0xff000000 | (b << 16) | (g << 8) | r) >>> 0
      : ((r << 24) | (g << 16) | (b << 8) | 0xff) >>> 0
  }
  return lut
}

/**
 * Convert a frame into RGBA through a 32-bit view of the destination. This is the
 * console's per-frame blit: it allocates nothing.
 *
 * @param {Uint8Array} front 192 × 128 colour indices
 * @param {Uint8Array} palette 48 bytes
 * @param {Uint32Array} out32 192 × 128 words: a view of the RGBA bytes
 * @param {Uint32Array} lut 16-entry scratch table
 */
export function blitFrame(front, palette, out32, lut) {
  paletteWords(palette, lut)
  for (let i = 0; i < PIXELS; i++) out32[i] = lut[front[i] & 15]
}

/**
 * Convert a frame into RGBA bytes (alpha always 255). Convenient for posters and
 * screenshots; pass `out` to reuse a buffer.
 *
 * @param {Uint8Array} front 192 × 128 colour indices
 * @param {Uint8Array} [palette] 48 bytes; default: Lantern-16
 * @param {Uint8ClampedArray | Uint8Array} [out] 192 × 128 × 4 bytes
 * @returns {Uint8ClampedArray | Uint8Array} `out`, or a new Uint8ClampedArray
 */
export function frameToRGBA(front, palette = DEFAULT_PALETTE_BYTES, out = new Uint8ClampedArray(RGBA_BYTES)) {
  if (!front || front.length < PIXELS) {
    throw new RangeError(`frameToRGBA: the frame must hold ${PIXELS} colour indices (got ${front ? front.length : front})`)
  }
  if (!palette || palette.length < 48) {
    throw new RangeError(`frameToRGBA: the palette must hold 48 bytes (got ${palette ? palette.length : palette})`)
  }
  if (out.length < RGBA_BYTES) {
    throw new RangeError(`frameToRGBA: the output must hold ${RGBA_BYTES} bytes (got ${out.length})`)
  }
  for (let i = 0, o = 0; i < PIXELS; i++, o += 4) {
    const c = (front[i] & 15) * 3
    out[o] = palette[c]
    out[o + 1] = palette[c + 1]
    out[o + 2] = palette[c + 2]
    out[o + 3] = 255
  }
  return out
}

const histogram = new Int32Array(16)

/**
 * The mean colour of a frame — what the glow behind the screen is tinted with.
 *
 * @param {Uint8Array} front 192 × 128 colour indices
 * @param {Uint8Array} palette 48 bytes
 * @param {number[]} [out] a 3-element array to fill instead of making a new one
 * @returns {number[]} [r, g, b], each 0–255
 */
export function averageColor(front, palette, out = [0, 0, 0]) {
  histogram.fill(0)
  for (let i = 0; i < PIXELS; i++) histogram[front[i] & 15]++
  let r = 0
  let g = 0
  let b = 0
  for (let i = 0, p = 0; i < 16; i++, p += 3) {
    const n = histogram[i]
    r += n * palette[p]
    g += n * palette[p + 1]
    b += n * palette[p + 2]
  }
  out[0] = Math.round(r / PIXELS)
  out[1] = Math.round(g / PIXELS)
  out[2] = Math.round(b / PIXELS)
  return out
}

/**
 * A small fingerprint of a frame (FNV-1a over the RGBA it would show), for tests that
 * compare what two hosts put on screen without shipping the pixels around.
 *
 * @param {Uint8Array} front 192 × 128 colour indices
 * @param {Uint8Array} palette 48 bytes
 * @returns {string} 8 hex digits
 */
export function frameHash(front, palette) {
  let h = 0x811c9dc5
  for (let i = 0; i < PIXELS; i++) {
    const c = (front[i] & 15) * 3
    h = Math.imul(h ^ palette[c], 0x01000193)
    h = Math.imul(h ^ palette[c + 1], 0x01000193)
    h = Math.imul(h ^ palette[c + 2], 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/**
 * The same fingerprint computed from RGBA bytes (for example a canvas's
 * `getImageData`), so a page can be compared with a headless run.
 *
 * @param {ArrayLike<number>} rgba 192 × 128 × 4 bytes
 * @returns {string} 8 hex digits
 */
export function rgbaHash(rgba) {
  let h = 0x811c9dc5
  for (let i = 0, o = 0; i < PIXELS; i++, o += 4) {
    h = Math.imul(h ^ rgba[o], 0x01000193)
    h = Math.imul(h ^ rgba[o + 1], 0x01000193)
    h = Math.imul(h ^ rgba[o + 2], 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}
