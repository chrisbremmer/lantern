// Lantern-16 for the UI. No DOM. The colours come from src/spec/memory.js, the same
// table the machine boots with; web/styles/tokens.css repeats them as custom properties
// (a unit test keeps the two in step).

import { DEFAULT_PALETTE, PALETTE_NAMES } from '../../../src/spec/memory.js'

/** CSS-friendly names of the 16 colours, by index: 'night', 'plum', … 'teal', 'sky', 'ice'. */
export const COLOR_NAMES = Object.freeze(PALETTE_NAMES.map((name) => (name === 'deep teal' ? 'teal' : name)))

/** The names as the specification spells them ('deep teal'), for labels. */
export const COLOR_LABELS = PALETTE_NAMES

const hex2 = (n) => n.toString(16).padStart(2, '0')

/**
 * '#rrggbb' for an [r, g, b] triple.
 * @param {ArrayLike<number>} rgb
 * @returns {string}
 */
export function rgbToHex(rgb) {
  return '#' + hex2(rgb[0] & 255) + hex2(rgb[1] & 255) + hex2(rgb[2] & 255)
}

/** The 16 default colours as '#rrggbb'. */
export const PALETTE_HEX = Object.freeze(DEFAULT_PALETTE.map(rgbToHex))

/** Names the UI uses for a role rather than a paint. */
const ROLES = Object.freeze({
  text: 'paper',
  body: 'mist',
  dim: '#a69cc2', // --text-dim in tokens.css
  faint: 'lavender',
  accent: 'lantern',
  warn: 'flame',
  danger: 'ember',
  ok: 'moss',
  bg: 'night',
})

/**
 * A colour a canvas can use. Accepts a palette index (0–15), a palette name ('lantern',
 * 'deep teal' or 'teal'), a role ('accent', 'text', 'body', 'dim', 'faint', 'warn',
 * 'danger', 'ok', 'bg'), an [r, g, b] triple, or any CSS colour string, which is
 * returned as it is.
 * @param {number | string | ArrayLike<number>} color
 * @returns {string}
 */
export function resolveColor(color) {
  if (typeof color === 'number') {
    if (!Number.isInteger(color) || color < 0 || color > 15) {
      throw new Error(`Palette index must be 0–15, got ${color}.`)
    }
    return PALETTE_HEX[color]
  }
  if (typeof color === 'string') {
    const name = color.trim().toLowerCase()
    const role = ROLES[name]
    if (role) return role.startsWith('#') ? role : resolveColor(role)
    let index = COLOR_NAMES.indexOf(name)
    if (index < 0) index = PALETTE_NAMES.indexOf(name)
    return index >= 0 ? PALETTE_HEX[index] : color
  }
  if (color && typeof color === 'object' && color.length >= 3) return rgbToHex(color)
  throw new Error(`Cannot use ${JSON.stringify(color)} as a colour; pass a palette index, a palette name or a CSS colour.`)
}

/**
 * Palette bytes (48 × u8, as in machine.frontPalette or RAM at 0x7100) → 16 '#rrggbb'.
 * @param {ArrayLike<number>} bytes
 * @returns {string[]}
 */
export function paletteBytesToHex(bytes) {
  const out = []
  for (let i = 0; i < 16; i++) out.push(rgbToHex([bytes[i * 3], bytes[i * 3 + 1], bytes[i * 3 + 2]]))
  return out
}

/**
 * Should ink on this colour be dark? True for light colours (paper, lantern, ice …).
 * @param {string} hex '#rrggbb'
 * @returns {boolean}
 */
export function wantsDarkInk(hex) {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return r * 299 + g * 587 + b * 114 > 140000
}
