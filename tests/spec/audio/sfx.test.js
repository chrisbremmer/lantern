// 03-audio.md §3–4: play(), silence(), and the sfx slot overriding the music slot.
// The Apu interface takes already-converted arguments, so every call passes its channel
// explicitly (−1 = automatic).

import test from 'node:test'
import assert from 'node:assert/strict'
import { makeChip, instrument, pattern, order, song, status, voice, expectStatus, registers, ticks, N, OFF, NONE, REG } from './kit.js'

const AUTO = -1

/** A chip with five long two-row sfx patterns 10–14 (20 ticks each), one distinct note each. */
function sfxChip() {
  const chip = makeChip()
  const { ram } = chip
  instrument(ram, 0, { sustain: 15, release: 4 })
  const notes = ['C-4', 'D-4', 'E-4', 'F-4', 'G-4'] // 262, 294, 330, 349, 392 Hz
  notes.forEach((name, i) => pattern(ram, 10 + i, 10, [[N(name), 0, 15], null]))
  return chip
}

const patterns = (ram) => [0, 1, 2, 3].map((ch) => status(ram, ch).pattern)
const busy = (ram) => [0, 1, 2, 3].map((ch) => status(ram, ch).sfx)

test('play(-1) picks the first free channel in the order 3, 2, 1, 0', () => {
  const { ram, apu } = sfxChip()
  apu.play(10, AUTO)
  apu.tick()
  assert.deepEqual(patterns(ram), [NONE, NONE, NONE, 10])
  apu.play(11, AUTO)
  apu.tick()
  assert.deepEqual(patterns(ram), [NONE, NONE, 11, 10])
  apu.play(12, AUTO)
  apu.tick()
  assert.deepEqual(patterns(ram), [NONE, 12, 11, 10])
  apu.play(13, AUTO)
  apu.tick()
  assert.deepEqual(patterns(ram), [13, 12, 11, 10])
  assert.deepEqual(busy(ram), [true, true, true, true])
  assert.deepEqual([0, 1, 2, 3].map((ch) => status(ram, ch).freq), [349, 330, 294, 262])
})

test('several play(-1) calls before one tick each get their own channel', () => {
  const { ram, apu } = sfxChip()
  apu.play(10, AUTO)
  apu.play(11, AUTO)
  apu.play(12, AUTO)
  apu.play(13, AUTO)
  apu.tick()
  assert.deepEqual(patterns(ram), [13, 12, 11, 10])
  assert.deepEqual(busy(ram), [true, true, true, true])
  for (let ch = 0; ch < 4; ch++) assert.equal(voice(apu, ch).age, 1, `channel ${ch} was triggered on this tick`)
})

test('when all four sfx slots are busy play(-1) replaces channel 3', () => {
  const { ram, apu } = sfxChip()
  for (const p of [10, 11, 12, 13]) apu.play(p, AUTO)
  ticks(apu, 3)
  apu.play(14, AUTO)
  apu.tick()
  assert.deepEqual(patterns(ram), [13, 12, 11, 14])
  expectStatus(ram, 3, { row: 0, freq: 392, sfx: true, active: true })
  assert.equal(voice(apu, 3).age, 1, 'channel 3 was retriggered by the new pattern')
  for (const ch of [0, 1, 2]) assert.equal(voice(apu, ch).age, 4, `channel ${ch} carries on`)
  // and again: still channel 3
  apu.play(10, AUTO)
  apu.tick()
  assert.deepEqual(patterns(ram), [13, 12, 11, 10])
})

test('play(-1) skips channels whose sfx slot is busy', () => {
  {
    const { ram, apu } = sfxChip()
    apu.play(10, 3)
    apu.play(11, AUTO)
    apu.tick()
    assert.deepEqual(patterns(ram), [NONE, NONE, 11, 10])
  }
  {
    const { ram, apu } = sfxChip()
    apu.play(10, 2)
    apu.play(11, AUTO)
    apu.play(12, AUTO)
    apu.tick()
    assert.deepEqual(patterns(ram), [NONE, 12, 10, 11])
  }
  {
    const { ram, apu } = sfxChip()
    apu.play(10, 3)
    apu.play(11, 2)
    apu.play(12, 1)
    apu.play(13, AUTO)
    apu.tick()
    assert.deepEqual(patterns(ram), [13, 12, 11, 10])
  }
  {
    const { ram, apu } = sfxChip()
    apu.play(10, 0)
    apu.play(11, AUTO)
    apu.tick()
    assert.deepEqual(patterns(ram), [10, NONE, NONE, 11])
  }
})

test('a channel is free for play(-1) again once its pattern has played all its rows', () => {
  const { ram, apu } = sfxChip()
  pattern(ram, 20, 1, [[N('A-4'), 0, 15], null]) // two ticks long
  apu.play(20, AUTO) // → channel 3
  apu.tick() // tick 0 of pattern 20: still busy
  apu.play(11, AUTO) // → channel 2
  apu.tick() // tick 1: pattern 20 ends
  assert.deepEqual(busy(ram), [false, false, true, false])
  apu.play(12, AUTO) // channel 3 is free again
  apu.tick()
  assert.deepEqual(patterns(ram), [NONE, NONE, 11, 12])
})

test('play(-1) looks only at sfx slots: music on a channel does not make it busy', () => {
  const { ram, apu } = sfxChip()
  pattern(ram, 0, 8, [[N('C-2'), 0, 15], null, null, null])
  order(ram, 0, [0, 0, 0, 0])
  song(ram, 0, 0, 0, 0)
  apu.music(0)
  ticks(apu, 2)
  assert.deepEqual(patterns(ram), [0, 0, 0, 0])
  assert.deepEqual(busy(ram), [false, false, false, false])
  apu.play(10, AUTO)
  apu.tick()
  assert.deepEqual(patterns(ram), [0, 0, 0, 10])
  assert.deepEqual(busy(ram), [false, false, false, true])
  expectStatus(ram, 3, { freq: 262 })
  expectStatus(ram, 2, { freq: 65 })
})

test('play with a pattern outside 0–47 does nothing', () => {
  for (const p of [-1, -2, -38, -48, 48, 49, 58, 64, 74, 100, 255, 256, 266, 1000, 0x7fffffff, -0x80000000]) {
    const { ram, apu } = sfxChip()
    // every real pattern holds a note, so a number that was wrapped or masked into
    // range instead of being ignored would be heard
    for (let q = 0; q < 48; q++) if (q < 10 || q > 14) pattern(ram, q, 10, [[N('A-5'), 0, 15], null])
    apu.play(p, AUTO)
    apu.play(p, 2)
    apu.tick()
    assert.deepEqual(busy(ram), [false, false, false, false], `play(${p})`)
    for (let ch = 0; ch < 4; ch++) expectStatus(ram, ch, { active: false, pattern: NONE }, `after play(${p})`)
    // it did not take a channel either: the next automatic play still gets channel 3
    apu.play(p, AUTO)
    apu.play(10, AUTO)
    apu.tick()
    assert.deepEqual(patterns(ram), [NONE, NONE, NONE, 10], `play(10) after play(${p})`)
    // and it does not replace or restart what is playing
    ticks(apu, 4)
    apu.play(p, 3)
    apu.play(p, AUTO)
    apu.tick()
    expectStatus(ram, 3, { pattern: 10, sfx: true, freq: 262, level: 255 }, `after play(${p}, 3) on a busy channel`)
    assert.equal(voice(apu, 3).age, 6, 'the playing note was not retriggered')
    assert.equal(voice(apu, 3).released, false)
  }
})

test('the highest and lowest pattern numbers are playable', () => {
  const { ram, apu } = sfxChip()
  pattern(ram, 0, 5, [[N('A-3'), 0, 15], null])
  pattern(ram, 47, 5, [[N('A-5'), 0, 15], null])
  apu.play(0, 0)
  apu.play(47, 1)
  apu.tick()
  expectStatus(ram, 0, { pattern: 0, freq: 220, sfx: true })
  expectStatus(ram, 1, { pattern: 47, freq: 880, sfx: true })
})

test('play with a channel outside 0–3 (other than −1) does nothing', () => {
  for (const c of [4, 5, 8, 255, 256, -2, -3, -100, 0x7fffffff, -0x80000000]) {
    const { ram, apu } = sfxChip()
    apu.play(10, c)
    apu.tick()
    assert.deepEqual(busy(ram), [false, false, false, false], `play(10, ${c})`)
    for (let ch = 0; ch < 4; ch++) expectStatus(ram, ch, { active: false, pattern: NONE }, `after play(10, ${c})`)
  }
})

test('play on an explicit channel starts there', () => {
  for (let c = 0; c < 4; c++) {
    const { ram, apu } = sfxChip()
    apu.play(12, c)
    apu.tick()
    for (let ch = 0; ch < 4; ch++) {
      if (ch === c) expectStatus(ram, ch, { pattern: 12, row: 0, freq: 330, level: 255, flags: 3 })
      else expectStatus(ram, ch, { pattern: NONE, flags: 0, level: 0, freq: 0 })
    }
  }
})

test('play replaces the sfx in that channel and starts from row 0', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 4 })
  pattern(ram, 10, 4, [[N('C-3'), 0, 15], [N('E-3'), 0, 15], [N('G-3'), 0, 15]])
  pattern(ram, 11, 2, [[N('A-4'), 0, 15], [N('B-4'), 0, 15]])
  apu.play(10, 1)
  ticks(apu, 5) // ticks 0–4: row 1 (E-3) was applied on tick 4
  expectStatus(ram, 1, { pattern: 10, row: 1, freq: 165 })
  apu.play(11, 1)
  const seen = []
  for (let t = 0; t < 5; t++) {
    apu.tick()
    const s = status(ram, 1)
    seen.push([s.pattern, s.row, s.freq, s.sfx])
  }
  assert.deepEqual(seen, [
    [11, 0, 440, true],
    [11, 0, 440, true],
    [11, 1, 494, true],
    [NONE, 0, 494, false], // 2 × 2 ticks: ends on its 4th tick
    [NONE, 0, 494, false],
  ])
})

test('playing the pattern that is already playing restarts it', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 4 })
  pattern(ram, 10, 4, [[N('C-3'), 0, 15], [N('E-3'), 0, 15], [N('G-3'), 0, 15]])
  apu.play(10, 1)
  ticks(apu, 9) // row 2 (G-3) was applied on tick 8
  expectStatus(ram, 1, { row: 2, freq: 196 })
  apu.play(10, 1)
  apu.tick()
  expectStatus(ram, 1, { pattern: 10, row: 0, freq: 131, sfx: true })
  assert.equal(voice(apu, 1).age, 1)
  ticks(apu, 4)
  expectStatus(ram, 1, { row: 1, freq: 165 })
})

test('replacing an sfx does not by itself release the sounding voice (reading R4)', () => {
  // play() "starts a pattern in the slot"; no note-off is specified. (§3 "Cut patterns"
  // is about music slots only.) The new pattern's first row is empty, so the old note
  // keeps sounding until row 1.
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 4 })
  pattern(ram, 10, 20, [[N('C-3'), 0, 15], null])
  pattern(ram, 11, 3, [null, [N('A-4'), 0, 15], null])
  apu.play(10, 1)
  ticks(apu, 2)
  apu.play(11, 1)
  for (let t = 0; t < 3; t++) {
    apu.tick()
    expectStatus(ram, 1, { pattern: 11, row: 0, freq: 131, level: 255, flags: 3 }, `tick ${t} of the new pattern`)
    assert.equal(voice(apu, 1).released, false)
  }
  apu.tick()
  expectStatus(ram, 1, { pattern: 11, row: 1, freq: 440, level: 255 })
})

test('silence(channel) empties that sfx slot and releases its voice', () => {
  const { ram, apu } = sfxChip() // release 4
  for (let ch = 0; ch < 4; ch++) apu.play(10 + ch, ch)
  ticks(apu, 3)
  apu.silence(1)
  const level = []
  for (let t = 0; t < 6; t++) {
    apu.tick()
    level.push(status(ram, 1).level)
    expectStatus(ram, 1, { sfx: false, pattern: NONE, row: 0 }, `tick ${t} after silence(1)`)
    for (const ch of [0, 2, 3]) {
      expectStatus(ram, ch, { sfx: true, pattern: 10 + ch, level: 255, active: true }, `tick ${t} after silence(1)`)
      assert.equal(voice(apu, ch).released, false)
    }
  }
  // release 4 from full: 255, 191, 127, 63, then inactive
  assert.deepEqual(level, [255, 191, 127, 63, 0, 0])
  expectStatus(ram, 1, { active: false, freq: 0 })
})

test('silence(-1) empties every sfx slot and releases every voice', () => {
  const { ram, apu } = sfxChip()
  for (let ch = 0; ch < 4; ch++) apu.play(10 + ch, ch)
  ticks(apu, 3)
  apu.silence(-1)
  apu.tick()
  assert.deepEqual(busy(ram), [false, false, false, false])
  assert.deepEqual(patterns(ram), [NONE, NONE, NONE, NONE])
  for (let ch = 0; ch < 4; ch++) {
    expectStatus(ram, ch, { active: true, level: 255 })
    assert.equal(voice(apu, ch).released, true)
  }
  ticks(apu, 3)
  for (let ch = 0; ch < 4; ch++) expectStatus(ram, ch, { active: true, level: 63 })
  apu.tick()
  for (let ch = 0; ch < 4; ch++) expectStatus(ram, ch, { active: false, level: 0, freq: 0, flags: 0 })
})

test('silence with a channel outside −1…3 does nothing', () => {
  for (const c of [4, 5, 9, 255, -2, -3, -100, 0x7fffffff]) {
    const { ram, apu } = sfxChip()
    for (let ch = 0; ch < 4; ch++) apu.play(10 + ch, ch)
    ticks(apu, 3)
    apu.silence(c)
    apu.tick()
    assert.deepEqual(busy(ram), [true, true, true, true], `silence(${c})`)
    for (let ch = 0; ch < 4; ch++) {
      expectStatus(ram, ch, { level: 255, pattern: 10 + ch }, `after silence(${c})`)
      assert.equal(voice(apu, ch).released, false, `silence(${c}) must not release channel ${ch}`)
    }
  }
})

test('silence on an idle chip is harmless', () => {
  const { ram, apu } = sfxChip()
  apu.silence(-1)
  apu.silence(0)
  apu.silence(3)
  apu.tick()
  for (let ch = 0; ch < 4; ch++) expectStatus(ram, ch, { flags: 0, level: 0, freq: 0, pattern: NONE })
  assert.equal(ram[REG.MUSIC_SONG], NONE)
})

test('silence does not restart a release that is already running', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 8 })
  pattern(ram, 10, 1, [[N('A-4'), 0, 15], null]) // ends, and releases, on tick 1
  apu.play(10, 2)
  ticks(apu, 4) // release: tick 1 → 255, tick 2 → 223, tick 3 → 191
  expectStatus(ram, 2, { level: 191, sfx: false })
  apu.silence(2)
  apu.tick()
  expectStatus(ram, 2, { level: 159 }, 'the release carries on: floor(255 × 5 / 8)')
  apu.silence(-1)
  apu.tick()
  expectStatus(ram, 2, { level: 127 })
})

test('a silenced channel is free for play(-1) at once', () => {
  const { ram, apu } = sfxChip()
  for (let ch = 0; ch < 4; ch++) apu.play(10 + ch, ch)
  ticks(apu, 2)
  apu.silence(1)
  apu.play(14, AUTO) // 3 and 2 are busy, 1 is the first free one
  apu.tick()
  assert.deepEqual(patterns(ram), [10, 14, 12, 13])
  expectStatus(ram, 1, { freq: 392, row: 0, flags: 3 })
})

test('play then silence before the tick leaves nothing playing', () => {
  const { ram, apu } = sfxChip()
  apu.play(10, 0)
  apu.silence(0)
  apu.tick()
  expectStatus(ram, 0, { flags: 0, pattern: NONE, level: 0 })
})

// ---------------------------------------------------------------------------------
// sfx over music

/**
 * Music on channel 0: pattern 0, speed 4, 8 rows (32 ticks), C-3 on row 0 and G-3 on
 * row 4, looping. Instrument 0 (square, release 6) for music, 1 (saw, release 3) for sfx.
 */
function musicChip() {
  const chip = makeChip()
  const { ram } = chip
  instrument(ram, 0, { wave: 2, sustain: 15, release: 6 })
  instrument(ram, 1, { wave: 4, sustain: 15, release: 3 })
  pattern(ram, 0, 4, [[N('C-3'), 0, 15], null, null, null, [N('G-3'), 0, 15], null, null, null])
  order(ram, 0, [0, null, null, null])
  song(ram, 0, 0, 0, 0)
  return chip
}

test('an sfx overrides the music on its channel; the music keeps its place and returns at its next note', () => {
  const { ram, apu } = musicChip()
  pattern(ram, 5, 2, [[N('A-5'), 1, 15], [N('B-5'), 1, 15], [N('A-6'), 1, 12]]) // 6 ticks
  apu.music(0)
  ticks(apu, 2) // ticks 0, 1
  expectStatus(ram, 0, { wave: 2, level: 255, freq: 131, pattern: 0, row: 0, instrument: 0, flags: 1 }, 'music alone')
  apu.play(5, 0)
  const seen = []
  for (let t = 2; t <= 33; t++) {
    apu.tick()
    const s = status(ram, 0)
    seen[t] = s
    assert.equal(ram[REG.MUSIC_SONG], 0, `song keeps playing, tick ${t}`)
    assert.equal(ram[REG.MUSIC_ROW], 0)
  }
  const pick = (t, keys) => Object.fromEntries(keys.map((k) => [k, seen[t][k]]))
  const full = ['wave', 'level', 'freq', 'pattern', 'row', 'instrument', 'flags']
  // ticks 2–7: the sfx owns the voice
  assert.deepEqual(pick(2, full), { wave: 4, level: 255, freq: 880, pattern: 5, row: 0, instrument: 1, flags: 3 })
  assert.deepEqual(pick(3, full), { wave: 4, level: 255, freq: 880, pattern: 5, row: 0, instrument: 1, flags: 3 })
  assert.deepEqual(pick(4, full), { wave: 4, level: 255, freq: 988, pattern: 5, row: 1, instrument: 1, flags: 3 })
  assert.deepEqual(pick(5, full), { wave: 4, level: 255, freq: 988, pattern: 5, row: 1, instrument: 1, flags: 3 })
  assert.deepEqual(pick(6, full), { wave: 4, level: 204, freq: 1760, pattern: 5, row: 2, instrument: 1, flags: 3 })
  // tick 7: the sfx has played all its rows → slot empty, note-off; the music slot is
  // the audible one again, but the voice is still the sfx's, fading (release 3)
  const fading = ['wave', 'level', 'freq', 'pattern', 'instrument', 'flags']
  assert.deepEqual(pick(7, fading), { wave: 4, level: 204, freq: 1760, pattern: 0, instrument: 1, flags: 1 })
  assert.deepEqual(pick(8, fading), { wave: 4, level: 136, freq: 1760, pattern: 0, instrument: 1, flags: 1 }) // env 170
  assert.deepEqual(pick(9, fading), { wave: 4, level: 68, freq: 1760, pattern: 0, instrument: 1, flags: 1 }) // env 85
  // ticks 10–15: silence. The music is "playing" (pattern 0) but has no note until row 4.
  for (let t = 10; t <= 15; t++) {
    assert.deepEqual(pick(t, ['level', 'freq', 'pattern', 'flags']), { level: 0, freq: 0, pattern: 0, flags: 0 }, `tick ${t}`)
  }
  // tick 16 = row 4 × speed 4: the music's next note, exactly where it would have been
  assert.deepEqual(pick(16, full), { wave: 2, level: 255, freq: 196, pattern: 0, row: 4, instrument: 0, flags: 1 })
  // tick 31: the music pattern ends (note-off) and the song loops; tick 32: row 0 again
  assert.deepEqual(pick(31, ['level', 'freq', 'pattern', 'row', 'flags']), { level: 255, freq: 196, pattern: 0, row: 0, flags: 1 })
  assert.deepEqual(pick(32, full), { wave: 2, level: 255, freq: 131, pattern: 0, row: 0, instrument: 0, flags: 1 })
})

test('within a tick the music step runs before the sfx step', () => {
  // Music: a note every 2 ticks (C-3 D-3 E-3 F-3 G-3 …). A 3-tick sfx is started
  // before tick 4, the tick on which E-3 is due.
  //  - tick 4: the sfx slot is already busy when the music step runs → E-3 is ignored
  //    and the sfx note sounds.
  //  - tick 6: F-3 is due. The sfx slot is still busy during the music step (it only
  //    empties in the sfx step that follows), so F-3 is ignored too.
  //  - tick 8: G-3 is the first music note to be heard again.
  const { ram, apu } = makeChip()
  instrument(ram, 0, { wave: 2, sustain: 15, release: 6 })
  instrument(ram, 1, { wave: 4, sustain: 15, release: 3 })
  pattern(ram, 0, 2, ['C-3', 'D-3', 'E-3', 'F-3', 'G-3', 'A-3', 'B-3', 'C-4'].map((n) => [N(n), 0, 15]))
  pattern(ram, 5, 1, [[N('A-5'), 1, 15], null, null])
  order(ram, 0, [0, null, null, null])
  song(ram, 0, 0, 0, 0)
  apu.music(0)
  const seen = []
  for (let t = 0; t <= 8; t++) {
    if (t === 4) apu.play(5, 0)
    apu.tick()
    const s = status(ram, 0)
    seen.push([s.freq, s.level, s.instrument, s.flags])
  }
  assert.deepEqual(seen, [
    [131, 255, 0, 1],
    [131, 255, 0, 1],
    [147, 255, 0, 1],
    [147, 255, 0, 1],
    [880, 255, 1, 3], // tick 4: the sfx, not E-3
    [880, 255, 1, 3],
    [880, 255, 1, 1], // tick 6: the sfx ends (note-off, release 3); F-3 was ignored
    [880, 170, 1, 1],
    [196, 255, 0, 1], // tick 8: G-3
  ])
})

test('the music timeline is the same with and without an sfx in the way', () => {
  // From the music's first note after the sfx (tick 16) on, everything matches a run
  // that never played an sfx.
  const plain = musicChip()
  const withSfx = musicChip()
  pattern(withSfx.ram, 5, 2, [[N('A-5'), 1, 15], [N('B-5'), 1, 15], [N('A-6'), 1, 12]])
  plain.apu.music(0)
  withSfx.apu.music(0)
  for (let t = 0; t < 100; t++) {
    if (t === 2) withSfx.apu.play(5, 0)
    plain.apu.tick()
    withSfx.apu.tick()
    if (t >= 16) assert.deepEqual(registers(withSfx.ram), registers(plain.ram), `tick ${t}`)
  }
})

test('music note-offs, notes and pattern ends are all ignored while the sfx slot is busy', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { wave: 2, sustain: 15, release: 6 })
  instrument(ram, 1, { wave: 4, sustain: 15, release: 3 })
  // music: 8 ticks, looping: C-3, –, off, E-3
  pattern(ram, 0, 2, [[N('C-3'), 0, 15], null, OFF, [N('E-3'), 0, 15]])
  order(ram, 0, [0, null, null, null])
  song(ram, 0, 0, 0, 0)
  pattern(ram, 5, 20, [[N('A-5'), 1, 15]]) // sfx: one 20-tick note
  apu.music(0)
  apu.tick() // tick 0: C-3
  expectStatus(ram, 0, { freq: 131, flags: 1 })
  apu.play(5, 0)
  for (let t = 1; t <= 19; t++) {
    apu.tick()
    // music events on ticks 4 (off), 6 (E-3), 7 (pattern end), 8 (C-3) … must not show
    expectStatus(ram, 0, { freq: 880, level: 255, pattern: 5, row: 0, instrument: 1, flags: 3 }, `tick ${t}`)
    const v = voice(apu, 0)
    assert.equal(v.released, false, `tick ${t}`)
    assert.equal(v.age, t, `tick ${t}: the sfx note was never retriggered`)
    assert.equal(ram[REG.MUSIC_SONG], 0)
  }
  apu.tick() // tick 20: the sfx ends → note-off. (The music's own "off" row on this tick was still overridden.)
  expectStatus(ram, 0, { freq: 880, level: 255, pattern: 0, flags: 1 }, 'tick 20')
  assert.equal(voice(apu, 0).released, true)
  apu.tick() // tick 21
  expectStatus(ram, 0, { freq: 880, level: 170, pattern: 0, flags: 1 }, 'tick 21')
  apu.tick() // tick 22 = 2 × 8 + 6: music row 3, E-3 — audible again
  expectStatus(ram, 0, { freq: 165, level: 255, pattern: 0, row: 3, instrument: 0, wave: 2, flags: 1 }, 'tick 22')
  assert.equal(voice(apu, 0).released, false)
})

test('an sfx whose first row is empty leaves the music note sounding until its first event', () => {
  const { ram, apu } = musicChip()
  pattern(ram, 5, 3, [null, [N('A-5'), 1, 15], null])
  apu.music(0)
  ticks(apu, 2)
  apu.play(5, 0)
  for (let t = 2; t <= 4; t++) {
    apu.tick()
    expectStatus(ram, 0, { freq: 131, level: 255, instrument: 0, pattern: 5, row: 0, flags: 3 }, `tick ${t}`)
    assert.equal(voice(apu, 0).released, false)
    assert.equal(voice(apu, 0).age, t + 1)
  }
  apu.tick() // tick 5: sfx row 1
  expectStatus(ram, 0, { freq: 880, level: 255, instrument: 1, pattern: 5, row: 1, flags: 3 })
})

test('an sfx on one channel does not disturb music on the others', () => {
  const build = () => {
    const chip = makeChip()
    const { ram } = chip
    instrument(ram, 0, { wave: 3, attack: 2, decay: 4, sustain: 9, release: 6, vibrato: 6, vibspeed: 9 })
    instrument(ram, 1, { wave: 4, sustain: 15, release: 3 })
    pattern(ram, 0, 3, [[N('C-3'), 0, 15], null, [N('D-3'), 0, 12], OFF, [N('E-3'), 0, 9], null])
    pattern(ram, 1, 2, [[N('G-4'), 0, 15], [N('A-4'), 0, 15], null, [N('B-4'), 0, 15], OFF, null, null, null, null])
    pattern(ram, 5, 2, [[N('A-5'), 1, 15], null, [N('A-6'), 1, 12]])
    order(ram, 0, [0, 1, 0, 1])
    song(ram, 0, 0, 0, 0)
    return chip
  }
  const plain = build()
  const withSfx = build()
  plain.apu.music(0)
  withSfx.apu.music(0)
  const block = (ram, ch) => Array.from(ram.subarray(REG.APU_STATUS + 8 * ch, REG.APU_STATUS + 8 * ch + 8))
  for (let t = 0; t < 80; t++) {
    if (t === 4 || t === 31 || t === 50) withSfx.apu.play(5, 2)
    plain.apu.tick()
    withSfx.apu.tick()
    for (const ch of [0, 1, 3]) assert.deepEqual(block(withSfx.ram, ch), block(plain.ram, ch), `channel ${ch}, tick ${t}`)
    assert.equal(withSfx.ram[REG.MUSIC_ROW], plain.ram[REG.MUSIC_ROW])
    assert.equal(withSfx.ram[REG.MUSIC_SONG], plain.ram[REG.MUSIC_SONG])
  }
})

test('the order row still lasts as long as the lead pattern while an sfx covers the lead channel', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 2 })
  pattern(ram, 0, 2, [[N('C-3'), 0, 15], null, null]) // 6 ticks
  pattern(ram, 1, 2, [[N('E-3'), 0, 15], null, null, null]) // 8 ticks
  pattern(ram, 5, 30, [[N('A-5'), 0, 15]]) // sfx, 30 ticks
  order(ram, 0, [0, null, null, null])
  order(ram, 1, [1, null, null, null])
  song(ram, 0, 0, 1, 0)
  apu.music(0)
  apu.play(5, 0)
  const rows = []
  for (let t = 0; t < 29; t++) {
    apu.tick()
    rows.push(ram[REG.MUSIC_ROW])
    expectStatus(ram, 0, { pattern: 5, freq: 880, flags: 3 }, `tick ${t}`)
  }
  // row 0 covers ticks 0–5, row 1 ticks 6–13, row 0 ticks 14–19, row 1 ticks 20–27 …
  // (the register changes on the last tick of each row, when the next row is entered)
  const want = []
  for (let t = 0; t < 29; t++) {
    const next = (t + 1) % 14
    want.push(next < 6 ? 0 : 1)
  }
  assert.deepEqual(rows, want)
})

test('stopping the music does not release a voice that an sfx is using', () => {
  // (a) the song reaches its end with no loop
  {
    const { ram, apu } = makeChip()
    instrument(ram, 0, { sustain: 15, release: 5 })
    pattern(ram, 0, 1, [[N('C-3'), 0, 15], null, null, null]) // 4 ticks
    pattern(ram, 5, 12, [[N('A-5'), 0, 15]]) // sfx: 12 ticks
    order(ram, 0, [0, 0, null, null])
    song(ram, 0, 0, 0, null)
    apu.music(0)
    apu.tick() // tick 0
    apu.play(5, 0)
    ticks(apu, 3) // ticks 1–3; the song stops on tick 3
    assert.equal(ram[REG.MUSIC_SONG], NONE)
    expectStatus(ram, 0, { freq: 880, level: 255, pattern: 5, flags: 3 }, 'sfx channel after the song stopped')
    assert.equal(voice(apu, 0).released, false)
    expectStatus(ram, 1, { freq: 131, level: 255, pattern: NONE, flags: 1 }, 'music-only channel after the song stopped')
    assert.equal(voice(apu, 1).released, true)
    ticks(apu, 8) // ticks 4–11
    expectStatus(ram, 0, { freq: 880, level: 255, pattern: 5, flags: 3 }, 'tick 11')
    apu.tick() // tick 12: the sfx (started before tick 1) ends
    expectStatus(ram, 0, { freq: 880, level: 255, pattern: NONE, flags: 1 }, 'tick 12')
    assert.equal(voice(apu, 0).released, true)
  }
  // (b) music(-1)
  {
    const { ram, apu } = makeChip()
    instrument(ram, 0, { sustain: 15, release: 5 })
    pattern(ram, 0, 10, [[N('C-3'), 0, 15], null, null, null])
    pattern(ram, 5, 12, [[N('A-5'), 0, 15]])
    order(ram, 0, [0, 0, null, null])
    song(ram, 0, 0, 0, 0)
    apu.music(0)
    apu.tick()
    apu.play(5, 0)
    ticks(apu, 2)
    apu.music(-1)
    apu.tick()
    assert.equal(ram[REG.MUSIC_SONG], NONE)
    expectStatus(ram, 0, { freq: 880, level: 255, pattern: 5, flags: 3 })
    assert.equal(voice(apu, 0).released, false)
    expectStatus(ram, 1, { freq: 131, level: 255, pattern: NONE, flags: 1 })
    assert.equal(voice(apu, 1).released, true)
  }
})

test('silence() on a channel with no sfx still releases its voice (reading R6)', () => {
  // "silence(channel) empties the sfx slot of the channel and sends its voice a
  // note-off" — taken literally, that also releases a music note on the channel.
  const { ram, apu } = musicChip() // C-3 on tick 0, G-3 on tick 16; release 6
  apu.music(0)
  ticks(apu, 3)
  apu.silence(0)
  const level = []
  for (let t = 3; t <= 9; t++) {
    apu.tick()
    level.push(status(ram, 0).level)
    expectStatus(ram, 0, { pattern: 0, sfx: false }, `tick ${t}`)
  }
  // release 6 from 255: 255, 212, 170, 127, 85, 42, inactive
  assert.deepEqual(level, [255, 212, 170, 127, 85, 42, 0])
  ticks(apu, 7) // ticks 10–16
  expectStatus(ram, 0, { freq: 196, level: 255, row: 4, flags: 1 }, 'the music carries on with its next note')
  assert.equal(ram[REG.MUSIC_SONG], 0)
})

test('after silence() the music returns at its next note, not before', () => {
  const { ram, apu } = musicChip() // C-3 on tick 0, G-3 on tick 16, loop at 32
  pattern(ram, 5, 30, [[N('A-5'), 1, 15]])
  apu.music(0)
  ticks(apu, 3)
  apu.play(5, 0)
  ticks(apu, 4) // ticks 3–6
  expectStatus(ram, 0, { freq: 880, pattern: 5, flags: 3 })
  apu.silence(0)
  apu.tick() // tick 7: sfx voice released (release 3): 255
  expectStatus(ram, 0, { freq: 880, level: 255, pattern: 0, flags: 1 })
  ticks(apu, 2) // ticks 8, 9: 170, 85
  expectStatus(ram, 0, { freq: 880, level: 85, pattern: 0, flags: 1 })
  ticks(apu, 6) // ticks 10–15: nothing
  expectStatus(ram, 0, { level: 0, freq: 0, pattern: 0, flags: 0 })
  apu.tick() // tick 16: G-3
  expectStatus(ram, 0, { freq: 196, level: 255, pattern: 0, row: 4, instrument: 0, flags: 1 })
})
