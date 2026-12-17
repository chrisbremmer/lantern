// The cart's sound bytes (`cart.audio`, RAM 0x7200–0x7FFF) read and edited as
// instruments, patterns, the order list and songs. docs/spec/03-audio.md §1.
//
// Every edit function changes the array it is given in place and leaves it valid for
// the cart text (06-cart.md §2): rows past a pattern's length are zero, an empty
// pattern is all zero, a row without a note has no instrument or volume, and song
// rows stay in range. Call them inside `workspace.edit('audio', …)`.
//
// No DOM; tested in tests/unit/web/tool-sound/audio-data.test.js.

import { AUDIO, MEM } from '../../../src/spec/memory.js'
import { NOTE_NONE, NOTE_OFF, NOTE_FIRST, NOTE_LAST, transposeNote } from './notes.js'

export const AUDIO_SIZE = MEM.AUDIO_SIZE
export const INSTRUMENTS_AT = AUDIO.INSTRUMENTS - MEM.AUDIO
export const PATTERNS_AT = AUDIO.PATTERNS - MEM.AUDIO
export const ORDER_AT = AUDIO.ORDER - MEM.AUDIO
export const SONGS_AT = AUDIO.SONGS - MEM.AUDIO

export const INSTRUMENT_COUNT = AUDIO.INSTRUMENT_COUNT
export const PATTERN_COUNT = AUDIO.PATTERN_COUNT
export const PATTERN_ROWS = AUDIO.PATTERN_ROWS
export const ORDER_ROWS = AUDIO.ORDER_ROWS
export const SONG_COUNT = AUDIO.SONG_COUNT
export const CHANNELS = AUDIO.CHANNELS
export const NONE = AUDIO.NONE

/** Ticks per row a new pattern gets (the cart format's default). */
export const DEFAULT_SPEED = 6

/** The six waveforms, by wave byte. */
export const WAVES = Object.freeze([
  { id: 0, name: 'Pulse 12.5%', short: 'P12', icon: 'wave-pulse' },
  { id: 1, name: 'Pulse 25%', short: 'P25', icon: 'wave-pulse' },
  { id: 2, name: 'Square', short: 'SQR', icon: 'wave-square' },
  { id: 3, name: 'Triangle', short: 'TRI', icon: 'wave-triangle' },
  { id: 4, name: 'Saw', short: 'SAW', icon: 'wave-saw' },
  { id: 5, name: 'Noise', short: 'NOI', icon: 'wave-noise' },
])

/**
 * The instrument fields in byte order, with their ranges (06-cart.md §1 `instruments`).
 * `sweep` is a signed byte.
 */
export const INSTRUMENT_FIELDS = Object.freeze([
  { key: 'wave', label: 'Wave', min: 0, max: 5 },
  { key: 'attack', label: 'Attack', min: 0, max: 255 },
  { key: 'decay', label: 'Decay', min: 0, max: 255 },
  { key: 'sustain', label: 'Sustain', min: 0, max: 15 },
  { key: 'release', label: 'Release', min: 0, max: 255 },
  { key: 'vibrato', label: 'Vibrato depth', min: 0, max: 255 },
  { key: 'vibspeed', label: 'Vibrato speed', min: 0, max: 255 },
  { key: 'sweep', label: 'Sweep', min: -128, max: 127 },
])

const FIELD_INDEX = Object.fromEntries(INSTRUMENT_FIELDS.map((f, i) => [f.key, i]))

function check(value, lo, hi, what) {
  if (!Number.isInteger(value) || value < lo || value > hi) {
    throw new RangeError(`${what} must be a whole number from ${lo} to ${hi} (got ${value})`)
  }
}

// ── instruments ──────────────────────────────────────────────────────────────

/**
 * @typedef {{ wave: number, attack: number, decay: number, sustain: number, release: number,
 *   vibrato: number, vibspeed: number, sweep: number }} Instrument
 */

/** @param {Uint8Array} audio @param {number} n 0–15 @returns {Instrument} */
export function readInstrument(audio, n) {
  check(n, 0, INSTRUMENT_COUNT - 1, 'instrument')
  const at = INSTRUMENTS_AT + n * AUDIO.INSTRUMENT_SIZE
  return {
    wave: audio[at],
    attack: audio[at + 1],
    decay: audio[at + 2],
    sustain: audio[at + 3],
    release: audio[at + 4],
    vibrato: audio[at + 5],
    vibspeed: audio[at + 6],
    sweep: (audio[at + 7] << 24) >> 24,
  }
}

/**
 * Set one field of an instrument. Values are clamped to the field's range.
 * @param {Uint8Array} audio
 * @param {number} n 0–15
 * @param {keyof Instrument} key
 * @param {number} value
 */
export function setInstrumentField(audio, n, key, value) {
  check(n, 0, INSTRUMENT_COUNT - 1, 'instrument')
  const index = FIELD_INDEX[key]
  if (index === undefined) throw new RangeError(`unknown instrument field "${key}"; the fields are ${Object.keys(FIELD_INDEX).join(', ')}`)
  const f = INSTRUMENT_FIELDS[index]
  const v = Math.min(f.max, Math.max(f.min, Math.round(Number(value) || 0)))
  audio[INSTRUMENTS_AT + n * AUDIO.INSTRUMENT_SIZE + index] = v & 0xff
}

/** Is any byte of the instrument non-zero? @param {Uint8Array} audio @param {number} n */
export function instrumentUsed(audio, n) {
  const at = INSTRUMENTS_AT + n * AUDIO.INSTRUMENT_SIZE
  for (let k = 0; k < AUDIO.INSTRUMENT_SIZE; k++) if (audio[at + k] !== 0) return true
  return false
}

/** Copy instrument `from` over instrument `to`. */
export function copyInstrument(audio, from, to) {
  const a = INSTRUMENTS_AT + from * AUDIO.INSTRUMENT_SIZE
  audio.copyWithin(INSTRUMENTS_AT + to * AUDIO.INSTRUMENT_SIZE, a, a + AUDIO.INSTRUMENT_SIZE)
}

// ── patterns ─────────────────────────────────────────────────────────────────

/** Byte offset of a pattern inside `audio`. */
export function patternAt(p) {
  check(p, 0, PATTERN_COUNT - 1, 'pattern')
  return PATTERNS_AT + p * AUDIO.PATTERN_SIZE
}

/** @param {Uint8Array} audio @param {number} p @returns {number} ticks per row (0 for an empty pattern) */
export function patternSpeed(audio, p) {
  return audio[patternAt(p)]
}

/** @param {Uint8Array} audio @param {number} p @returns {number} rows 0–32 */
export function patternLength(audio, p) {
  return audio[patternAt(p) + 1]
}

/**
 * @typedef {{ note: number, instrument: number, volume: number }} Cell
 *   note: 0 none, 1–96, 97 off. For 0 and 97 instrument and volume are 0.
 */

/** @param {Uint8Array} audio @param {number} p @param {number} row 0–31 @returns {Cell} */
export function readRow(audio, p, row) {
  check(row, 0, PATTERN_ROWS - 1, 'row')
  const at = patternAt(p) + 2 + row * 2
  return { note: audio[at], instrument: audio[at + 1] >> 4, volume: audio[at + 1] & 15 }
}

/** All 32 rows of a pattern. @returns {Cell[]} */
export function readRows(audio, p) {
  const rows = []
  for (let r = 0; r < PATTERN_ROWS; r++) rows.push(readRow(audio, p, r))
  return rows
}

function writeCell(audio, p, row, cell) {
  const at = patternAt(p) + 2 + row * 2
  const note = cell.note
  if (note >= NOTE_FIRST && note <= NOTE_LAST) {
    audio[at] = note
    audio[at + 1] = ((cell.instrument & 15) << 4) | (cell.volume & 15)
  } else {
    audio[at] = note === NOTE_OFF ? NOTE_OFF : NOTE_NONE
    audio[at + 1] = 0
  }
}

/**
 * Give a pattern at least `rows` rows (and a speed, if it was empty). Never shortens.
 * @param {Uint8Array} audio
 * @param {number} p
 * @param {number} rows 1–32
 */
export function ensureLength(audio, p, rows) {
  const at = patternAt(p)
  if (audio[at + 1] < rows) audio[at + 1] = Math.min(PATTERN_ROWS, rows)
  if (audio[at + 1] > 0 && audio[at] === 0) audio[at] = DEFAULT_SPEED
}

/**
 * Write one row's event. A row past the end of the pattern makes the pattern longer.
 * @param {Uint8Array} audio
 * @param {number} p
 * @param {number} row 0–31
 * @param {Cell} cell
 */
export function setRow(audio, p, row, cell) {
  check(row, 0, PATTERN_ROWS - 1, 'row')
  ensureLength(audio, p, row + 1)
  writeCell(audio, p, row, cell)
}

/**
 * Change the instrument or the volume of the note on a row. Does nothing on a row
 * without a note (its instrument/volume byte must stay zero).
 * @returns {boolean} true if the row has a note
 */
export function setRowPart(audio, p, row, part, value) {
  const cell = readRow(audio, p, row)
  if (!(cell.note >= NOTE_FIRST && cell.note <= NOTE_LAST)) return false
  cell[part === 'instrument' ? 'instrument' : 'volume'] = value & 15
  writeCell(audio, p, row, cell)
  return true
}

/**
 * Set the ticks per row. An empty pattern stays empty (its speed byte must be 0).
 * @param {number} speed 1–255
 */
export function setSpeed(audio, p, speed) {
  check(speed, 1, 255, 'speed')
  const at = patternAt(p)
  if (audio[at + 1] > 0) audio[at] = speed
}

/**
 * Set the number of rows, 0–32. Rows that fall off the end are cleared; 0 empties the
 * pattern (speed 0 too); a pattern that was empty gets the default speed.
 */
export function setLength(audio, p, length) {
  check(length, 0, PATTERN_ROWS, 'length')
  const at = patternAt(p)
  for (let r = length; r < PATTERN_ROWS; r++) writeCell(audio, p, r, { note: 0, instrument: 0, volume: 0 })
  audio[at + 1] = length
  if (length === 0) audio[at] = 0
  else if (audio[at] === 0) audio[at] = DEFAULT_SPEED
}

/** Clear rows `from`…`to` (inclusive) to "no event". */
export function clearRows(audio, p, from, to) {
  const length = patternLength(audio, p)
  for (let r = Math.max(0, from); r <= Math.min(to, length - 1); r++) writeCell(audio, p, r, { note: 0, instrument: 0, volume: 0 })
}

/**
 * Insert an empty row at `row`: the rows below move down one inside the pattern's
 * length, and the last one falls off.
 */
export function insertRow(audio, p, row) {
  const length = patternLength(audio, p)
  if (row >= length) return
  for (let r = length - 1; r > row; r--) writeCell(audio, p, r, readRow(audio, p, r - 1))
  writeCell(audio, p, row, { note: 0, instrument: 0, volume: 0 })
}

/** Delete the row at `row`: the rows below move up one and the last row becomes empty. */
export function deleteRow(audio, p, row) {
  const length = patternLength(audio, p)
  if (row >= length) return
  for (let r = row; r < length - 1; r++) writeCell(audio, p, r, readRow(audio, p, r + 1))
  writeCell(audio, p, length - 1, { note: 0, instrument: 0, volume: 0 })
}

/**
 * The first note on rows `from`…`to` that cannot move by `semitones` without leaving
 * the range C-1…B-8, or null when they all can.
 * @returns {number | null}
 */
export function transposeBlocker(audio, p, from, to, semitones) {
  const length = patternLength(audio, p)
  for (let r = Math.max(0, from); r <= Math.min(to, length - 1); r++) {
    const note = readRow(audio, p, r).note
    if (note >= NOTE_FIRST && note <= NOTE_LAST && transposeNote(note, semitones) === note && semitones !== 0) return note
  }
  return null
}

/**
 * Move the notes on rows `from`…`to` by some semitones (12 = an octave). The notes move
 * together or not at all: if any of them would leave the range C-1…B-8 nothing changes
 * (moving only some would bend the melody), see transposeBlocker.
 * @returns {number} how many notes moved
 */
export function transposeRows(audio, p, from, to, semitones) {
  if (transposeBlocker(audio, p, from, to, semitones) !== null) return 0
  const length = patternLength(audio, p)
  let moved = 0
  for (let r = Math.max(0, from); r <= Math.min(to, length - 1); r++) {
    const cell = readRow(audio, p, r)
    const note = transposeNote(cell.note, semitones)
    if (note !== cell.note) {
      cell.note = note
      writeCell(audio, p, r, cell)
      moved++
    }
  }
  return moved
}

/**
 * Rows `from`…`to` as a clip for copy and paste (rows past the length read as empty).
 * @returns {Cell[]}
 */
export function copyRows(audio, p, from, to) {
  const rows = []
  for (let r = Math.max(0, from); r <= Math.min(to, PATTERN_ROWS - 1); r++) rows.push(readRow(audio, p, r))
  return rows
}

/**
 * Paste a clip starting at `row`, overwriting. The pattern grows to hold it, up to 32
 * rows; what does not fit is left out.
 * @param {Cell[]} clip
 * @returns {number} rows written
 */
export function pasteRows(audio, p, row, clip) {
  const count = Math.min(clip.length, PATTERN_ROWS - row)
  if (count <= 0) return 0
  ensureLength(audio, p, row + count)
  for (let i = 0; i < count; i++) writeCell(audio, p, row + i, clip[i])
  return count
}

/** Copy pattern `from` over pattern `to` (speed, length and rows). */
export function copyPattern(audio, from, to) {
  const a = patternAt(from)
  audio.copyWithin(patternAt(to), a, a + AUDIO.PATTERN_SIZE)
}

/** Which patterns does the order list use, and how often? @returns {number[]} count per pattern */
export function patternUses(audio) {
  const uses = new Array(PATTERN_COUNT).fill(0)
  for (let i = 0; i < ORDER_ROWS * CHANNELS; i++) {
    const p = audio[ORDER_AT + i]
    if (p < PATTERN_COUNT) uses[p]++
  }
  return uses
}

/** How long a pattern plays, in ticks (speed × length; an empty pattern plays nothing). */
export function patternTicks(audio, p) {
  const length = patternLength(audio, p)
  return length === 0 ? 0 : (patternSpeed(audio, p) || 1) * length
}

// ── order list ───────────────────────────────────────────────────────────────

/** @returns {number} pattern 0–47 or 255 (none) */
export function readOrder(audio, row, channel) {
  check(row, 0, ORDER_ROWS - 1, 'order row')
  check(channel, 0, CHANNELS - 1, 'channel')
  return audio[ORDER_AT + row * CHANNELS + channel]
}

/** @param {number} pattern 0–47, or 255 / -1 / null for none */
export function setOrder(audio, row, channel, pattern) {
  check(row, 0, ORDER_ROWS - 1, 'order row')
  check(channel, 0, CHANNELS - 1, 'channel')
  const value = pattern === null || pattern === -1 || pattern === NONE ? NONE : pattern
  if (value !== NONE) check(value, 0, PATTERN_COUNT - 1, 'pattern')
  audio[ORDER_AT + row * CHANNELS + channel] = value
}

/** The last order row that is not all "none", or −1. */
export function lastOrderRow(audio) {
  for (let r = ORDER_ROWS - 1; r >= 0; r--) {
    for (let c = 0; c < CHANNELS; c++) if (audio[ORDER_AT + r * CHANNELS + c] !== NONE) return r
  }
  return -1
}

/**
 * Song rows point at order rows, so inserting or deleting an order row moves them along
 * with the rows they point at (a pointer to the deleted row stays on the row that
 * takes its place).
 */
function shiftSongRows(audio, row, delta) {
  for (let s = 0; s < SONG_COUNT; s++) {
    const at = SONGS_AT + s * AUDIO.SONG_SIZE
    if (!songUsed(audio, s)) continue
    for (let k = 0; k < 3; k++) {
      const v = audio[at + k]
      if (v === NONE) continue
      if (delta > 0 && v >= row) audio[at + k] = Math.min(ORDER_ROWS - 1, v + 1)
      if (delta < 0 && v > row) audio[at + k] = v - 1
    }
  }
}

/** Insert an empty order row at `row`; the rows below move down and row 63 falls off. */
export function insertOrderRow(audio, row) {
  check(row, 0, ORDER_ROWS - 1, 'order row')
  const at = ORDER_AT + row * CHANNELS
  audio.copyWithin(at + CHANNELS, at, ORDER_AT + (ORDER_ROWS - 1) * CHANNELS)
  audio.fill(NONE, at, at + CHANNELS)
  shiftSongRows(audio, row, 1)
}

/** Delete order row `row`; the rows below move up and row 63 becomes empty. */
export function deleteOrderRow(audio, row) {
  check(row, 0, ORDER_ROWS - 1, 'order row')
  const at = ORDER_AT + row * CHANNELS
  const end = ORDER_AT + ORDER_ROWS * CHANNELS
  audio.copyWithin(at, at + CHANNELS, end)
  audio.fill(NONE, end - CHANNELS, end)
  shiftSongRows(audio, row, -1)
}

/** The duration of an order row in ticks: the pattern on the lowest channel that has one (03-audio.md §3). */
export function orderRowTicks(audio, row) {
  for (let c = 0; c < CHANNELS; c++) {
    const p = audio[ORDER_AT + row * CHANNELS + c]
    if (p < PATTERN_COUNT && patternLength(audio, p) > 0) return patternTicks(audio, p)
  }
  return 0
}

// ── songs ────────────────────────────────────────────────────────────────────

/** @typedef {{ start: number, end: number, loop: number | null }} Song  loop null = stop at the end */

/** @returns {Song} */
export function readSong(audio, s) {
  check(s, 0, SONG_COUNT - 1, 'song')
  const at = SONGS_AT + s * AUDIO.SONG_SIZE
  return { start: audio[at], end: audio[at + 1], loop: audio[at + 2] === NONE ? null : audio[at + 2] }
}

/** Does the song have any non-zero byte (the cart text writes only those)? */
export function songUsed(audio, s) {
  const at = SONGS_AT + s * AUDIO.SONG_SIZE
  return audio[at] !== 0 || audio[at + 1] !== 0 || audio[at + 2] !== 0
}

/**
 * Change a song. Rows are clamped to 0–63; `loop: null` stops at the end.
 * @param {Partial<Song>} changes
 */
export function setSong(audio, s, changes) {
  check(s, 0, SONG_COUNT - 1, 'song')
  const at = SONGS_AT + s * AUDIO.SONG_SIZE
  const clampRow = (v) => Math.min(ORDER_ROWS - 1, Math.max(0, Math.round(Number(v) || 0)))
  if ('start' in changes) audio[at] = clampRow(changes.start)
  if ('end' in changes) audio[at + 1] = clampRow(changes.end)
  if ('loop' in changes) audio[at + 2] = changes.loop === null || changes.loop === undefined ? NONE : clampRow(changes.loop)
  audio[at + 3] = 0
}

/** Make the song all zero again (it disappears from the cart text). */
export function clearSong(audio, s) {
  check(s, 0, SONG_COUNT - 1, 'song')
  audio.fill(0, SONGS_AT + s * AUDIO.SONG_SIZE, SONGS_AT + (s + 1) * AUDIO.SONG_SIZE)
}

/**
 * How long one pass of a song lasts in ticks, from `start` to `end` (stopping early
 * where a row has no pattern, as the sequencer does). Infinity never comes back: the
 * loop is not counted.
 */
export function songTicks(audio, s) {
  const { start, end } = readSong(audio, s)
  let ticks = 0
  for (let r = start, guard = 0; guard < ORDER_ROWS; guard++) {
    const t = orderRowTicks(audio, r)
    if (t === 0) break
    ticks += t
    if (r === end) break
    r++
    if (r >= ORDER_ROWS) break
  }
  return ticks
}

export { NOTE_NONE, NOTE_OFF }
