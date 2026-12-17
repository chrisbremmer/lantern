// 03-audio.md §1 and §3: pattern data and pattern positions.
// Patterns are driven through the sfx slot here (play); music.test.js covers the song.
//
// Timing rule under test: a pattern started before tick 0 applies row r on tick
// r × speed and has "played all its rows" during tick speed × length − 1, which is when
// the slot empties and the voice gets its note-off.

import test from 'node:test'
import assert from 'node:assert/strict'
import { makeChip, instrument, pattern, status, voice, expectStatus, ticks, N, OFF, NONE, STATUS } from './kit.js'

/** Tick `count` times and collect one field (or a function of the status) per tick. */
function trace(chip, channel, count, pick) {
  const out = []
  for (let t = 0; t < count; t++) {
    chip.apu.tick()
    const s = status(chip.ram, channel)
    out.push(typeof pick === 'function' ? pick(s, voice(chip.apu, channel), t) : s[pick])
  }
  return out
}

/** [value × count, …] → flat array, to keep long timelines readable. */
function runs(...pairs) {
  const out = []
  for (let i = 0; i < pairs.length; i += 2) for (let k = 0; k < pairs[i + 1]; k++) out.push(pairs[i])
  return out
}

test("row r's event is applied on tick r × speed", () => {
  const chip = makeChip()
  instrument(chip.ram, 0, { sustain: 15, release: 5 })
  pattern(chip.ram, 4, 4, [[N('C-3'), 0, 15], null, [N('E-3'), 0, 15], [N('G-3'), 0, 15]])
  chip.apu.play(4, 0)
  const seen = trace(chip, 0, 22, (s, v) => ({ freq: s.freq, level: s.level, note: v.active ? v.note : 0, age: v.active ? v.age : 0 }))
  // C-3 for rows 0 and 1 (8 ticks), E-3 from tick 8, G-3 from tick 12. The pattern ends
  // during tick 15; the release (5 ticks) then fades the G: 255, 204, 153, 102, 51.
  assert.deepEqual(seen.map((s) => s.freq), runs(131, 8, 165, 4, 196, 8, 0, 2))
  assert.deepEqual(seen.map((s) => s.note), runs(N('C-3'), 8, N('E-3'), 4, N('G-3'), 8, 0, 2))
  assert.deepEqual(seen.map((s) => s.age), [1, 2, 3, 4, 5, 6, 7, 8, 1, 2, 3, 4, 1, 2, 3, 4, 5, 6, 7, 8, 0, 0])
  assert.deepEqual(seen.map((s) => s.level), [...runs(255, 16), 204, 153, 102, 51, 0, 0])
})

test('a pattern lasts exactly speed × length ticks', () => {
  for (const [speed, length] of [[1, 1], [1, 5], [3, 4], [7, 2], [12, 8], [2, 32], [40, 3]]) {
    const chip = makeChip()
    instrument(chip.ram, 0, { sustain: 15, release: 3 })
    pattern(chip.ram, 9, speed, Array.from({ length }, (_, r) => (r === 0 ? [N('A-4'), 0, 15] : null)))
    chip.apu.play(9, 2)
    const total = speed * length
    const busy = trace(chip, 2, total + 3, 'sfx')
    // the slot is seen busy after ticks 0 … total − 2 and empty from tick total − 1 on
    assert.deepEqual(busy, [...runs(true, total - 1), false, false, false, false], `speed ${speed} length ${length}`)
    // the same chip again: the note-off arrived on tick total − 1, so with release 3
    // the voice is last active on tick total + 1
    const again = makeChip()
    instrument(again.ram, 0, { sustain: 15, release: 3 })
    pattern(again.ram, 9, speed, Array.from({ length }, (_, r) => (r === 0 ? [N('A-4'), 0, 15] : null)))
    again.apu.play(9, 2)
    const level = trace(again, 2, total + 3, 'level')
    assert.deepEqual(level, [...runs(255, total), 170, 85, 0], `levels for speed ${speed} length ${length}`)
  }
})

test('the mirror shows the sfx pattern and the row most recently applied', () => {
  const chip = makeChip()
  instrument(chip.ram, 0, { sustain: 15, release: 2 })
  pattern(chip.ram, 13, 5, [[N('C-4'), 0, 15], [N('D-4'), 0, 15], [N('E-4'), 0, 15]])
  chip.apu.play(13, 1)
  const seen = trace(chip, 1, 17, (s) => [s.pattern, s.row, s.sfx])
  // row 0 on ticks 0–4, row 1 on ticks 5–9, row 2 on ticks 10–13; the slot empties on tick 14
  const want = [
    ...runs([13, 0, true], 5),
    ...runs([13, 1, true], 5),
    ...runs([13, 2, true], 4),
    ...runs([NONE, 0, false], 3),
  ]
  assert.deepEqual(seen, want)
})

test('the mirror row also advances over rows that carry no event', () => {
  // Reading R2 (see model.js): byte 5 is the row whose tick-0 step ran most recently,
  // whether or not the row held a note.
  const chip = makeChip()
  instrument(chip.ram, 0, { sustain: 15, release: 2 })
  pattern(chip.ram, 13, 2, [[N('C-4'), 0, 15], null, null, [N('E-4'), 0, 15], null])
  chip.apu.play(13, 1)
  assert.deepEqual(trace(chip, 1, 10, 'row'), [0, 0, 1, 1, 2, 2, 3, 3, 4, 0])
})

test('speed 0 is treated as speed 1', () => {
  const run = (speed) => {
    const chip = makeChip()
    instrument(chip.ram, 0, { sustain: 15, release: 3 })
    pattern(chip.ram, 2, speed, [[N('A-4'), 0, 15], [N('A-5'), 0, 15], [N('A-3'), 0, 15]])
    chip.apu.play(2, 0)
    return trace(chip, 0, 7, (s) => [s.freq, s.row, s.sfx, s.level])
  }
  const zero = run(0)
  assert.deepEqual(zero, [
    [440, 0, true, 255],
    [880, 1, true, 255],
    [220, 0, false, 255], // row 2 applied and the pattern ended in the same tick
    [220, 0, false, 170],
    [220, 0, false, 85],
    [0, 0, false, 0],
    [0, 0, false, 0],
  ])
  assert.deepEqual(zero, run(1))
})

test('length 0 means the pattern is empty and plays nothing', () => {
  const chip = makeChip()
  instrument(chip.ram, 0, { sustain: 15 })
  // row data is present, but the length byte says 0
  pattern(chip.ram, 6, 4, [[N('A-4'), 0, 15], [N('A-5'), 0, 15]], 0)
  chip.apu.play(6, 1)
  for (let t = 0; t < 10; t++) {
    chip.apu.tick()
    expectStatus(chip.ram, 1, { active: false, sfx: false, level: 0, freq: 0, pattern: NONE }, `on tick ${t}`)
  }
  for (let ch = 0; ch < 4; ch++) assert.equal(voice(chip.apu, ch).active, false)
})

test('rows beyond the length are not played', () => {
  const chip = makeChip()
  instrument(chip.ram, 0, { sustain: 15, release: 2 })
  // four rows of data, length 2
  pattern(chip.ram, 6, 3, [[N('A-4'), 0, 15], null, [N('A-5'), 0, 15], [N('A-6'), 0, 15]], 2)
  chip.apu.play(6, 3)
  const seen = trace(chip, 3, 10, (s) => [s.freq, s.sfx])
  assert.deepEqual(seen, [
    ...runs([440, true], 5),
    [440, false], // tick 5 = 3 × 2 − 1: the pattern has played both rows
    [440, false],
    ...runs([0, false], 3),
  ])
})

test('note-off rows release the voice; a later note starts again', () => {
  const chip = makeChip()
  instrument(chip.ram, 0, { sustain: 15, release: 4 })
  pattern(chip.ram, 0, 3, [[N('A-4'), 0, 15], OFF, [N('A-5'), 0, 15], OFF, null, null])
  chip.apu.play(0, 0)
  const seen = trace(chip, 0, 18, (s, v) => [s.freq, s.level, s.row, v.active && v.released])
  assert.deepEqual(seen, [
    ...runs([440, 255, 0, false], 3),
    [440, 255, 1, true], // tick 3: note-off; release 4 → 255, 191, 127 (then cut by the new note)
    [440, 191, 1, true],
    [440, 127, 1, true],
    ...runs([880, 255, 2, false], 3),
    [880, 255, 3, true], // tick 9: note-off → 255, 191, 127, 63, inactive
    [880, 191, 3, true],
    [880, 127, 3, true],
    [880, 63, 4, true],
    ...runs([0, 0, 4, false], 2),
    ...runs([0, 0, 5, false], 2),
    [0, 0, 0, false], // tick 17: the pattern has ended, the slot is empty
  ])
})

test('the end of a pattern gives the voice a note-off', () => {
  const chip = makeChip()
  instrument(chip.ram, 0, { sustain: 15, release: 4 })
  pattern(chip.ram, 0, 3, [null, [N('A-4'), 0, 15]])
  chip.apu.play(0, 0)
  const seen = trace(chip, 0, 11, (s, v) => [s.level, s.active, s.sfx, v.active && v.released])
  assert.deepEqual(seen, [
    ...runs([0, false, true, false], 3), // row 0 is empty: slot busy, voice idle
    ...runs([255, true, true, false], 2), // ticks 3–4
    [255, true, false, true], // tick 5: last tick of the pattern → slot empty, note-off
    [191, true, false, true],
    [127, true, false, true],
    [63, true, false, true],
    ...runs([0, false, false, false], 2),
  ])
})

// §3, "Worth knowing": "The note-off at the end of a pattern arrives on the pattern's
// last tick, so with `release = 0` the last row loses its final tick; sound effects want
// `release ≥ 1`."
test('with release 0 the last row of a pattern loses its final tick; with release 1 it sounds in full', () => {
  const heard = (release) => {
    const chip = makeChip()
    instrument(chip.ram, 0, { sustain: 15, release })
    pattern(chip.ram, 0, 3, [[N('C-3'), 0, 15], [N('D-3'), 0, 15]]) // 6 ticks: C-3 on 0–2, D-3 on 3–5
    chip.apu.play(0, 0)
    return trace(chip, 0, 8, (s) => [s.freq, s.level])
  }
  assert.deepEqual(heard(0), runs([131, 255], 3, [147, 255], 2, [0, 0], 3)) // D-3 for 2 ticks only
  assert.deepEqual(heard(1), runs([131, 255], 3, [147, 255], 3, [0, 0], 2))
})

test('a busy slot with no note shows the pattern while the voice stays inactive', () => {
  const chip = makeChip()
  pattern(chip.ram, 21, 2, [null, null, null])
  chip.apu.play(21, 2)
  const seen = trace(chip, 2, 7, (s) => [s.pattern, s.flags, s.level, s.freq])
  assert.deepEqual(seen, [...runs([21, 2, 0, 0], 5), ...runs([NONE, 0, 0, 0], 2)])
})

test('row byte 1: high nibble is the instrument, low nibble the volume', () => {
  const chip = makeChip()
  const { ram, apu } = chip
  instrument(ram, 10, { wave: 4, sustain: 15, release: 9 })
  instrument(ram, 15, { wave: 1, sustain: 15, release: 9 })
  instrument(ram, 0, { wave: 5, sustain: 15, release: 9 })
  pattern(ram, 3, 1, [null, null, null, null])
  const rows = 0x7280 + 3 * 66 + 2
  ram.set([N('A-4'), 0xa5, N('A-4'), 0xf0, N('A-4'), 0x0f, N('A-4'), 0xfe], rows)
  apu.play(3, 0)
  const seen = trace(chip, 0, 4, (s, v) => [s.instrument, s.wave, s.level, v.instrument, v.volume])
  assert.deepEqual(seen, [
    [10, 4, 85, 10, 5], // 0xA5: instrument 10, volume 5 → 5 × 17
    [15, 1, 0, 15, 0], // 0xF0: instrument 15, volume 0
    [0, 5, 255, 0, 15], // 0x0F: instrument 0, volume 15
    [15, 1, 238, 15, 14], // 0xFE: instrument 15, volume 14 → 14 × 17
  ])
})

test('sound data lives at the documented addresses', () => {
  // Raw pokes at the addresses of 03-audio.md §1, without the helpers.
  const { ram, apu } = makeChip()
  // instrument 15 at 0x7200 + 15 × 8 = 0x7278: triangle, release 9, full sustain
  ram.set([3, 0, 0, 15, 9, 0, 0, 0], 0x7278)
  // instrument 1 at 0x7208: saw
  ram.set([4, 0, 0, 15, 9, 0, 0, 0], 0x7208)
  // pattern 47 at 0x7280 + 47 × 66 = 0x7E9E (it ends where the order list starts)
  assert.equal(0x7e9e + 66, 0x7ee0)
  ram[0x7e9e] = 1 // speed
  ram[0x7e9f] = 32 // length
  ram.set([N('A-4'), 0xfc], 0x7e9e + 2 + 31 * 2) // row 31: A-4, instrument 15, volume 12
  // pattern 1 at 0x72C2: speed 2, length 2, row 1 = C-5 instrument 1 volume 15
  ram.set([2, 2, 0, 0, N('C-5'), 0x1f], 0x72c2)

  apu.play(47, 0)
  apu.play(1, 1)
  ticks(apu, 2)
  expectStatus(ram, 1, { pattern: 1, row: 0, active: false, sfx: true }, 'pattern 1 after 2 ticks')
  apu.tick() // tick 2: row 1 of pattern 1
  expectStatus(ram, 1, { pattern: 1, row: 1, active: true, wave: 4, instrument: 1, freq: 523, level: 255 })
  // the mirror of channel c is at 0x7160 + 8 × c
  assert.equal(STATUS, 0x7160)
  assert.equal(ram[0x7168 + 0], 4)
  assert.equal(ram[0x7168 + 6], 1)
  assert.equal(ram[0x7168 + 7], 3)
  ticks(apu, 28) // ticks 3 … 30
  expectStatus(ram, 0, { pattern: 47, row: 30, active: false, sfx: true }, 'pattern 47 after 31 ticks')
  apu.tick() // tick 31: row 31 triggers, and the pattern ends
  expectStatus(ram, 0, { pattern: NONE, active: true, sfx: false, wave: 3, instrument: 15, freq: 440, level: 204 })
  assert.equal(ram[0x7160 + 0], 3)
  assert.equal(ram[0x7160 + 1], 204)
  assert.equal(ram[0x7160 + 6], 15)
})

test('the longest pattern: speed 255 × 32 rows = 8160 ticks', () => {
  const chip = makeChip()
  const { ram, apu } = chip
  instrument(ram, 0, { sustain: 15, release: 1 })
  const rows = Array.from({ length: 32 }, () => null)
  rows[0] = [N('C-3'), 0, 15]
  rows[1] = [N('E-3'), 0, 15]
  rows[31] = [N('G-3'), 0, 15]
  pattern(ram, 40, 255, rows)
  apu.play(40, 0)
  ticks(apu, 255) // ticks 0 … 254
  expectStatus(ram, 0, { row: 0, freq: 131, sfx: true }, 'after tick 254')
  apu.tick() // tick 255
  expectStatus(ram, 0, { row: 1, freq: 165, sfx: true }, 'after tick 255')
  ticks(apu, 31 * 255 - 256) // … tick 7904
  expectStatus(ram, 0, { row: 30, freq: 165, sfx: true }, 'after tick 7904')
  apu.tick() // tick 7905 = 31 × 255
  expectStatus(ram, 0, { row: 31, freq: 196, sfx: true }, 'after tick 7905')
  ticks(apu, 253) // … tick 8158
  expectStatus(ram, 0, { row: 31, freq: 196, sfx: true, pattern: 40 }, 'after tick 8158')
  apu.tick() // tick 8159: the last one
  expectStatus(ram, 0, { freq: 196, sfx: false, active: true, pattern: NONE }, 'after tick 8159')
  apu.tick()
  expectStatus(ram, 0, { active: false, sfx: false }, 'after tick 8160')
})

test('the four channels are identical and independent', () => {
  const build = () => {
    const chip = makeChip()
    const { ram } = chip
    instrument(ram, 1, { wave: 0, attack: 2, decay: 3, sustain: 9, release: 6 })
    instrument(ram, 2, { wave: 3, attack: 0, decay: 5, sustain: 4, release: 2, vibrato: 12, vibspeed: 5 })
    instrument(ram, 3, { wave: 5, attack: 1, decay: 0, sustain: 15, release: 0, sweep: -3 })
    pattern(ram, 0, 3, [[N('C-3'), 1, 15], null, [N('E-3'), 2, 9], OFF, [N('G-3'), 3, 12], null])
    pattern(ram, 1, 2, [[N('A-5'), 2, 15], [N('B-5'), 2, 14], [N('C-6'), 2, 13], null, OFF, [N('A-4'), 1, 7]])
    pattern(ram, 2, 7, [null, [N('F#2'), 3, 15], [N('G#2'), 1, 15]])
    pattern(ram, 3, 1, Array.from({ length: 20 }, (_, r) => (r % 3 === 0 ? [N('D-4') + r, 1 + (r % 3), 15 - (r % 5)] : r % 3 === 1 ? null : OFF)))
    return chip
  }
  const block = (ram, ch) => Array.from(ram.subarray(STATUS + 8 * ch, STATUS + 8 * ch + 8))

  // (a) each pattern alone on each channel gives the same 8 mirror bytes whatever the channel
  for (let p = 0; p < 4; p++) {
    const chips = [0, 1, 2, 3].map((ch) => {
      const chip = build()
      chip.apu.play(p, ch)
      return chip
    })
    for (let t = 0; t < 40; t++) {
      chips.forEach((chip) => chip.apu.tick())
      const want = block(chips[0].ram, 0)
      for (let ch = 1; ch < 4; ch++) {
        assert.deepEqual(block(chips[ch].ram, ch), want, `pattern ${p} on channel ${ch} vs channel 0, tick ${t}`)
        // and the other channels stay idle
        assert.equal(status(chips[ch].ram, 0).flags, 0, `channel 0 idle while channel ${ch} plays`)
      }
    }
  }

  // (b) four patterns at once behave exactly like each one alone
  const all = build()
  const solo = [0, 1, 2, 3].map((ch) => {
    const chip = build()
    chip.apu.play(ch, ch)
    return chip
  })
  for (let ch = 0; ch < 4; ch++) all.apu.play(ch, ch)
  for (let t = 0; t < 40; t++) {
    all.apu.tick()
    solo.forEach((chip) => chip.apu.tick())
    for (let ch = 0; ch < 4; ch++) {
      assert.deepEqual(block(all.ram, ch), block(solo[ch].ram, ch), `channel ${ch} in the mix vs alone, tick ${t}`)
    }
  }
})

test('repeating the same note retriggers it', () => {
  const chip = makeChip()
  instrument(chip.ram, 0, { attack: 2, decay: 0, sustain: 15, release: 3 })
  pattern(chip.ram, 0, 3, [[N('A-4'), 0, 15], [N('A-4'), 0, 15], null, null])
  chip.apu.play(0, 0)
  const seen = trace(chip, 0, 7, (s, v) => [s.level, v.age])
  // attack 2: 0, 127, 255 — and again from tick 3
  assert.deepEqual(seen, [[0, 1], [127, 2], [255, 3], [0, 1], [127, 2], [255, 3], [255, 4]])
})
