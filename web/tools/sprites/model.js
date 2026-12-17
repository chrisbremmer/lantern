// What the pointer does on the zoomed editing canvas, without a DOM.
//
// The model holds the pixels of the block being edited (`base`, read from the cart), the
// gesture in progress, and the selection: a marquee, or a floating selection (pixels
// lifted off the block or pasted, moved around without touching the cart until they
// are dropped). Every method that finishes something returns a Commit — the whole
// block as it should now be, and a label — which the DOM glue writes to the cart in ONE
// workspace edit. So one stroke is one undo step, whatever happens in between.
//
// Coordinates are block pixels (0 … w−1); points outside the block are fine, shapes
// are clipped.

import { grid, cloneGrid, painter, line, rect, ellipse, constrain, floodFill, flipH, flipV, rotate, shift, crop, blit, fillRect, boxBetween, sameGrid } from './raster.js'

/**
 * @typedef {import('./raster.js').Grid} Grid
 * @typedef {{ x: number, y: number, w: number, h: number }} Rect
 * @typedef {{ label: string, grid: Grid }} Commit
 * @typedef {{ commit?: Commit, pick?: number }} DownResult
 * @typedef {'pencil' | 'eraser' | 'fill' | 'line' | 'rect' | 'rect-fill' | 'ellipse' | 'ellipse-fill' | 'select' | 'picker'} ToolId
 * @typedef {{ grid: Grid, x: number, y: number, from: Rect | null }} Float
 */

/** The drawing tools, in toolbar order, with their keyboard shortcuts. */
export const TOOLS = Object.freeze([
  { id: 'pencil', label: 'Pencil', icon: 'pencil', shortcut: 'b' },
  { id: 'eraser', label: 'Eraser', icon: 'eraser', shortcut: 'e' },
  { id: 'fill', label: 'Flood fill', icon: 'fill', shortcut: 'f' },
  { id: 'line', label: 'Line', icon: 'line', shortcut: 'l' },
  { id: 'rect', label: 'Rectangle', icon: 'rect', shortcut: 'r' },
  { id: 'rect-fill', label: 'Filled rectangle', icon: 'rect-fill', shortcut: 'shift+r' },
  { id: 'ellipse', label: 'Ellipse', icon: 'ellipse', shortcut: 'o' },
  { id: 'ellipse-fill', label: 'Filled ellipse', icon: 'ellipse', shortcut: 'shift+o' },
  { id: 'select', label: 'Select and move', icon: 'select', shortcut: 's' },
  { id: 'picker', label: 'Colour picker', icon: 'picker', shortcut: 'i' },
])

const TOOL_IDS = new Set(TOOLS.map((t) => t.id))

/** @param {unknown} id */
export function isTool(id) {
  return typeof id === 'string' && TOOL_IDS.has(id)
}

const LABELS = /** @type {Record<string, string>} */ ({
  pencil: 'Draw',
  eraser: 'Erase',
  fill: 'Fill',
  line: 'Draw a line',
  rect: 'Draw a rectangle',
  'rect-fill': 'Draw a filled rectangle',
  ellipse: 'Draw an ellipse',
  'ellipse-fill': 'Draw a filled ellipse',
})

export class PixelModel {
  /** @type {Grid} */
  base
  /** @type {Float | null} */
  float = null
  /** @type {Rect | null} the selection rectangle when nothing is lifted */
  marquee = null
  /** Colour that erasing and lifting leave behind (the transparent key colour). */
  keyColor = 0
  /** @type {any} the gesture in progress */
  #drag = null
  /** What the floating selection is, for the label of its drop. */
  #floatLabel = 'Move selection'

  /** @param {Grid} base */
  constructor(base) {
    this.base = cloneGrid(base)
  }

  get w() {
    return this.base.w
  }

  get h() {
    return this.base.h
  }

  /** True while a pointer gesture is under way. */
  get busy() {
    return this.#drag !== null
  }

  /** The tool of the gesture under way, or null. */
  get dragTool() {
    return this.#drag?.tool ?? null
  }

  /**
   * New pixels from the cart (after any change). A gesture or a floating selection on
   * a block of another size cannot carry on and is dropped without a commit.
   * @param {Grid} base
   */
  setBase(base) {
    if (base.w !== this.base.w || base.h !== this.base.h) {
      this.#drag = null
      this.float = null
      this.marquee = null
    }
    this.base = cloneGrid(base)
  }

  /** What the canvas should show: the gesture's pixels, or the block with the floating selection on it. */
  view() {
    if (this.#drag?.work) return this.#drag.work
    if (this.float) return this.#composite()
    return this.base
  }

  /** The rectangle to outline on the canvas (marquee, floating selection or the box being dragged). */
  selectionRect() {
    if (this.float) return { x: this.float.x, y: this.float.y, w: this.float.grid.w, h: this.float.grid.h }
    return this.marquee
  }

  /** Colour of the pixel at (x, y) as shown, or -1 outside the block. */
  colorAt(x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return -1
    const v = this.view()
    return v.data[y * v.w + x]
  }

  /**
   * A button went down on (x, y).
   * @param {number} x
   * @param {number} y
   * @param {{ tool: ToolId, color: number, shift?: boolean }} o
   * @returns {DownResult}
   */
  down(x, y, { tool, color, shift = false }) {
    /** @type {DownResult} */
    const result = {}
    this.#drag = null
    if (tool === 'picker') {
      const c = this.colorAt(x, y)
      if (c >= 0) result.pick = c
      return result
    }
    if (tool === 'select') {
      if (this.float && inside(this.selectionRect(), x, y)) {
        this.#drag = { tool, mode: 'move', start: { x, y }, origin: { x: this.float.x, y: this.float.y } }
        return result
      }
      if (!this.float && this.marquee && inside(this.marquee, x, y)) {
        this.#lift(this.marquee)
        this.#drag = { tool, mode: 'move', start: { x, y }, origin: { x: this.float.x, y: this.float.y } }
        return result
      }
      const dropped = this.dropFloat()
      if (dropped) result.commit = dropped
      this.marquee = null
      this.#drag = { tool, mode: 'marquee', start: { x, y }, moved: false }
      return result
    }

    // A drawing tool: the floating selection goes down first.
    const dropped = this.dropFloat()
    if (dropped) result.commit = dropped
    const c = tool === 'eraser' ? this.keyColor : color
    const work = cloneGrid(this.base)
    const drag = { tool, color: c, start: { x, y }, last: { x, y }, end: { x, y }, shift, work }
    this.#drag = drag
    if (tool === 'fill') floodFill(work, x, y, c)
    else this.#paintShape(drag)
    return result
  }

  /**
   * The pointer moved to (x, y) with the button still down.
   * @param {number} x
   * @param {number} y
   * @param {{ shift?: boolean }} [o]
   * @returns {boolean} true when the canvas needs drawing again
   */
  move(x, y, { shift = false } = {}) {
    const drag = this.#drag
    if (!drag) return false
    if (drag.tool === 'select') {
      if (drag.mode === 'move') {
        const nx = drag.origin.x + x - drag.start.x
        const ny = drag.origin.y + y - drag.start.y
        if (!this.float || (nx === this.float.x && ny === this.float.y)) return false
        this.float.x = nx
        this.float.y = ny
        return true
      }
      if (x === drag.start.x && y === drag.start.y && !drag.moved) return false
      drag.moved = true
      const box = boxBetween(drag.start.x, drag.start.y, x, y, this.w, this.h)
      const same = box && this.marquee && box.x === this.marquee.x && box.y === this.marquee.y && box.w === this.marquee.w && box.h === this.marquee.h
      this.marquee = box
      return !same
    }
    if (drag.tool === 'fill') return false
    if (x === drag.end.x && y === drag.end.y && shift === drag.shift) return false
    drag.end = { x, y }
    drag.shift = shift
    if (drag.tool === 'pencil' || drag.tool === 'eraser') {
      line(drag.last.x, drag.last.y, x, y, painter(drag.work, drag.color))
      drag.last = { x, y }
    } else {
      drag.work = cloneGrid(this.base)
      this.#paintShape(drag)
    }
    return true
  }

  /**
   * The button came up: finish the gesture.
   * @returns {Commit | null} the block to write to the cart, or null when nothing changed
   */
  up() {
    const drag = this.#drag
    this.#drag = null
    if (!drag || !drag.work) return null
    if (sameGrid(drag.work, this.base)) return null
    this.base = drag.work
    return { label: LABELS[drag.tool] ?? 'Draw', grid: cloneGrid(drag.work) }
  }

  /** Abandon the gesture (pointer cancelled, Escape, another cart). */
  cancelGesture() {
    this.#drag = null
  }

  /**
   * Put the floating selection down on the block.
   * @returns {Commit | null}
   */
  dropFloat() {
    if (!this.float) return null
    const out = this.#composite()
    const rectNow = { x: this.float.x, y: this.float.y, w: this.float.grid.w, h: this.float.grid.h }
    const label = this.#floatLabel
    this.float = null
    this.marquee = boxBetween(rectNow.x, rectNow.y, rectNow.x + rectNow.w - 1, rectNow.y + rectNow.h - 1, this.w, this.h)
    if (sameGrid(out, this.base)) return null
    this.base = out
    return { label, grid: cloneGrid(out) }
  }

  /** Throw the floating selection away; the block stays as it is in the cart. */
  cancelFloat() {
    const had = this.float !== null
    this.float = null
    return had
  }

  /** Forget the selection (a floating selection is dropped first). */
  selectNone() {
    const commit = this.dropFloat()
    this.marquee = null
    return commit
  }

  /** Select the whole block. */
  selectAll() {
    const commit = this.dropFloat()
    this.marquee = { x: 0, y: 0, w: this.w, h: this.h }
    return commit
  }

  /**
   * Flip, turn or shift. With a selection the selected pixels float and change (drop
   * them to keep it); without one the whole block changes at once.
   * @param {'flip-h' | 'flip-v' | 'rotate' | 'rotate-ccw' | 'shift'} op
   * @param {{ dx?: number, dy?: number }} [args]
   * @returns {Commit | null}
   */
  transform(op, { dx = 0, dy = 0 } = {}) {
    const apply = (g) => {
      if (op === 'flip-h') return flipH(g)
      if (op === 'flip-v') return flipV(g)
      if (op === 'rotate') return rotate(g)
      if (op === 'rotate-ccw') return rotate(g, true)
      return shift(g, dx, dy)
    }
    if (!this.float && this.marquee) this.#lift(this.marquee)
    if (this.float) {
      const f = this.float
      const before = { w: f.grid.w, h: f.grid.h }
      f.grid = apply(f.grid)
      if (f.grid.w !== before.w) {
        // A quarter turn keeps the centre where it was.
        f.x += Math.trunc((before.w - f.grid.w) / 2)
        f.y += Math.trunc((before.h - f.grid.h) / 2)
      }
      this.#floatLabel = OP_LABELS[op]
      return null
    }
    const out = apply(this.base)
    if (sameGrid(out, this.base)) return null
    this.base = out
    return { label: OP_LABELS[op], grid: cloneGrid(out) }
  }

  /**
   * The pixels a copy takes: the floating selection, the marquee, or the whole block
   * (`whole` is also true for a marquee around the whole block).
   * @returns {{ grid: Grid, whole: boolean }}
   */
  copy() {
    if (this.float) return { grid: cloneGrid(this.float.grid), whole: false }
    const m = this.marquee
    if (m && !(m.x === 0 && m.y === 0 && m.w === this.w && m.h === this.h)) return { grid: crop(this.base, m), whole: false }
    return { grid: cloneGrid(this.base), whole: true }
  }

  /**
   * Remove the selected pixels (they become the key colour); without a selection the
   * whole block is cleared.
   * @returns {Commit | null}
   */
  erase() {
    if (this.float) {
      // The lifted pixels go; the hole they left stays.
      const lifted = this.float.from
      this.float = null
      this.marquee = null
      if (!lifted) return null
      const out = cloneGrid(this.base)
      fillRect(out, lifted, this.keyColor)
      if (sameGrid(out, this.base)) return null
      this.base = out
      return { label: 'Delete selection', grid: cloneGrid(out) }
    }
    const out = cloneGrid(this.base)
    fillRect(out, this.marquee ?? { x: 0, y: 0, w: this.w, h: this.h }, this.keyColor)
    const label = this.marquee ? 'Delete selection' : 'Clear'
    if (sameGrid(out, this.base)) return null
    this.base = out
    return { label, grid: cloneGrid(out) }
  }

  /**
   * Paste pixels as a floating selection at the top-left of the marquee (or of the
   * block). A floating selection already there is dropped first.
   * @param {Grid} pixels
   * @param {{ x?: number, y?: number }} [at]
   * @returns {Commit | null} the drop of the previous floating selection, if any
   */
  paste(pixels, at = {}) {
    const commit = this.dropFloat()
    const x = at.x ?? this.marquee?.x ?? 0
    const y = at.y ?? this.marquee?.y ?? 0
    this.marquee = null
    this.float = { grid: cloneGrid(pixels), x, y, from: null }
    this.#floatLabel = 'Paste'
    return commit
  }

  // --- internals -----------------------------------------------------------

  /** @param {Rect} r */
  #lift(r) {
    this.float = { grid: crop(this.base, r), x: r.x, y: r.y, from: { ...r } }
    this.marquee = null
    this.#floatLabel = 'Move selection'
  }

  /** The block with the floating selection's hole cleared and its pixels stamped on. */
  #composite() {
    const out = cloneGrid(this.base)
    const f = this.float
    if (!f) return out
    if (f.from) fillRect(out, f.from, this.keyColor)
    blit(out, f.grid, f.x, f.y)
    return out
  }

  #paintShape(drag) {
    const { tool, start } = drag
    const plot = painter(drag.work, drag.color)
    if (tool === 'pencil' || tool === 'eraser') {
      plot(start.x, start.y)
      return
    }
    const kind = tool === 'line' ? 'line' : 'box'
    const end = drag.shift ? constrain(kind, start.x, start.y, drag.end.x, drag.end.y) : drag.end
    if (tool === 'line') line(start.x, start.y, end.x, end.y, plot)
    else if (tool === 'rect' || tool === 'rect-fill') rect(start.x, start.y, end.x, end.y, tool === 'rect-fill', plot)
    else ellipse(start.x, start.y, end.x, end.y, tool === 'ellipse-fill', plot)
  }
}

const OP_LABELS = Object.freeze({
  'flip-h': 'Flip horizontally',
  'flip-v': 'Flip vertically',
  rotate: 'Rotate clockwise',
  'rotate-ccw': 'Rotate anticlockwise',
  shift: 'Shift pixels',
})

/** @param {Rect | null} r */
function inside(r, x, y) {
  return Boolean(r) && x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h
}

export { grid }
