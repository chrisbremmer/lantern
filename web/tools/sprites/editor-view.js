// The zoomed editing canvas: draws a PixelModel at device resolution with a pixel grid,
// sprite boundaries, the selection and the cursor, and turns pointer events into
// model calls. DOM glue only; the pixel logic is in model.js.

import { h } from '../../lib/ui.js'
import { fitCanvas, cellAt } from './fit.js'
import { currentRatio, watchRatio } from './ratio.js'

const GRID_LINE = 'rgba(123, 106, 160, 0.28)' // lavender, faint
const SPRITE_LINE = 'rgba(201, 195, 217, 0.55)' // mist: the edges between sprites of a block
const CHECK_A = '#0d0b1a'
const CHECK_B = '#181327'

/**
 * @param {object} o
 * @param {() => import('./model.js').PixelModel} o.model
 * @param {() => string[]} o.colors   16 CSS colours of the palette
 * @param {() => { grid: boolean, key: number, showKey: boolean }} o.options
 * @param {(e: PointerEvent, x: number, y: number) => void} o.onDown
 * @param {(e: PointerEvent, x: number, y: number) => void} o.onMove
 * @param {(e: PointerEvent | null) => void} o.onUp
 * @param {(x: number, y: number, inside: boolean) => void} o.onHover
 * @param {() => string} o.cursorFor  CSS cursor for the current tool
 */
export function editorView({ model, colors, options, onDown, onMove, onUp, onHover, cursorFor }) {
  const canvas = /** @type {HTMLCanvasElement} */ (
    h('canvas.sprites-editor__canvas', { tabIndex: 0, role: 'application', 'aria-roledescription': 'pixel editor', width: 8, height: 8 })
  )
  const frame = h('div.sprites-editor__frame', null, canvas)
  const stage = h('div.sprites-editor__stage', null, frame)
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { alpha: false }))

  let cells = 8
  let cell = 1
  let fittedRatio = 0
  /** @type {{ x: number, y: number } | null} */
  let hover = null
  /** @type {number | null} */
  let pointerId = null
  /** @type {{ x: number, y: number }} keyboard cursor */
  const cursor = { x: 0, y: 0 }
  let showCursor = false

  const dpr = currentRatio

  function refit() {
    const m = model()
    cells = m.w
    const style = getComputedStyle(stage)
    const availWidth = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 4
    const availHeight = stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - 4
    if (!(availWidth > 0) || !(availHeight > 0)) return false
    const f = fitCanvas({ cells, availWidth, availHeight, dpr: dpr(), minCss: 3, maxCss: 48 })
    if (canvas.width !== f.backing) {
      canvas.width = f.backing
      canvas.height = f.backing
    }
    canvas.style.width = `${f.css}px`
    canvas.style.height = `${f.css}px`
    canvas.dataset.cell = String(f.cssCell)
    canvas.dataset.cells = String(cells)
    cell = f.cell
    fittedRatio = dpr()
    draw()
    return true
  }

  function draw() {
    const m = model()
    if (m.w !== cells || (fittedRatio && fittedRatio !== dpr())) {
      if (refit()) return
    }
    const view = m.view()
    const pal = colors()
    const opt = options()
    const n = cells
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const c = view.data[y * n + x]
        const px = x * cell
        const py = y * cell
        if (opt.showKey && c === opt.key) {
          // The transparent colour shows as a dark checker, so it reads as "nothing".
          const half = Math.max(1, cell >> 1)
          ctx.fillStyle = CHECK_A
          ctx.fillRect(px, py, cell, cell)
          ctx.fillStyle = CHECK_B
          ctx.fillRect(px, py, half, half)
          ctx.fillRect(px + half, py + half, cell - half, cell - half)
        } else {
          ctx.fillStyle = pal[c]
          ctx.fillRect(px, py, cell, cell)
        }
      }
    }
    if (opt.grid && cell >= 4) {
      ctx.fillStyle = GRID_LINE
      for (let i = 1; i < n; i++) {
        if (i % 8 === 0) continue
        ctx.fillRect(i * cell, 0, 1, n * cell)
        ctx.fillRect(0, i * cell, n * cell, 1)
      }
    }
    if (n > 8) {
      const w = Math.max(1, Math.round(dpr()))
      ctx.fillStyle = SPRITE_LINE
      for (let i = 8; i < n; i += 8) {
        ctx.fillRect(i * cell - (w >> 1), 0, w, n * cell)
        ctx.fillRect(0, i * cell - (w >> 1), n * cell, w)
      }
    }
    const sel = m.selectionRect()
    if (sel) marquee(sel, Boolean(m.float))
    const spot = showCursor ? cursor : hover
    if (spot && spot.x >= 0 && spot.y >= 0 && spot.x < n && spot.y < n && !m.busy) {
      // Paper outside, night inside: visible on light and dark pixels alike.
      const w = Math.max(1, Math.round(dpr()))
      ctx.lineWidth = w
      ctx.setLineDash([])
      ctx.strokeStyle = '#fff8e7'
      ctx.strokeRect(spot.x * cell + w / 2, spot.y * cell + w / 2, cell - w, cell - w)
      if (cell > 4 * w) {
        ctx.strokeStyle = '#0d0b1a'
        ctx.strokeRect(spot.x * cell + 1.5 * w, spot.y * cell + 1.5 * w, cell - 3 * w, cell - 3 * w)
      }
    }
  }

  /** Dashed outline: lantern on night, the one accent meaning "selected". */
  function marquee(r, floating) {
    const w = Math.max(2, Math.round(2 * dpr()))
    const x0 = r.x * cell + w / 2
    const y0 = r.y * cell + w / 2
    const x1 = r.w * cell - w
    const y1 = r.h * cell - w
    const dash = Math.max(3, Math.round(4 * dpr()))
    ctx.lineWidth = w
    ctx.setLineDash([])
    ctx.strokeStyle = '#0d0b1a'
    ctx.strokeRect(x0, y0, x1, y1)
    ctx.setLineDash(floating ? [dash, dash] : [2 * dash, dash])
    ctx.strokeStyle = '#ffd866'
    ctx.strokeRect(x0, y0, x1, y1)
    ctx.setLineDash([])
  }

  const at = (e) => cellAt(e.clientX, e.clientY, canvas.getBoundingClientRect(), cells)

  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.button !== 2) return
    if (pointerId !== null) return
    e.preventDefault()
    canvas.focus({ preventScroll: true })
    showCursor = false
    pointerId = e.pointerId
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      // A synthetic pointer cannot always be captured; the window listeners below still end the gesture.
    }
    const p = at(e)
    hover = p
    onDown(e, p.x, p.y)
  })
  const move = (e) => {
    const p = at(e)
    if (pointerId !== null && e.pointerId === pointerId) {
      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
      for (const sub of events.length > 1 ? events : [e]) {
        const q = at(sub)
        onMove(sub, q.x, q.y)
      }
    }
    if (!hover || hover.x !== p.x || hover.y !== p.y) {
      hover = p
      onHover(p.x, p.y, p.inside)
      if (pointerId === null) draw()
    }
    canvas.style.cursor = cursorFor()
  }
  const end = (e) => {
    if (pointerId === null || (e && e.pointerId !== pointerId)) return
    pointerId = null
    onUp(e)
  }
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', end)
  canvas.addEventListener('pointercancel', end)
  canvas.addEventListener('lostpointercapture', end)
  canvas.addEventListener('pointerleave', () => {
    if (pointerId !== null) return
    hover = null
    onHover(-1, -1, false)
    draw()
  })
  canvas.addEventListener('blur', () => {
    if (showCursor) {
      showCursor = false
      draw()
    }
  })

  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => refit()) : null
  observer?.observe(stage)
  const stopRatio = watchRatio(() => refit())

  return {
    el: stage,
    canvas,
    refit,
    draw,
    /** True while a button is held on the canvas. */
    get dragging() {
      return pointerId !== null
    },
    /** Abandon a gesture without a pointer-up (the model decides what that means). */
    release() {
      if (pointerId !== null) {
        try {
          canvas.releasePointerCapture(pointerId)
        } catch {
          // already released
        }
        pointerId = null
      }
    },
    /** The keyboard cursor: arrows move it, Space uses the tool there. */
    cursor,
    moveCursor(dx, dy) {
      showCursor = true
      cursor.x = Math.max(0, Math.min(cells - 1, cursor.x + dx))
      cursor.y = Math.max(0, Math.min(cells - 1, cursor.y + dy))
      onHover(cursor.x, cursor.y, true)
      draw()
    },
    destroy() {
      observer?.disconnect()
      stopRatio()
    },
  }
}
