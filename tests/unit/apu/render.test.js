// The synthesiser (docs/spec/03-audio.md §5). Exact sample values are not part of the
// contract, so these tests check what a listener would notice: silence, range, pitch,
// loudness, continuity across calls, and the absence of clicks and DC.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chip, instrument, pattern, order, song, ticks, hz, OFF, NOTE } from './kit.js'
import * as apuModule from '../../../src/machine/apu.js'

const RATE = 44100
const PER_TICK = RATE / 60 // 735

/** Tick and render `n` times; returns all the samples in one array. */
function run(apu, n, rate = RATE, perTick = Math.round(rate / 60)) {
  const all = new Float32Array(n * perTick)
  const buf = new Float32Array(perTick)
  for (let t = 0; t < n; t++) {
    apu.tick()
    apu.render(buf, rate)
    all.set(buf, t * perTick)
  }
  return all
}

/** One sustained note of the given wave on channel 0, at full level. */
function held(wave, note = NOTE.A4, volume = 15) {
  const c = chip()
  instrument(c.ram, 0, { wave })
  pattern(c.ram, 0, 255, [[note, 0, volume], null], 32)
  c.apu.play(0, 0)
  return c
}

function risingCrossings(samples) {
  let count = 0
  for (let i = 1; i < samples.length; i++) if (samples[i - 1] < 0 && samples[i] >= 0) count++
  return count
}

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length
const peak = (a) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0)
const rms = (a) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length)
function maxStep(a) {
  let m = 0
  for (let i = 1; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - a[i - 1]))
  return m
}

test('an idle chip renders silence', () => {
  const { apu } = chip()
  const out = new Float32Array(PER_TICK).fill(0.5)
  apu.render(out, RATE)
  assert.ok(out.every((s) => s === 0))
  ticks(apu, 10)
  out.fill(-0.5)
  apu.render(out, RATE)
  assert.ok(out.every((s) => s === 0))
})

test('render overwrites the buffer rather than adding to it', () => {
  const { apu } = held(3)
  ticks(apu, 1)
  const a = new Float32Array(PER_TICK).fill(9)
  apu.render(a, RATE)
  assert.ok(peak(a) <= 0.26)
})

test('each tonal wave has the right fundamental (zero crossings per second)', () => {
  for (const wave of [0, 1, 2, 3, 4]) {
    for (const [note, freq] of [[NOTE.A4, 440], [NOTE.C3, 130.81], [NOTE.A5 + 12, 1760]]) {
      const { apu } = held(wave, note)
      run(apu, 2) // let the level settle
      const crossings = risingCrossings(run(apu, 60))
      assert.ok(Math.abs(crossings - freq) <= 1.5, `wave ${wave} note ${note}: ${crossings} crossings, wanted ${freq}`)
    }
  }
})

test('pitch does not depend on the sample rate or the buffer size', () => {
  for (const [rate, perTick] of [[48000, 800], [22050, 368], [44100, 128], [8000, 133]]) {
    const { apu } = held(2)
    run(apu, 2, rate, perTick)
    const samples = run(apu, 120, rate, perTick)
    const seconds = samples.length / rate
    const crossings = risingCrossings(samples) / seconds
    assert.ok(Math.abs(crossings - 440) <= 1.5, `${rate} Hz: ${crossings}`)
  }
})

test('a voice contributes wave × level / 255 × 0.25', () => {
  const square = held(2)
  run(square.apu, 2)
  const full = run(square.apu, 30)
  assert.ok(Math.abs(peak(full) - 0.25) < 1e-6, `square peak ${peak(full)}`)
  assert.ok(Math.abs(rms(full) - 0.25) < 0.01, `square rms ${rms(full)}`)

  const quiet = held(2, NOTE.A4, 6) // level floor(6 * 255 / 15) = 102
  run(quiet.apu, 2)
  assert.ok(Math.abs(peak(run(quiet.apu, 30)) - (102 / 255) * 0.25) < 1e-6)

  const triangle = held(3)
  run(triangle.apu, 2)
  const tri = run(triangle.apu, 30)
  assert.ok(peak(tri) <= 0.25 + 1e-6 && peak(tri) > 0.24)
  assert.ok(Math.abs(rms(tri) - 0.25 / Math.sqrt(3)) < 0.005, `triangle rms ${rms(tri)}`)

  const saw = held(4)
  run(saw.apu, 2)
  const s = run(saw.apu, 30)
  assert.ok(peak(s) <= 0.25 + 1e-6 && peak(s) > 0.23)
  assert.ok(Math.abs(rms(s) - 0.25 / Math.sqrt(3)) < 0.005, `saw rms ${rms(s)}`)
})

test('pulse waves are +1 for their duty fraction of the cycle and -1 for the rest', () => {
  for (const [wave, duty] of [[0, 0.125], [1, 0.25], [2, 0.5]]) {
    const { apu } = held(wave, NOTE.C3)
    run(apu, 2)
    const samples = run(apu, 60)
    let high = 0
    let low = 0
    for (const s of samples) {
      if (Math.abs(s - 0.25) < 1e-6) high++
      else if (Math.abs(s + 0.25) < 1e-6) low++
    }
    // every sample sits on a plateau except the two smoothed ones at each edge
    assert.ok((high + low) / samples.length > 0.98, `wave ${wave}: ${high + low} of ${samples.length} on a plateau`)
    assert.ok(Math.abs(high / (high + low) - duty) < 0.005, `wave ${wave}: high for ${high / (high + low)}`)
    assert.ok(peak(samples) <= 0.25 + 1e-6, `wave ${wave}: edges do not overshoot`)
  }
})

test('square, triangle, saw and noise carry no DC', () => {
  for (const wave of [2, 3, 4]) {
    const { apu } = held(wave)
    const attack = run(apu, 1)
    assert.ok(Math.abs(mean(attack)) < 0.01, `wave ${wave}: mean ${mean(attack)} during the fade-in`)
    const steady = run(apu, 120)
    assert.ok(Math.abs(mean(steady)) < 0.004, `wave ${wave}: mean ${mean(steady)}`)
  }
  // noise is random, so it only averages out over a longer stretch
  const { apu } = held(5, NOTE.A5)
  const noise = run(apu, 600)
  assert.ok(Math.abs(mean(noise)) < 0.004, `noise: mean ${mean(noise)}`)
})

test('output stays within -1…1 with four loud voices in phase', () => {
  for (const wave of [0, 1, 2, 3, 4, 5]) {
    const { apu, ram } = chip()
    instrument(ram, 0, { wave })
    pattern(ram, 0, 255, [[NOTE.A4, 0, 15], null], 32)
    for (let ch = 0; ch < 4; ch++) apu.play(0, ch)
    const samples = run(apu, 30)
    assert.ok(samples.every((s) => Number.isFinite(s) && s >= -1 && s <= 1), `wave ${wave}`)
    assert.ok(peak(samples) > 0.95, `wave ${wave} reaches full scale: ${peak(samples)}`)
  }
})

test('voices mix by plain addition', () => {
  const build = (channels) => {
    const { apu, ram } = chip()
    instrument(ram, 0, { wave: 0 })
    instrument(ram, 1, { wave: 4, sustain: 9 })
    instrument(ram, 2, { wave: 3 })
    pattern(ram, 0, 255, [[NOTE.A4, 0, 15], null], 32)
    pattern(ram, 1, 255, [[NOTE.C3, 1, 12], null], 32)
    pattern(ram, 2, 255, [[NOTE.C5, 2, 15], null], 32)
    for (const ch of channels) apu.play(ch, ch)
    return run(apu, 12)
  }
  const all = build([0, 1, 2])
  const parts = [build([0]), build([1]), build([2])]
  for (let i = 0; i < all.length; i++) {
    const sum = parts[0][i] + parts[1][i] + parts[2][i]
    if (Math.abs(all[i] - sum) > 1e-6) assert.fail(`sample ${i}: ${all[i]} together, ${sum} added up`)
  }
})

test('level is ramped: a note fades in over the first buffer and out over the last', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { wave: 2, release: 0 })
  pattern(ram, 0, 3, [[NOTE.A4, 0, 15], OFF])
  apu.play(0, 0)
  const buf = new Float32Array(PER_TICK)
  apu.tick()
  apu.render(buf, RATE)
  assert.ok(Math.abs(buf[0]) < 0.001, 'starts from silence')
  assert.ok(Math.abs(Math.abs(buf[PER_TICK - 1]) - 0.25) < 1e-6, 'reaches full level by the end of the buffer')
  // the envelope of the first buffer rises steadily
  const q = PER_TICK / 5
  const parts = [0, 1, 2, 3, 4].map((k) => peak(buf.subarray(Math.floor(k * q), Math.floor((k + 1) * q))))
  for (let k = 1; k < 5; k++) assert.ok(parts[k] > parts[k - 1])
  ticks(apu, 2)
  apu.render(buf, RATE)
  assert.ok(Math.abs(peak(buf) - 0.25) < 1e-6)
  apu.tick() // tick 3: note-off with instant release → the voice is inactive
  assert.equal(apu.voices[0].active, false)
  apu.render(buf, RATE)
  assert.ok(Math.abs(buf[0]) > 0.2, 'the cut note fades rather than stopping dead')
  assert.equal(buf[PER_TICK - 1], 0)
  const tail = [0, 1, 2, 3, 4].map((k) => peak(buf.subarray(Math.floor(k * q), Math.floor((k + 1) * q))))
  for (let k = 1; k < 5; k++) assert.ok(tail[k] < tail[k - 1])
  apu.tick()
  apu.render(buf, RATE)
  assert.ok(buf.every((s) => s === 0), 'then exact silence')
})

test('phase is continuous across calls: many small buffers equal one large one', () => {
  for (const wave of [0, 1, 2, 3, 4, 5]) {
    const a = held(wave)
    const b = held(wave)
    a.apu.tick()
    b.apu.tick()
    const whole = new Float32Array(PER_TICK * 8)
    a.apu.render(whole, RATE)
    const pieces = new Float32Array(PER_TICK * 8)
    const buf = new Float32Array(PER_TICK)
    for (let k = 0; k < 8; k++) {
      b.apu.render(buf, RATE)
      pieces.set(buf, k * PER_TICK)
    }
    let worst = 0
    for (let i = 0; i < whole.length; i++) worst = Math.max(worst, Math.abs(whole[i] - pieces[i]))
    assert.ok(worst < 1e-5, `wave ${wave}: differs by ${worst}`)
  }
})

test('no clicks: a triangle tune with jumps, cuts, retriggers and level changes stays smooth', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { wave: 3, release: 0 }) // hard on, hard off
  instrument(ram, 1, { wave: 3, attack: 0, decay: 4, sustain: 6, release: 3 })
  instrument(ram, 2, { wave: 3, attack: 5, decay: 0, sustain: 15, release: 9, vibrato: 12, vibspeed: 9 })
  pattern(ram, 0, 5, [
    [NOTE.A4, 0, 15], [NOTE.C3, 0, 15], [NOTE.A5, 1, 15], OFF, [NOTE.C4, 2, 9], [NOTE.A5, 0, 15],
    [NOTE.A5, 0, 4], null, OFF, [NOTE.C1, 1, 15], [NOTE.A5, 2, 15], [NOTE.C5, 0, 15],
  ])
  pattern(ram, 1, 7, [[NOTE.C4, 1, 12], [NOTE.G3, 1, 12], OFF, [NOTE.C5, 0, 15]])
  order(ram, 0, [0, null, null, null])
  song(ram, 0, 0, 0, 0)
  apu.music(0)
  const buf = new Float32Array(PER_TICK)
  const all = new Float32Array(PER_TICK * 200)
  for (let t = 0; t < 200; t++) {
    if (t % 37 === 11) apu.play(1, 0) // sfx barging in on the same channel
    if (t === 150) apu.silence()
    apu.tick()
    apu.render(buf, RATE)
    all.set(buf, t * PER_TICK)
  }
  // steepest honest slope: an 880 Hz triangle at full level, plus the gain ramp
  const slope = (4 * 880 * 2 ** (1 / 12) / RATE) * 0.25
  assert.ok(peak(all) > 0.2)
  assert.ok(maxStep(all) < slope * 1.1 + 0.001, `largest step ${maxStep(all)}, honest slope ${slope}`)
})

test('changing waveform crossfades: the old wave fades out under the new one', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { wave: 2 })
  instrument(ram, 1, { wave: 3 })
  pattern(ram, 0, 4, [[NOTE.A4, 0, 15], [NOTE.A4, 1, 15], null])
  apu.play(0, 0)
  run(apu, 4)
  const buf = new Float32Array(PER_TICK)
  apu.tick() // the triangle note
  apu.render(buf, RATE)
  assert.ok(rms(buf.subarray(0, 40)) > 0.2, 'the square is still there at the start of the buffer')
  apu.tick()
  apu.render(buf, RATE)
  // a pure triangle now: no steps bigger than its slope
  assert.ok(maxStep(buf) < (4 * 440 / RATE) * 0.25 * 1.1)
  assert.ok(peak(buf) > 0.24)
})

test('a held note with vibrato glides in pitch without steps in the waveform', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { wave: 3, vibrato: 32, vibspeed: 4 })
  pattern(ram, 0, 255, [[NOTE.A4, 0, 15], null], 32)
  apu.play(0, 0)
  const samples = run(apu, 64)
  assert.ok(maxStep(samples) < (4 * 440 * 2 ** (2 / 12) / RATE) * 0.25 * 1.1 + 0.001)
  // one full vibrato cycle of 16 ticks averages out to the note's own pitch
  const crossings = risingCrossings(run(apu, 60 + 4)) / (64 / 60)
  assert.ok(Math.abs(crossings - 440) < 4, `${crossings}`)
})

test('noise follows the 15-bit LFSR of the spec', () => {
  const { apu } = held(5) // A-4: clocked 440 × 8 times a second
  const samples = run(apu, 120)
  const stepsPerSample = (apu.voices[0].freq * 8) / RATE
  const bit = (j) => (samples[Math.floor((j + 0.5) / stepsPerSample)] > 0 ? 1 : 0)
  // bit 0 of the register is the output, so o[j + 15] = o[j] ^ o[j + 1]
  const first = Math.ceil(PER_TICK * stepsPerSample) + 1 // skip the fade-in
  let ones = 0
  for (let j = first; j < first + 5000; j++) {
    assert.equal(bit(j + 15), bit(j) ^ bit(j + 1), `step ${j}`)
    ones += bit(j)
  }
  assert.ok(ones > 2300 && ones < 2700, `${ones} ones in 5000 steps`)
  assert.ok(peak(samples) <= 0.25 + 1e-6)
})

test('noise gets brighter with pitch and never exceeds its level', () => {
  const flips = (a) => {
    let n = 0
    for (let i = 1; i < a.length; i++) if (a[i - 1] < 0 !== a[i] < 0) n++
    return n
  }
  const low = held(5, NOTE.C3)
  const mid = held(5, NOTE.A5)
  const top = held(5, NOTE.B8)
  const a = run(low.apu, 60)
  const b = run(mid.apu, 60)
  const c = run(top.apu, 60)
  assert.ok(flips(a) < flips(b) && flips(b) < flips(c), `${flips(a)} ${flips(b)} ${flips(c)}`)
  for (const s of [a, b, c]) assert.ok(peak(s) <= 0.25 + 1e-6)
  assert.ok(rms(c) > 0.05, 'fast noise is not averaged away')
})

test('an unknown wave number still sounds (as a square)', () => {
  const { apu } = held(9)
  run(apu, 2)
  const samples = run(apu, 60)
  assert.ok(Math.abs(risingCrossings(samples) - 440) <= 1.5)
  assert.ok(Math.abs(peak(samples) - 0.25) < 1e-6)
})

test('extreme pitches are safe: far above the sample rate and down to 0 Hz', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { wave: 4, sweep: 127 })
  instrument(ram, 1, { wave: 0, sweep: -128 })
  instrument(ram, 2, { wave: 5, sweep: 127 })
  instrument(ram, 3, { wave: 3, sweep: -128 })
  for (let i = 0; i < 4; i++) {
    pattern(ram, i, 255, [[i % 2 ? NOTE.C1 : NOTE.B8, i, 15], null], 32)
    apu.play(i, i)
  }
  const samples = run(apu, 400)
  assert.ok(samples.every((s) => Number.isFinite(s) && s >= -1 && s <= 1))
})

test('render() is deterministic and has no effect on the sequencer', () => {
  const build = () => {
    const c = chip()
    instrument(c.ram, 0, { wave: 1, attack: 2, decay: 6, sustain: 9, release: 8, vibrato: 6, vibspeed: 5 })
    instrument(c.ram, 1, { wave: 5, decay: 9, sustain: 0, release: 2, sweep: -20 })
    pattern(c.ram, 0, 6, [[40, 0, 15], null, [47, 0, 12], OFF, [52, 0, 15], [45, 0, 9]])
    pattern(c.ram, 1, 3, [[70, 1, 15], null, [60, 1, 15], null])
    order(c.ram, 0, [0, null, 1, null])
    song(c.ram, 0, 0, 0, 0)
    return c
  }
  const rendered = build()
  const twin = build()
  const silent = build()
  const a = new Float32Array(PER_TICK)
  const b = new Float32Array(PER_TICK)
  for (let t = 0; t < 150; t++) {
    for (const c of [rendered, twin, silent]) {
      if (t === 0) c.apu.music(0)
      if (t % 31 === 7) c.apu.play(1)
      c.apu.tick()
    }
    rendered.apu.render(a, RATE)
    twin.apu.render(b, RATE)
    assert.deepEqual(a, b, `samples differ on tick ${t}`)
    // `silent` never renders, yet its registers and voices match exactly
    assert.deepEqual(silent.ram.slice(0x7160, 0x7182), rendered.ram.slice(0x7160, 0x7182), `tick ${t}`)
    assert.deepEqual(silent.apu.voices, rendered.apu.voices)
  }
})

test('reset() silences the output immediately', () => {
  const { apu } = held(2)
  run(apu, 5)
  apu.reset()
  const buf = new Float32Array(PER_TICK).fill(1)
  apu.render(buf, RATE)
  assert.ok(buf.every((s) => s === 0))
})

test('odd arguments are harmless: empty buffers and a bad sample rate give silence', () => {
  const { apu } = held(2)
  ticks(apu, 2)
  apu.render(new Float32Array(0), RATE)
  for (const rate of [0, -1, NaN, undefined, null, Infinity, -Infinity]) {
    const buf = new Float32Array(16).fill(1)
    apu.render(buf, rate)
    assert.ok(buf.every((s) => s === 0), `sample rate ${rate}`)
  }
  const one = new Float32Array(1)
  apu.render(one, RATE)
  assert.ok(Number.isFinite(one[0]))
})

test('a call with a bad sample rate does not disturb the sound that follows', () => {
  const build = (badRate) => {
    const { apu } = held(2)
    run(apu, 3)
    if (badRate !== undefined) apu.render(new Float32Array(64), badRate)
    return run(apu, 60)
  }
  const clean = build(undefined)
  assert.ok(Math.abs(risingCrossings(clean) - 440) <= 1.5)
  for (const rate of [0, -1, NaN, Infinity]) {
    const after = build(rate)
    const differs = after.findIndex((s, i) => s !== clean[i])
    if (differs >= 0) assert.fail(`after render(out, ${rate}) sample ${differs} is ${after[differs]}, not ${clean[differs]}`)
  }
})

test('whatever is in RAM, render() gives finite samples within -1…1 at any rate and buffer size', () => {
  let seed = 0x1a2b3c4d
  const rnd = (n) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
    return Math.floor((seed / 4294967296) * n)
  }
  let loudest = 0
  for (let trial = 0; trial < 24; trial++) {
    const ram = new Uint8Array(65536)
    for (let i = 0x7200; i < 0x8000; i++) ram[i] = rnd(256)
    // enough valid order entries that songs get going
    for (let i = 0; i < 256; i++) if (rnd(10) < 7) ram[0x7ee0 + i] = rnd(50)
    const { Apu } = apuModule
    const apu = new Apu(ram)
    const rate = [8000, 22050, 44100, 48000, 96000, 1, 60, 123.4][trial % 8]
    for (let t = 0; t < 400; t++) {
      if (rnd(10) === 0) apu.play(rnd(52) - 2, rnd(6) - 2)
      if (rnd(30) === 0) apu.music(rnd(10) - 1)
      if (rnd(30) === 0) apu.silence(rnd(6) - 2)
      apu.tick()
      const out = new Float32Array([Math.round(rate / 60), 1, 128, 0, 1000][rnd(5)]).fill(9)
      apu.render(out, rate)
      for (let i = 0; i < out.length; i++) {
        if (!(out[i] >= -1 && out[i] <= 1)) assert.fail(`trial ${trial}, tick ${t}: sample ${i} is ${out[i]}`)
        loudest = Math.max(loudest, Math.abs(out[i]))
      }
    }
  }
  assert.ok(loudest > 0.1, 'the generated data made sound')
})

// ---- added at reconciliation: synthesiser behaviour that no test pinned down --------
// (found by breaking src/machine/apu.js one line at a time in a private copy and
// seeing which changes no test noticed)

/** Positions, in samples, where the signal crosses zero going up. */
function crossingTimes(samples) {
  const out = []
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]
    const b = samples[i]
    if (a < 0 && b >= 0) out.push(i - 1 + -a / (b - a))
  }
  return out
}

/** Amplitude of the partial at `freq` Hz (Hann-windowed single-bin transform). */
function partial(samples, freq) {
  let re = 0
  let im = 0
  const n = samples.length
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))
    re += samples[i] * w * Math.cos((2 * Math.PI * freq * i) / RATE)
    im -= samples[i] * w * Math.sin((2 * Math.PI * freq * i) / RATE)
  }
  return (2 * Math.hypot(re, im)) / (n * 0.5)
}

test('a new note jumps straight to its pitch, even when the old note is still sounding', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { wave: 3 })
  pattern(ram, 0, 4, [[NOTE.A4, 0, 15], [NOTE.A5, 0, 15], null])
  apu.play(0, 0)
  run(apu, 4)
  apu.tick() // the A-5 row
  const buf = new Float32Array(PER_TICK)
  apu.render(buf, RATE)
  const times = crossingTimes(buf)
  assert.ok(times.length >= 12)
  // every cycle of this buffer, from the first, is 1/880 s long: no slide up from 440 Hz
  for (let i = 1; i < times.length; i++) {
    assert.ok(Math.abs(times[i] - times[i - 1] - RATE / 880) < 0.5, `cycle ${i} lasts ${times[i] - times[i - 1]} samples`)
  }
})

test('within a held note the pitch glides from the previous tick\'s frequency to the new one', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { wave: 3, sweep: 64 }) // up a major third every tick
  pattern(ram, 0, 255, [[NOTE.A4, 0, 15], null], 32)
  apu.play(0, 0)
  run(apu, 3)
  apu.tick() // tick 3: pitch 720 + 192, was 720 + 128
  const buf = new Float32Array(PER_TICK)
  apu.render(buf, RATE)
  const times = crossingTimes(buf)
  const first = times[1] - times[0]
  const last = times[times.length - 1] - times[times.length - 2]
  const before = RATE / hz(720 + 128)
  const now = RATE / hz(720 + 192)
  assert.ok(first > now * 1.15 && first <= before + 0.5, `first cycle ${first} samples; ${before} before, ${now} now`)
  assert.ok(Math.abs(last - now) < 1.5, `last cycle ${last} samples, wanted ${now}`)
  for (let i = 2; i < times.length; i++) {
    assert.ok(times[i] - times[i - 1] <= times[i - 1] - times[i - 2] + 0.01, 'cycles only get shorter')
  }
})

// 03-audio.md §5: "triangle and saw: the usual −1 … 1 shapes". The usual saw rises
// through the cycle and drops back.
test('the saw rises through the cycle and drops back; the triangle spends half its time rising', () => {
  const rising = (wave) => {
    const { apu } = held(wave, NOTE.C3)
    run(apu, 2)
    const samples = run(apu, 30)
    let up = 0
    for (let i = 1; i < samples.length; i++) if (samples[i] > samples[i - 1]) up++
    return up / (samples.length - 1)
  }
  assert.ok(rising(4) > 0.97, `saw rises ${rising(4)} of the time`)
  assert.ok(Math.abs(rising(3) - 0.5) < 0.01, `triangle rises ${rising(3)} of the time`)
})

test('pulse and saw edges are band-limited: far less aliasing on high notes than the plain shapes', () => {
  const C8 = 85
  for (const wave of [0, 1, 2, 4]) {
    for (const note of [C8, NOTE.B8]) {
      const { apu } = held(wave, note)
      run(apu, 2)
      const chipOut = run(apu, 30)
      const f0 = apu.voices[0].freq
      // the same note drawn naively: hard edges wherever the phase happens to fall
      const duty = [0.125, 0.25, 0.5][wave]
      const plain = new Float32Array(chipOut.length)
      let phase = 0
      for (let i = 0; i < plain.length; i++) {
        plain[i] = 0.25 * (wave === 4 ? 2 * phase - 1 : phase < duty ? 1 : -1)
        phase += f0 / RATE
        if (phase >= 1) phase -= 1
      }
      // harmonics above half the sample rate fold back to these frequencies
      let chipEnergy = 0
      let plainEnergy = 0
      for (let k = 2; k <= 40; k++) {
        if (k * f0 < RATE / 2) continue
        let folded = (k * f0) % RATE
        if (folded > RATE / 2) folded = RATE - folded
        chipEnergy += partial(chipOut, folded) ** 2
        plainEnergy += partial(plain, folded) ** 2
      }
      const gain = 10 * Math.log10(chipEnergy / plainEnergy)
      assert.ok(gain < -8, `wave ${wave} note ${note}: aliasing only ${gain.toFixed(1)} dB below the plain shape`)
      const loss = partial(chipOut, f0) / partial(plain, f0)
      assert.ok(loss > 0.85 && loss < 1.01, `wave ${wave} note ${note}: fundamental at ${loss.toFixed(3)} of the plain shape`)
    }
  }
})

test('a voice swept far above the sample rate never exceeds its own share of the mix', () => {
  for (const wave of [0, 1, 2, 3, 4, 5]) {
    const { apu, ram } = chip()
    instrument(ram, 0, { wave, sweep: 127 })
    pattern(ram, 0, 255, [[NOTE.B8, 0, 15], null], 32)
    apu.play(0, 0)
    const samples = run(apu, 400) // the frequency passes the sample rate after about 20 ticks
    assert.ok(apu.voices[0].freq > 1e9)
    assert.ok(peak(samples) <= 0.25 + 1e-6, `wave ${wave} peaks at ${peak(samples)}`)
  }
})
