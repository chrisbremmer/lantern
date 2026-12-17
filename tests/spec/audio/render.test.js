// 03-audio.md §5: the synthesiser. Exact samples are not part of the contract, so
// these tests look at properties: buffer handling, silence, range, the fundamental of
// each waveform, duty cycles, amplitude, phase continuity and the character of noise.

import test from 'node:test'
import assert from 'node:assert/strict'
import { Apu, makeChip, instrument, pattern, order, song, status, ticks, rng, N, OFF, NONE, AUDIO } from './kit.js'
import { generateData, chooseCalls } from './scenario.js'
import { RefApu } from './model.js'

const WAVES = ['pulse 12.5%', 'pulse 25%', 'square', 'triangle', 'saw', 'noise']

/** A chip holding one very long note on channel 0 (not yet ticked). */
function sustained(wave, noteName, { volume = 15, sustain = 15, channel = 0, ...more } = {}) {
  const chip = makeChip()
  instrument(chip.ram, 1, { wave, attack: 0, decay: 0, sustain, release: 0, ...more })
  const rows = Array.from({ length: 32 }, () => null)
  rows[0] = [N(noteName), 1, volume]
  pattern(chip.ram, 0, 255, rows)
  chip.apu.play(0, channel)
  return chip
}

/** Run `tickCount` ticks, rendering one buffer per tick as a host would; returns all samples. */
function record(apu, tickCount, sampleRate = 44100) {
  const perTick = sampleRate / 60
  const out = new Float32Array(Math.round(perTick * tickCount))
  let done = 0
  for (let t = 0; t < tickCount; t++) {
    apu.tick()
    const end = Math.round(perTick * (t + 1))
    apu.render(out.subarray(done, end), sampleRate)
    done = end
  }
  return out
}

/** Upward zero crossings. */
function risingCrossings(x, from = 1, to = x.length) {
  let n = 0
  for (let i = Math.max(1, from); i < to; i++) if (x[i - 1] < 0 && x[i] >= 0) n++
  return n
}

function peak(x, from = 0, to = x.length) {
  let m = 0
  for (let i = from; i < to; i++) m = Math.max(m, Math.abs(x[i]))
  return m
}

function assertInRange(x, where) {
  for (let i = 0; i < x.length; i++) {
    if (!(x[i] >= -1.0001 && x[i] <= 1.0001)) assert.fail(`sample ${i} ${where} is ${x[i]}: outside −1 … 1`)
  }
}

// ---- buffer handling ----------------------------------------------------------------

test('render fills exactly the buffer it is given, whatever its length', () => {
  for (const length of [0, 1, 2, 3, 100, 735, 800, 4096, 44100]) {
    const { apu } = sustained(2, 'A-4')
    apu.tick()
    const out = new Float32Array(length).fill(9)
    apu.render(out, 44100)
    assert.equal(out.length, length)
    for (let i = 0; i < length; i++) {
      if (!(Math.abs(out[i]) <= 1.0001)) assert.fail(`length ${length}: sample ${i} is ${out[i]} (the buffer was pre-filled with 9)`)
    }
  }
})

test('render writes only inside the view it was given', () => {
  const { apu } = sustained(3, 'A-4')
  apu.tick()
  const backing = new Float32Array(1000).fill(9)
  apu.render(backing.subarray(100, 400), 44100)
  for (let i = 0; i < 1000; i++) {
    if (i >= 100 && i < 400) assert.ok(Math.abs(backing[i]) <= 1.0001, `sample ${i} inside the view was not written`)
    else assert.equal(backing[i], 9, `sample ${i} outside the view was overwritten`)
  }
})

test('an idle chip renders silence and overwrites what was in the buffer', () => {
  const { ram, apu } = makeChip()
  const out = new Float32Array(735).fill(0.5)
  apu.render(out, 44100) // before any tick
  assert.ok(out.every((s) => s === 0), 'before the first tick')
  // sound data present but nothing started
  instrument(ram, 0, { sustain: 15 })
  pattern(ram, 0, 4, [[N('A-4'), 0, 15], null])
  order(ram, 0, [0, 0, 0, 0])
  song(ram, 0, 0, 0, 0)
  for (let t = 0; t < 10; t++) {
    apu.tick()
    out.fill(-0.5)
    apu.render(out, 44100)
    assert.ok(out.every((s) => s === 0), `tick ${t}`)
  }
})

test('a voice at level 0 is silent', () => {
  // volume 0, and a decay to sustain 0
  const quiet = sustained(2, 'A-4', { volume: 0 })
  const x = record(quiet.apu, 10)
  assert.ok(peak(x) < 1e-6, `volume 0 rendered a peak of ${peak(x)}`)
  const faded = sustained(2, 'A-4', { sustain: 0, decay: 3 })
  const y = record(faded.apu, 20)
  assert.ok(peak(y, 0, 735 * 2) > 0.1, 'the start of the note is audible')
  assert.ok(peak(y, 735 * 6) < 1e-6, 'after the decay to sustain 0 the output is silent')
})

test('the output returns to exact silence after the voices have died', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { wave: 4, sustain: 15, release: 3 })
  pattern(ram, 0, 2, [[N('A-4'), 0, 15], [N('C-5'), 0, 15]])
  for (let ch = 0; ch < 4; ch++) apu.play(0, ch)
  const x = record(apu, 6) // 4 ticks of pattern, release until tick 6
  assert.ok(peak(x, 0, 735 * 3) > 0.5)
  for (let ch = 0; ch < 4; ch++) assert.equal(status(ram, ch).active, true)
  apu.tick() // tick 6: inactive
  for (let ch = 0; ch < 4; ch++) assert.equal(status(ram, ch).active, false)
  const out = new Float32Array(735)
  apu.render(out, 44100) // may still hold the ramp down to 0
  for (let t = 0; t < 5; t++) {
    apu.tick()
    out.fill(0.25)
    apu.render(out, 44100)
    assert.ok(out.every((s) => s === 0), `buffer ${t} after the voices died is not silent`)
  }
})

// ---- range and amplitude --------------------------------------------------------------

test('four full-level voices stay within −1 … 1 and use the range', () => {
  for (const wave of [0, 1, 2, 3, 4, 5]) {
    const { ram, apu } = makeChip()
    instrument(ram, 0, { wave, sustain: 15 })
    const notes = ['C-3', 'E-3', 'G-3', 'A#3']
    notes.forEach((name, ch) => {
      const rows = Array.from({ length: 32 }, () => null)
      rows[0] = [N(name), 0, 15]
      pattern(ram, ch, 255, rows)
      apu.play(ch, ch)
    })
    const x = record(apu, 60)
    assertInRange(x, `with four ${WAVES[wave]} voices`)
    assert.ok(peak(x) > 0.6, `four ${WAVES[wave]} voices only reach ${peak(x).toFixed(3)}`)
  }
})

test('four identical square voices add up to full scale', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { wave: 2, sustain: 15 })
  const rows = Array.from({ length: 32 }, () => null)
  rows[0] = [N('A-3'), 0, 15]
  pattern(ram, 0, 255, rows)
  for (let ch = 0; ch < 4; ch++) apu.play(0, ch)
  const x = record(apu, 30)
  assertInRange(x, 'with four identical squares')
  assert.ok(peak(x, 735 * 2) > 0.9, `peak ${peak(x, 735 * 2).toFixed(3)}, expected about 4 × 0.25`)
})

// "Each active voice contributes wave(phase) × (level / 255) × 0.25", with every wave
// spanning −1 … 1. One test per waveform so that each stands or falls on its own.
for (const wave of [0, 1, 2, 3, 4, 5]) {
  test(`${WAVES[wave]}: one voice peaks at about 0.25 × level / 255`, () => {
    // level 255
    let x = record(sustained(wave, 'A-3').apu, 30)
    let p = peak(x, 735 * 2)
    assert.ok(p > 0.2 && p < 0.26, `${WAVES[wave]} at level 255 peaks at ${p.toFixed(4)}, expected about 0.25`)
    // volume 5 → level 85 → about 0.083
    x = record(sustained(wave, 'A-3', { volume: 5 }).apu, 30)
    p = peak(x, 735 * 2)
    assert.ok(p > 0.066 && p < 0.088, `${WAVES[wave]} at level 85 peaks at ${p.toFixed(4)}, expected about 0.083`)
    // sustain 8 → env 136 → level 136 → about 0.133
    x = record(sustained(wave, 'A-3', { sustain: 8 }).apu, 30)
    p = peak(x, 735 * 2)
    assert.ok(p > 0.106 && p < 0.14, `${WAVES[wave]} at level 136 peaks at ${p.toFixed(4)}, expected about 0.133`)
  })
}

test('the loudness of a voice is proportional to its level', () => {
  // Independent of the absolute scale: level 85 is a third of level 255.
  for (const wave of [0, 1, 2, 3, 4, 5]) {
    const full = peak(record(sustained(wave, 'A-3').apu, 30), 735 * 2)
    const third = peak(record(sustained(wave, 'A-3', { volume: 5 }).apu, 30), 735 * 2)
    assert.ok(full > 0.1, `${WAVES[wave]} is audible`)
    assert.ok(Math.abs(third / full - 1 / 3) < 0.02, `${WAVES[wave]}: level 85 is ${(third / full).toFixed(3)} of level 255`)
  }
})

test('voices mix by simple addition', () => {
  const build = (which) => {
    const { ram, apu } = makeChip()
    instrument(ram, 0, { wave: 2, sustain: 15 })
    instrument(ram, 1, { wave: 3, sustain: 10 })
    const a = Array.from({ length: 32 }, () => null)
    a[0] = [N('A-4'), 0, 15]
    const b = Array.from({ length: 32 }, () => null)
    b[0] = [N('E-4'), 1, 12]
    pattern(ram, 0, 255, a)
    pattern(ram, 1, 255, b)
    if (which.includes('a')) apu.play(0, 0)
    if (which.includes('b')) apu.play(1, 2)
    return record(apu, 20)
  }
  const a = build('a')
  const b = build('b')
  const both = build('ab')
  for (let i = 0; i < both.length; i++) {
    if (Math.abs(both[i] - (a[i] + b[i])) > 2e-3) {
      assert.fail(`sample ${i}: both voices give ${both[i]}, the two alone add up to ${a[i] + b[i]}`)
    }
  }
})

test('generated scenarios render finite samples within −1 … 1', () => {
  for (const seed of [11, 222, 3333, 44444, 555555, 6666666]) {
    const r = rng(seed)
    const ram = new Uint8Array(65536)
    generateData(ram, r, 'literal')
    const apu = new Apu(ram)
    apu.reset()
    const steer = new RefApu(ram.slice())
    const out = new Float32Array(735)
    let loudest = 0
    for (let t = 0; t < 600; t++) {
      for (const [name, ...args] of chooseCalls(r, 'literal', steer)) {
        apu[name](...args)
        steer[name](...args)
      }
      if (t === 0) {
        apu.music(seed % 8)
        steer.music(seed % 8)
      }
      apu.tick()
      steer.tick()
      out.fill(NaN)
      apu.render(out, 44100)
      assertInRange(out, `(seed ${seed}, tick ${t})`)
      loudest = Math.max(loudest, peak(out))
    }
    assert.ok(loudest > 0.01, `seed ${seed} never made a sound`)
  }
})

// ---- pitch ---------------------------------------------------------------------------------

test('each pitched waveform has its fundamental at the voice frequency (440 Hz → 440 cycles in a second)', () => {
  for (const wave of [0, 1, 2, 3, 4]) {
    const x = record(sustained(wave, 'A-4').apu, 60)
    assert.equal(x.length, 44100)
    const n = risingCrossings(x)
    assert.ok(Math.abs(n - 440) <= 4, `${WAVES[wave]}: ${n} cycles in one second at 440 Hz`)
  }
})

test('the fundamental follows the note across the range', () => {
  const cases = [['C-2', 65.41], ['A-2', 110], ['C-4', 261.63], ['A-5', 880], ['A-6', 1760], ['C-8', 4186.01]]
  for (const [name, hz] of cases) {
    for (const wave of [2, 3, 4]) {
      const n = risingCrossings(record(sustained(wave, name).apu, 60))
      assert.ok(Math.abs(n - hz) <= Math.max(3, hz * 0.01), `${WAVES[wave]} ${name}: ${n} cycles in one second, expected ${hz}`)
    }
  }
})

test('the sample rate argument is honoured', () => {
  for (const rate of [8000, 22050, 44100, 48000, 96000]) {
    for (const wave of [2, 3]) {
      const x = record(sustained(wave, 'A-4').apu, 60, rate)
      assert.equal(x.length, rate)
      const n = risingCrossings(x)
      assert.ok(Math.abs(n - 440) <= 4, `${WAVES[wave]} at ${rate} Hz: ${n} cycles in one second`)
    }
  }
})

test('the rendered pitch follows the sequencer from tick to tick', () => {
  // C-4 for half a second, then A-3 for half a second
  const { ram, apu } = makeChip()
  instrument(ram, 0, { wave: 3, sustain: 15 })
  pattern(ram, 0, 30, [[N('C-4'), 0, 15], [N('A-3'), 0, 15], null])
  apu.play(0, 0)
  const x = record(apu, 60)
  const first = risingCrossings(x, 1, 22050)
  const second = risingCrossings(x, 22050, 44100)
  assert.ok(Math.abs(first - 130.8) <= 3, `first half: ${first} cycles, expected about 131 (C-4 = 261.63 Hz)`)
  assert.ok(Math.abs(second - 110) <= 3, `second half: ${second} cycles, expected about 110 (A-3 = 220 Hz)`)
})

test('a sweeping voice is rendered at its sweeping frequency', () => {
  // sweep +16 per tick from A-3 for 24 ticks: two octaves, 220 → 880 Hz. The number of
  // cycles is the sum over the ticks of f / 60.
  const { apu } = sustained(2, 'A-3', { sweep: 16 })
  const x = record(apu, 24)
  let expected = 0
  for (let t = 0; t < 24; t++) expected += (220 * 2 ** (t / 12)) / 60
  const n = risingCrossings(x)
  assert.ok(Math.abs(n - expected) <= 8, `${n} cycles, expected about ${expected.toFixed(1)}`)
})

// ---- wave shapes -----------------------------------------------------------------------------

test('pulse waves are high for their duty fraction of the cycle', () => {
  const duty = [0.125, 0.25, 0.5]
  for (const wave of [0, 1, 2]) {
    const x = record(sustained(wave, 'A-2').apu, 60) // 110 Hz: ~401 samples per cycle
    let high = 0
    let total = 0
    for (let i = 735 * 2; i < x.length; i++) {
      total++
      if (x[i] > 0) high++
    }
    const fraction = high / total
    assert.ok(Math.abs(fraction - duty[wave]) < 0.02, `${WAVES[wave]}: high for ${(fraction * 100).toFixed(1)}% of the time`)
  }
})

// "+1 for the duty fraction of the cycle, −1 for the rest": at full level a pulse sits
// at +0.25 or −0.25 nearly all the time (a few samples per edge may be smoothed).
for (const wave of [0, 1, 2]) {
  test(`${WAVES[wave]}: the high level is +1 and the low level is −1`, () => {
    const x = record(sustained(wave, 'A-2').apu, 60)
    let total = 0
    let high = 0
    let low = 0
    for (let i = 735 * 2; i < x.length; i++) {
      total++
      if (Math.abs(x[i] - 0.25) < 0.02) high++
      else if (Math.abs(x[i] + 0.25) < 0.02) low++
    }
    assert.ok(
      (high + low) / total > 0.95,
      `${WAVES[wave]}: only ${(((high + low) / total) * 100).toFixed(1)}% of samples are at ±0.25 ` +
        `(${((high / total) * 100).toFixed(1)}% at +0.25, ${((low / total) * 100).toFixed(1)}% at −0.25)`
    )
  })
}

test('triangle and saw have the usual shapes', () => {
  // triangle: continuous, rising half of the time, values spread evenly over −peak … peak
  {
    const x = record(sustained(3, 'A-2').apu, 60)
    const from = 735 * 2
    let up = 0
    let maxStep = 0
    let positive = 0
    let inner = 0
    for (let i = from + 1; i < x.length; i++) {
      const d = x[i] - x[i - 1]
      if (d > 0) up++
      maxStep = Math.max(maxStep, Math.abs(d))
      if (x[i] > 0) positive++
      if (Math.abs(x[i]) < 0.125) inner++
    }
    const total = x.length - from - 1
    assert.ok(Math.abs(up / total - 0.5) < 0.03, `triangle rises ${((up / total) * 100).toFixed(1)}% of the time`)
    assert.ok(Math.abs(positive / total - 0.5) < 0.03)
    assert.ok(Math.abs(inner / total - 0.5) < 0.05, 'a triangle spends half its time in the inner half of its range')
    // slope: 4 × 0.25 × 110 / 44100 = 0.0025 per sample
    assert.ok(maxStep < 0.006, `triangle has a step of ${maxStep.toFixed(4)} between samples`)
  }
  // saw: a ramp in one direction almost all the time, with one jump per cycle
  {
    const x = record(sustained(4, 'A-2').apu, 60)
    const from = 735 * 2
    let up = 0
    let jumps = 0
    let positive = 0
    let inner = 0
    for (let i = from + 1; i < x.length; i++) {
      const d = x[i] - x[i - 1]
      if (d > 0) up++
      if (Math.abs(d) > 0.1) jumps++
      if (x[i] > 0) positive++
      if (Math.abs(x[i]) < 0.125) inner++
    }
    const total = x.length - from - 1
    const oneWay = Math.max(up, total - up) / total
    assert.ok(oneWay > 0.98, `saw ramps one way only ${(oneWay * 100).toFixed(1)}% of the time`)
    const cycles = (110 * total) / 44100
    assert.ok(jumps >= cycles * 0.9 && jumps <= cycles * 2.2, `saw has ${jumps} jumps in ${cycles.toFixed(0)} cycles`)
    assert.ok(Math.abs(positive / total - 0.5) < 0.03)
    assert.ok(Math.abs(inner / total - 0.5) < 0.05)
  }
})

// ---- phase continuity ------------------------------------------------------------------------

test('a sustained triangle has no jump at buffer boundaries', () => {
  const { apu } = sustained(3, 'A-4')
  const x = record(apu, 60)
  // slope of a 440 Hz triangle of amplitude 0.25: 4 × 0.25 × 440 / 44100 ≈ 0.01 per sample
  let worst = 0
  let at = 0
  for (let b = 2; b < 60; b++) {
    const i = b * 735
    const d = Math.abs(x[i] - x[i - 1])
    if (d > worst) {
      worst = d
      at = b
    }
  }
  assert.ok(worst < 0.025, `jump of ${worst.toFixed(4)} at the start of buffer ${at}`)
  // and nowhere else either
  for (let i = 735 * 2; i < x.length; i++) {
    if (Math.abs(x[i] - x[i - 1]) > 0.025) assert.fail(`jump of ${Math.abs(x[i] - x[i - 1]).toFixed(4)} at sample ${i}`)
  }
})

test('phase continues across calls of any size, with or without ticks in between', () => {
  const { apu } = sustained(3, 'A-4')
  ticks(apu, 3)
  apu.render(new Float32Array(735), 44100) // settle the level
  const sizes = [1, 2, 7, 100, 735, 13, 2048, 3, 500, 1, 1, 64]
  const parts = []
  for (const [k, size] of sizes.entries()) {
    if (k % 4 === 3) apu.tick() // the sustained voice does not change
    const out = new Float32Array(size)
    apu.render(out, 44100)
    parts.push(...out)
  }
  for (let i = 1; i < parts.length; i++) {
    if (Math.abs(parts[i] - parts[i - 1]) > 0.025) assert.fail(`jump of ${Math.abs(parts[i] - parts[i - 1]).toFixed(4)} at sample ${i}`)
  }
  const cycles = risingCrossings(Float32Array.from(parts))
  const expected = (440 * parts.length) / 44100
  assert.ok(Math.abs(cycles - expected) <= 2, `${cycles} cycles in ${parts.length} samples, expected ${expected.toFixed(1)}`)
})

test('splitting a render into smaller calls gives the same samples', () => {
  for (const wave of [0, 2, 3, 4]) {
    const whole = sustained(wave, 'A-4')
    const split = sustained(wave, 'A-4')
    for (const chip of [whole, split]) {
      ticks(chip.apu, 2)
      chip.apu.render(new Float32Array(735), 44100)
    }
    const a = new Float32Array(1470)
    whole.apu.render(a, 44100)
    const b = new Float32Array(1470)
    let done = 0
    for (const size of [1, 99, 635, 400, 335]) {
      split.apu.render(b.subarray(done, done + size), 44100)
      done += size
    }
    assert.equal(done, 1470)
    for (let i = 0; i < 1470; i++) {
      if (Math.abs(a[i] - b[i]) > 1e-3) assert.fail(`${WAVES[wave]}: sample ${i} is ${a[i]} in one call and ${b[i]} when split`)
    }
  }
})

test('two identical chips render identical audio', () => {
  const build = () => {
    const { ram, apu } = makeChip()
    instrument(ram, 0, { wave: 3, attack: 2, decay: 10, sustain: 8, release: 12 })
    instrument(ram, 1, { wave: 5, attack: 0, decay: 6, sustain: 0, release: 4, sweep: -8 })
    instrument(ram, 2, { wave: 0, attack: 1, decay: 0, sustain: 12, release: 3, vibrato: 12, vibspeed: 9 })
    pattern(ram, 0, 6, [[N('C-3'), 0, 10], [N('G-3'), 2, 10], [N('E-3'), 0, 10], OFF])
    pattern(ram, 1, 3, [[N('C-5'), 1, 15], [N('E-5'), 1, 15], [N('G-5'), 2, 15], [N('C-6'), 1, 12]])
    order(ram, 0, [0, null, 0, null])
    song(ram, 0, 0, 0, 0)
    apu.music(0)
    const parts = []
    for (let t = 0; t < 60; t++) {
      if (t === 10 || t === 33) apu.play(1, -1)
      apu.tick()
      const out = new Float32Array(735)
      apu.render(out, 44100)
      parts.push(out)
    }
    return parts
  }
  const a = build()
  const b = build()
  for (let t = 0; t < 60; t++) assert.deepEqual(a[t], b[t], `buffer ${t}`)
})

// ---- noise -------------------------------------------------------------------------------------

test('noise is two-valued: ±1 between LFSR steps', () => {
  // At full level every sample is +0.25 or −0.25, except that a renderer may smooth
  // each transition over a sample or two (sample values are not contractual).
  for (const name of ['C-2', 'A-4', 'A-6']) {
    const x = record(sustained(5, name).apu, 60)
    const from = 735 * 2
    let changes = 0
    let offLevel = 0
    let high = 0
    let low = 0
    for (let i = from; i < x.length; i++) {
      if (i > from && x[i] > 0 !== x[i - 1] > 0) changes++
      if (Math.abs(x[i] - 0.25) <= 0.02) high++
      else if (Math.abs(x[i] + 0.25) <= 0.02) low++
      else offLevel++
    }
    assert.ok(high > 100 && low > 100, `${name}: noise must take both values (+0.25 × ${high}, −0.25 × ${low})`)
    assert.ok(offLevel <= 2 * changes + 8, `${name}: ${offLevel} samples are not at ±0.25, with only ${changes} transitions`)
  }
})

test('noise is balanced and stepped about f × 8 times per second', () => {
  for (const [name, hz] of [['A-4', 440], ['A-6', 1760]]) {
    const x = record(sustained(5, name).apu, 60)
    const from = 735 * 2
    let positive = 0
    let changes = 0
    for (let i = from; i < x.length; i++) {
      if (x[i] > 0) positive++
      if (i > from && x[i] > 0 !== x[i - 1] > 0) changes++
    }
    const total = x.length - from
    const seconds = total / 44100
    assert.ok(Math.abs(positive / total - 0.5) < 0.1, `${name}: noise is positive ${((positive / total) * 100).toFixed(1)}% of the time`)
    // f × 8 steps per second, each flipping the output with probability 1/2
    const expected = hz * 8 * 0.5 * seconds
    assert.ok(Math.abs(changes - expected) < expected * 0.12, `${name}: ${changes} sign changes, expected about ${expected.toFixed(0)}`)
  }
})

test('noise is not periodic over short windows', () => {
  const x = record(sustained(5, 'A-6').apu, 30) // 14,080 LFSR steps per second
  const from = 735 * 3
  const sign = new Int8Array(x.length - from)
  for (let i = 0; i < sign.length; i++) sign[i] = x[from + i] > 0 ? 1 : 0
  // For every lag from 32 samples to 4096 samples, compare a 4096-sample window with
  // itself shifted: a periodic signal would agree (nearly) everywhere at its period.
  const window = 4096
  let worst = 0
  let worstLag = 0
  for (let lag = 32; lag <= 4096; lag++) {
    let same = 0
    for (let i = 0; i < window; i++) if (sign[i] === sign[i + lag]) same++
    if (same > worst) {
      worst = same
      worstLag = lag
    }
  }
  assert.ok(worst / window < 0.75, `noise agrees with itself ${((worst / window) * 100).toFixed(1)}% at a lag of ${worstLag} samples`)
  // consecutive 512-sample windows are all different
  const seen = new Set()
  for (let w = 0; w + 512 <= 8192; w += 512) seen.add(sign.subarray(w, w + 512).join(''))
  assert.equal(seen.size, 16)
})

test('noise differs from every pitched wave: its zero crossings are irregular', () => {
  const gaps = (x) => {
    const out = []
    let last = -1
    for (let i = 735 * 2 + 1; i < x.length; i++) {
      if (x[i - 1] < 0 && x[i] >= 0) {
        if (last >= 0) out.push(i - last)
        last = i
      }
    }
    return out
  }
  const spread = (list) => Math.max(...list) - Math.min(...list)
  for (const wave of [0, 1, 2, 3, 4]) {
    const g = gaps(record(sustained(wave, 'A-4').apu, 20))
    assert.ok(spread(g) <= 2, `${WAVES[wave]}: cycle lengths vary by ${spread(g)} samples`)
  }
  const g = gaps(record(sustained(5, 'A-4').apu, 20))
  assert.ok(spread(g) > 50, `noise: gaps between upward crossings vary by only ${spread(g)} samples`)
})
