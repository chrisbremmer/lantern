// Helpers for the black-box sound chip tests: build sound data in RAM at the documented
// addresses, drive an Apu, and read the status mirror back.
//
// These tests never look inside src/machine/apu.js. Set LANTERN_AUDIO_SELFTEST=1 to run
// every test against the reference model in model.js instead of the real chip; that
// checks the tests against themselves and must always pass:
//
//   LANTERN_AUDIO_SELFTEST=1 node --test "tests/spec/audio/*.test.js"
//
// LANTERN_AUDIO_MUTANT=<n> substitutes the n-th deliberately broken chip of mutants.js,
// to see which tests notice it (teeth.test.js does this for the generated scenarios).

import assert from 'node:assert/strict'
import { AUDIO, REG } from '../../../src/spec/memory.js'
import { RefApu } from './model.js'
import { MUTANTS } from './mutants.js'

const env = globalThis.process?.env ?? {}
export const SELFTEST = env.LANTERN_AUDIO_SELFTEST === '1'
const mutant = env.LANTERN_AUDIO_MUTANT === undefined ? null : MUTANTS[Number(env.LANTERN_AUDIO_MUTANT)]
if (env.LANTERN_AUDIO_MUTANT !== undefined && !mutant) {
  throw new Error(`LANTERN_AUDIO_MUTANT must be 0–${MUTANTS.length - 1}`)
}

/** True when the chip under test is the real one from src/machine/apu.js. */
export const REAL = !SELFTEST && !mutant

/** The chip under test. */
export const Apu = mutant ? mutant.Chip : SELFTEST ? RefApu : (await import('../../../src/machine/apu.js')).Apu

export { AUDIO, REG }
export const STATUS = REG.APU_STATUS
export const NONE = AUDIO.NONE
export const OFF = 'off'

const SEMITONE = { 'C-': 0, 'C#': 1, 'D-': 2, 'D#': 3, 'E-': 4, 'F-': 5, 'F#': 6, 'G-': 7, 'G#': 8, 'A-': 9, 'A#': 10, 'B-': 11 }

/** Note number for a name such as 'C-1' (1), 'A-4' (46) or 'B-8' (96). */
export function N(name) {
  const semi = SEMITONE[name.slice(0, 2)]
  const octave = Number(name.slice(2))
  assert.ok(semi !== undefined && octave >= 1 && octave <= 8, `bad note name ${name}`)
  return 1 + (octave - 1) * 12 + semi
}

/**
 * A blank 64 KB RAM with the order list set to "none", as in an empty cart
 * (06-cart.md), plus a freshly reset chip attached to it.
 */
export function makeChip() {
  const ram = new Uint8Array(65536)
  ram.fill(NONE, AUDIO.ORDER, AUDIO.ORDER + AUDIO.ORDER_ROWS * 4)
  const apu = new Apu(ram)
  apu.reset()
  return { ram, apu }
}

/** Write instrument `i`. Unnamed fields default to: square, instant, full sustain, no release. */
export function instrument(ram, i, f = {}) {
  assert.ok(i >= 0 && i < AUDIO.INSTRUMENT_COUNT)
  const a = AUDIO.INSTRUMENTS + i * AUDIO.INSTRUMENT_SIZE
  ram[a] = f.wave ?? 2
  ram[a + 1] = f.attack ?? 0
  ram[a + 2] = f.decay ?? 0
  ram[a + 3] = f.sustain ?? 15
  ram[a + 4] = f.release ?? 0
  ram[a + 5] = f.vibrato ?? 0
  ram[a + 6] = f.vibspeed ?? 0
  ram[a + 7] = (f.sweep ?? 0) & 0xff
}

/** Read instrument `i` back as an object (sweep signed). */
export function readInstrument(ram, i) {
  const a = AUDIO.INSTRUMENTS + i * AUDIO.INSTRUMENT_SIZE
  return {
    wave: ram[a],
    attack: ram[a + 1],
    decay: ram[a + 2],
    sustain: ram[a + 3],
    release: ram[a + 4],
    vibrato: ram[a + 5],
    vibspeed: ram[a + 6],
    sweep: (ram[a + 7] << 24) >> 24,
  }
}

/**
 * Write pattern `p`. Each row is null (no event), OFF, or [note, instrument, volume].
 * The pattern's length is rows.length unless `length` says otherwise.
 */
export function pattern(ram, p, speed, rows, length = rows.length) {
  assert.ok(p >= 0 && p < AUDIO.PATTERN_COUNT)
  assert.ok(rows.length <= AUDIO.PATTERN_ROWS)
  const a = AUDIO.PATTERNS + p * AUDIO.PATTERN_SIZE
  ram.fill(0, a, a + AUDIO.PATTERN_SIZE)
  ram[a] = speed
  ram[a + 1] = length
  rows.forEach((row, r) => {
    if (row === null) return
    if (row === OFF) {
      ram[a + 2 + r * 2] = AUDIO.NOTE_OFF
      return
    }
    const [note, ins = 0, vol = 15] = row
    ram[a + 2 + r * 2] = note
    ram[a + 3 + r * 2] = ((ins & 15) << 4) | (vol & 15)
  })
}

/** Write order row `row`: four pattern numbers, null for "none". */
export function order(ram, row, entries) {
  assert.ok(row >= 0 && row < AUDIO.ORDER_ROWS)
  for (let ch = 0; ch < 4; ch++) ram[AUDIO.ORDER + row * 4 + ch] = entries[ch] ?? NONE
}

/** Write song `s`. loop = null means "stop at the end". */
export function song(ram, s, start, end, loop = null) {
  assert.ok(s >= 0 && s < AUDIO.SONG_COUNT)
  const a = AUDIO.SONGS + s * AUDIO.SONG_SIZE
  ram[a] = start
  ram[a + 1] = end
  ram[a + 2] = loop ?? NONE
  ram[a + 3] = 0
}

/** Decode the status mirror of one channel. */
export function status(ram, ch) {
  const m = STATUS + 8 * ch
  return {
    wave: ram[m],
    level: ram[m + 1],
    freq: ram[m + 2] | (ram[m + 3] << 8),
    pattern: ram[m + 4],
    row: ram[m + 5],
    instrument: ram[m + 6],
    active: (ram[m + 7] & 1) === 1,
    sfx: (ram[m + 7] & 2) === 2,
    flags: ram[m + 7],
  }
}

/** The raw 34 bytes the chip owns: the 4 × 8 status mirror, MUSIC_SONG and MUSIC_ROW. */
export function registers(ram) {
  return Array.from(ram.subarray(STATUS, REG.MUSIC_ROW + 1))
}

/** Assert some fields of one channel's mirror. `where` names the moment for messages. */
export function expectStatus(ram, ch, want, where = '') {
  const got = status(ram, ch)
  for (const key of Object.keys(want)) {
    assert.equal(got[key], want[key], `channel ${ch} mirror ${key} ${where}`.trimEnd())
  }
}

/** Run n sequencer ticks. */
export function ticks(apu, n) {
  for (let i = 0; i < n; i++) apu.tick()
}

/**
 * Assert that a reported frequency is the rounding of the exact one. A margin of
 * 0.001 Hz allows for an implementation that does not use the host's pow().
 */
export function expectFreq(actual, exact, where = '') {
  assert.ok(
    Math.abs(actual - exact) <= 0.5 + 1e-3,
    `frequency ${where}: expected ${exact.toFixed(3)} Hz rounded, got ${actual}`
  )
}

/** A voice entry, coerced to plain types so 0/1 and booleans compare alike. */
export function voice(apu, ch) {
  const v = apu.voices[ch]
  return {
    active: Boolean(v.active),
    note: v.note,
    instrument: v.instrument,
    volume: v.volume,
    age: v.age,
    released: Boolean(v.released),
    level: v.level,
    freq: v.freq,
  }
}

/** Deterministic pseudo-random numbers for generated cases (xorshift32). */
export function rng(seed) {
  let x = seed >>> 0 || 1
  const next = () => {
    x ^= x << 13
    x >>>= 0
    x ^= x >>> 17
    x ^= x << 5
    x >>>= 0
    return x
  }
  return {
    /** integer in [0, n) */
    int: (n) => next() % n,
    /** integer in [lo, hi] */
    range: (lo, hi) => lo + (next() % (hi - lo + 1)),
    /** true with probability p */
    chance: (p) => next() / 0x100000000 < p,
    pick: (list) => list[next() % list.length],
  }
}
