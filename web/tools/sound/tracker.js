// The pattern editor's keyboard, without a DOM: a key event (or anything shaped like
// one) and the editor's state go in, one action comes out. The tool applies the
// action. Tested in tests/unit/web/tool-sound/tracker.test.js.
//
// Columns: 0 note, 1 instrument, 2 volume. A selection is a range of whole rows.

import { noteForKey, NOTE_OFF_CODE, OCTAVE_MIN, OCTAVE_MAX } from './notes.js'
import { PATTERN_ROWS } from './audio-data.js'

export const COL_NOTE = 0
export const COL_INSTRUMENT = 1
export const COL_VOLUME = 2
export const COLUMNS = 3

/** Rows moved by PageUp / PageDown. */
export const PAGE_ROWS = 8

/**
 * @typedef {object} Cursor
 * @property {number} row      0–31
 * @property {number} col      0–2
 * @property {number | null} anchor  the other end of a row selection, or null
 */

/**
 * @typedef {{ type: 'move', row: number, col: number, extend: boolean }
 *   | { type: 'note', note: number }
 *   | { type: 'off' }
 *   | { type: 'digit', part: 'instrument' | 'volume', value: number }
 *   | { type: 'clear' }
 *   | { type: 'insert' }
 *   | { type: 'delete-row' }
 *   | { type: 'copy' } | { type: 'cut' } | { type: 'paste' }
 *   | { type: 'transpose', semitones: number }
 *   | { type: 'octave', delta: number }
 *   | { type: 'select-all' } | { type: 'deselect' }
 *   | { type: 'toggle-play' }
 *   | null} TrackerAction
 */

/**
 * The rows a cursor's selection covers, or just the cursor's row.
 * @param {Cursor} cursor
 * @returns {{ from: number, to: number, selected: boolean }}
 */
export function selectedRows(cursor) {
  if (cursor.anchor === null || cursor.anchor === undefined) return { from: cursor.row, to: cursor.row, selected: false }
  return { from: Math.min(cursor.row, cursor.anchor), to: Math.max(cursor.row, cursor.anchor), selected: true }
}

/**
 * Apply a move to a cursor. `extend` keeps (or starts) a selection from where the
 * cursor was; a plain move drops it.
 * @param {Cursor} cursor
 * @param {number} row
 * @param {number} col
 * @param {boolean} extend
 * @returns {Cursor}
 */
export function moveCursor(cursor, row, col, extend) {
  const r = Math.min(PATTERN_ROWS - 1, Math.max(0, row))
  const c = Math.min(COLUMNS - 1, Math.max(0, col))
  const anchor = extend ? (cursor.anchor ?? cursor.row) : null
  return { row: r, col: c, anchor }
}

/**
 * What a key press means in the pattern editor.
 * @param {{ key: string, code?: string, shiftKey?: boolean, altKey?: boolean, ctrlKey?: boolean, metaKey?: boolean, repeat?: boolean }} event
 * @param {{ cursor: Cursor, octave: number, length: number, mac?: boolean }} state
 *   length: the pattern's rows (End goes to the last one; 32 for an empty pattern)
 * @returns {TrackerAction}
 */
export function trackerAction(event, state) {
  const { cursor, octave } = state
  const mod = state.mac ? Boolean(event.metaKey) : Boolean(event.ctrlKey)
  const shift = Boolean(event.shiftKey)
  const key = event.key
  const code = event.code ?? ''
  const last = Math.max(0, (state.length || PATTERN_ROWS) - 1)

  if (mod) {
    switch (key.toLowerCase()) {
      case 'c': return { type: 'copy' }
      case 'x': return { type: 'cut' }
      case 'v': return { type: 'paste' }
      case 'a': return { type: 'select-all' }
      case 'arrowup': return { type: 'transpose', semitones: shift ? 12 : 1 }
      case 'arrowdown': return { type: 'transpose', semitones: shift ? -12 : -1 }
      default: return null // mod+z and friends belong to the studio
    }
  }
  if (event.altKey || event.ctrlKey || event.metaKey) return null

  switch (key) {
    case 'ArrowUp': return { type: 'move', row: cursor.row - 1, col: cursor.col, extend: shift }
    case 'ArrowDown': return { type: 'move', row: cursor.row + 1, col: cursor.col, extend: shift }
    case 'ArrowLeft': return { type: 'move', row: cursor.row, col: cursor.col - 1, extend: false }
    case 'ArrowRight': return { type: 'move', row: cursor.row, col: cursor.col + 1, extend: false }
    case 'PageUp': return { type: 'move', row: cursor.row - PAGE_ROWS, col: cursor.col, extend: shift }
    case 'PageDown': return { type: 'move', row: cursor.row + PAGE_ROWS, col: cursor.col, extend: shift }
    case 'Home': return { type: 'move', row: 0, col: cursor.col, extend: shift }
    case 'End': return { type: 'move', row: last, col: cursor.col, extend: shift }
    case 'Delete': return { type: 'clear' }
    case 'Insert': return { type: 'insert' }
    case 'Backspace': return { type: 'delete-row' }
    case 'Escape': return cursor.anchor !== null && cursor.anchor !== undefined ? { type: 'deselect' } : null
    case ' ': return { type: 'toggle-play' }
    case '+': return { type: 'octave', delta: 1 }
    case '-': return { type: 'octave', delta: -1 }
    default:
  }
  // Numpad plus and minus change the octave whatever the layout prints on them.
  if (code === 'NumpadAdd') return { type: 'octave', delta: 1 }
  if (code === 'NumpadSubtract') return { type: 'octave', delta: -1 }

  if (cursor.col === COL_NOTE) {
    if (code === NOTE_OFF_CODE) return { type: 'off' }
    const note = noteForKey(code, Math.min(OCTAVE_MAX, Math.max(OCTAVE_MIN, octave)))
    if (note !== 0) return { type: 'note', note }
    return null
  }
  if (/^[0-9a-fA-F]$/.test(key)) {
    return { type: 'digit', part: cursor.col === COL_INSTRUMENT ? 'instrument' : 'volume', value: parseInt(key, 16) }
  }
  return null
}

/**
 * Two-digit typing of pattern numbers in the order list: the first digit is taken as it
 * is; a second digit typed soon after joins it when the result is a pattern (0–47).
 * @param {{ value: number | null, at: number }} pending  the previous digit and when (ms)
 * @param {number} digit 0–9
 * @param {number} now ms
 * @param {number} [windowMs]
 * @returns {{ value: number, pending: { value: number | null, at: number } }}
 */
export function orderDigit(pending, digit, now, windowMs = 900) {
  if (pending.value !== null && now - pending.at <= windowMs) {
    const joined = pending.value * 10 + digit
    if (joined <= 47) return { value: joined, pending: { value: null, at: now } }
  }
  return { value: digit, pending: { value: digit, at: now } }
}
