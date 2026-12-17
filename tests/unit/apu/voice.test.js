// Voices: envelope, level, pitch, sweep, vibrato (docs/spec/03-audio.md §2).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chip, instrument, pattern, status, collect, ticks, hz, OFF, NOTE } from './kit.js'

test('a fresh chip is silent and its voices have the documented shape', () => {
  const { apu, ram } = chip()
  assert.equal(apu.voices.length, 4)
  for (const v of apu.voices) {
    for (const key of ['active', 'note', 'instrument', 'volume', 'age', 'released', 'level', 'freq']) {
      assert.ok(key in v, `voice.${key}`)
    }
    assert.equal(v.active, false)
    assert.equal(v.level, 0)
    assert.equal(v.freq, 0)
  }
  apu.tick()
  for (let ch = 0; ch < 4; ch++) {
    assert.deepEqual(status(ram, ch), {
      wave: 0, level: 0, freq: 0, pattern: 0xff, row: 0, instrument: 0, active: false, sfx: false,
    })
  }
  assert.equal(ram[0x7180], 0xff)
})

test('envelope: attack, decay, sustain and release, tick by tick', () => {
  const { apu, ram } = chip()
  // A = 4, D = 5, S = 6 (S255 = 102), R = 3; volume 15 so level == env
  instrument(ram, 0, { attack: 4, decay: 5, sustain: 6, release: 3 })
  const rows = new Array(21).fill(null)
  rows[0] = [NOTE.A4, 0, 15]
  rows[20] = OFF
  pattern(ram, 0, 1, rows, 30)
  apu.play(0, 0)
  const levels = collect(apu, ram, 0, 'level', 25)
  assert.deepEqual(levels.slice(0, 10), [
    0, 63, 127, 191, // attack: floor(255 * age / 4)
    255, 225, 194, 164, 133, // decay: 255 - floor(153 * (age - 4) / 5)
    102, // sustain
  ])
  assert.deepEqual(levels.slice(10, 20), new Array(10).fill(102))
  // note-off on tick 20: floor(102 * (3 - relAge) / 3), then inactive once relAge == 3
  assert.deepEqual(levels.slice(20), [102, 68, 34, 0, 0])
})

test('the voice goes inactive exactly when relAge reaches the release time', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { release: 3 })
  pattern(ram, 0, 2, [[NOTE.A4, 0, 15], OFF, null, null, null])
  apu.play(0, 0)
  const active = collect(apu, ram, 0, 'active', 7)
  // off on tick 2 (relAge 0); relAge 3 on tick 5
  assert.deepEqual(active, [true, true, true, true, true, false, false])
  assert.equal(status(ram, 0).freq, 0)
  assert.equal(apu.voices[0].active, false)
  assert.equal(apu.voices[0].level, 0)
})

test('level = floor(volume * env / 15)', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { attack: 2, decay: 10, sustain: 8, release: 12 })
  pattern(ram, 0, 12, [[NOTE.C3, 0, 10], null])
  apu.play(0, 0)
  // env 0, 127, 255, then decay: 255 - floor(119 * k / 10)
  assert.deepEqual(collect(apu, ram, 0, 'level', 5), [
    0,
    Math.floor((10 * 127) / 15), // 84
    Math.floor((10 * 255) / 15), // 170
    Math.floor((10 * (255 - 11)) / 15),
    Math.floor((10 * (255 - 23)) / 15),
  ])
  assert.equal(status(ram, 0).level, 154)
})

test('volume 0 still triggers an active, silent voice', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  pattern(ram, 0, 4, [[NOTE.A4, 0, 0]])
  apu.play(0, 0)
  apu.tick()
  assert.equal(status(ram, 0).active, true)
  assert.equal(status(ram, 0).level, 0)
  assert.equal(status(ram, 0).freq, 440)
})

test('instant attack and decay land on the sustain level at once', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { attack: 0, decay: 0, sustain: 5 })
  instrument(ram, 1, { attack: 0, decay: 3, sustain: 0 })
  pattern(ram, 0, 8, [[NOTE.A4, 0, 15]])
  pattern(ram, 1, 8, [[NOTE.A4, 1, 15]])
  apu.play(0, 0)
  apu.play(1, 1)
  assert.deepEqual(collect(apu, ram, 0, 'level', 3), [85, 85, 85])
  // decay to sustain 0: 255, 170, 85, 0 — and the voice stays active at level 0
  assert.equal(status(ram, 1).level, 85)
  ticks(apu, 2)
  assert.equal(status(ram, 1).level, 0)
  assert.equal(status(ram, 1).active, true)
})

// "if age < A: env = floor(255 × age / A); else if age < A + D: …; else: env = S255":
// with no decay the envelope never reaches 255, it goes from the attack ramp to sustain.
test('an attack with no decay steps from the ramp straight to the sustain level', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { attack: 3, decay: 0, sustain: 5 })
  instrument(ram, 1, { attack: 1, decay: 0, sustain: 0 })
  instrument(ram, 2, { attack: 4, decay: 2, sustain: 15 })
  for (let i = 0; i < 3; i++) {
    pattern(ram, i, 8, [[NOTE.A4, i, 15], null]) // 16 ticks, so nothing ends in the 8 looked at
    apu.play(i, i)
  }
  const seen = [[], [], []]
  for (let t = 0; t < 8; t++) {
    apu.tick()
    for (let ch = 0; ch < 3; ch++) seen[ch].push(status(ram, ch).level)
  }
  assert.deepEqual(seen[0], [0, 85, 170, 85, 85, 85, 85, 85])
  assert.deepEqual(seen[1], [0, 0, 0, 0, 0, 0, 0, 0])
  assert.deepEqual(seen[2], [0, 63, 127, 191, 255, 255, 255, 255])
})

test('note-off in the middle of the attack releases from the envelope value at that age', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { attack: 10, release: 4 })
  pattern(ram, 0, 5, [[NOTE.A4, 0, 15], OFF, null, null])
  apu.play(0, 0)
  const levels = collect(apu, ram, 0, 'level', 10)
  // attack 0, 25, 51, 76, 102; off at age 5 where env = floor(255 * 5 / 10) = 127
  assert.deepEqual(levels, [0, 25, 51, 76, 102, 127, 95, 63, 31, 0])
  assert.equal(apu.voices[0].active, false)
})

test('release 0 cuts the voice on the note-off tick', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { release: 0 })
  pattern(ram, 0, 3, [[NOTE.A4, 0, 15], OFF, null])
  apu.play(0, 0)
  assert.deepEqual(collect(apu, ram, 0, 'level', 5), [255, 255, 255, 0, 0])
  assert.equal(status(ram, 0).active, false)
})

test('a second note-off does not restart the release', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { release: 10 })
  pattern(ram, 0, 2, [[NOTE.A4, 0, 15], OFF, OFF, null])
  apu.play(0, 0)
  assert.deepEqual(collect(apu, ram, 0, 'level', 7), [255, 255, 255, 229, 204, 178, 153])
})

test('a note-off with nothing sounding does nothing', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  pattern(ram, 0, 1, [OFF, OFF])
  apu.play(0, 0)
  ticks(apu, 2)
  assert.equal(apu.voices[0].active, false)
  assert.equal(apu.voices[0].released, false)
})

test('a new trigger resets age, release and sweep, and takes the new instrument and volume', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { wave: 3, release: 20, sweep: 4 })
  instrument(ram, 9, { wave: 4, attack: 3 })
  pattern(ram, 0, 4, [[NOTE.A4, 0, 15], OFF, [NOTE.C4, 9, 12], null])
  apu.play(0, 2)
  ticks(apu, 6)
  const v = apu.voices[2]
  assert.equal(v.released, true)
  assert.equal(v.sweepOffset, 24)
  assert.equal(v.age, 6)
  ticks(apu, 3) // the trigger on tick 8
  assert.deepEqual(
    { active: v.active, note: v.note, instrument: v.instrument, volume: v.volume, age: v.age, released: v.released, sweepOffset: v.sweepOffset },
    { active: true, note: NOTE.C4, instrument: 9, volume: 12, age: 1, released: false, sweepOffset: 0 }
  )
  assert.equal(v.level, 0) // attack 3 at age 0
  assert.deepEqual(status(ram, 2), {
    wave: 4, level: 0, freq: 262, pattern: 0, row: 2, instrument: 9, active: true, sfx: true,
  })
  apu.tick()
  assert.equal(status(ram, 2).level, Math.floor((12 * 85) / 15))
})

test('age counts the ticks since the trigger', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  pattern(ram, 0, 30, [[NOTE.A4, 0, 15]])
  apu.play(0, 0)
  assert.equal(apu.voices[0].active, false) // nothing happens until the tick
  for (let n = 1; n <= 5; n++) {
    apu.tick()
    assert.equal(apu.voices[0].age, n)
  }
})

test('pitch: note numbers map to the documented frequencies', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  const expected = { 1: 33, 13: 65, 25: 131, 32: 196, 37: 262, 46: 440, 49: 523, 58: 880, 96: 7902 }
  for (const [note, freq] of Object.entries(expected)) {
    pattern(ram, 0, 2, [[Number(note), 0, 15]])
    apu.play(0, 0)
    apu.tick()
    assert.equal(status(ram, 0).freq, freq, `note ${note}`)
    assert.equal(status(ram, 0).freq, Math.round(hz((note - 1) * 16)))
    assert.ok(Math.abs(apu.voices[0].freq - hz((note - 1) * 16)) < 1e-9, 'voice.freq is the exact frequency')
  }
})

test('sweep moves the pitch by a signed number of 1/16 semitones every tick', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { sweep: 16 }) // one semitone up per tick
  instrument(ram, 1, { sweep: -16 })
  instrument(ram, 2, { sweep: -8 })
  pattern(ram, 0, 40, [[NOTE.A4, 0, 15]])
  pattern(ram, 1, 40, [[NOTE.A4, 1, 15]])
  pattern(ram, 2, 40, [[NOTE.C5, 2, 15]])
  apu.play(0, 0)
  apu.play(1, 1)
  apu.play(2, 2)
  const up = []
  const down = []
  const slow = []
  for (let i = 0; i < 13; i++) {
    apu.tick()
    up.push(status(ram, 0).freq)
    down.push(status(ram, 1).freq)
    slow.push(status(ram, 2).freq)
  }
  assert.deepEqual(up.slice(0, 3), [440, 466, 494])
  assert.equal(up[12], 880)
  assert.deepEqual(down.slice(0, 3), [440, 415, 392])
  assert.equal(down[12], 220)
  assert.deepEqual(slow.slice(0, 3), [523, 508, 494])
  assert.equal(apu.voices[1].sweepOffset, -16 * 13)
})

test('vibrato: round(depth * sin(2π * ((age * speed) mod 64) / 64))', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { vibrato: 16, vibspeed: 16 }) // ± one semitone, period 4 ticks
  instrument(ram, 1, { vibrato: 16, vibspeed: 8 })
  instrument(ram, 2, { vibrato: 16, vibspeed: 0 })
  instrument(ram, 3, { vibrato: 3, vibspeed: 5 })
  for (let i = 0; i < 4; i++) pattern(ram, i, 60, [[NOTE.A4, i, 15], null], 2)
  for (let i = 0; i < 4; i++) apu.play(i, i)
  const seen = [[], [], [], []]
  for (let t = 0; t < 70; t++) {
    apu.tick()
    for (let ch = 0; ch < 4; ch++) seen[ch].push(status(ram, ch).freq)
  }
  assert.deepEqual(seen[0].slice(0, 8), [440, 466, 440, 415, 440, 466, 440, 415])
  const base = (NOTE.A4 - 1) * 16
  // speed 8: phases 0, 8, 16, 24, 32 … → offsets 0, 11, 16, 11, 0, -11, -16, -11
  const offsets = [0, 11, 16, 11, 0, -11, -16, -11]
  assert.deepEqual(seen[1].slice(0, 8), offsets.map((o) => Math.round(hz(base + o))))
  assert.ok(seen[2].every((f) => f === 440), 'speed 0 never leaves the note')
  for (let t = 0; t < 70; t++) {
    const vib = Math.round(3 * Math.sin((2 * Math.PI * ((t * 5) % 64)) / 64))
    assert.equal(seen[3][t], Math.round(hz(base + vib)), `tick ${t}`)
  }
})

// 03-audio.md §3: "frequency in Hz, rounded, unsigned 16-bit" does not say what happens
// above 65535 Hz. The chip saturates, because 00-overview.md requires "the same memory
// and the same sound registers, on every host", and a wrapped value would be the last
// bits of the host's pow() (see notes/issues/apu-reconcile.md).
test('the mirrored frequency saturates at 65535 Hz and bottoms out at 0', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { sweep: 127 })
  instrument(ram, 1, { sweep: -128 })
  pattern(ram, 0, 60, [[NOTE.B8, 0, 15], null], 32)
  pattern(ram, 1, 60, [[NOTE.C1, 1, 15], null], 32)
  apu.play(0, 0)
  apu.play(1, 1)
  const high = collect(apu, ram, 0, 'freq', 8)
  const exact = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => Math.round(hz(1520 + 127 * k)))
  assert.ok(exact[4] < 65536 && exact[5] > 65536)
  assert.deepEqual(high, exact.map((f) => Math.min(f, 65535)))
  assert.deepEqual(high.slice(4), [49456, 65535, 65535, 65535])
  assert.equal(apu.voices[0].freq, hz(1520 + 127 * 7), 'voices[].freq stays exact')
  ticks(apu, 298)
  assert.equal(status(ram, 1).freq, 0)
  assert.equal(status(ram, 1).active, true)
  assert.equal(apu.voices[1].sweepOffset, -128 * 306)
  assert.equal(status(ram, 0).freq, 65535)
  ticks(apu, 1500) // the pitch is now beyond what a float can hold: still well-formed
  assert.equal(apu.voices[0].freq, Infinity)
  assert.equal(status(ram, 0).active, true)
  assert.equal(status(ram, 0).freq, 65535)
  assert.equal(status(ram, 0).level, 255)
})

/** The next representable double above (dir = 1) or below (dir = -1) a positive x. */
function nudge(x, dir) {
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0, x)
  view.setBigUint64(0, view.getBigUint64(0) + BigInt(dir))
  return view.getFloat64(0)
}

// 00-overview.md, design principle 1: "the same memory and the same sound registers, on
// every host". The mirror frequency and the vibrato offset come from pow() and sin(),
// which hosts may round differently in the last bits. These checks show that no value
// the chip can reach is close enough to a rounding boundary for that to matter.
test('host independence: no reachable frequency is near a rounding boundary of the mirror', () => {
  const mirror = (f) => Math.min(Math.round(f), 65535)
  let closest = Infinity
  // every pitch from far below 0.5 Hz to the point where a double overflows
  for (let p = -8000; p <= 200000; p++) {
    const f = hz(p)
    if (f < 70000) closest = Math.min(closest, Math.abs(f - Math.floor(f) - 0.5) / f)
    // a host whose pow() is off by a few units in the last place mirrors the same value
    let lo = f
    let hi = f
    for (let i = 0; i < 4 && Number.isFinite(hi); i++) {
      lo = nudge(lo, -1)
      hi = nudge(hi, 1)
    }
    assert.equal(mirror(lo), mirror(f), `pitch ${p}`)
    assert.equal(mirror(hi), mirror(f), `pitch ${p}`)
  }
  // far more room than any reasonable pow() error (a few 1e-16)
  assert.ok(closest > 1e-9, `closest relative distance to x.5 is ${closest}`)
})

test('host independence: no vibrato product is near a rounding boundary', () => {
  let closest = Infinity
  for (let depth = 0; depth < 256; depth++) {
    for (let k = 0; k < 64; k++) {
      const x = Math.abs(depth * Math.sin((2 * Math.PI * k) / 64))
      closest = Math.min(closest, Math.abs(x - Math.floor(x) - 0.5))
    }
  }
  assert.ok(closest > 1e-6, `closest distance to x.5 is ${closest}`)
})

test('vibrato at the zero crossings of the sine is exactly 0, never a stray ±1 or -0', () => {
  // sin(π) is 1.2e-16 in floating point, not 0; with depth 255 the product must still round to 0
  const { apu, ram } = chip()
  instrument(ram, 0, { vibrato: 255, vibspeed: 32 }) // phase alternates 0, 32
  instrument(ram, 1, { vibrato: 255, vibspeed: 16 }) // phase 0, 16, 32, 48
  pattern(ram, 0, 60, [[NOTE.A4, 0, 15], null], 32)
  pattern(ram, 1, 60, [[NOTE.A4, 1, 15], null], 32)
  apu.play(0, 0)
  apu.play(1, 1)
  const base = (NOTE.A4 - 1) * 16
  for (let t = 0; t < 8; t++) {
    apu.tick()
    assert.equal(status(ram, 0).freq, 440, `tick ${t}`)
    const vib = [0, 255, 0, -255][t % 4]
    assert.equal(status(ram, 1).freq, Math.min(65535, Math.round(hz(base + vib))), `tick ${t}`)
    assert.ok(Object.is(apu.voices[0].freq, hz(base)), `tick ${t}`)
  }
})

test('instrument bytes are read live: editing the instrument changes a sounding note', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { wave: 2, sustain: 15 })
  pattern(ram, 0, 30, [[NOTE.A4, 0, 15]])
  apu.play(0, 0)
  ticks(apu, 3)
  assert.equal(status(ram, 0).level, 255)
  instrument(ram, 0, { wave: 4, sustain: 3 })
  apu.tick()
  assert.equal(status(ram, 0).level, 51)
  assert.equal(status(ram, 0).wave, 4)
})

test('a sustain byte above 15 is treated as 15', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { sustain: 200 })
  pattern(ram, 0, 30, [[NOTE.A4, 0, 15]])
  apu.play(0, 0)
  ticks(apu, 2)
  assert.equal(status(ram, 0).level, 255)
})
