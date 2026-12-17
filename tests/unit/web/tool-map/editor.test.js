// The map tool's behaviour, driven the way the page drives it (pointerDown / Move / Up
// in cells), on a real Workspace so undo and redo are the studio's own.

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { Workspace } from '../../../../web/lib/workspace.js'
import { createEditor, TOOLS, LABELS } from '../../../../web/tools/map/editor.js'
import { MAP_W, singleBrush, brushFromSheet, countDifferences } from '../../../../web/tools/map/ops.js'

const HELLO = fs.readFileSync(new URL('../../../../games/hello-lantern.lantern', import.meta.url), 'utf8')
const EMPTY = 'lantern cart v1\ntitle: Empty\n\n== code ==\nfn draw() { tiles(0, 0, 0, 0, 24, 16) }\n'
const at = (x, y) => y * MAP_W + x

/** An editor on a workspace, as web/tools/map.js wires it. */
function setup(text = EMPTY) {
  const ws = new Workspace({ cart: text })
  const events = []
  const editor = createEditor({
    getMap: () => ws.cart.map,
    commit: (label, map, { merge }) => ws.edit('map', label, (cart) => cart.map.set(map), { merge }),
    onChange: (what) => events.push(what),
  })
  return { ws, editor, events, map: () => ws.cart.map }
}

function drag(editor, cells, mods) {
  const [first, ...rest] = cells
  const kind = editor.pointerDown(first[0], first[1], mods)
  for (const [x, y] of rest) editor.pointerMove(x, y)
  return { kind, up: editor.pointerUp() }
}

describe('tools', () => {
  test('five tools with shortcuts, icons and hints', () => {
    assert.deepEqual(TOOLS.map((t) => t.id), ['stamp', 'rect', 'fill', 'pick', 'select'])
    for (const t of TOOLS) assert.ok(t.label && t.icon && t.shortcut && t.hint, t.id)
    assert.equal(new Set(TOOLS.map((t) => t.shortcut)).size, TOOLS.length)
  })

  test('setTool ignores unknown ids', () => {
    const { editor } = setup()
    editor.setTool(/** @type {any} */ ('laser'))
    assert.equal(editor.tool, 'stamp')
  })

  test('setBrush checks the shape', () => {
    const { editor } = setup()
    assert.throws(() => editor.setBrush({ w: 2, h: 2, tiles: new Uint8Array(3) }), /w × h/)
  })
})

describe('stamp', () => {
  test('a drag is one undo step, and the cart is written only on release', () => {
    const { ws, editor, map } = setup()
    editor.setBrush(singleBrush(7))
    editor.pointerDown(2, 2)
    editor.pointerMove(3, 2)
    editor.pointerMove(6, 2)
    assert.equal(map()[at(2, 2)], 0, 'the cart is untouched while the button is down')
    assert.equal(editor.map[at(4, 2)], 7, 'but the draft shows the stroke')
    assert.equal(ws.canUndo, false)
    const up = editor.pointerUp()
    assert.deepEqual(up, { kind: 'stamp', changed: true })
    for (let x = 2; x <= 6; x++) assert.equal(map()[at(x, 2)], 7)
    assert.equal(ws.undoLabel, LABELS.paint)
    ws.undo()
    assert.equal(countDifferences(map(), new Uint8Array(8192)), 0, 'one undo takes the whole stroke back')
    assert.equal(ws.canUndo, false)
    ws.redo()
    assert.equal(map()[at(6, 2)], 7)
  })

  test('two drags are two steps, even within the merge window', () => {
    const { ws, editor } = setup()
    editor.setBrush(singleBrush(1))
    drag(editor, [[0, 0], [1, 0]])
    drag(editor, [[0, 1], [1, 1]])
    ws.undo()
    assert.equal(ws.cart.map[at(0, 0)], 1)
    assert.equal(ws.cart.map[at(0, 1)], 0)
  })

  test('painting with sprite 0 is labelled as erasing', () => {
    const { ws, editor } = setup(HELLO)
    editor.setBrush(singleBrush(0))
    const before = ws.cart.map[at(2, 0)]
    assert.notEqual(before, 0, 'hello-lantern has a star at (2, 0)')
    drag(editor, [[2, 0]])
    assert.equal(ws.cart.map[at(2, 0)], 0)
    assert.equal(ws.undoLabel, LABELS.erase)
  })

  test('a stroke that changes nothing records no step', () => {
    const { ws, editor } = setup()
    editor.setBrush(singleBrush(0))
    assert.deepEqual(drag(editor, [[1, 1], [2, 2]]).up, { kind: 'stamp', changed: false })
    assert.equal(ws.canUndo, false)
  })

  test('a multi-tile brush from the sheet stamps as a block and repeats from where the drag began', () => {
    const { ws, editor } = setup()
    editor.setBrush(brushFromSheet(2, 0, 3, 1)) // 2 3 / 18 19
    drag(editor, [[10, 10], [11, 10], [12, 10], [13, 10]])
    const m = ws.cart.map
    assert.deepEqual([...m.subarray(at(10, 10), at(14, 10))], [2, 3, 2, 3])
    assert.deepEqual([...m.subarray(at(10, 11), at(14, 11))], [18, 19, 18, 19])
  })

  test('pressing off the map starts nothing', () => {
    const { editor } = setup()
    assert.equal(editor.pointerDown(-1, 3), null)
    assert.equal(editor.busy, false)
  })

  test('brushRectAt gives the ghost, snapped during a stroke', () => {
    const { editor } = setup()
    editor.setBrush(brushFromSheet(0, 0, 1, 1))
    assert.deepEqual(editor.brushRectAt(5, 5), { x: 5, y: 5, w: 2, h: 2 })
    editor.pointerDown(5, 5)
    assert.deepEqual(editor.brushRectAt(6, 8), { x: 5, y: 7, w: 2, h: 2 })
    editor.pointerUp()
    editor.setTool('select')
    assert.equal(editor.brushRectAt(5, 5), null)
  })
})

describe('rectangle and flood fill', () => {
  test('rectangle: the fill follows the pointer and only the last rectangle stays', () => {
    const { ws, editor } = setup()
    editor.setTool('rect')
    editor.setBrush(singleBrush(3))
    editor.pointerDown(5, 5)
    editor.pointerMove(9, 9)
    editor.pointerMove(6, 7)
    assert.equal(editor.gesture?.kind, 'rect')
    assert.deepEqual(editor.gesture?.rect, { x: 5, y: 5, w: 2, h: 3 })
    editor.pointerUp()
    assert.equal(countDifferences(ws.cart.map, new Uint8Array(8192)), 6)
    assert.equal(ws.undoLabel, LABELS.rect)
  })

  test('rectangle dragged past the edge is clamped to the map', () => {
    const { ws, editor } = setup()
    editor.setTool('rect')
    drag(editor, [[126, 62], [500, 500]])
    assert.equal(countDifferences(ws.cart.map, new Uint8Array(8192)), 4)
  })

  test('flood fill is one step', () => {
    const { ws, editor } = setup()
    editor.setTool('fill')
    editor.setBrush(singleBrush(2))
    drag(editor, [[0, 0]])
    assert.equal(countDifferences(ws.cart.map, new Uint8Array(8192)), 8192)
    assert.equal(ws.undoLabel, LABELS.fill)
    ws.undo()
    assert.equal(countDifferences(ws.cart.map, new Uint8Array(8192)), 0)
  })
})

describe('eyedropper', () => {
  test('a click picks one tile as the brush and goes back to the painting tool', () => {
    const { ws, editor } = setup(HELLO)
    editor.setTool('rect')
    editor.setTool('pick')
    const tile = ws.cart.map[at(2, 0)]
    assert.notEqual(tile, 0)
    drag(editor, [[2, 0]])
    assert.deepEqual([...editor.brush.tiles], [tile])
    assert.equal(editor.tool, 'rect')
    assert.equal(ws.canUndo, false, 'picking is not an edit')
  })

  test('a drag picks a block; the right button picks whatever tool is in hand', () => {
    const { editor, ws } = setup(HELLO)
    const kind = editor.pointerDown(0, 15, { secondary: true })
    assert.equal(kind, 'pick')
    editor.pointerMove(2, 14)
    editor.pointerUp()
    assert.equal(editor.brush.w, 3)
    assert.equal(editor.brush.h, 2)
    assert.equal(editor.brush.tiles[3], ws.cart.map[at(0, 15)])
    assert.equal(editor.tool, 'stamp')
  })

  test('pickBrush from the sprite picker switches the eyedropper back to painting', () => {
    const { editor } = setup()
    editor.setTool('fill')
    editor.setTool('pick')
    editor.pickBrush(singleBrush(9))
    assert.equal(editor.tool, 'fill')
  })
})

describe('select, move, copy, paste', () => {
  /** A map with tiles 1 2 / 3 4 at (0, 0). */
  function withBlock() {
    const s = setup()
    s.editor.setBrush({ w: 2, h: 2, tiles: Uint8Array.of(1, 2, 3, 4) })
    drag(s.editor, [[0, 0]])
    s.editor.setTool('select')
    return s
  }

  test('dragging selects; a click elsewhere drops the selection', () => {
    const { editor } = withBlock()
    drag(editor, [[0, 0], [1, 1]])
    assert.deepEqual(editor.selection, { x: 0, y: 0, w: 2, h: 2 })
    drag(editor, [[20, 20]])
    assert.equal(editor.selection, null)
  })

  test('dragging the selection moves the tiles: one step, and the hole is empty', () => {
    const { ws, editor } = withBlock()
    editor.select({ x: 0, y: 0, w: 2, h: 2 })
    const { kind } = drag(editor, [[0, 0], [3, 1], [5, 2]])
    assert.equal(kind, 'move')
    assert.deepEqual(editor.selection, { x: 5, y: 2, w: 2, h: 2 })
    const m = ws.cart.map
    assert.equal(m[at(0, 0)], 0)
    assert.deepEqual([m[at(5, 2)], m[at(6, 2)], m[at(5, 3)], m[at(6, 3)]], [1, 2, 3, 4])
    assert.equal(ws.undoLabel, LABELS.move)
    ws.undo()
    assert.equal(ws.cart.map[at(0, 0)], 1)
    assert.equal(ws.cart.map[at(5, 2)], 0)
  })

  test('alt-drag copies instead of moving', () => {
    const { ws, editor } = withBlock()
    editor.select({ x: 0, y: 0, w: 2, h: 2 })
    drag(editor, [[0, 0], [4, 0]], { alt: true })
    assert.equal(ws.cart.map[at(0, 0)], 1)
    assert.equal(ws.cart.map[at(4, 0)], 1)
    assert.equal(ws.undoLabel, LABELS.duplicate)
  })

  test('a move is kept on the map', () => {
    const { editor } = withBlock()
    editor.select({ x: 0, y: 0, w: 2, h: 2 })
    drag(editor, [[0, 0], [300, 300]])
    assert.deepEqual(editor.selection, { x: 126, y: 62, w: 2, h: 2 })
  })

  test('copy and paste: the paste is one step, selected, and lands where asked', () => {
    const { ws, editor } = withBlock()
    editor.select({ x: 0, y: 0, w: 2, h: 2 })
    assert.deepEqual([...editor.copy().tiles], [1, 2, 3, 4])
    editor.select(null)
    const at2 = editor.paste(10, 10)
    assert.deepEqual(at2, { x: 10, y: 10, w: 2, h: 2 })
    assert.deepEqual(editor.selection, at2)
    assert.equal(ws.cart.map[at(11, 11)], 4)
    assert.equal(ws.undoLabel, LABELS.paste)
    assert.equal(editor.tool, 'select')
  })

  test('paste goes to the cell given; with none, to the selection', () => {
    const { editor } = withBlock()
    editor.select({ x: 0, y: 0, w: 2, h: 2 })
    editor.copy()
    editor.select({ x: 30, y: 30, w: 1, h: 1 })
    assert.deepEqual(editor.paste(10, 4), { x: 10, y: 4, w: 2, h: 2 }, 'a given cell wins over a selection')
    editor.select({ x: 40, y: 20, w: 1, h: 1 })
    assert.deepEqual(editor.paste(), { x: 40, y: 20, w: 2, h: 2 })
    editor.select(null)
    assert.deepEqual(editor.paste(), { x: 0, y: 0, w: 2, h: 2 })
  })

  test('paste near the edge is kept on the map', () => {
    const { editor } = withBlock()
    editor.select({ x: 0, y: 0, w: 2, h: 2 })
    editor.copy()
    editor.select(null)
    assert.deepEqual(editor.paste(127, 63), { x: 126, y: 62, w: 2, h: 2 })
  })

  test('cut empties the selection in one step; clear does too', () => {
    const { ws, editor } = withBlock()
    editor.select({ x: 0, y: 0, w: 1, h: 2 })
    assert.equal(editor.cut()?.w, 1)
    assert.equal(ws.cart.map[at(0, 0)], 0)
    assert.equal(ws.cart.map[at(1, 0)], 2)
    assert.equal(ws.undoLabel, LABELS.cut)
    editor.select({ x: 1, y: 0, w: 1, h: 2 })
    assert.equal(editor.clearSelection(), true)
    assert.equal(ws.undoLabel, LABELS.clear)
    assert.equal(countDifferences(ws.cart.map, new Uint8Array(8192)), 0)
  })

  test('nudges in a row merge into one step', () => {
    const { ws, editor } = withBlock()
    editor.select({ x: 0, y: 0, w: 2, h: 2 })
    const steps = []
    editor.nudge(1, 0)
    editor.nudge(1, 0)
    editor.nudge(0, 1)
    assert.deepEqual(editor.selection, { x: 2, y: 1, w: 2, h: 2 })
    while (ws.canUndo) {
      steps.push(ws.undoLabel)
      ws.undo()
    }
    assert.deepEqual(steps, [LABELS.nudge, LABELS.paint])
  })

  test('selectAll selects the whole map', () => {
    const { editor } = setup()
    editor.selectAll()
    assert.equal(editor.tool, 'select')
    assert.deepEqual(editor.selection, { x: 0, y: 0, w: 128, h: 64 })
  })
})

describe('staying in sync', () => {
  test('cancel leaves the cart as it was', () => {
    const { ws, editor } = setup()
    editor.pointerDown(1, 1)
    editor.pointerMove(5, 1)
    assert.equal(editor.cancel(), true)
    assert.equal(editor.busy, false)
    assert.equal(ws.canUndo, false)
    assert.equal(editor.map, ws.cart.map)
  })

  test('a change from outside (undo, another tool) drops the gesture in progress', () => {
    const { ws, editor } = setup()
    drag(editor, [[0, 0]])
    editor.pointerDown(3, 3)
    ws.undo()
    editor.mapChangedOutside()
    assert.equal(editor.busy, false)
    assert.equal(editor.pointerUp(), null)
    assert.equal(ws.cart.map[at(3, 3)], 0)
  })

  test('a new cart drops the selection', () => {
    const { ws, editor } = setup()
    editor.select({ x: 1, y: 1, w: 2, h: 2 })
    ws.load(HELLO)
    editor.mapChangedOutside({ newCart: true })
    assert.equal(editor.selection, null)
  })

  test('the page is told what to redraw', () => {
    const { editor, events } = setup()
    events.length = 0
    editor.setTool('rect')
    editor.setBrush(singleBrush(4))
    drag(editor, [[0, 0], [1, 1]])
    assert.ok(events.includes('tool'))
    assert.ok(events.includes('brush'))
    assert.ok(events.includes('map'))
  })
})

describe('the selection follows undo and redo', () => {
  /** As web/tools/map.js wires it: the workspace's changes reach mapChangedOutside. */
  function wired(text = EMPTY) {
    const ws = new Workspace({ cart: text })
    let committing = false
    const editor = createEditor({
      getMap: () => ws.cart.map,
      commit: (label, map, { merge }) => {
        committing = true
        try {
          return ws.edit('map', label, (cart) => cart.map.set(map), { merge })
        } finally {
          committing = false
        }
      },
    })
    ws.addEventListener('change', (event) => {
      if (event.detail.section === 'map' && !committing) editor.mapChangedOutside({ kind: event.detail.kind })
    })
    ws.addEventListener('load', () => editor.mapChangedOutside({ newCart: true }))
    return { ws, editor, map: () => ws.cart.map }
  }

  /** Paint a 2 x 2 block of tile 5 at (1, 1) and select it. */
  function block(editor) {
    editor.setBrush({ w: 2, h: 2, tiles: Uint8Array.of(5, 5, 5, 5) })
    drag(editor, [[1, 1]])
    editor.setTool('select')
    drag(editor, [[1, 1], [2, 2]])
    assert.deepEqual(editor.selection, { x: 1, y: 1, w: 2, h: 2 })
  }

  test('undoing a move puts the outline back with the tiles; redo moves both again', () => {
    const { ws, editor, map } = wired()
    block(editor)
    drag(editor, [[1, 1], [6, 4]])
    assert.deepEqual(editor.selection, { x: 6, y: 4, w: 2, h: 2 })
    assert.equal(map()[at(6, 4)], 5)
    assert.equal(ws.undoLabel, LABELS.move)

    ws.undo()
    assert.equal(map()[at(1, 1)], 5, 'the tiles are back')
    assert.equal(map()[at(6, 4)], 0, 'and gone from where they were moved to')
    assert.deepEqual(editor.selection, { x: 1, y: 1, w: 2, h: 2 }, 'the outline is around the tiles again, not over empty cells')

    ws.redo()
    assert.equal(map()[at(6, 4)], 5)
    assert.deepEqual(editor.selection, { x: 6, y: 4, w: 2, h: 2 })
  })

  test('nudges merged into one undo step come back as one', () => {
    const { ws, editor } = wired()
    block(editor)
    editor.nudge(1, 0)
    editor.nudge(1, 0)
    editor.nudge(0, 1)
    assert.deepEqual(editor.selection, { x: 3, y: 2, w: 2, h: 2 })
    assert.equal(ws.undoLabel, LABELS.nudge)
    ws.undo()
    assert.deepEqual(editor.selection, { x: 1, y: 1, w: 2, h: 2 })
    assert.equal(ws.undoLabel, LABELS.paint, 'the three nudges were one step')
    ws.redo()
    assert.deepEqual(editor.selection, { x: 3, y: 2, w: 2, h: 2 })
  })

  test('a duplicate (alt-drag) and a paste: undo restores the selection before them', () => {
    const { ws, editor } = wired()
    block(editor)
    drag(editor, [[1, 1], [10, 1]], { alt: true })
    assert.deepEqual(editor.selection, { x: 10, y: 1, w: 2, h: 2 })
    editor.copy()
    editor.paste(20, 5)
    assert.deepEqual(editor.selection, { x: 20, y: 5, w: 2, h: 2 })
    ws.undo()
    assert.deepEqual(editor.selection, { x: 10, y: 1, w: 2, h: 2 }, 'undoing the paste')
    ws.undo()
    assert.deepEqual(editor.selection, { x: 1, y: 1, w: 2, h: 2 }, 'undoing the duplicate')
    ws.redo()
    ws.redo()
    assert.deepEqual(editor.selection, { x: 20, y: 5, w: 2, h: 2 })
  })

  test('undo several steps back and redo them one by one', () => {
    const { ws, editor } = wired()
    block(editor)
    drag(editor, [[1, 1], [4, 1]])
    drag(editor, [[4, 1], [4, 6]])
    ws.undo()
    assert.deepEqual(editor.selection, { x: 4, y: 1, w: 2, h: 2 })
    ws.undo()
    assert.deepEqual(editor.selection, { x: 1, y: 1, w: 2, h: 2 })
    ws.undo()
    assert.equal(editor.selection, null, 'before the paint stroke there was no selection')
    ws.redo()
    assert.equal(editor.selection, null)
    ws.redo()
    assert.deepEqual(editor.selection, { x: 4, y: 1, w: 2, h: 2 })
    ws.redo()
    assert.deepEqual(editor.selection, { x: 4, y: 6, w: 2, h: 2 })
  })

  test('a new step after an undo starts history afresh', () => {
    const { ws, editor } = wired()
    block(editor)
    drag(editor, [[1, 1], [6, 1]])
    ws.undo()
    editor.nudge(0, 3)
    assert.equal(ws.canRedo, false)
    ws.undo()
    assert.deepEqual(editor.selection, { x: 1, y: 1, w: 2, h: 2 })
    ws.redo()
    assert.deepEqual(editor.selection, { x: 1, y: 4, w: 2, h: 2 })
  })

  test('undoing a map change the editor did not make clears the selection', () => {
    const { ws, editor } = wired()
    block(editor)
    ws.edit('map', 'From elsewhere', (cart) => cart.map.fill(9, 0, 50))
    assert.deepEqual(editor.selection, { x: 1, y: 1, w: 2, h: 2 }, 'an edit from elsewhere leaves it alone')
    ws.undo()
    assert.equal(editor.selection, null)
  })

  test('undo in the middle of a move drops the move and its outline', () => {
    const { ws, editor } = wired()
    block(editor)
    editor.pointerDown(1, 1)
    editor.pointerMove(5, 5)
    assert.deepEqual(editor.selection, { x: 5, y: 5, w: 2, h: 2 })
    ws.undo() // the paint stroke
    assert.equal(editor.busy, false)
    assert.equal(editor.selection, null, 'back to before the stroke, when nothing was selected')
  })

  test('a new cart forgets the history', () => {
    const { ws, editor } = wired()
    block(editor)
    drag(editor, [[1, 1], [6, 1]])
    ws.load(EMPTY)
    assert.equal(editor.selection, null)
    ws.edit('map', 'Elsewhere', (cart) => (cart.map[0] = 3))
    ws.undo()
    assert.equal(editor.selection, null)
  })
})
