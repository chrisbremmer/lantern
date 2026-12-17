// The map tool's brain: which tool is in hand, the brush, the selection, the
// clipboard, and what a press – drag – release does to the map. No DOM: the page
// turns pointer events into cell coordinates and calls pointerDown / pointerMove /
// pointerUp; this module does the rest, so the whole behaviour is tested in Node.
//
// One gesture is one undo step. While the pointer is down the changes are made to a
// *draft* (a private copy of the map); the cart is written once, on release, through
// the `commit` function the page provides (which calls `workspace.edit`). Until then
// `editor.map` is the draft, and that is what the page draws.
//
// The selection is not part of the cart, but it goes with the tiles it outlines: each
// step the editor commits remembers the selection before and after it, and when the
// workspace undoes or redoes one of those steps (`mapChangedOutside({ kind })`), the
// selection comes back with the tiles instead of staying where they were moved to.

import {
  MAP_W,
  MAP_H,
  inMap,
  rectFromPoints,
  clipRect,
  rectContains,
  singleBrush,
  copyRegion,
  stamp,
  stampLine,
  snapToBrush,
  fillRect,
  clearRect,
  floodFill,
  clampPosition,
  moveRegion,
} from './ops.js'

/**
 * @typedef {import('./ops.js').Brush} Brush
 * @typedef {import('./ops.js').Rect} Rect
 * @typedef {'stamp' | 'rect' | 'fill' | 'pick' | 'select'} ToolId
 * @typedef {'stamp' | 'rect' | 'fill' | 'pick' | 'select' | 'move'} GestureKind
 */

/** The tools, in toolbar order. */
export const TOOLS = Object.freeze([
  Object.freeze({ id: 'stamp', label: 'Stamp', icon: 'stamp', shortcut: 'b', hint: 'Paint with the brush. Drag to paint a stroke.' }),
  Object.freeze({ id: 'rect', label: 'Rectangle', icon: 'rect-fill', shortcut: 'r', hint: 'Drag a rectangle to fill it with the brush.' }),
  Object.freeze({ id: 'fill', label: 'Flood fill', icon: 'fill', shortcut: 'f', hint: 'Replace a connected area of one tile with the brush.' }),
  Object.freeze({ id: 'pick', label: 'Eyedropper', icon: 'picker', shortcut: 'i', hint: 'Click a tile to pick it up; drag to pick up a block as the brush.' }),
  Object.freeze({ id: 'select', label: 'Select', icon: 'select', shortcut: 's', hint: 'Drag to select; drag the selection to move it.' }),
])

const TOOL_IDS = new Set(TOOLS.map((tool) => tool.id))
const PAINT_TOOLS = new Set(['stamp', 'rect', 'fill'])

/** Undo labels, as the studio shows them ("Undo: Paint tiles"). */
export const LABELS = Object.freeze({
  paint: 'Paint tiles',
  erase: 'Erase tiles',
  rect: 'Fill rectangle',
  fill: 'Flood fill',
  move: 'Move tiles',
  duplicate: 'Copy tiles',
  cut: 'Cut tiles',
  paste: 'Paste tiles',
  clear: 'Clear tiles',
  nudge: 'Nudge tiles',
})

/** How many of its own steps the editor remembers the selection for. */
const SELECTION_HISTORY = 100

/**
 * @typedef {object} SelectionStep  one committed step, as the editor saw it
 * @property {Rect | null} before   the selection before the step
 * @property {Rect | null} after    the selection after it
 * @property {Uint8Array} mapBefore the map before the step
 * @property {Uint8Array} mapAfter  the map after it
 */

/**
 * @param {object} o
 * @param {() => Uint8Array} o.getMap  the cart's map as it is now (8192 bytes)
 * @param {(label: string, map: Uint8Array, options: { merge: boolean }) => boolean} o.commit
 *   write a whole new map to the cart as one undo step; true when the cart changed
 * @param {(what: 'tool' | 'brush' | 'selection' | 'map' | 'clipboard') => void} [o.onChange]
 *   called after anything the page should redraw
 */
export function createEditor({ getMap, commit, onChange = () => {} }) {
  /** @type {ToolId} */
  let tool = 'stamp'
  /** The paint tool to go back to after the eyedropper. @type {ToolId} */
  let paintTool = 'stamp'
  /** @type {Brush} */
  let brush = singleBrush(1)
  /** @type {Rect | null} */
  let selection = null
  /** @type {Brush | null} */
  let clipboard = null
  /** @type {Uint8Array | null} */
  let draft = null
  /** @type {any} */
  let gesture = null
  /** The map and selection when the draft was started. */
  let draftFrom = /** @type {{ map: Uint8Array, selection: Rect | null } | null} */ (null)
  /** Steps this editor committed (newest last), and the ones undone (most recent last). */
  /** @type {SelectionStep[]} */
  let done = []
  /** @type {SelectionStep[]} */
  let undone = []

  const clampX = (x) => Math.max(0, Math.min(MAP_W - 1, x))
  const clampY = (y) => Math.max(0, Math.min(MAP_H - 1, y))

  const startDraft = () => {
    draft = new Uint8Array(getMap())
    draftFrom = { map: new Uint8Array(draft), selection }
    return draft
  }

  /**
   * End the gesture or action: write the draft to the cart as one step. The selection
   * must already be where the step leaves it.
   */
  const finish = (label, merge = false) => {
    const map = draft
    const from = draftFrom
    draft = null
    draftFrom = null
    gesture = null
    const changed = map ? commit(label, map, { merge }) : false
    if (changed && from) {
      done.push({ before: from.selection, after: selection, mapBefore: from.map, mapAfter: new Uint8Array(getMap()) })
      if (done.length > SELECTION_HISTORY) done = done.slice(-SELECTION_HISTORY)
      undone = []
    }
    onChange('map')
    return changed
  }

  /**
   * The map was undone or redone to `now`: find the step of ours that did it (several,
   * when the workspace merged them into one) and put the selection where it was.
   * @returns {boolean} true when the step was ours and the selection was restored
   */
  const followHistory = (kind, now) => {
    if (kind === 'undo') {
      for (let i = done.length - 1; i >= 0; i--) {
        if (!sameMap(done[i].mapBefore, now)) continue
        const steps = done.splice(i)
        for (let k = steps.length - 1; k >= 0; k--) undone.push(steps[k])
        selection = steps[0].before
        return true
      }
    } else if (kind === 'redo') {
      for (let i = undone.length - 1; i >= 0; i--) {
        if (!sameMap(undone[i].mapAfter, now)) continue
        const steps = undone.splice(i).reverse()
        done.push(...steps)
        selection = steps[steps.length - 1].after
        return true
      }
    }
    return false
  }

  const setSelection = (rect) => {
    selection = rect ? clipRect(rect) : null
    onChange('selection')
  }

  const editor = {
    get tool() {
      return tool
    },
    get brush() {
      return brush
    },
    get selection() {
      return selection
    },
    get clipboard() {
      return clipboard
    },
    /** The map to draw: the draft while a gesture is in progress, else the cart's. */
    get map() {
      return draft ?? getMap()
    },
    /** What the pointer is doing, for the page's overlay: { kind, rect? } or null. */
    get gesture() {
      return gesture ? { kind: /** @type {GestureKind} */ (gesture.kind), rect: gesture.rect ?? null } : null
    },
    get busy() {
      return gesture !== null
    },

    /** @param {ToolId} id */
    setTool(id) {
      if (!TOOL_IDS.has(id) || id === tool) return
      editor.cancel()
      tool = id
      if (PAINT_TOOLS.has(id)) paintTool = id
      onChange('tool')
    },

    /** @param {Brush} next */
    setBrush(next) {
      if (!next || !(next.w > 0) || !(next.h > 0) || next.tiles.length !== next.w * next.h) {
        throw new Error('The map brush must be { w, h, tiles } with w × h tiles.')
      }
      brush = { w: next.w, h: next.h, tiles: Uint8Array.from(next.tiles) }
      onChange('brush')
    },

    /** Choose a brush the way the sprite picker does: the tool becomes a painting tool. */
    pickBrush(next) {
      editor.setBrush(next)
      if (!PAINT_TOOLS.has(tool)) editor.setTool(paintTool)
    },

    /** @param {Brush | null} next */
    setClipboard(next) {
      clipboard = next ? { w: next.w, h: next.h, tiles: Uint8Array.from(next.tiles) } : null
      onChange('clipboard')
    },

    /** @param {Rect | null} rect */
    select(rect) {
      editor.cancel()
      setSelection(rect)
    },

    selectAll() {
      editor.cancel()
      if (tool !== 'select') {
        tool = 'select'
        onChange('tool')
      }
      setSelection({ x: 0, y: 0, w: MAP_W, h: MAP_H })
    },

    /**
     * Where the brush would land if the pointer were pressed at this cell: the block
     * of cells to show a ghost of the brush in. Null when the tool in hand does not
     * paint or the cell is off the map.
     * @param {number} x
     * @param {number} y
     * @returns {Rect | null}
     */
    brushRectAt(x, y) {
      if (!PAINT_TOOLS.has(tool) || !inMap(x, y)) return null
      if (gesture?.kind === 'stamp') {
        return { x: snapToBrush(gesture.ax, x, brush.w), y: snapToBrush(gesture.ay, y, brush.h), w: brush.w, h: brush.h }
      }
      if (tool === 'fill') return { x, y, w: 1, h: 1 }
      return { x, y, w: brush.w, h: brush.h }
    },

    /**
     * The pointer went down on cell (x, y), which may be off the map.
     * @param {number} x
     * @param {number} y
     * @param {{ secondary?: boolean, alt?: boolean }} [mods]  secondary: the right
     *   button, which picks up tiles whatever tool is in hand; alt: with the select
     *   tool, drag a copy of the selection instead of moving it
     * @returns {GestureKind | null} the gesture that started, or null
     */
    pointerDown(x, y, { secondary = false, alt = false } = {}) {
      if (gesture) return null
      const inside = inMap(x, y)

      if (secondary || tool === 'pick') {
        if (!inside) return null
        gesture = { kind: 'pick', ax: x, ay: y, rect: { x, y, w: 1, h: 1 } }
        onChange('selection')
        return 'pick'
      }

      if (tool === 'stamp') {
        if (!inside) return null
        gesture = { kind: 'stamp', ax: x, ay: y, lastX: x, lastY: y }
        stamp(startDraft(), x, y, brush)
        onChange('map')
        return 'stamp'
      }

      if (tool === 'rect') {
        if (!inside) return null
        gesture = { kind: 'rect', ax: x, ay: y, rect: { x, y, w: 1, h: 1 } }
        fillRect(startDraft(), gesture.rect, brush, x, y)
        onChange('map')
        return 'rect'
      }

      if (tool === 'fill') {
        if (!inside) return null
        gesture = { kind: 'fill' }
        floodFill(startDraft(), x, y, brush)
        onChange('map')
        return 'fill'
      }

      // The select tool.
      if (selection && rectContains(selection, x, y)) {
        gesture = { kind: 'move', sx: x, sy: y, from: selection, copy: alt, rect: selection }
        return 'move'
      }
      if (!inside) {
        setSelection(null)
        return null
      }
      gesture = { kind: 'select', ax: x, ay: y, moved: false, had: selection !== null }
      setSelection({ x, y, w: 1, h: 1 })
      return 'select'
    },

    /**
     * The pointer moved to cell (x, y) with the button still down.
     * @param {number} x
     * @param {number} y
     */
    pointerMove(x, y) {
      const g = gesture
      if (!g) return
      if (g.kind === 'stamp') {
        if (x === g.lastX && y === g.lastY) return
        stampLine(/** @type {Uint8Array} */ (draft), g.lastX, g.lastY, x, y, brush, g.ax, g.ay)
        g.lastX = x
        g.lastY = y
        onChange('map')
      } else if (g.kind === 'rect') {
        const rect = rectFromPoints(g.ax, g.ay, clampX(x), clampY(y))
        if (sameRect(rect, g.rect)) return
        g.rect = rect
        const map = /** @type {Uint8Array} */ (draft)
        map.set(getMap())
        fillRect(map, rect, brush, g.ax, g.ay)
        onChange('map')
      } else if (g.kind === 'pick') {
        const rect = rectFromPoints(g.ax, g.ay, clampX(x), clampY(y))
        if (sameRect(rect, g.rect)) return
        g.rect = rect
        onChange('selection')
      } else if (g.kind === 'select') {
        const rect = rectFromPoints(g.ax, g.ay, clampX(x), clampY(y))
        if (sameRect(rect, selection)) return
        g.moved = true
        setSelection(rect)
      } else if (g.kind === 'move') {
        const to = clampPosition(g.from.x + x - g.sx, g.from.y + y - g.sy, g.from.w, g.from.h)
        if (selection && to.x === selection.x && to.y === selection.y) return
        const map = draft ?? startDraft()
        g.rect = moveRegion(map, getMap(), g.from, to.x, to.y, { copy: g.copy })
        selection = g.rect
        onChange('map')
        onChange('selection')
      }
    },

    /**
     * The button was released: finish the gesture. Painting gestures write the cart
     * (one undo step); picking sets the brush; selecting leaves a selection.
     * @returns {{ kind: GestureKind, changed: boolean } | null}
     */
    pointerUp() {
      const g = gesture
      if (!g) return null
      if (g.kind === 'stamp') {
        const erasing = brush.w === 1 && brush.h === 1 && brush.tiles[0] === 0
        return { kind: 'stamp', changed: finish(erasing ? LABELS.erase : LABELS.paint) }
      }
      if (g.kind === 'rect') return { kind: 'rect', changed: finish(LABELS.rect) }
      if (g.kind === 'fill') return { kind: 'fill', changed: finish(LABELS.fill) }
      if (g.kind === 'move') return { kind: 'move', changed: finish(g.copy ? LABELS.duplicate : LABELS.move) }
      gesture = null
      if (g.kind === 'pick') {
        const picked = copyRegion(getMap(), g.rect)
        if (picked) editor.setBrush(picked)
        if (tool === 'pick') {
          tool = paintTool
          onChange('tool')
        }
        onChange('selection')
        return { kind: 'pick', changed: false }
      }
      // A click that did not drag, with a selection already there, puts it down.
      if (!g.moved && g.had) setSelection(null)
      return { kind: 'select', changed: false }
    },

    /** Give up the gesture in progress: the cart is left as it was. */
    cancel() {
      if (!gesture) return false
      const g = gesture
      gesture = null
      draft = null
      draftFrom = null
      if (g.kind === 'move') selection = g.from
      if (g.kind === 'select' && !g.moved && !g.had) selection = null
      onChange('map')
      onChange('selection')
      return true
    },

    /**
     * The map was changed by somebody else (undo, redo, another tool, a new cart):
     * whatever was in progress is dropped. `newCart` also drops the selection and
     * what the editor remembers of its steps. An undo or redo of a step this editor
     * made puts the selection back where it was at that point (after undoing a move,
     * the outline goes back with the tiles). An undo or redo of a step it does not
     * know clears the selection, which may no longer outline anything.
     * @param {{ newCart?: boolean, kind?: string }} [o]  kind: the workspace change's
     *   kind ('edit', 'undo' or 'redo')
     */
    mapChangedOutside({ newCart = false, kind = 'edit' } = {}) {
      if (gesture?.kind === 'move') selection = gesture.from
      gesture = null
      draft = null
      draftFrom = null
      if (newCart) {
        selection = null
        done = []
        undone = []
      } else if (kind === 'undo' || kind === 'redo') {
        if (!followHistory(kind, getMap())) selection = null
      }
      onChange('map')
      onChange('selection')
    },

    /** Copy the selection to the clipboard. @returns {Brush | null} what was copied */
    copy() {
      if (!selection || gesture) return null
      const copied = copyRegion(getMap(), selection)
      if (copied) editor.setClipboard(copied)
      return copied
    },

    /** Copy the selection and empty it (one undo step). @returns {Brush | null} */
    cut() {
      const copied = editor.copy()
      if (!copied || !selection) return null
      clearRect(startDraft(), selection)
      finish(LABELS.cut)
      return copied
    },

    /** Empty the selection (one undo step). @returns {boolean} true if the map changed */
    clearSelection() {
      if (!selection || gesture) return false
      clearRect(startDraft(), selection)
      return finish(LABELS.clear)
    },

    /**
     * Put the clipboard on the map (one undo step) and select it, with the select
     * tool in hand so it can be dragged into place. Its top-left cell goes at (x, y)
     * when given, else where the selection is, else at (0, 0); either way it is kept
     * on the map.
     * @param {number} [x]
     * @param {number} [y]
     * @returns {Rect | null} where it went, or null when there is nothing to paste
     */
    paste(x, y) {
      if (!clipboard || gesture) return null
      const given = Number.isInteger(x) && Number.isInteger(y)
      const want = given ? { x, y } : selection ? { x: selection.x, y: selection.y } : { x: 0, y: 0 }
      const at = clampPosition(want.x, want.y, clipboard.w, clipboard.h)
      stamp(startDraft(), at.x, at.y, clipboard)
      selection = clipRect({ x: at.x, y: at.y, w: clipboard.w, h: clipboard.h })
      finish(LABELS.paste)
      if (tool !== 'select') {
        tool = 'select'
        onChange('tool')
      }
      onChange('selection')
      return selection
    },

    /**
     * Move the selected tiles by a number of cells (the arrow keys). Steps made in a
     * row are one undo step.
     * @param {number} dx
     * @param {number} dy
     * @returns {boolean} true if they moved
     */
    nudge(dx, dy) {
      if (!selection || gesture) return false
      const to = clampPosition(selection.x + dx, selection.y + dy, selection.w, selection.h)
      if (to.x === selection.x && to.y === selection.y) return false
      const map = startDraft()
      selection = clipRect(moveRegion(map, getMap(), selection, to.x, to.y))
      finish(LABELS.nudge, true)
      onChange('selection')
      return true
    },
  }
  return editor
}

/** @param {Uint8Array} a @param {Uint8Array} b */
function sameMap(a, b) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function sameRect(a, b) {
  return Boolean(a) && Boolean(b) && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h
}
