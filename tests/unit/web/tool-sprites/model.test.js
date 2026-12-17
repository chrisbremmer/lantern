import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PixelModel, TOOLS, isTool } from '../../../../web/tools/sprites/model.js'
import { grid } from '../../../../web/tools/sprites/raster.js'
import { Workspace } from '../../../../web/lib/workspace.js'
import { readBlock, writeBlock, setFlagBit, setFlags, describeBlock } from '../../../../web/tools/sprites/edits.js'
import { blockFor, getPixel } from '../../../../web/tools/sprites/sheet.js'

function g(...rows) {
  const out = grid(rows[0].length, rows.length)
  rows.forEach((r, y) => [...r].forEach((ch, x) => (out.data[y * out.w + x] = ch === '.' ? 0 : parseInt(ch, 16))))
  return out
}
function rows(x) {
  const out = []
  for (let y = 0; y < x.h; y++) out.push([...x.data.subarray(y * x.w, (y + 1) * x.w)].map((c) => (c ? c.toString(16) : '.')).join(''))
  return out
}
const blank = (n = 8) => new PixelModel(grid(n, n))

test('every tool has a label, an icon and its own shortcut', () => {
  const shortcuts = TOOLS.map((t) => t.shortcut)
  assert.equal(new Set(shortcuts).size, TOOLS.length)
  for (const t of TOOLS) assert.ok(t.label && t.icon && t.shortcut && isTool(t.id))
  assert.ok(!isTool('spray'))
})

test('a pencil stroke is one commit, joined up even when the pointer jumps', () => {
  const m = blank()
  assert.deepEqual(m.down(0, 0, { tool: 'pencil', color: 6 }), {})
  assert.equal(m.move(0, 0), false, 'no move, no redraw')
  assert.equal(m.move(7, 3), true)
  assert.equal(m.move(7, 7), true)
  assert.equal(m.base.data[0], 0, 'the cart pixels are untouched until the stroke ends')
  assert.equal(rows(m.view())[0], '66......')
  const commit = m.up()
  assert.equal(commit.label, 'Draw')
  assert.deepEqual(rows(commit.grid), ['66......', '..66....', '....66..', '......66', '.......6', '.......6', '.......6', '.......6'])
  assert.deepEqual(rows(m.base), rows(commit.grid))
  assert.equal(m.busy, false)
})

test('a stroke that changes nothing commits nothing; a stroke off the canvas is clipped', () => {
  const m = new PixelModel(g('66', '66'))
  m.down(0, 0, { tool: 'pencil', color: 6 })
  m.move(1, 1)
  assert.equal(m.up(), null)
  m.down(-5, 0, { tool: 'pencil', color: 3 })
  m.move(5, 0)
  assert.deepEqual(rows(m.up().grid), ['33', '66'])
  assert.equal(m.up(), null, 'up without down')
  assert.equal(m.move(1, 1), false, 'move without down')
})

test('the eraser paints the key colour', () => {
  const m = new PixelModel(g('11', '11'))
  m.keyColor = 0
  m.down(0, 0, { tool: 'eraser', color: 9 })
  m.move(1, 0)
  const c = m.up()
  assert.equal(c.label, 'Erase')
  assert.deepEqual(rows(c.grid), ['..', '11'])
  m.keyColor = 5
  m.down(0, 1, { tool: 'eraser', color: 9 })
  assert.deepEqual(rows(m.up().grid), ['..', '51'])
})

test('shapes follow the pointer without leaving a trail, and Shift constrains them', () => {
  const m = blank()
  m.down(1, 1, { tool: 'rect', color: 2 })
  m.move(6, 6)
  m.move(3, 3)
  const c = m.up()
  assert.equal(c.label, 'Draw a rectangle')
  assert.deepEqual(rows(c.grid).slice(0, 5), ['........', '.222....', '.2.2....', '.222....', '........'])

  const f = blank()
  f.down(0, 0, { tool: 'rect-fill', color: 4 })
  f.move(7, 2, { shift: true })
  assert.equal(rows(f.up().grid).filter((r) => r === '44444444').length, 8, 'a filled square 8 × 8')

  const l = blank()
  l.down(0, 0, { tool: 'line', color: 1 })
  l.move(7, 1)
  assert.equal(rows(l.view())[1], '....1111')
  l.move(7, 1, { shift: true })
  assert.deepEqual(rows(l.view()).slice(0, 2), ['11111111', '........'], 'Shift snaps to horizontal')
  assert.equal(l.up().label, 'Draw a line')

  const e = blank()
  e.down(0, 0, { tool: 'ellipse', color: 7 })
  e.move(7, 7)
  assert.deepEqual(rows(e.up().grid), ['..7777..', '.7....7.', '7......7', '7......7', '7......7', '7......7', '.7....7.', '..7777..'])
  const ef = blank()
  ef.down(7, 7, { tool: 'ellipse-fill', color: 7 })
  ef.move(0, 0)
  assert.deepEqual(rows(ef.up().grid)[3], '77777777')
})

test('flood fill happens on the press, inside the block only', () => {
  const m = new PixelModel(g('1.1', '1.1', '111'))
  m.down(1, 0, { tool: 'fill', color: 3 })
  assert.equal(m.move(2, 2), false)
  const c = m.up()
  assert.equal(c.label, 'Fill')
  assert.deepEqual(rows(c.grid), ['131', '131', '111'])
})

test('the colour picker reads the pixel as shown and changes nothing', () => {
  const m = new PixelModel(g('1a', '.f'))
  assert.deepEqual(m.down(1, 0, { tool: 'picker', color: 0 }), { pick: 10 })
  assert.equal(m.up(), null)
  assert.deepEqual(m.down(5, 0, { tool: 'picker', color: 0 }), {}, 'outside: nothing picked')
  assert.equal(m.colorAt(1, 1), 15)
  assert.equal(m.colorAt(-1, 1), -1)
})

test('select, lift, move and drop: one commit, the hole becomes the key colour', () => {
  const m = new PixelModel(g('12..', '34..', '....', '....'))
  m.down(0, 0, { tool: 'select', color: 0 })
  m.move(1, 1)
  assert.equal(m.up(), null)
  assert.deepEqual(m.marquee, { x: 0, y: 0, w: 2, h: 2 })
  // drag from inside the marquee: the pixels float
  m.down(1, 1, { tool: 'select', color: 0 })
  assert.ok(m.float)
  m.move(2, 2)
  m.move(3, 3)
  assert.equal(m.up(), null, 'moving a floating selection does not touch the cart')
  assert.deepEqual(rows(m.view()), ['....', '....', '..12', '..34'])
  assert.deepEqual(rows(m.base), ['12..', '34..', '....', '....'])
  assert.deepEqual(m.selectionRect(), { x: 2, y: 2, w: 2, h: 2 })
  // a second drag keeps floating over other pixels without eating them
  m.down(2, 2, { tool: 'select', color: 0 })
  m.move(0, 2)
  m.up()
  assert.deepEqual(rows(m.view()), ['....', '....', '12..', '34..'])
  const drop = m.dropFloat()
  assert.equal(drop.label, 'Move selection')
  assert.deepEqual(rows(drop.grid), ['....', '....', '12..', '34..'])
  assert.equal(m.float, null)
  assert.deepEqual(m.marquee, { x: 0, y: 2, w: 2, h: 2 }, 'the dropped pixels stay selected')
  assert.equal(m.dropFloat(), null)
})

test('a floating selection is dropped by a click outside it or by a drawing tool', () => {
  const m = new PixelModel(g('5...', '....'))
  m.marquee = { x: 0, y: 0, w: 1, h: 1 }
  m.down(0, 0, { tool: 'select', color: 0 })
  m.move(3, 1)
  m.up()
  const r = m.down(0, 1, { tool: 'select', color: 0 })
  assert.deepEqual(rows(r.commit.grid), ['....', '...5'])
  assert.equal(m.marquee, null, 'a click outside starts a new (empty) selection')

  const d = new PixelModel(g('5...', '....'))
  d.paste(g('77'), { x: 2, y: 0 })
  const press = d.down(0, 1, { tool: 'pencil', color: 1 })
  assert.equal(press.commit.label, 'Paste')
  assert.deepEqual(rows(press.commit.grid), ['5.77', '....'])
  assert.deepEqual(rows(d.up().grid), ['5.77', '1...'], 'the stroke starts from the dropped pixels')
})

test('cancelling a floating selection leaves the block as it was', () => {
  const m = new PixelModel(g('12', '34'))
  m.selectAll()
  m.transform('flip-h')
  assert.deepEqual(rows(m.view()), ['21', '43'])
  assert.equal(m.cancelFloat(), true)
  assert.deepEqual(rows(m.view()), ['12', '34'])
  assert.equal(m.cancelFloat(), false)
})

test('transforms: whole block at once, or the selection as a floating selection', () => {
  const m = new PixelModel(g('12', '34'))
  let c = m.transform('flip-h')
  assert.equal(c.label, 'Flip horizontally')
  assert.deepEqual(rows(c.grid), ['21', '43'])
  c = m.transform('flip-v')
  assert.deepEqual(rows(c.grid), ['43', '21'])
  c = m.transform('rotate')
  assert.equal(c.label, 'Rotate clockwise')
  assert.deepEqual(rows(c.grid), ['24', '13'])
  c = m.transform('rotate-ccw')
  assert.deepEqual(rows(c.grid), ['43', '21'])
  c = m.transform('shift', { dx: 1 })
  assert.equal(c.label, 'Shift pixels')
  assert.deepEqual(rows(c.grid), ['34', '12'])
  const same = new PixelModel(g('11', '11'))
  assert.equal(same.transform('flip-h'), null, 'no change, no commit')

  // with a marquee: lift, then transform the floating pixels
  const s = new PixelModel(g('12..', '....', '....', '....'))
  s.marquee = { x: 0, y: 0, w: 2, h: 1 }
  assert.equal(s.transform('rotate'), null)
  assert.ok(s.float)
  assert.deepEqual([s.float.grid.w, s.float.grid.h], [1, 2])
  const drop = s.dropFloat()
  assert.equal(drop.label, 'Rotate clockwise')
  assert.deepEqual(rows(drop.grid), ['1...', '2...', '....', '....'])
})

test('copy takes the selection or the whole block; erase clears it to the key colour', () => {
  const m = new PixelModel(g('12', '34'))
  assert.deepEqual(m.copy().whole, true)
  m.marquee = { x: 0, y: 0, w: 2, h: 2 }
  assert.deepEqual(m.copy().whole, true, 'a marquee around everything is the whole block')
  m.marquee = { x: 1, y: 0, w: 1, h: 2 }
  assert.deepEqual(rows(m.copy().grid), ['2', '4'])
  const c = m.erase()
  assert.equal(c.label, 'Delete selection')
  assert.deepEqual(rows(c.grid), ['1.', '3.'])
  m.marquee = null
  m.keyColor = 9
  const all = m.erase()
  assert.equal(all.label, 'Clear')
  assert.deepEqual(rows(all.grid), ['99', '99'])
  assert.equal(m.erase(), null)

  // erasing a lifted selection keeps the hole; erasing a pasted one is just a cancel
  const f = new PixelModel(g('12', '34'))
  f.marquee = { x: 0, y: 0, w: 1, h: 1 }
  f.transform('flip-h')
  assert.deepEqual(rows(f.erase().grid), ['.2', '34'])
  f.paste(g('5'))
  assert.equal(f.erase(), null)
  assert.equal(f.float, null)
})

test('paste floats at the marquee, else at the top-left; pasting again drops the first', () => {
  const m = blank(4)
  m.marquee = { x: 2, y: 1, w: 1, h: 1 }
  assert.equal(m.paste(g('ab', 'cd')), null)
  assert.deepEqual(rows(m.view()), ['....', '..ab', '..cd', '....'])
  const c = m.paste(g('1'))
  assert.equal(c.label, 'Paste')
  assert.deepEqual(rows(c.grid), ['....', '..ab', '..cd', '....'])
  assert.deepEqual(m.selectionRect(), { x: 2, y: 1, w: 1, h: 1 }, 'the second paste lands on the dropped one\'s marquee')
  // a paste larger than the block is clipped when dropped
  const b = blank(2)
  b.paste(g('123', '456', '789'))
  assert.deepEqual(rows(b.dropFloat().grid), ['12', '45'])
})

test('new pixels of another size drop the gesture and the selection', () => {
  const m = blank(8)
  m.paste(g('1'))
  m.down(0, 0, { tool: 'pencil', color: 1 })
  m.setBase(grid(16, 16))
  assert.equal(m.float, null)
  assert.equal(m.busy, false)
  assert.equal(m.w, 16)
  // same size: the selection survives
  m.marquee = { x: 1, y: 1, w: 2, h: 2 }
  m.setBase(grid(16, 16))
  assert.deepEqual(m.marquee, { x: 1, y: 1, w: 2, h: 2 })
})

test('a stroke written through the workspace is one undo step', () => {
  const ws = new Workspace({ mergeWindow: 1000 })
  const block = blockFor(200, 2)
  const before = ws.cart.sprites.slice()
  const m = new PixelModel(readBlock(ws, block))
  m.down(0, 0, { tool: 'pencil', color: 6 })
  for (let i = 1; i < 16; i++) m.move(i, i)
  const commit = m.up()
  assert.equal(writeBlock(ws, block, commit.grid, commit.label), true)
  assert.equal(ws.undoLabel, 'Draw on sprites 200–217')
  for (let i = 0; i < 16; i++) assert.equal(getPixel(ws.cart.sprites, block.x + i, block.y + i), 6)
  ws.undo()
  assert.deepEqual(ws.cart.sprites, before)
  assert.equal(ws.canUndo, false)
  ws.redo()
  assert.equal(getPixel(ws.cart.sprites, block.x + 15, block.y + 15), 6)
  // writing the same pixels again changes nothing and records nothing
  assert.equal(writeBlock(ws, block, commit.grid, commit.label), false)
  assert.throws(() => writeBlock(ws, block, grid(8, 8), 'Draw'), /8 × 8 but the block is 16 × 16/)
})

test('flags: one bit or the whole byte, each one undo step', () => {
  const ws = new Workspace()
  const was = ws.cart.flags[7]
  assert.equal(setFlagBit(ws, 7, 3, true), true)
  assert.equal(ws.cart.flags[7], was | 8)
  assert.equal(ws.undoLabel, 'Set flag 3 of sprite 7')
  assert.equal(setFlagBit(ws, 7, 3, true), false)
  setFlagBit(ws, 7, 3, false)
  assert.equal(ws.cart.flags[7], was & ~8)
  assert.equal(ws.undoLabel, 'Clear flag 3 of sprite 7')
  setFlags(ws, 7, 0x1ff)
  assert.equal(ws.cart.flags[7], 0xff)
  ws.undo()
  assert.equal(ws.cart.flags[7], was & ~8)
  assert.equal(describeBlock(blockFor(3, 1)), 'sprite 3')
})
