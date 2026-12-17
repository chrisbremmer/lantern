// Review regression: transposing a selection moves its notes together or not at all.
// It used to move only the notes that fit, so near the top or bottom of the range a
// melody was bent (intervals changed) and the status said "0 notes up".
import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyCart } from '../../../../src/cart/text.js'
import * as A from '../../../../web/tools/sound/audio-data.js'

const notes = (a, p, n) => A.readRows(a, p).slice(0, n).map((c) => c.note)

test('a transpose that would push one note out of range changes nothing', () => {
  const a = emptyCart().audio
  A.setRow(a, 3, 0, { note: 85, instrument: 0, volume: 15 }) // C-8
  A.setRow(a, 3, 1, { note: 92, instrument: 0, volume: 15 }) // G-8
  A.setRow(a, 3, 2, { note: A.NOTE_OFF, instrument: 0, volume: 0 })
  assert.equal(A.transposeBlocker(a, 3, 0, 31, 12), 85, 'C-8 cannot go up an octave: there is no C-9')
  assert.equal(A.transposeRows(a, 3, 0, 31, 12), 0)
  assert.deepEqual(notes(a, 3, 3), [85, 92, A.NOTE_OFF], 'the melody is unchanged')
  // A smaller step fits: both move, the interval is kept.
  assert.equal(A.transposeBlocker(a, 3, 0, 31, 4), null)
  assert.equal(A.transposeRows(a, 3, 0, 31, 4), 2)
  assert.deepEqual(notes(a, 3, 3), [89, 96, A.NOTE_OFF])
})

test('the bottom of the range blocks a move down, and empty rows never block', () => {
  const a = emptyCart().audio
  A.setRow(a, 4, 1, { note: 3, instrument: 0, volume: 15 }) // D-1
  A.setRow(a, 4, 3, { note: 30, instrument: 0, volume: 15 })
  assert.equal(A.transposeBlocker(a, 4, 0, 31, -12), 3)
  assert.equal(A.transposeRows(a, 4, 0, 31, -12), 0)
  assert.deepEqual(notes(a, 4, 4), [0, 3, 0, 30])
  // Only row 3 selected: it can move.
  assert.equal(A.transposeBlocker(a, 4, 3, 3, -12), null)
  assert.equal(A.transposeRows(a, 4, 3, 3, -12), 1)
  assert.deepEqual(notes(a, 4, 4), [0, 3, 0, 18])
})
