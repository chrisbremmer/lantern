// 03-audio.md §2: pitch, sweep, vibrato and the frequency written to the status mirror.
//   p = (note − 1) × 16 + sweepOffset + vib      (1/16 semitone)
//   vib = round(vibrato × sin(2π × ((age × vibspeed) mod 64) / 64))
//   f = 32.7032 × 2^(p / 192)                     (Hz; the mirror holds f rounded, u16 LE)

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  makeChip,
  instrument,
  pattern,
  status,
  voice,
  expectStatus,
  expectFreq,
  readInstrument,
  STATUS,
  N,
  OFF,
} from './kit.js'
import { hertz, pitchOf, vibratoOffset, vibratoIsBorderline } from './formulas.js'

/** Play one long note on channel 0 and return the mirror frequency after each tick. */
function freqs(ins, note, count) {
  const { ram, apu } = makeChip()
  instrument(ram, 4, { sustain: 15, ...ins })
  pattern(ram, 3, 255, [[note, 4, 15], null])
  apu.play(3, 0)
  const out = []
  for (let t = 0; t < count; t++) {
    apu.tick()
    out.push(status(ram, 0).freq)
  }
  return out
}

test('note names used by these tests: C-1 = 1, C-2 = 13, A-4 = 46, B-8 = 96', () => {
  assert.equal(N('C-1'), 1)
  assert.equal(N('C-2'), 13)
  assert.equal(N('A-4'), 46)
  assert.equal(N('B-8'), 96)
})

test('well-known pitches: the mirror holds the frequency in Hz, rounded', () => {
  const known = {
    'C-1': 33, // 32.70
    'C-2': 65, // 65.41
    'A-2': 110,
    'C-3': 131, // 130.81
    'E-3': 165, // 164.81
    'G-3': 196, // 196.00
    'A-3': 220,
    'C-4': 262, // 261.63
    'E-4': 330, // 329.63
    'G-4': 392, // 392.00
    'A-4': 440,
    'C-5': 523, // 523.25
    'E-5': 659, // 659.26
    'G-5': 784, // 783.99
    'A-5': 880,
    'A-6': 1760,
    'C-8': 4186, // 4186.01
    'B-8': 7902, // 7902.13
  }
  for (const [name, hz] of Object.entries(known)) {
    assert.deepEqual(freqs({}, N(name), 2), [hz, hz], name)
  }
})

test('all 96 notes follow f = 32.7032 × 2^((note − 1) / 12)', () => {
  const { ram, apu } = makeChip()
  // The release keeps the last note of each pattern alive: a pattern ends, and releases
  // its note, on the very tick its last row is applied.
  instrument(ram, 0, { sustain: 15, release: 6 })
  // three 32-row patterns at speed 1 hold notes 1–96, one per tick
  for (let p = 0; p < 3; p++) {
    pattern(ram, p, 1, Array.from({ length: 32 }, (_, r) => [1 + p * 32 + r, 0, 15]))
  }
  let previous = 0
  for (let p = 0; p < 3; p++) {
    apu.play(p, 2)
    for (let r = 0; r < 32; r++) {
      apu.tick()
      const note = 1 + p * 32 + r
      const s = status(ram, 2)
      assert.equal(s.active, true, `note ${note}`)
      expectFreq(s.freq, 32.7032 * 2 ** ((note - 1) / 12), `of note ${note}`)
      expectFreq(voice(apu, 2).freq, 32.7032 * 2 ** ((note - 1) / 12), `of note ${note} in voices[]`)
      assert.equal(voice(apu, 2).note, note)
      assert.ok(s.freq > previous, `note ${note} is higher than note ${note - 1}`)
      previous = s.freq
    }
  }
})

test('the frequency is stored little-endian in mirror bytes 2–3', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15 })
  pattern(ram, 0, 20, [[N('B-8'), 0, 15], null])
  apu.play(0, 1)
  apu.tick()
  // 7902 = 0x1EDE
  assert.equal(ram[STATUS + 8 + 2], 0xde)
  assert.equal(ram[STATUS + 8 + 3], 0x1e)
})

test('the frequency does not depend on volume or envelope', () => {
  assert.deepEqual(freqs({ attack: 9, decay: 9, sustain: 0 }, N('A-4'), 25), Array(25).fill(440))
})

test('sweep moves the pitch by `sweep` sixteenths of a semitone per tick', () => {
  // +16 = one semitone up per tick: A-4, A#4, B-4, C-5 … one octave after 12 ticks
  assert.deepEqual(freqs({ sweep: 16 }, N('A-4'), 13), [440, 466, 494, 523, 554, 587, 622, 659, 698, 740, 784, 831, 880])
  // −16 = one semitone down per tick
  assert.deepEqual(freqs({ sweep: -16 }, N('A-4'), 13), [440, 415, 392, 370, 349, 330, 311, 294, 277, 262, 247, 233, 220])
  // the conformance cart's chime: −8 from C-5 → 523.25, 508.36, 493.88, 479.82
  assert.deepEqual(freqs({ sweep: -8 }, N('C-5'), 4), [523, 508, 494, 480])
  // +3: 440.00, 444.79, 449.64 … and exactly one octave after 64 ticks
  const slow = freqs({ sweep: 3 }, N('A-4'), 65)
  assert.deepEqual(slow.slice(0, 3), [440, 445, 450])
  assert.equal(slow[10], 490) // 490.33
  assert.equal(slow[64], 880)
})

test('sweep is a signed byte: 0x80 is −128 and 0x7F is +127', () => {
  // −128 (8 semitones per tick) from B-8: 7902.13, 4978.03, 3135.96 … 783.99 … 49.00, 30.87
  const down = freqs({ sweep: -128 }, N('B-8'), 13)
  assert.deepEqual(down.slice(0, 3), [7902, 4978, 3136])
  assert.equal(down[5], 784)
  assert.equal(down[11], 49)
  assert.equal(down[12], 31) // below C-1: the pitch may go negative
  // +127 from C-1: 32.70, 51.73, 81.81 … 323.73 … 3204.63 … 50175.42
  const up = freqs({ sweep: 127 }, N('C-1'), 17)
  assert.deepEqual(up.slice(0, 3), [33, 52, 82])
  assert.equal(up[5], 324)
  assert.equal(up[10], 3205)
  assert.equal(up[16], 50175)
  // and the byte in RAM really is the two's complement
  const { ram } = makeChip()
  instrument(ram, 0, { sweep: -128 })
  assert.equal(readInstrument(ram, 0).sweep, -128)
})

test('a new note resets the sweep; rows without a note do not', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, sweep: 16 })
  pattern(ram, 0, 2, [[N('A-4'), 0, 15], null, [N('A-4'), 0, 15], null, null])
  apu.play(0, 0)
  const seen = []
  for (let t = 0; t < 9; t++) {
    apu.tick()
    seen.push(status(ram, 0).freq)
  }
  // ticks 0–3 keep climbing through the empty row; the note on tick 4 starts over
  assert.deepEqual(seen, [440, 466, 494, 523, 440, 466, 494, 523, 554])
})

test('sweep keeps running during the release', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 20, sweep: -16 })
  pattern(ram, 0, 2, [[N('A-4'), 0, 15], OFF, null, null])
  apu.play(0, 0)
  const seen = []
  for (let t = 0; t < 6; t++) {
    apu.tick()
    seen.push(status(ram, 0).freq)
  }
  assert.deepEqual(seen, [440, 415, 392, 370, 349, 330])
  assert.equal(voice(apu, 0).released, true)
})

test('vibrato: depth in sixteenths of a semitone, 64 phase steps per cycle', () => {
  // depth 16 (a semitone), speed 16 → a quarter cycle per tick: 0, +16, 0, −16 …
  assert.deepEqual(freqs({ vibrato: 16, vibspeed: 16 }, N('A-4'), 9), [440, 466, 440, 415, 440, 466, 440, 415, 440])
  // speed 8 → an eighth of a cycle per tick: 16 × sin(45°) = 11.31 → 11 → 457.83 Hz
  assert.deepEqual(freqs({ vibrato: 16, vibspeed: 8 }, N('A-4'), 9), [440, 458, 466, 458, 440, 423, 415, 423, 440])
  // depth 24, speed 1: a full cycle takes 64 ticks
  const slow = freqs({ vibrato: 24, vibspeed: 1 }, N('A-4'), 66)
  assert.equal(slow[0], 440)
  assert.equal(slow[1], 443) // 24 × sin(2π/64) = 2.35 → 2 → 443.19
  assert.equal(slow[8], 468) // 16.97 → 17 → 467.85
  assert.equal(slow[16], 480) // +24 → 479.82
  assert.equal(slow[32], 440)
  assert.equal(slow[48], 403) // −24 → 403.48
  assert.equal(slow[63], 437) // −2.35 → −2 → 436.84
  assert.equal(slow[64], 440)
  assert.equal(slow[65], 443)
})

test('vibrato phase is (age × vibspeed) mod 64', () => {
  // speed 255 ≡ −1 (mod 64): the cycle runs backwards. depth 32:
  // age 1: 32 × sin(−2π/64) = −3.14 → −3 → 435.26; age 2: −6.24 → −6 → 430.57;
  // age 3: −9.29 → −9 → 425.93; age 16: −32 → two semitones down, 392.00
  const back = freqs({ vibrato: 32, vibspeed: 255 }, N('A-4'), 17)
  assert.deepEqual(back.slice(0, 4), [440, 435, 431, 426])
  assert.equal(back[16], 392)
  // speed 64 and speed 0 never leave phase 0
  assert.deepEqual(freqs({ vibrato: 40, vibspeed: 64 }, N('A-4'), 6), [440, 440, 440, 440, 440, 440])
  assert.deepEqual(freqs({ vibrato: 40, vibspeed: 0 }, N('A-4'), 6), [440, 440, 440, 440, 440, 440])
  assert.deepEqual(freqs({ vibrato: 0, vibspeed: 13 }, N('A-4'), 6), [440, 440, 440, 440, 440, 440])
  // speed 32 alternates between phase 0 and phase 32 (sin π = 0): no audible vibrato
  assert.deepEqual(freqs({ vibrato: 40, vibspeed: 32 }, N('A-4'), 4), [440, 440, 440, 440])
})

test('a new note restarts the vibrato cycle', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, vibrato: 16, vibspeed: 16 })
  pattern(ram, 0, 3, [[N('A-4'), 0, 15], [N('A-4'), 0, 15], null, null])
  apu.play(0, 0)
  const seen = []
  for (let t = 0; t < 9; t++) {
    apu.tick()
    seen.push(status(ram, 0).freq)
  }
  // ages 0 1 2 | 0 1 2 3 4 5
  assert.deepEqual(seen, [440, 466, 440, 440, 466, 440, 415, 440, 466])
})

test('sweep and vibrato add up', () => {
  // E-3 (p = 448), sweep +2, vibrato 8 at speed 16:
  // p: 448, 450+8, 452, 454−8, 456, 458+8 → 164.81, 170.87, 167.21, 163.63, 169.64, 175.88
  assert.deepEqual(freqs({ sweep: 2, vibrato: 8, vibspeed: 16 }, N('E-3'), 6), [165, 171, 167, 164, 170, 176])
})

test('an inactive voice reports frequency 0', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 2 })
  pattern(ram, 0, 1, [[N('A-4'), 0, 15], OFF, null, null, null])
  apu.play(0, 0)
  const seen = []
  for (let t = 0; t < 5; t++) {
    apu.tick()
    seen.push(status(ram, 0).freq)
  }
  // release 2: active on ticks 1 and 2, inactive from tick 3
  assert.deepEqual(seen, [440, 440, 440, 0, 0])
  expectStatus(ram, 0, { active: false, level: 0 })
})

// ---------------------------------------------------------------------------------
// Added at reconciliation (reading R7 in model.js). §3 says "frequency in Hz, rounded,
// unsigned 16-bit" and is silent about a frequency that does not fit. 00-overview.md,
// design principle 1, decides it: "Given the same ROM, seed and per-tick button inputs,
// the machine produces the same pixels, the same memory and the same sound registers,
// on every host." Wrapping would put the last bits of the host's pow() into RAM once a
// sweep has run for a second or so; saturating at 65535 cannot differ between hosts.

test('a frequency above 65,535 Hz is reported as 65,535 (reading R7)', () => {
  // B-8 (pitch 1520) sweeping up 127 sixteenths per tick:
  //   ticks 0–4: 7,902.13  12,498.65  19,768.88  31,268.05  49,456.07 Hz
  //   tick 5: 32.7032 × 2^(2155/192) = 78,223.70 → does not fit → 65535 (wrapping would give 12688)
  const seen = freqs({ sweep: 127 }, N('B-8'), 200)
  assert.deepEqual(seen.slice(0, 7), [7902, 12499, 19769, 31268, 49456, 65535, 65535])
  assert.ok(seen.slice(5).every((f) => f === 65535), 'it stays at 65535 as the sweep goes on')
})

test('the mirror frequency never decreases during an upward sweep, however long (reading R7)', () => {
  // 3,000 ticks of the fastest sweep take the pitch past what a double can hold
  for (const sweep of [1, 16, 127]) {
    const { ram, apu } = makeChip()
    instrument(ram, 0, { sustain: 15, sweep })
    pattern(ram, 0, 255, [[N('A-4'), 0, 15], null], 32)
    apu.play(0, 2)
    let last = 0
    for (let t = 0; t < 3000; t++) {
      apu.tick()
      const s = status(ram, 2)
      assert.equal(s.active, true)
      assert.equal(s.level, 255)
      assert.ok(s.freq >= last, `sweep ${sweep}, tick ${t}: ${s.freq} Hz after ${last} Hz`)
      last = s.freq
    }
    if (sweep > 1) assert.equal(last, 65535)
  }
})

test('the highest frequencies that fit are rounded as usual; the next step up saturates', () => {
  // B-8 is pitch 1520; with a sweep of +5 the pitch is 2095, 2100, 2105, 2110, 2115 on
  // ticks 115–119: 62,989.26  64,136.58  65,304.81 Hz, then 66,494.3 and 67,705.5 Hz,
  // which do not fit.
  const seen = freqs({ sweep: 5 }, N('B-8'), 120)
  assert.deepEqual(seen.slice(115, 120), [62989, 64137, 65305, 65535, 65535])
})

// ---------------------------------------------------------------------------------
// Matrix against the reference formulas.

test('matrix: sweep × vibrato × vibspeed × note, every tick, through a release', () => {
  const sweeps = [0, 1, -1, 3, -7, 20, -33]
  const depths = [0, 1, 5, 16, 100]
  const speeds = [0, 1, 3, 8, 21, 32, 64, 77, 255]
  const notes = [N('C-2'), N('A-4'), N('G-7')]
  let cases = 0
  let compared = 0
  for (const sweep of sweeps) {
    for (const vibrato of depths) {
      for (const vibspeed of speeds) {
        const note = notes[cases % notes.length]
        const channel = cases % 4
        const ins = { wave: cases % 6, attack: 2, decay: 3, sustain: 10, release: 30, vibrato, vibspeed, sweep }
        const { ram, apu } = makeChip()
        instrument(ram, 9, ins)
        // note-off row on tick 40; the release lasts 30 more ticks
        pattern(ram, 30, 40, [[note, 9, 13], OFF])
        apu.play(30, channel)
        for (let t = 0; t < 70; t++) {
          apu.tick()
          const exact = hertz(pitchOf(note, sweep * t, vibratoOffset(t, vibrato, vibspeed)))
          const s = status(ram, channel)
          assert.equal(s.active, true, `active on tick ${t} ${JSON.stringify(ins)}`)
          if (vibratoIsBorderline(t, vibrato, vibspeed)) continue
          const at = `on tick ${t} of note ${note} with ${JSON.stringify(ins)}`
          expectFreq(s.freq, Math.min(exact, 65535), at) // saturating: reading R7
          if (exact < 65000) expectFreq(voice(apu, channel).freq, exact, `in voices[] ${at}`)
          compared++
        }
        apu.tick()
        expectStatus(ram, channel, { active: false, freq: 0, level: 0 }, `after the release ${JSON.stringify(ins)}`)
        cases++
      }
    }
  }
  assert.equal(cases, 315)
  assert.ok(compared > 20000, `only ${compared} comparisons were made`)
})
