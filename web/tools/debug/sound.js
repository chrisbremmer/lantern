// The four sound channels as the machine mirrors them into RAM every tick
// (03-audio.md §3 "Status mirror", 0x7160 + 8 × channel). No DOM.

import { REG } from '../../../src/spec/memory.js'

export const WAVE_NAMES = Object.freeze(['pulse 12.5%', 'pulse 25%', 'square', 'triangle', 'saw', 'noise'])
const NOTE_NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-']

/**
 * Tracker name of a note number: 1 = C-1, 46 = A-4, 96 = B-8.
 * @param {number} note 1–96
 */
export function noteName(note) {
  if (!(note >= 1 && note <= 96)) return '---'
  const i = note - 1
  return NOTE_NAMES[i % 12] + (Math.floor(i / 12) + 1)
}

/**
 * The note nearest to a frequency (A-4 = 46 = 440 Hz), and how far off it is.
 * @param {number} hz
 * @returns {{ note: number, cents: number } | null}
 */
export function nearestNote(hz) {
  if (!(hz > 0)) return null
  const exact = 46 + 12 * Math.log2(hz / 440)
  const note = Math.round(exact)
  if (note < 1 || note > 96) return null
  return { note, cents: Math.round((exact - note) * 100) }
}

/**
 * @typedef {object} ChannelStatus
 * @property {number} channel
 * @property {boolean} active
 * @property {boolean} sfx       the channel's sound-effect slot is busy
 * @property {number} wave
 * @property {string} waveName
 * @property {number} level     0–255
 * @property {number} freq      Hz
 * @property {string} note      nearest note, e.g. "A-4" ("---" when silent)
 * @property {number | null} pattern
 * @property {number} row
 * @property {number} instrument
 */

/**
 * @param {Uint8Array} ram
 * @param {number} channel 0–3
 * @returns {ChannelStatus}
 */
export function channelStatus(ram, channel) {
  const base = REG.APU_STATUS + channel * 8
  const flags = ram[base + 7]
  const freq = ram[base + 2] | (ram[base + 3] << 8)
  const wave = ram[base]
  const pattern = ram[base + 4]
  const near = nearestNote(freq)
  return {
    channel,
    active: (flags & 1) !== 0,
    sfx: (flags & 2) !== 0,
    wave,
    waveName: WAVE_NAMES[wave] ?? `wave ${wave}`,
    level: ram[base + 1],
    freq,
    note: near && (flags & 1) ? noteName(near.note) : '---',
    pattern: pattern === 0xff ? null : pattern,
    row: ram[base + 5],
    instrument: ram[base + 6],
  }
}

/**
 * The song that is playing.
 * @param {Uint8Array} ram
 * @returns {{ song: number | null, row: number }}
 */
export function musicStatus(ram) {
  const song = ram[REG.MUSIC_SONG]
  return { song: song === 0xff ? null : song, row: ram[REG.MUSIC_ROW] }
}
