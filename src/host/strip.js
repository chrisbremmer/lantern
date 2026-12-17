// Filmstrips: many frames of one run on one picture, in a grid, each labelled with its
// tick, so that motion over time can be judged from a single image. Used by
// `lantern run --strip FROM:TO:STEP`.

import { SCREEN_W, SCREEN_H, DEFAULT_PALETTE } from '../spec/memory.js'
import { Canvas } from './sheet.js'

const BACKDROP = [0x1a, 0x1a, 0x1f]
const LABEL = [0xd8, 0xd8, 0xe0]
const LAG = [0xff, 0x6a, 0x5a]
const FRAME_EDGE = [0x45, 0x40, 0x58]
export const MAX_SHEET_WIDTH = 1600

/**
 * Parse a strip specification "FROM:TO:STEP" (STEP optional, default 10).
 *
 * @param {string} text
 * @returns {number[]} the ticks, ascending
 * @throws {Error} for a malformed specification
 */
export function parseStrip(text) {
  return parseStripRange(text).ticks
}

/**
 * Parse a strip specification and keep the range as written: `to` is the TO that was
 * asked for even when FROM + k × STEP never lands on it, so that a file named after the
 * range can be found from the command line alone.
 *
 * @param {string} text
 * @returns {{ from: number, to: number, step: number, ticks: number[] }}
 * @throws {Error} for a malformed specification
 */
export function parseStripRange(text) {
  const m = /^\s*(\d+)\s*:\s*(\d+)\s*(?::\s*(\d+)\s*)?$/.exec(String(text))
  if (!m) throw new Error(`"${text}" is not a strip; write FROM:TO:STEP in ticks, for example 0:120:10`)
  const from = Number(m[1])
  const to = Number(m[2])
  const step = m[3] === undefined ? 10 : Number(m[3])
  if (step < 1) throw new Error(`the strip's STEP must be at least 1 (got ${step})`)
  if (to < from) throw new Error(`the strip's TO (${to}) comes before its FROM (${from})`)
  const ticks = []
  for (let t = from; t <= to; t += step) ticks.push(t)
  if (ticks.length > 400) throw new Error(`the strip ${text} has ${ticks.length} frames; keep it under 400 (raise STEP)`)
  return { from, to, step, ticks }
}

/**
 * How a strip is laid out.
 * @param {number} count frames
 * @param {{ scale?: number, maxWidth?: number, rows?: number }} [opts]
 * @returns {{ scale: number, columns: number, rows: number, perSheet: number, sheets: number,
 *   cellW: number, cellH: number, gap: number, labelH: number, labelScale: number, width: number }}
 */
export function stripLayout(count, opts = {}) {
  const maxWidth = opts.maxWidth ?? MAX_SHEET_WIDTH
  const gap = 8
  // Prefer scale 2 (easy to read); drop to 1 if a single frame would not fit.
  let scale = opts.scale ?? 2
  while (scale > 1 && SCREEN_W * scale + 2 * gap > maxWidth) scale--
  const labelScale = scale >= 2 ? 2 : 1
  const labelH = 8 * labelScale + 4
  const cellW = SCREEN_W * scale
  const cellH = SCREEN_H * scale
  const fit = Math.max(1, Math.floor((maxWidth - gap) / (cellW + gap)))
  const columns = Math.min(fit, Math.max(1, count))
  const rowsMax = opts.rows ?? (scale >= 2 ? 4 : 6)
  const perSheet = columns * rowsMax
  const sheets = Math.max(1, Math.ceil(count / perSheet))
  const rows = Math.min(rowsMax, Math.ceil(Math.max(1, count) / columns))
  const width = gap + columns * (cellW + gap)
  return { scale, columns, rows, perSheet, sheets, cellW, cellH, gap, labelH, labelScale, width }
}

/**
 * Render frames as contact sheets.
 *
 * @param {{ tick: number, front: Uint8Array, palette?: Uint8Array, lag?: boolean }[]} frames
 *   `lag`: the tick presented no frame (the label says so)
 * @param {{ scale?: number, maxWidth?: number, rows?: number, title?: string }} [opts]
 * @returns {{ rgba: Uint8Array, width: number, height: number, ticks: number[] }[]} one per sheet
 */
export function renderStrip(frames, opts = {}) {
  const layout = stripLayout(frames.length, opts)
  const { scale, columns, perSheet, cellW, cellH, gap, labelH, labelScale, width } = layout
  const titleH = opts.title ? 8 * labelScale + 6 : 0
  const sheets = []
  for (let first = 0; first < frames.length || (first === 0 && frames.length === 0); first += perSheet) {
    const part = frames.slice(first, first + perSheet)
    const rows = Math.max(1, Math.ceil(part.length / columns))
    const height = gap + titleH + rows * (labelH + cellH + gap)
    const canvas = new Canvas(width, height, BACKDROP)
    if (opts.title) {
      const t = layout.sheets > 1 ? `${opts.title}  (${first / perSheet + 1}/${layout.sheets})` : opts.title
      canvas.text(t, gap, gap, LABEL, labelScale)
    }
    part.forEach((f, i) => {
      const x = gap + (i % columns) * (cellW + gap)
      const y = gap + titleH + Math.floor(i / columns) * (labelH + cellH + gap)
      const label = `t=${f.tick}` + (f.lag ? '  no new frame' : '')
      canvas.text(label, x, y + 1, f.lag ? LAG : LABEL, labelScale)
      canvas.fill(x - 1, y + labelH - 1, cellW + 2, cellH + 2, FRAME_EDGE)
      blit(canvas, f.front, f.palette, x, y + labelH, scale)
    })
    sheets.push({ rgba: canvas.rgba, width, height, ticks: part.map((f) => f.tick) })
    if (frames.length === 0) break
  }
  return sheets
}

const DEFAULT_PALETTE_BYTES = Uint8Array.from(DEFAULT_PALETTE.flat())

function blit(canvas, front, palette = DEFAULT_PALETTE_BYTES, ox, oy, scale) {
  const { rgba, width } = canvas
  for (let y = 0; y < SCREEN_H; y++) {
    for (let x = 0; x < SCREEN_W; x++) {
      const c = (front[y * SCREEN_W + x] & 15) * 3
      for (let dy = 0; dy < scale; dy++) {
        let o = ((oy + y * scale + dy) * width + ox + x * scale) * 4
        for (let dx = 0; dx < scale; dx++, o += 4) {
          rgba[o] = palette[c]
          rgba[o + 1] = palette[c + 1]
          rgba[o + 2] = palette[c + 2]
          rgba[o + 3] = 255
        }
      }
    }
  }
}

