import { test } from 'node:test'
import assert from 'node:assert/strict'
import { trackerAction, moveCursor, selectedRows, orderDigit, COL_NOTE, COL_INSTRUMENT, COL_VOLUME } from '../../../../web/tools/sound/tracker.js'

const at = (row, col = COL_NOTE, anchor = null) => ({ cursor: { row, col, anchor }, octave: 4, length: 16, mac: false })
const key = (k, code = '', mods = {}) => ({ key: k, code, ...mods })

test('piano keys enter notes at the chosen octave in the note column', () => {
  assert.deepEqual(trackerAction(key('z', 'KeyZ'), at(0)), { type: 'note', note: 37 })
  assert.deepEqual(trackerAction(key('q', 'KeyQ'), at(0)), { type: 'note', note: 49 })
  assert.deepEqual(trackerAction(key('z', 'KeyZ'), { ...at(0), octave: 2 }), { type: 'note', note: 13 })
  // A French keyboard prints "w" on KeyZ: the code decides.
  assert.deepEqual(trackerAction(key('w', 'KeyZ'), at(0)), { type: 'note', note: 37 })
  assert.deepEqual(trackerAction(key('1', 'Digit1'), at(0)), { type: 'off' })
  assert.equal(trackerAction(key('a', 'KeyA'), at(0)), null)
})

test('hex digits set the instrument and the volume in their columns', () => {
  assert.deepEqual(trackerAction(key('a', 'KeyA'), at(0, COL_INSTRUMENT)), { type: 'digit', part: 'instrument', value: 10 })
  assert.deepEqual(trackerAction(key('7', 'Digit7'), at(0, COL_VOLUME)), { type: 'digit', part: 'volume', value: 7 })
  assert.deepEqual(trackerAction(key('F', 'KeyF', { shiftKey: true }), at(0, COL_VOLUME)), { type: 'digit', part: 'volume', value: 15 })
  assert.equal(trackerAction(key('z', 'KeyZ'), at(0, COL_VOLUME)), null)
})

test('movement, selection, editing keys', () => {
  assert.deepEqual(trackerAction(key('ArrowDown'), at(3)), { type: 'move', row: 4, col: 0, extend: false })
  assert.deepEqual(trackerAction(key('ArrowUp', '', { shiftKey: true }), at(3)), { type: 'move', row: 2, col: 0, extend: true })
  assert.deepEqual(trackerAction(key('ArrowRight'), at(3)), { type: 'move', row: 3, col: 1, extend: false })
  assert.deepEqual(trackerAction(key('PageDown'), at(3)), { type: 'move', row: 11, col: 0, extend: false })
  assert.deepEqual(trackerAction(key('End'), at(3)), { type: 'move', row: 15, col: 0, extend: false })
  assert.deepEqual(trackerAction(key('Delete'), at(3)), { type: 'clear' })
  assert.deepEqual(trackerAction(key('Insert'), at(3)), { type: 'insert' })
  assert.deepEqual(trackerAction(key('Backspace'), at(3)), { type: 'delete-row' })
  assert.deepEqual(trackerAction(key(' '), at(3)), { type: 'toggle-play' })
  assert.deepEqual(trackerAction(key('Escape'), at(3, 0, 1)), { type: 'deselect' })
  assert.equal(trackerAction(key('Escape'), at(3)), null, 'Escape without a selection is left for others')
  assert.deepEqual(trackerAction(key('+', 'Equal', { shiftKey: true }), at(3)), { type: 'octave', delta: 1 })
  assert.deepEqual(trackerAction(key('-', 'NumpadSubtract'), at(3)), { type: 'octave', delta: -1 })
})

test('mod chords: clipboard and transpose; undo is left to the studio', () => {
  const ctrl = { ctrlKey: true }
  assert.deepEqual(trackerAction(key('c', 'KeyC', ctrl), at(0)), { type: 'copy' })
  assert.deepEqual(trackerAction(key('x', 'KeyX', ctrl), at(0)), { type: 'cut' })
  assert.deepEqual(trackerAction(key('v', 'KeyV', ctrl), at(0)), { type: 'paste' })
  assert.deepEqual(trackerAction(key('a', 'KeyA', ctrl), at(0)), { type: 'select-all' })
  assert.deepEqual(trackerAction(key('ArrowUp', '', ctrl), at(0)), { type: 'transpose', semitones: 1 })
  assert.deepEqual(trackerAction(key('ArrowDown', '', { ...ctrl, shiftKey: true }), at(0)), { type: 'transpose', semitones: -12 })
  assert.equal(trackerAction(key('z', 'KeyZ', ctrl), at(0)), null)
  // On a Mac, mod is Command; Control + a piano key is not a note.
  assert.deepEqual(trackerAction(key('c', 'KeyC', { metaKey: true }), { ...at(0), mac: true }), { type: 'copy' })
  assert.equal(trackerAction(key('z', 'KeyZ', { ctrlKey: true }), { ...at(0), mac: true }), null)
})

test('cursor moves clamp to the grid; shift extends a row selection', () => {
  let c = { row: 0, col: 0, anchor: null }
  c = moveCursor(c, -1, -1, false)
  assert.deepEqual(c, { row: 0, col: 0, anchor: null })
  c = moveCursor(c, 3, 0, true)
  assert.deepEqual(c, { row: 3, col: 0, anchor: 0 })
  c = moveCursor(c, 40, 9, true)
  assert.deepEqual(c, { row: 31, col: 2, anchor: 0 })
  assert.deepEqual(selectedRows(c), { from: 0, to: 31, selected: true })
  c = moveCursor(c, 5, 0, false)
  assert.deepEqual(selectedRows(c), { from: 5, to: 5, selected: false })
})

test('two-digit pattern numbers in the order list', () => {
  let s = { value: null, at: 0 }
  let r = orderDigit(s, 1, 1000)
  assert.equal(r.value, 1)
  r = orderDigit(r.pending, 2, 1300)
  assert.equal(r.value, 12)
  r = orderDigit(r.pending, 4, 1400)
  assert.equal(r.value, 4)
  r = orderDigit(r.pending, 8, 1500)
  assert.equal(r.value, 8, '48 is not a pattern: the 8 starts again')
  r = orderDigit(r.pending, 1, 5000)
  r = orderDigit(r.pending, 5, 7000)
  assert.equal(r.value, 5, 'too slow to join')
})
