// 03-audio.md §2: the envelope and level of a voice, tick by tick.
// Literal expectations are worked by hand from the formulas; the matrix tests use the
// reference formulas in formulas.js.

import test from 'node:test'
import assert from 'node:assert/strict'
import { makeChip, instrument, pattern, status, voice, expectStatus, N, OFF } from './kit.js'
import { envelopeSeries, levelOf, hertz } from './formulas.js'

/**
 * Play one long note as a sound effect on `channel` and return the mirror level after
 * each of the first `count` ticks (the trigger tick first).
 */
function levels(ins, volume, count, channel = 0) {
  const { ram, apu } = makeChip()
  instrument(ram, 3, ins)
  pattern(ram, 7, 255, [[N('A-4'), 3, volume], null])
  apu.play(7, channel)
  const out = []
  for (let t = 0; t < count; t++) {
    apu.tick()
    out.push(status(ram, channel).level)
  }
  return out
}

test('attack rises linearly from 0 to full: env = floor(255 × age / A)', () => {
  // A = 4: 0, 63.75, 127.5, 191.25 then full
  assert.deepEqual(levels({ attack: 4, decay: 0, sustain: 15 }, 15, 7), [0, 63, 127, 191, 255, 255, 255])
  // A = 1: silent on the trigger tick only
  assert.deepEqual(levels({ attack: 1, decay: 0, sustain: 15 }, 15, 3), [0, 255, 255])
  // A = 3: 0, 85, 170
  assert.deepEqual(levels({ attack: 3, decay: 0, sustain: 15 }, 15, 5), [0, 85, 170, 255, 255])
})

test('attack 0 is instant', () => {
  assert.deepEqual(levels({ attack: 0, decay: 0, sustain: 15 }, 15, 3), [255, 255, 255])
})

test('decay falls from full to the sustain level: env = 255 − floor((255 − S×17) × (age − A) / D)', () => {
  // The worked instrument of the conformance cart: A 2, D 10, S 8 (136), volume 10.
  // env:   0 127 255 244 232 220 208 196 184 172 160 148 136 136
  // level: floor(10 × env / 15)
  assert.deepEqual(
    levels({ wave: 3, attack: 2, decay: 10, sustain: 8, release: 12 }, 10, 15),
    [0, 84, 170, 162, 154, 146, 138, 130, 122, 114, 106, 98, 90, 90, 90]
  )
})

test('decay to sustain 0 leaves an active voice at level 0', () => {
  // A 0, D 6, S 0: 255, 255−42, 255−85, 255−127, 255−170, 255−212, then 0
  const { ram, apu } = makeChip()
  instrument(ram, 1, { attack: 0, decay: 6, sustain: 0, release: 4 })
  pattern(ram, 0, 255, [[N('C-5'), 1, 15], null])
  apu.play(0, 2)
  const seen = []
  for (let t = 0; t < 9; t++) {
    apu.tick()
    seen.push(status(ram, 2).level)
  }
  assert.deepEqual(seen, [255, 213, 170, 128, 85, 43, 0, 0, 0])
  expectStatus(ram, 2, { active: true, freq: 523, level: 0 }, 'after the decay reached sustain 0')
  assert.equal(voice(apu, 2).active, true)
  assert.equal(voice(apu, 2).released, false)
})

test('with attack 0 and decay 0 the envelope is the sustain level from the first tick', () => {
  assert.deepEqual(levels({ attack: 0, decay: 0, sustain: 8 }, 15, 3), [136, 136, 136])
  assert.deepEqual(levels({ attack: 0, decay: 0, sustain: 1 }, 15, 2), [17, 17])
  assert.deepEqual(levels({ attack: 0, decay: 0, sustain: 0 }, 15, 2), [0, 0])
})

test('with decay 0 the envelope steps from the end of the attack straight to sustain', () => {
  // A 2, D 0, S 4 (68): 0, 127, then 68
  assert.deepEqual(levels({ attack: 2, decay: 0, sustain: 4 }, 15, 5), [0, 127, 68, 68, 68])
})

test('sustain level S maps to S × 17', () => {
  for (let s = 0; s <= 15; s++) {
    assert.deepEqual(levels({ attack: 0, decay: 0, sustain: s }, 15, 2), [s * 17, s * 17], `sustain ${s}`)
  }
})

test('level = floor(volume × env / 15) for every volume', () => {
  for (let v = 0; v <= 15; v++) {
    // full envelope: exactly 17 × volume
    assert.deepEqual(levels({ sustain: 15 }, v, 1), [17 * v], `volume ${v} at env 255`)
    // env 136 (sustain 8)
    assert.deepEqual(levels({ sustain: 8 }, v, 1), [Math.floor((v * 136) / 15)], `volume ${v} at env 136`)
  }
  // spot values worked by hand: 7 × 136 / 15 = 63.47, 10 × 136 / 15 = 90.67, 1 × 255 / 15 = 17
  assert.deepEqual(levels({ sustain: 8 }, 7, 1), [63])
  assert.deepEqual(levels({ sustain: 8 }, 10, 1), [90])
  assert.deepEqual(levels({ sustain: 15 }, 1, 1), [17])
})

test('a note with volume 0 is an active voice with level 0', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15 })
  pattern(ram, 0, 10, [[N('A-4'), 0, 0], null])
  apu.play(0, 1)
  apu.tick()
  expectStatus(ram, 1, { active: true, level: 0, freq: 440 })
  assert.equal(voice(apu, 1).volume, 0)
  assert.equal(voice(apu, 1).active, true)
})

test('release falls linearly to silence, then the voice becomes inactive', () => {
  // A 0, D 0, S 15, R 4; note-off row on tick 3.
  // tick 3: relAge 0 → floor(255 × 4 / 4) = 255; then 191, 127, 63; tick 7: inactive.
  const { ram, apu } = makeChip()
  instrument(ram, 2, { attack: 0, decay: 0, sustain: 15, release: 4 })
  pattern(ram, 5, 1, [[N('A-4'), 2, 15], null, null, OFF, null, null, null, null, null, null])
  apu.play(5, 0)
  const level = []
  const active = []
  const released = []
  for (let t = 0; t < 10; t++) {
    apu.tick()
    level.push(status(ram, 0).level)
    active.push(status(ram, 0).active)
    released.push(voice(apu, 0).active && voice(apu, 0).released)
  }
  assert.deepEqual(level, [255, 255, 255, 255, 191, 127, 63, 0, 0, 0])
  assert.deepEqual(active, [true, true, true, true, true, true, true, false, false, false])
  assert.deepEqual(released, [false, false, false, true, true, true, true, false, false, false])
})

test('the release is scaled by volume like any other envelope value', () => {
  // same as above at volume 9: floor(9 × {255, 191, 127, 63} / 15) = 153, 114, 76, 37
  const { ram, apu } = makeChip()
  instrument(ram, 2, { attack: 0, decay: 0, sustain: 15, release: 4 })
  pattern(ram, 5, 1, [[N('A-4'), 2, 9], null, null, OFF, null, null, null, null, null, null])
  apu.play(5, 3)
  const level = []
  for (let t = 0; t < 8; t++) {
    apu.tick()
    level.push(status(ram, 3).level)
  }
  assert.deepEqual(level, [153, 153, 153, 153, 114, 76, 37, 0])
})

test('release 0 silences the voice on the tick of the note-off', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 2, { attack: 0, decay: 0, sustain: 15, release: 0 })
  pattern(ram, 5, 1, [[N('A-4'), 2, 15], null, null, OFF, null, null])
  apu.play(5, 0)
  const seen = []
  for (let t = 0; t < 6; t++) {
    apu.tick()
    const s = status(ram, 0)
    seen.push([s.level, s.active, s.freq])
  }
  assert.deepEqual(seen, [
    [255, true, 440],
    [255, true, 440],
    [255, true, 440],
    [0, false, 0],
    [0, false, 0],
    [0, false, 0],
  ])
  assert.equal(voice(apu, 0).active, false)
})

test('release starts from the sustain level when the note is released while sustaining', () => {
  // A 1, D 2, S 5 (85), R 5, note-off on tick 6: 85, 68, 51, 34, 17, inactive
  const { ram, apu } = makeChip()
  instrument(ram, 0, { attack: 1, decay: 2, sustain: 5, release: 5 })
  pattern(ram, 0, 6, [[N('C-3'), 0, 15], OFF, null, null])
  apu.play(0, 0)
  const level = []
  for (let t = 0; t < 13; t++) {
    apu.tick()
    level.push(status(ram, 0).level)
  }
  // attack: 0, 255; decay: 255 − floor(170 × 1 / 2) = 170; sustain 85 …
  assert.deepEqual(level, [0, 255, 170, 85, 85, 85, 85, 68, 51, 34, 17, 0, 0])
  expectStatus(ram, 0, { active: false })
})

test('a note-off during the attack releases from the envelope value at that age', () => {
  // A 10, R 5, note-off row on tick 4. Attack: 0, 25, 51, 76; at age 4 the envelope is
  // floor(255 × 4 / 10) = 102, so the release runs 102, 81, 61, 40, 20, inactive.
  const { ram, apu } = makeChip()
  instrument(ram, 0, { attack: 10, decay: 0, sustain: 15, release: 5 })
  pattern(ram, 0, 4, [[N('C-3'), 0, 15], OFF, null, null])
  apu.play(0, 0)
  const level = []
  for (let t = 0; t < 11; t++) {
    apu.tick()
    level.push(status(ram, 0).level)
  }
  assert.deepEqual(level, [0, 25, 51, 76, 102, 81, 61, 40, 20, 0, 0])
  expectStatus(ram, 0, { active: false })
})

test('a note-off during the decay releases from the envelope value at that age', () => {
  // A 0, D 8, S 0, R 3, note-off row on tick 2. Decay: 255, 224; at age 2 the envelope
  // is 255 − floor(255 × 2 / 8) = 192, so the release runs 192, 128, 64, inactive.
  const { ram, apu } = makeChip()
  instrument(ram, 0, { attack: 0, decay: 8, sustain: 0, release: 3 })
  pattern(ram, 0, 2, [[N('C-3'), 0, 15], OFF, null, null])
  apu.play(0, 0)
  const level = []
  for (let t = 0; t < 7; t++) {
    apu.tick()
    level.push(status(ram, 0).level)
  }
  assert.deepEqual(level, [255, 224, 192, 128, 64, 0, 0])
})

test('a second note-off does not restart the release', () => {
  // R 8, note-offs on ticks 3 and 5: 255 × (8 − j) / 8 → 255, 223, 191, 159, 127, 95, 63, 31
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 8 })
  pattern(ram, 0, 1, [[N('C-3'), 0, 15], null, null, OFF, null, OFF, null, null, null, null, null, null, null])
  apu.play(0, 0)
  const level = []
  for (let t = 0; t < 13; t++) {
    apu.tick()
    level.push(status(ram, 0).level)
  }
  assert.deepEqual(level, [255, 255, 255, 255, 223, 191, 159, 127, 95, 63, 31, 0, 0])
})

test('a note-off for an inactive voice does nothing', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 8 })
  pattern(ram, 0, 1, [OFF, OFF, null, OFF])
  apu.play(0, 0)
  for (let t = 0; t < 4; t++) {
    apu.tick()
    expectStatus(ram, 0, { active: false, level: 0, freq: 0 }, `on tick ${t}`)
    assert.equal(voice(apu, 0).active, false)
  }
})

test('a new note during the release starts a fresh envelope', () => {
  // A 2, R 10. Note on tick 0, off on tick 3, new note on tick 5.
  const { ram, apu } = makeChip()
  instrument(ram, 0, { attack: 2, decay: 0, sustain: 15, release: 10 })
  pattern(ram, 0, 1, [[N('C-3'), 0, 15], null, null, OFF, null, [N('E-3'), 0, 15], null, null, null])
  apu.play(0, 0)
  const level = []
  for (let t = 0; t < 8; t++) {
    apu.tick()
    level.push(status(ram, 0).level)
  }
  // attack 0, 127, 255; release 255, floor(255 × 9 / 10) = 229; retrigger 0, 127, 255
  assert.deepEqual(level, [0, 127, 255, 255, 229, 0, 127, 255])
  const v = voice(apu, 0)
  assert.equal(v.released, false)
  assert.equal(v.note, N('E-3'))
  assert.equal(v.age, 3)
})

test('trigger and note-off in the same tick: the release starts from the age-0 envelope', () => {
  // A one-row pattern at speed 1 ends on the tick it starts, so its note is released at
  // once. Instant attack → relStart 255 → 255, 170, 85, inactive.
  {
    const { ram, apu } = makeChip()
    instrument(ram, 0, { attack: 0, decay: 0, sustain: 15, release: 3 })
    pattern(ram, 0, 1, [[N('C-3'), 0, 15]])
    apu.play(0, 0)
    const seen = []
    for (let t = 0; t < 5; t++) {
      apu.tick()
      seen.push([status(ram, 0).level, status(ram, 0).active])
    }
    assert.deepEqual(seen, [[255, true], [170, true], [85, true], [0, false], [0, false]])
  }
  // With an attack the age-0 envelope is 0: the voice is active but silent for R ticks.
  {
    const { ram, apu } = makeChip()
    instrument(ram, 0, { attack: 5, decay: 0, sustain: 15, release: 3 })
    pattern(ram, 0, 1, [[N('C-3'), 0, 15]])
    apu.play(0, 0)
    const seen = []
    for (let t = 0; t < 5; t++) {
      apu.tick()
      seen.push([status(ram, 0).level, status(ram, 0).active])
    }
    assert.deepEqual(seen, [[0, true], [0, true], [0, true], [0, false], [0, false]])
  }
  // With release 0 the voice never gets to sound.
  {
    const { ram, apu } = makeChip()
    instrument(ram, 0, { attack: 0, decay: 0, sustain: 15, release: 0 })
    pattern(ram, 0, 1, [[N('C-3'), 0, 15]])
    apu.play(0, 0)
    apu.tick()
    expectStatus(ram, 0, { active: false, level: 0, freq: 0 })
  }
})

test('voices[] exposes the documented fields and age counts ticks since the trigger', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 6, { wave: 4, attack: 4, decay: 0, sustain: 15, release: 6 })
  pattern(ram, 2, 255, [[N('G-4'), 6, 12], null])
  assert.equal(apu.voices.length, 4)
  apu.play(2, 1)
  for (let t = 0; t < 6; t++) {
    apu.tick()
    const v = voice(apu, 1)
    assert.equal(v.active, true)
    assert.equal(v.note, N('G-4'))
    assert.equal(v.instrument, 6)
    assert.equal(v.volume, 12)
    assert.equal(v.age, t + 1, `age after tick ${t} (the voice step ends with age += 1)`)
    assert.equal(v.released, false)
    assert.equal(v.level, status(ram, 1).level, 'voice level equals the mirror level')
    assert.ok(Math.abs(v.freq - 391.9955) <= 0.501, `voice freq is G-4 in Hz, got ${v.freq}`)
  }
  // levels at volume 12 with attack 4: floor(12 × {0, 63, 127, 191, 255, 255} / 15)
  assert.equal(voice(apu, 1).level, 204)
  for (const ch of [0, 2, 3]) {
    assert.equal(voice(apu, ch).active, false, `channel ${ch} was never triggered`)
    assert.equal(voice(apu, ch).level, 0)
  }
})

// ---------------------------------------------------------------------------------
// Matrix: every combination of attack/decay/sustain/release below, compared with the
// reference formulas on every tick from the trigger until after the voice has died.

const ATTACKS = [0, 1, 2, 7, 30]
const DECAYS = [0, 1, 5, 24]
const SUSTAINS = [0, 1, 8, 15]
const RELEASES = [0, 1, 3, 20]
const VOLUMES = [15, 10, 7, 1]

/**
 * Drive one note and check mirror and voices on every tick against the formulas.
 * via 'row': a note-off row at tick offTick; via 'silence': silence() before that tick.
 */
function checkNote({ ins, volume, offTick, via, channel }) {
  const label = `${JSON.stringify(ins)} volume ${volume} note-off on tick ${offTick} via ${via}`
  const { ram, apu } = makeChip()
  const note = N('D-4')
  instrument(ram, 11, ins)
  if (via === 'row') pattern(ram, 20, offTick, [[note, 11, volume], OFF])
  else pattern(ram, 20, 255, [[note, 11, volume], null])
  apu.play(20, channel)
  const count = offTick + ins.release + 3
  const series = envelopeSeries(ins, offTick, count)
  const freq = Math.round(hertz((note - 1) * 16))
  for (let t = 0; t < count; t++) {
    if (via === 'silence' && t === offTick) apu.silence(channel)
    apu.tick()
    const env = series[t]
    const s = status(ram, channel)
    const v = voice(apu, channel)
    const at = `on tick ${t} — ${label}`
    if (env === null) {
      assert.equal(s.active, false, `mirror active ${at}`)
      assert.equal(s.level, 0, `mirror level ${at}`)
      assert.equal(s.freq, 0, `mirror freq ${at}`)
      assert.equal(v.active, false, `voice active ${at}`)
      assert.equal(v.level, 0, `voice level ${at}`)
    } else {
      const level = levelOf(volume, env)
      assert.equal(s.active, true, `mirror active ${at}`)
      assert.equal(s.level, level, `mirror level ${at} (env ${env})`)
      assert.equal(s.freq, freq, `mirror freq ${at}`)
      assert.equal(s.instrument, 11, `mirror instrument ${at}`)
      assert.equal(s.wave, ins.wave ?? 2, `mirror wave ${at}`)
      assert.equal(v.active, true, `voice active ${at}`)
      assert.equal(v.level, level, `voice level ${at}`)
      assert.equal(v.age, t + 1, `voice age ${at}`)
      assert.equal(v.released, t >= offTick, `voice released ${at}`)
      assert.equal(v.volume, volume, `voice volume ${at}`)
      assert.equal(v.note, note, `voice note ${at}`)
    }
  }
}

test('matrix: attack × decay × sustain × release, released while sustaining', () => {
  let i = 0
  for (const attack of ATTACKS) {
    for (const decay of DECAYS) {
      for (const sustain of SUSTAINS) {
        for (const release of RELEASES) {
          const ins = { wave: i % 6, attack, decay, sustain, release }
          checkNote({
            ins,
            volume: VOLUMES[i % VOLUMES.length],
            offTick: attack + decay + 2,
            via: i % 2 ? 'row' : 'silence',
            channel: i % 4,
          })
          i++
        }
      }
    }
  }
  assert.equal(i, 320)
})

test('matrix: released at every tick of the attack and decay (relStart = envelope at that age)', () => {
  let i = 0
  for (const attack of [0, 1, 3, 9]) {
    for (const decay of [0, 1, 4, 11]) {
      for (const sustain of [0, 6, 15]) {
        for (const release of [1, 4, 13]) {
          for (let offTick = 1; offTick <= attack + decay + 1; offTick++) {
            const ins = { wave: 3, attack, decay, sustain, release }
            checkNote({ ins, volume: VOLUMES[i % VOLUMES.length], offTick, via: i % 2 ? 'row' : 'silence', channel: i % 4 })
            i++
          }
        }
      }
    }
  }
  assert.ok(i > 900)
})

test('matrix: long envelopes (attack, decay and release up to 255 ticks)', () => {
  const cases = [
    { attack: 255, decay: 0, sustain: 15, release: 255 },
    { attack: 0, decay: 255, sustain: 0, release: 100 },
    { attack: 100, decay: 150, sustain: 3, release: 255 },
    { attack: 254, decay: 1, sustain: 9, release: 200 },
  ]
  cases.forEach((ins, i) => {
    // released during the sustain phase by silence() (a note-off row cannot be later than tick 255)
    checkNote({ ins, volume: 15 - i, offTick: ins.attack + ins.decay + 4, via: 'silence', channel: i })
    // and early, mid-envelope
    checkNote({ ins, volume: 15 - i, offTick: 97, via: 'row', channel: i })
  })
})

test('a note that is never released holds its sustain level indefinitely', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { attack: 3, decay: 4, sustain: 9, release: 2 })
  pattern(ram, 0, 255, Array.from({ length: 32 }, (_, r) => (r === 0 ? [N('C-3'), 0, 15] : null)))
  apu.play(0, 0)
  for (let t = 0; t < 2000; t++) apu.tick()
  expectStatus(ram, 0, { active: true, level: 153, freq: 131, sfx: true }, 'after 2000 ticks')
  assert.equal(voice(apu, 0).age, 2000)
})
