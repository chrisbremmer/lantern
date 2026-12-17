// Canvas pictures for the instrument editor: the waveform and the envelope. Colours
// come from the design tokens on the page; the numbers from envelope.js.

import { envelopeCurve, pictureHold, waveShape } from './envelope.js'

/** One UI pixel is 2 CSS pixels (docs/web-style-guide.md §1). */
const UI_PX = 2

/** Read a token such as '--accent' from the element's computed style. */
function token(el, name) {
  return getComputedStyle(el).getPropertyValue(name).trim() || 'currentColor'
}

/**
 * Size a canvas's backing store to its box at the device's pixel ratio.
 * @returns {{ ctx: CanvasRenderingContext2D, w: number, h: number, px: number } | null}
 *   w and h in device pixels; px = device pixels per UI pixel. Null while hidden.
 */
function fit(canvas) {
  const rect = canvas.getBoundingClientRect()
  if (rect.width < 4 || rect.height < 4) return null
  const dpr = Math.max(1, Math.round(globalThis.devicePixelRatio || 1))
  const w = Math.round(rect.width * dpr)
  const h = Math.round(rect.height * dpr)
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, w, h)
  ctx.imageSmoothingEnabled = false
  return { ctx, w, h, px: UI_PX * dpr }
}

/** Faint horizontal guide lines (the zero line of a wave, quarter levels of an envelope). */
function guides(ctx, w, h, px, color, levels) {
  ctx.fillStyle = color
  for (const level of levels) {
    const y = Math.round(level * (h - px))
    for (let x = 0; x < w; x += px * 3) ctx.fillRect(x, y, px, Math.max(1, px / 2))
  }
}

/**
 * Draw one wave shape across the canvas, as a stepped line of UI pixels.
 * @param {HTMLCanvasElement} canvas
 * @param {number} wave 0–5
 */
export function drawWave(canvas, wave) {
  const f = fit(canvas)
  if (!f) return
  const { ctx, w, h, px } = f
  guides(ctx, w, h, px, token(canvas, '--line'), [0.5])
  const cols = Math.max(8, Math.floor(w / px))
  const samples = waveShape(wave, cols, wave === 5 ? 1 : 2)
  const rows = Math.floor(h / px) - 2
  ctx.fillStyle = token(canvas, '--accent')
  let prev = null
  for (let i = 0; i < cols; i++) {
    const y = 1 + Math.round(((1 - samples[i]) / 2) * (rows - 1))
    // Join vertical jumps so edges read as lines, like an oscilloscope trace.
    const from = prev === null ? y : Math.min(prev, y)
    const to = prev === null ? y : Math.max(prev, y)
    ctx.fillRect(i * px, from * px, px, (to - from + 1) * px)
    prev = y
  }
}

/**
 * Draw an instrument's envelope: a note held through attack, decay and some sustain,
 * then released, one step per tick, exactly as the sound chip computes it.
 * @param {HTMLCanvasElement} canvas
 * @param {{ attack: number, decay: number, sustain: number, release: number }} inst
 * @returns {{ hold: number, total: number }} ticks shown
 */
export function drawEnvelope(canvas, inst) {
  const hold = pictureHold(inst)
  const { values } = envelopeCurve(inst, hold)
  const f = fit(canvas)
  if (!f) return { hold, total: values.length }
  const { ctx, w, h, px } = f
  const total = Math.max(values.length + 2, 16)
  const cols = Math.floor(w / px)
  const rows = Math.floor(h / px) - 2
  guides(ctx, w, h, px, token(canvas, '--line'), [0, 0.25, 0.5, 0.75])

  const xOf = (tick) => Math.round((tick / total) * cols)
  const yOf = (env) => 1 + Math.round((1 - env / 255) * (rows - 1))

  // Stage bands: attack, decay and sustain, release, each a faint tint at the bottom.
  const bands = [
    [0, Math.min(inst.attack, hold), '--c-sky'],
    [Math.min(inst.attack, hold), Math.min(inst.attack + inst.decay, hold), '--c-teal'],
    [Math.min(inst.attack + inst.decay, hold), hold, '--c-dusk'],
    [hold, values.length, '--c-wine'],
  ]
  for (const [a, b, name] of bands) {
    if (b <= a) continue
    ctx.fillStyle = token(canvas, name)
    ctx.fillRect(xOf(a) * px, (rows + 1) * px, (xOf(b) - xOf(a)) * px, px)
  }

  // The note-off.
  ctx.fillStyle = token(canvas, '--text-dim')
  const xr = xOf(hold)
  for (let y = 0; y < rows; y += 2) ctx.fillRect(xr * px, y * px, Math.max(1, px / 2), px)

  // The curve: filled under, a bright line on top.
  ctx.fillStyle = token(canvas, '--bg-selected')
  for (let t = 0; t < values.length; t++) {
    const x0 = xOf(t)
    const x1 = Math.max(x0 + 1, xOf(t + 1))
    const y = yOf(values[t])
    ctx.fillRect(x0 * px, y * px, (x1 - x0) * px, (rows + 1 - y) * px)
  }
  ctx.fillStyle = token(canvas, '--accent')
  let prev = yOf(0)
  for (let t = 0; t <= values.length; t++) {
    const env = t < values.length ? values[t] : 0
    const x0 = xOf(t)
    const x1 = Math.max(x0 + 1, xOf(t + 1))
    const y = t < values.length ? yOf(env) : rows
    const top = Math.min(prev, y)
    const bottom = Math.max(prev, y)
    ctx.fillRect(x0 * px, top * px, px, (bottom - top + 1) * px)
    if (t < values.length) ctx.fillRect(x0 * px, y * px, (x1 - x0) * px, px)
    prev = y
  }
  return { hold, total: values.length }
}
