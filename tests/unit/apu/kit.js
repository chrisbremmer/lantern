// Helpers for the APU unit tests: build sound data by writing bytes into RAM, then
// read the status mirror back. Deliberately independent of src/machine/apu.js internals.
import { Apu } from '../../../src/machine/apu.js'
import { AUDIO, REG } from '../../../src/spec/memory.js'

/** A fresh 64 KB of RAM with an empty order list (all 0xFF, like an empty cart) and an Apu on it. */
export function chip() {
  const ram = new Uint8Array(65536)
  ram.fill(AUDIO.NONE, AUDIO.ORDER, AUDIO.ORDER + AUDIO.ORDER_ROWS * 4)
  const apu = new Apu(ram)
  return { ram, apu }
}

/** Write instrument `i`. Defaults: square wave, instant attack, full sustain, instant release. */
export function instrument(ram, i, f = {}) {
  const at = AUDIO.INSTRUMENTS + i * AUDIO.INSTRUMENT_SIZE
  ram[at] = f.wave ?? 2
  ram[at + 1] = f.attack ?? 0
  ram[at + 2] = f.decay ?? 0
  ram[at + 3] = f.sustain ?? 15
  ram[at + 4] = f.release ?? 0
  ram[at + 5] = f.vibrato ?? 0
  ram[at + 6] = f.vibspeed ?? 0
  ram[at + 7] = (f.sweep ?? 0) & 0xff
}

export const OFF = 'off'

/**
 * Write pattern `p`. `rows` is a list of: null (no event), OFF, or [note, instrument, volume].
 * The length byte is rows.length unless `length` is given.
 */
export function pattern(ram, p, speed, rows, length = rows.length) {
  const at = AUDIO.PATTERNS + p * AUDIO.PATTERN_SIZE
  ram.fill(0, at, at + AUDIO.PATTERN_SIZE)
  ram[at] = speed
  ram[at + 1] = length
  rows.forEach((row, r) => {
    if (row === null) return
    if (row === OFF) {
      ram[at + 2 + r * 2] = AUDIO.NOTE_OFF
      return
    }
    const [note, inst = 0, volume = 15] = row
    ram[at + 2 + r * 2] = note
    ram[at + 3 + r * 2] = (inst << 4) | volume
  })
}

/** Write order row `row`: four pattern numbers, null = none. */
export function order(ram, row, patterns) {
  for (let ch = 0; ch < 4; ch++) ram[AUDIO.ORDER + row * 4 + ch] = patterns[ch] ?? AUDIO.NONE
}

/** Write song `s`. loop = null means stop at the end. */
export function song(ram, s, start, end, loop) {
  const at = AUDIO.SONGS + s * AUDIO.SONG_SIZE
  ram[at] = start
  ram[at + 1] = end
  ram[at + 2] = loop ?? AUDIO.NONE
  ram[at + 3] = 0
}

/** Decode one channel of the status mirror. */
export function status(ram, ch) {
  const at = REG.APU_STATUS + ch * 8
  return {
    wave: ram[at],
    level: ram[at + 1],
    freq: ram[at + 2] | (ram[at + 3] << 8),
    pattern: ram[at + 4],
    row: ram[at + 5],
    instrument: ram[at + 6],
    active: (ram[at + 7] & 1) === 1,
    sfx: (ram[at + 7] & 2) === 2,
  }
}

/** Tick `n` times and collect one field of one channel's mirror after each tick. */
export function collect(apu, ram, ch, field, n) {
  const seen = []
  for (let i = 0; i < n; i++) {
    apu.tick()
    seen.push(status(ram, ch)[field])
  }
  return seen
}

export function ticks(apu, n) {
  for (let i = 0; i < n; i++) apu.tick()
}

/** Frequency of a pitch given in 1/16 semitones above C-1, as the spec defines it. */
export function hz(sixteenths) {
  return 32.7032 * 2 ** (sixteenths / 192)
}

export const NOTE = { C1: 1, C3: 25, G3: 32, C4: 37, A4: 46, C5: 49, A5: 58, B8: 96 }
