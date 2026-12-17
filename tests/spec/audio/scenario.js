// Generated scenarios for the sound chip: random (but deterministic) sound data and call
// scripts, and a runner that compares any chip against the reference model (model.js)
// after every tick. Used by fuzz.test.js and by the mutation check in teeth.test.js.
//
// "safe" scripts stay inside what the spec pins down unambiguously. "literal" scripts
// also exercise the readings R4–R6 listed at the top of model.js (cut patterns, direct
// song restarts, replacing an sfx with a pattern that starts with an empty row, playing
// an empty pattern, silence() on a channel with no sfx).

import assert from 'node:assert/strict'
import { AUDIO, REG, NONE, STATUS, rng, voice, registers } from './kit.js'
import { RefApu } from './model.js'

const SAFE_SFX = 24 // patterns 0–23 always start with a note

/** Fill `ram` with generated sound data. */
export function generateData(ram, r, mode) {
  ram.fill(0, AUDIO.INSTRUMENTS, 0x8000)
  ram.fill(NONE, AUDIO.ORDER, AUDIO.ORDER + AUDIO.ORDER_ROWS * 4)

  for (let i = 0; i < AUDIO.INSTRUMENT_COUNT; i++) {
    const a = AUDIO.INSTRUMENTS + i * AUDIO.INSTRUMENT_SIZE
    ram[a] = r.int(6)
    ram[a + 1] = r.pick([0, 0, 1, 2, 3, 5, 9, 20])
    ram[a + 2] = r.pick([0, 0, 1, 2, 4, 7, 12, 30])
    ram[a + 3] = r.int(16)
    ram[a + 4] = r.pick([0, 0, 1, 2, 4, 8, 15, 40])
    ram[a + 5] = r.pick([0, 0, 0, 3, 8, 20, 60])
    ram[a + 6] = r.pick([0, 1, 4, 7, 16, 33, 200])
    ram[a + 7] = r.pick([0, 0, 0, 1, -1, 4, -6, 15, -20]) & 0xff
  }

  const duration = []
  for (let p = 0; p < AUDIO.PATTERN_COUNT; p++) {
    const a = AUDIO.PATTERNS + p * AUDIO.PATTERN_SIZE
    const speed = r.pick([0, 1, 1, 2, 2, 3, 4, 6])
    let length = r.chance(0.1) ? r.range(9, 32) : r.range(1, 8)
    ram[a] = speed
    // every row gets data, even beyond the length: those must be ignored
    for (let row = 0; row < AUDIO.PATTERN_ROWS; row++) {
      const kind = r.int(100)
      if (kind < 45) continue
      if (kind < 60) {
        ram[a + 2 + row * 2] = AUDIO.NOTE_OFF
        ram[a + 3 + row * 2] = r.int(256)
      } else {
        ram[a + 2 + row * 2] = r.range(1, 96)
        ram[a + 3 + row * 2] = r.int(256)
      }
    }
    if (p < SAFE_SFX) {
      ram[a + 2] = r.range(1, 96)
      ram[a + 3] = r.int(256)
    } else if (p >= 44) {
      length = 0 // four empty patterns
    }
    ram[a + 1] = length
    duration[p] = (speed || 1) * length
  }

  for (let row = 0; row < 32; row++) {
    const entries = [0, 1, 2, 3].map(() => (r.chance(0.35) ? NONE : r.int(AUDIO.PATTERN_COUNT)))
    if (r.chance(0.08)) entries.fill(NONE)
    if (mode === 'safe') {
      // no cut patterns: nothing may outlast the lead
      const lead = entries.find((p) => p !== NONE && duration[p] > 0)
      if (lead !== undefined) {
        for (let ch = 0; ch < 4; ch++) {
          if (entries[ch] !== NONE && duration[entries[ch]] > duration[lead]) entries[ch] = NONE
        }
      }
    }
    for (let ch = 0; ch < 4; ch++) ram[AUDIO.ORDER + row * 4 + ch] = entries[ch]
  }

  for (let s = 0; s < AUDIO.SONG_COUNT; s++) {
    const start = r.int(26)
    const end = start + r.int(5)
    const a = AUDIO.SONGS + s * AUDIO.SONG_SIZE
    ram[a] = start
    ram[a + 1] = end
    ram[a + 2] = r.chance(0.25) ? NONE : r.range(Math.max(0, start - 3), end)
    ram[a + 3] = 0
  }
}

/**
 * Choose the calls to make before the next tick. `model` is consulted only to keep
 * "safe" scripts away from the ambiguous cases.
 * @returns {[string, ...number[]][]}
 */
export function chooseCalls(r, mode, model) {
  const calls = []
  const safe = mode === 'safe'
  if (r.chance(0.07)) {
    const p = safe ? r.int(SAFE_SFX) : r.int(AUDIO.PATTERN_COUNT)
    calls.push(['play', p, r.chance(0.5) ? -1 : r.int(4)])
  }
  if (r.chance(0.01)) calls.push(['play', r.pick([-1, 48, 99, 255, -7]), r.pick([-1, 0, 3])])
  if (r.chance(0.01)) calls.push(['play', r.int(SAFE_SFX), r.pick([4, 7, -2, 100])])
  if (r.chance(0.03)) {
    const ch = r.int(4)
    if (!safe || model.sfxBusy(ch)) calls.push(['silence', ch])
  }
  if (r.chance(0.01)) {
    if (!safe || !model.songPlaying) calls.push(['silence', -1])
  }
  if (r.chance(0.005)) calls.push(['silence', r.pick([4, 9, -2])])
  if (r.chance(0.02)) {
    if (safe) calls.push(['music', -1])
    calls.push(['music', r.int(8)])
  }
  if (r.chance(0.006)) calls.push(['music', r.pick([-1, -1, 8, 200, -3])])
  if (r.chance(0.002)) calls.push(['reset'])
  return calls
}

/**
 * voices[].freq may be the exact frequency or the rounded mirror value (the spec does
 * not say which). Above the mirror's range that means the saturated 65535 (reading R7
 * in model.js) or the exact value to within what two pow() implementations can differ.
 */
function sameVoiceFreq(got, exact) {
  if (got === exact) return true // also covers an overflowed, infinite frequency
  if (exact >= 65535.5 && got === 65535) return true
  return Math.abs(got - exact) <= 0.5 + 1e-3 + (exact >= 65000 ? exact * 1e-9 : 0)
}

function describe(call) {
  const [name, ...args] = call
  return `${name}(${args.join(', ')})`
}

/**
 * Run one generated scenario on a chip of class `Chip` and on the model, and compare
 * after every tick. Throws an AssertionError describing the first difference.
 * @param {{Chip: Function, seed: number, mode: 'safe' | 'literal', tickCount: number, check: 'mirror' | 'voices' | 'both', render?: boolean}} o
 * @returns {number} how many comparisons were made
 */
export function runScenario({ Chip, seed, mode, tickCount, check, render = false }) {
  const r = rng(seed)
  const ram = new Uint8Array(65536)
  generateData(ram, r, mode)
  const modelRam = ram.slice()
  const apu = new Chip(ram)
  apu.reset()
  const model = new RefApu(modelRam)
  const history = []
  const buffer = new Float32Array(800)
  let comparisons = 0

  const fail = (t, what, want, got) => {
    assert.fail(
      `seed ${seed} (${mode}), tick ${t}: ${what}: expected ${want}, got ${got}\n` +
        `  recent calls: ${history.slice(-12).join('; ') || '(none)'}\n` +
        `  model registers: ${registers(modelRam).join(' ')}\n` +
        `  chip registers:  ${registers(ram).join(' ')}`
    )
  }

  for (let t = 0; t < tickCount; t++) {
    for (const call of chooseCalls(r, mode, model)) {
      history.push(`t${t} ${describe(call)}`)
      const [name, ...args] = call
      apu[name](...args)
      model[name](...args)
    }
    apu.tick()
    model.tick()
    if (render) apu.render(buffer, 48000)

    if (check !== 'voices') {
      const names = ['wave', 'level', 'freq lo', 'freq hi', 'pattern', 'row', 'instrument', 'flags']
      for (let ch = 0; ch < 4; ch++) {
        const m = STATUS + 8 * ch
        for (let b = 0; b < 8; b++) {
          if (b === 2 || b === 3) continue
          if ((b === 0 || b === 6) && !model.everTriggered(ch)) continue
          if (ram[m + b] !== modelRam[m + b]) fail(t, `channel ${ch} mirror byte ${b} (${names[b]})`, modelRam[m + b], ram[m + b])
        }
        if (!model.freqUncertain(ch)) {
          const got = ram[m + 2] | (ram[m + 3] << 8)
          // rounded, and 65535 for anything that does not fit 16 bits (reading R7 in model.js)
          const exact = Math.min(model.exactFreq(ch), 65535)
          if (Math.abs(got - exact) > 0.5 + 1e-3) fail(t, `channel ${ch} mirror frequency`, `${exact.toFixed(3)} Hz rounded`, got)
        }
        comparisons++
      }
      if (ram[REG.MUSIC_SONG] !== modelRam[REG.MUSIC_SONG]) fail(t, 'MUSIC_SONG', modelRam[REG.MUSIC_SONG], ram[REG.MUSIC_SONG])
      if (model.songPlaying && ram[REG.MUSIC_ROW] !== modelRam[REG.MUSIC_ROW]) fail(t, 'MUSIC_ROW', modelRam[REG.MUSIC_ROW], ram[REG.MUSIC_ROW])
    }

    if (check !== 'mirror') {
      const want = model.voices
      for (let ch = 0; ch < 4; ch++) {
        const got = voice(apu, ch)
        const w = want[ch]
        if (got.active !== w.active) fail(t, `voices[${ch}].active`, w.active, got.active)
        if (!w.active) {
          if (got.level !== 0) fail(t, `voices[${ch}].level of an inactive voice`, 0, got.level)
          continue
        }
        for (const key of ['note', 'instrument', 'volume', 'age', 'released', 'level']) {
          if (got[key] !== w[key]) fail(t, `voices[${ch}].${key}`, w[key], got[key])
        }
        if (!model.freqUncertain(ch) && !sameVoiceFreq(got.freq, w.freq)) {
          fail(t, `voices[${ch}].freq`, `${w.freq.toFixed(3)} Hz`, got.freq)
        }
        comparisons++
      }
    }
  }
  return comparisons
}
