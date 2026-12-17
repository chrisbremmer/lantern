// The Code tool's selection history follows the workspace's undo steps.

import test from 'node:test'
import assert from 'node:assert/strict'
import { SelectionHistory } from '../../../../web/tools/code/history.js'
import { Workspace } from '../../../../web/lib/workspace.js'

const sel = (start, end = start) => ({ start, end })

test('merged typing is one step whose undo restores the selection before the burst', () => {
  const h = new SelectionHistory()
  h.edit('typing', true, sel(5), sel(6), 'abcdeX', 5, 0)
  h.edit('typing', true, sel(6), sel(7), 'abcdeXY', 6, 100)
  assert.deepEqual(h.undo('abcde'), sel(5))
  assert.deepEqual(h.redo('abcdeXY'), sel(7))
})

test('the merge window, labels, breakMerge and non-merge edits start new steps', () => {
  const h = new SelectionHistory({ mergeWindow: 1000 })
  h.edit('typing', true, sel(0), sel(1), 'a', 0, 0)
  h.edit('typing', true, sel(1), sel(2), 'ab', 1, 2000) // too late: new step
  h.breakMerge()
  h.edit('typing', true, sel(2), sel(3), 'abc', 2, 2100) // after a break: new step
  h.edit('Indent', false, sel(3), sel(5), 'abc  ', 3, 2150)
  h.edit('Indent', false, sel(5), sel(7), 'abc    ', 5, 2160) // never merged
  assert.deepEqual(h.undo('abc  '), sel(5))
  assert.deepEqual(h.undo('abc'), sel(3))
  assert.deepEqual(h.undo('ab'), sel(2))
  assert.deepEqual(h.undo('a'), sel(1))
  assert.deepEqual(h.undo(''), sel(0))
  assert.equal(h.undo(''), null)
})

test('steps of other tools keep their place; a mismatch gives null', () => {
  const h = new SelectionHistory()
  h.edit('typing', true, sel(0), sel(1), 'a', 0, 0)
  h.other()
  assert.equal(h.undo('a'), null) // the other tool's step
  assert.deepEqual(h.undo(''), sel(0))
  assert.equal(h.redo('zz'), null) // text is not what the step gave: the caller falls back
  assert.equal(h.redo('a'), null) // the other tool's step again
  h.clear()
  assert.equal(h.undo('x'), null)
})

test('it agrees with the real workspace about what merges', () => {
  let now = 0
  const ws = new Workspace({ now: () => now })
  const h = new SelectionHistory()
  const type = (label, merge, text) => {
    const before = ws.cart.code
    ws.edit('code', label, (cart) => (cart.code = text), { merge })
    h.edit(label, merge, sel(before.length), sel(text.length), text, before.length, now)
  }
  const base = ws.cart.code
  type('typing', true, base + 'a')
  now += 300
  type('typing', true, base + 'ab')
  now += 1500
  type('typing', true, base + 'abc')
  ws.breakMerge()
  h.breakMerge()
  type('typing', true, base + 'abcd')
  type('Paste', false, base + 'abcdPP')
  const seen = []
  while (ws.canUndo) {
    ws.undo()
    seen.push(h.undo(ws.cart.code))
  }
  assert.deepEqual(seen, [sel(base.length + 4), sel(base.length + 3), sel(base.length + 2), sel(base.length)])
})
