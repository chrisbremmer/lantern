// Notes for the sound tool: names, numbers, pitches and the computer keyboard laid out
// as a piano. No DOM; tested in tests/unit/web/tool-sound/notes.test.js.
//
// Numbering (docs/spec/03-audio.md §1, 06-cart.md §1): 0 = no event, 1 = C-1,
// 13 = C-2, 46 = A-4 (440 Hz), 96 = B-8, 97 = note-off.

export const NOTE_NONE = 0
export const NOTE_FIRST = 1
export const NOTE_LAST = 96
export const NOTE_OFF = 97
export const OCTAVE_MIN = 1
export const OCTAVE_MAX = 8

/** Semitone names as the cart text writes them (06-cart.md §1). */
export const SEMITONE_NAMES = Object.freeze(['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'])

/** Which semitones are the black keys of a piano. */
export const BLACK_KEYS = Object.freeze([false, true, false, true, false, false, true, false, true, false, true, false])

/**
 * The note number for an octave (1–8) and semitone (0–11).
 * @param {number} octave
 * @param {number} semitone
 * @returns {number} 1–96, or 0 when that is not a note Lantern has
 */
export function noteNumber(octave, semitone) {
  const n = (octave - 1) * 12 + semitone + 1
  return Number.isInteger(n) && n >= NOTE_FIRST && n <= NOTE_LAST ? n : NOTE_NONE
}

/** @param {number} note 1–96 @returns {number} octave 1–8 */
export function octaveOf(note) {
  return Math.floor((note - 1) / 12) + 1
}

/** @param {number} note 1–96 @returns {number} semitone 0–11 */
export function semitoneOf(note) {
  return (note - 1) % 12
}

/**
 * The name of a note byte as the tracker shows it: "C-4", "F#3", "off", "..." for no
 * event, and "???" for a byte that is not a note (it cannot be in a valid cart).
 * @param {number} note
 * @returns {string}
 */
export function noteName(note) {
  if (note === NOTE_NONE) return '...'
  if (note === NOTE_OFF) return 'off'
  if (!(note >= NOTE_FIRST && note <= NOTE_LAST)) return '???'
  return SEMITONE_NAMES[semitoneOf(note)] + octaveOf(note)
}

/**
 * Read a note name: "C-4", "F#3", "off", "..." (also lower-case letters, "C4", "Db4").
 * @param {string} text
 * @returns {number | null} the note byte, or null when it is not a note
 */
export function parseNote(text) {
  const t = String(text).trim()
  if (t === '...' || t === '') return NOTE_NONE
  if (t.toLowerCase() === 'off') return NOTE_OFF
  const m = /^([A-Ga-g])([-#b]?)([1-8])$/.exec(t)
  if (!m) return null
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()]
  const shift = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0
  const semitone = base + shift
  // E#, B#, Cb and Fb are not written in the cart format; treat them as not notes.
  if (semitone < 0 || semitone > 11 || (shift !== 0 && !BLACK_KEYS[semitone])) return null
  const n = noteNumber(Number(m[3]), semitone)
  return n === NOTE_NONE ? null : n
}

/**
 * Frequency of a note in Hz with no sweep and no vibrato: f = 32.7032 × 2^(p / 192),
 * p = (note − 1) × 16 (03-audio.md §2).
 * @param {number} note 1–96
 * @returns {number}
 */
export function noteFrequency(note) {
  return 32.7032 * Math.pow(2, ((note - 1) * 16) / 192)
}

/**
 * A note moved by some semitones. A pitch that would leave 1–96 stays where it is, so a
 * transposed phrase keeps its shape or does not move; "no event" and note-off never move.
 * @param {number} note
 * @param {number} semitones
 * @returns {number}
 */
export function transposeNote(note, semitones) {
  if (!(note >= NOTE_FIRST && note <= NOTE_LAST)) return note
  const moved = note + semitones
  return moved >= NOTE_FIRST && moved <= NOTE_LAST ? moved : note
}

/**
 * The computer keyboard as a two-row piano, by `KeyboardEvent.code` so it works on
 * every layout. Bottom row: Z S X D C V G B H N J M (C to B of the chosen octave), then
 * , L . ; / (C to E above). Top row: Q 2 W 3 E R 5 T 6 Y 7 U (an octave up), then
 * I 9 O 0 P. Values are semitones above C of the chosen octave.
 */
export const PIANO_KEYS = Object.freeze({
  KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8, KeyN: 9, KeyJ: 10, KeyM: 11,
  Comma: 12, KeyL: 13, Period: 14, Semicolon: 15, Slash: 16,
  KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19, Digit6: 20, KeyY: 21, Digit7: 22, KeyU: 23,
  KeyI: 24, Digit9: 25, KeyO: 26, Digit0: 27, KeyP: 28,
})

/** The key that enters a note-off in the tracker. */
export const NOTE_OFF_CODE = 'Digit1'

/**
 * The note a piano key plays at an octave, or 0 when the key is not a piano key or
 * the note would be above B-8.
 * @param {string} code  KeyboardEvent.code
 * @param {number} octave 1–8: the octave of the bottom row
 * @returns {number}
 */
export function noteForKey(code, octave) {
  const semis = PIANO_KEYS[code]
  if (semis === undefined) return NOTE_NONE
  const n = (octave - 1) * 12 + semis + 1
  return n >= NOTE_FIRST && n <= NOTE_LAST ? n : NOTE_NONE
}

/**
 * The label of the computer key that plays each semitone above C of the octave, for
 * the on-screen piano (the bottom row's key where there is one).
 * @param {number} semis 0–28
 * @returns {string}
 */
export function keyLabelFor(semis) {
  for (const [code, s] of Object.entries(PIANO_KEYS)) {
    if (s === semis) return codeLabel(code)
  }
  return ''
}

/** "KeyZ" → "Z", "Digit2" → "2", "Comma" → ",". */
export function codeLabel(code) {
  if (code.startsWith('Key')) return code.slice(3)
  if (code.startsWith('Digit')) return code.slice(5)
  return { Comma: ',', Period: '.', Semicolon: ';', Slash: '/' }[code] ?? code
}
