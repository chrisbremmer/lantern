// The sheet navigator: all 256 sprites at once, with column and row numbers around it,
// the selected block outlined, and sprite numbers drawn in the console's own font.
// Click (or arrow keys) to pick a sprite. DOM glue only.

import { h } from '../../lib/ui.js'
import { FONT } from '../../../src/machine/font.js'
import { unpackSheet, spriteAt, blockFor } from './sheet.js'
import { fitCanvas, cellAt } from './fit.js'
import { currentRatio, watchRatio } from './ratio.js'

const NIGHT = '#0d0b1a'
const PAPER = '#fff8e7'
const LANTERN = '#ffd866'
const LINE = 'rgba(123, 106, 160, 0.30)'
const HOVER = 'rgba(201, 195, 217, 0.85)'

/**
 * @param {object} o
 * @param {() => Uint8Array} o.sheet        the cart's 8192 sprite bytes
 * @param {() => [number, number, number][]} o.rgb  palette as RGB triples
 * @param {() => { sprite: number, size: number, numbers: boolean, frames: number[] }} o.state
 * @param {(sprite: number) => void} o.onPick
 * @param {(sprite: number) => void} o.onHover  -1 when the pointer leaves
 * @param {() => void} [o.onFit]  after the canvas changed size
 */
export function sheetView({ sheet, rgb, state, onPick, onHover, onFit }) {
  const canvas = /** @type {HTMLCanvasElement} */ (
    h('canvas.sprites-sheet__canvas', { tabIndex: 0, role: 'application', 'aria-roledescription': 'sprite sheet', width: 128, height: 128 })
  )
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { alpha: false }))
  // The sheet at one pixel per pixel; scaled up onto the visible canvas.
  const flat = document.createElement('canvas')
  flat.width = 128
  flat.height = 128
  const flatCtx = /** @type {CanvasRenderingContext2D} */ (flat.getContext('2d'))
  const image = flatCtx.createImageData(128, 128)
  const pixels = new Uint8Array(128 * 128)

  const cols = h('div.sprites-sheet__cols', { 'aria-hidden': 'true' }, Array.from({ length: 16 }, (_, i) => h('span', null, String(i))))
  const rows = h('div.sprites-sheet__rows', { 'aria-hidden': 'true' }, Array.from({ length: 16 }, (_, i) => h('span', null, String(i * 16))))
  const grid = h('div.sprites-sheet__grid', null, h('span.sprites-sheet__corner', { 'aria-hidden': 'true' }), cols, rows, canvas)
  const el = h('div.sprites-sheet', null, grid)

  let cell = 2
  let hover = -1
  let fittedRatio = 0
  const dpr = currentRatio

  function refit() {
    // Room: the sheet panel's width, less the row-number column.
    const avail = el.clientWidth - 30
    if (!(avail > 0)) return false
    const f = fitCanvas({ cells: 128, availWidth: avail, availHeight: avail, dpr: dpr(), minCss: 1, maxCss: 4 })
    if (canvas.width !== f.backing) {
      canvas.width = f.backing
      canvas.height = f.backing
    }
    canvas.style.width = `${f.css}px`
    canvas.style.height = `${f.css}px`
    el.style.setProperty('--sheet-cell', `${f.css / 16}px`)
    // Below about 14 px a sprite is narrower than a two-digit number: label every other one.
    el.classList.toggle('sprites-sheet--tight', f.css / 16 < 14)
    canvas.dataset.scale = String(f.cssCell)
    cell = f.cell
    fittedRatio = dpr()
    draw()
    onFit?.()
    return true
  }

  function draw() {
    if (fittedRatio && fittedRatio !== dpr() && refit()) return
    const st = state()
    unpackSheet(sheet(), pixels)
    const pal = rgb()
    const data = image.data
    for (let i = 0; i < pixels.length; i++) {
      const c = pal[pixels[i]]
      data[i * 4] = c[0]
      data[i * 4 + 1] = c[1]
      data[i * 4 + 2] = c[2]
      data[i * 4 + 3] = 255
    }
    flatCtx.putImageData(image, 0, 0)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(flat, 0, 0, 128 * cell, 128 * cell)

    const sprite = 8 * cell
    const thin = Math.max(1, Math.round(dpr()))
    ctx.fillStyle = LINE
    for (let i = 1; i < 16; i++) {
      ctx.fillRect(i * sprite, 0, thin, 128 * cell)
      ctx.fillRect(0, i * sprite, 128 * cell, thin)
    }

    // The animation run: small ticks under each frame after the first.
    ctx.fillStyle = 'rgba(255, 216, 102, 0.55)'
    for (const f of st.frames.slice(1)) {
      const b = blockFor(f, st.size)
      ctx.fillRect(b.col * sprite + thin, (b.row + b.size) * sprite - 2 * thin, b.size * sprite - 2 * thin, thin)
    }

    if (hover >= 0) outline(blockFor(hover, 1), HOVER, thin)
    const block = blockFor(st.sprite, st.size)
    const thick = Math.max(2, Math.round(2 * dpr()))
    outline(block, NIGHT, thick + 2 * thin)
    outline(block, LANTERN, thick)
    if (st.size > 1) outline(blockFor(st.sprite, 1), PAPER, thin)
    if (st.numbers) numbers(sprite)
  }

  function outline(b, color, width) {
    const sprite = 8 * cell
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.setLineDash([])
    const x = b.col * sprite + width / 2
    const y = b.row * sprite + width / 2
    ctx.strokeRect(x, y, b.size * sprite - width, b.size * sprite - width)
  }

  /** Every sprite's number in its top-left corner, when the cells are big enough for three digits. */
  function numbers(sprite) {
    // Inset past the selection outline (2 CSS px) so no digit hides under it.
    const inset = Math.max(2, Math.round(2 * dpr())) + 1
    const scale = Math.floor((sprite - inset - 1) / 17)
    if (scale < 1) return
    for (let n = 0; n < 256; n++) {
      const x0 = (n % 16) * sprite + inset
      const y0 = (n >> 4) * sprite + inset
      const text = String(n)
      ctx.fillStyle = 'rgba(13, 11, 26, 0.72)'
      ctx.fillRect(x0, y0, text.length * 6 * scale, 7 * scale)
      ctx.fillStyle = PAPER
      for (let i = 0; i < text.length; i++) glyph(text.charCodeAt(i), x0 + i * 6 * scale, y0 + scale, scale)
    }
  }

  function glyph(code, x, y, scale) {
    const base = (code - 32) * 8
    for (let row = 0; row < 6; row++) {
      const bits = FONT[base + row]
      for (let col = 0; col < 5; col++) if (bits & (0x20 >> col)) ctx.fillRect(x + col * scale, y + row * scale, scale, scale)
    }
  }

  /** Can numbers be shown at the current size? */
  function numbersFit() {
    return Math.floor((8 * cell - Math.max(2, Math.round(2 * dpr())) - 2) / 17) >= 1
  }

  const pick = (e) => {
    const p = cellAt(e.clientX, e.clientY, canvas.getBoundingClientRect(), 128)
    if (!p.inside) return -1
    return spriteAt(p.x, p.y)
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    const n = pick(e)
    if (n < 0) return
    e.preventDefault()
    canvas.focus({ preventScroll: true })
    onPick(n)
  })
  canvas.addEventListener('pointermove', (e) => {
    const n = pick(e)
    if (n === hover) return
    hover = n
    onHover(n)
    draw()
  })
  canvas.addEventListener('pointerleave', () => {
    hover = -1
    onHover(-1)
    draw()
  })

  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => refit()) : null
  observer?.observe(el)
  const stopRatio = watchRatio(() => refit())

  return {
    el,
    canvas,
    refit,
    draw,
    numbersFit,
    destroy() {
      observer?.disconnect()
      stopRatio()
    },
  }
}
