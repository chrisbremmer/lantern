// Reading a presented frame as text, for quick checks without opening an image:
//
// - screenText(): finds what the built-in font drew on screen and returns it as lines
//   of text with their position and colour ("@(60,40) c6: GAME OVER");
// - screenDump(): the frame as characters, one hex digit per pixel, with the most common
//   colour shown as '.'.
//
// Used by `lantern run --text` and `--dump`.

import { FONT } from '../machine/font.js'
import { SCREEN_W, SCREEN_H, FONT_W, FONT_H } from '../spec/memory.js'

/** Glyph bit patterns (8 rows of 6 bits, packed into one number) → character. */
let glyphTable = null
function glyphs() {
  if (glyphTable) return glyphTable
  glyphTable = new Map()
  for (let code = 33; code < 127; code++) {
    let key = 0
    for (let row = 0; row < FONT_H; row++) key = key * 64 + (FONT[(code - 32) * FONT_H + row] & 63)
    if (key !== 0 && !glyphTable.has(key)) glyphTable.set(key, String.fromCharCode(code))
  }
  return glyphTable
}

// Single characters on their own are more often a stray pixel or a bit of a sprite
// than text; these are dropped unless they belong to a longer run.
const LONE_NOISE = new Set([...".,'`-:;_|!^~\"*+=/\\()[]{}<>"])

/**
 * @typedef {object} TextLine
 * @property {number} x screen x of the first character's cell
 * @property {number} y screen y of the cell's top row
 * @property {number} colour palette index the text was drawn in
 * @property {string} text the characters, with spaces where the gaps are a whole number of cells
 */

/**
 * Find the text drawn with the built-in font on a frame. A character is recognised
 * when its 6 × 8 cell holds exactly the glyph's pixels in one colour and the column to
 * its left holds none of that colour, so text drawn over other things is found as long
 * as nothing else of the same colour touches it. A letter or digit whose left column is
 * touched (a sprite of the text's colour passing behind it) still counts when it sits on
 * the character grid of another letter or digit of that colour on the same row, within
 * three cells.
 * Spaces between words are inferred from the gaps; text partly off screen is not found.
 *
 * @param {Uint8Array} front 192 × 128 colour indices (`machine.front`)
 * @returns {TextLine[]} top to bottom, then left to right
 */
export function screenText(front) {
  const table = glyphs()
  const used = new Set(front)
  /** @type {{ x: number, y: number, c: number, ch: string }[]} */
  const hits = []
  /** Glyphs whose left column has pixels of their colour: kept only if they line up with text. */
  const touched = []
  const rowBits = new Uint8Array(SCREEN_H)
  for (const c of used) {
    for (let y = 0; y + FONT_H <= SCREEN_H; y++) {
      for (let x = 0; x + FONT_W <= SCREEN_W; x++) {
        // A quick reject: most cells have no pixel of colour c.
        let key = 0
        let any = false
        for (let row = 0; row < FONT_H; row++) {
          const base = (y + row) * SCREEN_W + x
          let bits = 0
          for (let col = 0; col < FONT_W; col++) bits = (bits << 1) | (front[base + col] === c ? 1 : 0)
          rowBits[row] = bits
          if (bits) any = true
          key = key * 64 + bits
        }
        if (!any) continue
        const ch = table.get(key)
        if (ch === undefined) continue
        if (x > 0) {
          let touches = false
          for (let row = 0; row < FONT_H && !touches; row++) if (front[(y + row) * SCREEN_W + x - 1] === c) touches = true
          if (touches) {
            touched.push({ x, y, c, ch })
            continue
          }
        }
        hits.push({ x, y, c, ch })
      }
    }
  }
  // Only letters and digits are rescued, and only beside a letter or digit: punctuation
  // glyphs are a few pixels and match bits of shapes far too easily.
  const wordy = (ch) => /[A-Za-z0-9]/.test(ch)
  const aligned = touched.filter(
    (t) =>
      wordy(t.ch) &&
      hits.some(
        (h) => h.y === t.y && h.c === t.c && wordy(h.ch) && Math.abs(h.x - t.x) % FONT_W === 0 && Math.abs(h.x - t.x) <= FONT_W * 4
      )
  )
  hits.push(...aligned)
  hits.sort((a, b) => a.y - b.y || a.c - b.c || a.x - b.x)

  /** @type {TextLine[]} */
  const lines = []
  let run = null
  const flush = () => {
    if (!run) return
    const solid = run.text.replace(/ /g, '')
    // Lone punctuation, or a couple of punctuation marks, is noise far more often than text.
    const words = /[A-Za-z0-9]/.test(solid)
    if (words ? solid.length > 1 || !LONE_NOISE.has(solid) : solid.length >= 3) lines.push(run)
    run = null
  }
  for (const h of hits) {
    if (run && run.y === h.y && run.colour === h.c) {
      const gap = h.x - run.end
      if (gap >= 0 && gap % FONT_W === 0 && gap <= FONT_W * 3) {
        run.text += ' '.repeat(gap / FONT_W) + h.ch
        run.end = h.x + FONT_W
        continue
      }
    }
    flush()
    run = { x: h.x, y: h.y, colour: h.c, text: h.ch, end: h.x + FONT_W }
  }
  flush()
  // Some glyphs are others shifted by a row ('p' is 'P' one row lower), so text can
  // also be "found" a row or two off. Of runs of one colour that overlap, keep the longest.
  const kept = lines.filter(
    (a) =>
      !lines.some(
        (b) =>
          b !== a &&
          b.colour === a.colour &&
          Math.abs(b.y - a.y) < FONT_H &&
          b.x < a.end &&
          a.x < b.end &&
          (b.text.length > a.text.length || (b.text.length === a.text.length && b.y > a.y))
      )
  )
  kept.sort((a, b) => a.y - b.y || a.x - b.x)
  return kept.map(({ x, y, colour, text }) => ({ x, y, colour, text }))
}

/**
 * Text lines as a person reads them: `@(x,y) cN: text`, one per line.
 * @param {TextLine[]} lines
 * @returns {string}
 */
export function formatScreenText(lines) {
  if (lines.length === 0) return '(no text on screen)'
  return lines.map((l) => `@(${l.x},${l.y}) c${l.colour}: ${l.text}`).join('\n')
}

/**
 * The frame as characters: one hex digit (0–f) per pixel, the most common colour as '.'.
 *
 * @param {Uint8Array} front 192 × 128 colour indices
 * @param {{ x?: number, y?: number, w?: number, h?: number, step?: number }} [opts] a region
 *   (default: the whole screen); `step` 2 shows every second pixel of every second row
 * @returns {string} a legend line, then one line per row
 */
export function screenDump(front, opts = {}) {
  const x0 = clampInt(opts.x ?? 0, 0, SCREEN_W - 1)
  const y0 = clampInt(opts.y ?? 0, 0, SCREEN_H - 1)
  const w = clampInt(opts.w ?? SCREEN_W - x0, 1, SCREEN_W - x0)
  const h = clampInt(opts.h ?? SCREEN_H - y0, 1, SCREEN_H - y0)
  const step = clampInt(opts.step ?? 1, 1, 8)
  const counts = new Array(16).fill(0)
  for (const c of front) counts[c & 15]++
  const background = counts.indexOf(Math.max(...counts))
  const out = [`screen ${w}x${h} at (${x0},${y0})${step > 1 ? `, every ${step}th pixel` : ''}; '.' is colour ${background} (the most common)`]
  for (let y = y0; y < y0 + h; y += step) {
    let line = ''
    for (let x = x0; x < x0 + w; x += step) {
      const c = front[y * SCREEN_W + x] & 15
      line += c === background ? '.' : c.toString(16)
    }
    out.push(line)
  }
  return out.join('\n')
}

function clampInt(v, lo, hi) {
  return Math.max(lo, Math.min(hi, Math.floor(Number(v) || 0)))
}
