// 03-audio.md §3, "Cut patterns" (added to the spec after the first build):
//
//   "Whenever a music slot that still holds a pattern is loaded with another pattern or
//   emptied — on entering an order row, or when `music(n)` starts a song while one is
//   playing — its voice first gets a note-off (unless the sfx slot of that channel is
//   busy). A slot whose pattern has already played all its rows is empty and gets
//   nothing more. So a note never rings on across a song change or past the end of an
//   order row."
//
// An order row is entered during the last tick of the row before it (music.test.js), so
// that is the tick on which a cut voice is released; the new row's first events are
// applied on the tick after. Unless a test says otherwise, music notes use instrument 0
// with release 4: 255 on the note-off tick, then 191, 127, 63, then silence.

import test from 'node:test'
import assert from 'node:assert/strict'
import { makeChip, instrument, pattern, order, song, status, voice, expectStatus, registers, ticks, N, OFF, NONE, REG, STATUS } from './kit.js'

const SONG = REG.MUSIC_SONG
const ROW = REG.MUSIC_ROW

const rep = (v, n) => Array(n).fill(v)

/** Tick `n` times and return what `read()` gives after each tick. */
function trace(apu, n, read) {
  const seen = []
  for (let i = 0; i < n; i++) {
    apu.tick()
    seen.push(read())
  }
  return seen
}

// ------------------------------------------------------------------ order rows

/**
 * Song 0 loops over two 6-tick order rows. In row 0 channel 1 has an 18-tick pattern
 * (G-3, A-3, B-3, one every 6 ticks) that is cut after 6; row 1 gives it F-3.
 */
function cutByNextPattern(release) {
  const chip = makeChip()
  const { ram } = chip
  instrument(ram, 0, { sustain: 15, release })
  pattern(ram, 0, 2, [[N('C-3'), 0, 15], null, null]) // lead of row 0: 6 ticks
  pattern(ram, 1, 6, [[N('G-3'), 0, 15], [N('A-3'), 0, 15], [N('B-3'), 0, 15]]) // 18 ticks
  pattern(ram, 3, 3, [[N('D-3'), 0, 15], null]) // lead of row 1: 6 ticks
  pattern(ram, 4, 2, [[N('F-3'), 0, 15], null, null]) // 6 ticks: ends with its row
  order(ram, 0, [0, 1, null, null])
  order(ram, 1, [3, 4, null, null])
  song(ram, 0, 0, 1, 0)
  return chip
}

test('a pattern cut by the next row is released on the boundary tick; the next row retriggers on the tick after', () => {
  const { ram, apu } = cutByNextPattern(4)
  apu.music(0)
  const seen = trace(apu, 13, () => {
    const s = status(ram, 1)
    const v = voice(apu, 1)
    return [ram[ROW], s.pattern, s.freq, s.level, v.released, v.age]
  })
  assert.deepEqual(seen, [
    [0, 1, 196, 255, false, 1], // tick 0: G-3
    [0, 1, 196, 255, false, 2],
    [0, 1, 196, 255, false, 3],
    [0, 1, 196, 255, false, 4],
    [0, 1, 196, 255, false, 5],
    [1, 4, 196, 255, true, 6], // tick 5: row 1 entered; pattern 1 is cut → note-off; pattern 4 loaded
    [1, 4, 175, 255, false, 1], // tick 6: F-3, a fresh note
    [1, 4, 175, 255, false, 2],
    [1, 4, 175, 255, false, 3],
    [1, 4, 175, 255, false, 4],
    [1, 4, 175, 255, false, 5],
    [0, 1, 175, 255, true, 6], // tick 11: pattern 4 played all its rows → note-off; row 0 again
    [0, 1, 196, 255, false, 1], // tick 12: G-3
  ])
})

test('the rows of a cut pattern that were still to come never sound', () => {
  const { ram, apu } = cutByNextPattern(4)
  apu.music(0)
  const freq = trace(apu, 60, () => status(ram, 1).freq)
  assert.ok(freq.includes(196) && freq.includes(175))
  assert.ok(!freq.includes(220), 'A-3 (row 1 of the cut pattern, due on tick 6)')
  assert.ok(!freq.includes(247), 'B-3 (row 2 of the cut pattern)')
})

test('with release 0 a cut note is silent on the boundary tick itself and the next row still starts on time', () => {
  const { ram, apu } = cutByNextPattern(0)
  apu.music(0)
  const seen = trace(apu, 13, () => {
    const s = status(ram, 1)
    return [s.pattern, s.freq, s.level, s.flags]
  })
  assert.deepEqual(seen, [
    ...rep([1, 196, 255, 1], 5),
    [4, 0, 0, 0], // tick 5: cut, and release 0 ends the voice at once
    ...rep([4, 175, 255, 1], 5), // ticks 6–10: F-3
    [1, 0, 0, 0], // tick 11: pattern 4 ended (the note-off of a played-out pattern)
    [1, 196, 255, 1],
  ])
})

test('a cut note fades when the next pattern starts with empty rows; it does not ring on until the first event', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 4 })
  pattern(ram, 0, 1, [[N('C-3'), 0, 15], null, null, null]) // lead of row 0: 4 ticks
  pattern(ram, 1, 8, [[N('G-3'), 0, 15], null]) // 16 ticks: cut after 4
  pattern(ram, 2, 2, [null, null, [N('A-3'), 0, 15], null]) // its first event is on its tick 4
  pattern(ram, 3, 8, [[N('D-3'), 0, 15]]) // lead of row 1: 8 ticks
  order(ram, 0, [0, 1, null, null])
  order(ram, 1, [3, 2, null, null])
  song(ram, 0, 0, 1, null)
  apu.music(0)
  const seen = trace(apu, 10, () => {
    const s = status(ram, 1)
    return [s.pattern, s.row, s.freq, s.level, voice(apu, 1).released]
  })
  assert.deepEqual(seen, [
    [1, 0, 196, 255, false],
    [1, 0, 196, 255, false],
    [1, 0, 196, 255, false],
    [2, 0, 196, 255, true], // tick 3: cut
    [2, 0, 196, 191, true],
    [2, 0, 196, 127, true],
    [2, 1, 196, 63, true],
    [2, 1, 0, 0, true], // tick 7: the release is over
    [2, 2, 220, 255, false], // tick 8: row 2 of pattern 2, A-3
    [2, 2, 220, 255, false],
  ])
})

test('a row that loops to itself cuts its longer pattern every time round (the same pattern number is loaded again: reading R8)', () => {
  // "Loaded with another pattern" is read as any load of a slot that still holds a
  // pattern; the paragraph's summary, "a note never rings on … past the end of an order
  // row", says so. Channel 1's pattern (12 ticks, G-3 on its tick 2) is cut after 4.
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 4 })
  pattern(ram, 0, 1, [[N('C-3'), 0, 15], null, null, null]) // lead: 4 ticks
  pattern(ram, 1, 2, [null, [N('G-3'), 0, 15], null, null, null, null])
  order(ram, 0, [0, 1, null, null])
  song(ram, 0, 0, 0, 0)
  apu.music(0)
  const seen = trace(apu, 12, () => [status(ram, 1).level, voice(apu, 1).released])
  const round = [
    [255, false], // G-3 (tick 2 of the round)
    [255, true], // the row ends: cut
    [191, true],
    [127, true],
  ]
  assert.deepEqual(seen, [[0, false], [0, false], ...round, ...round, [255, false], [255, true]])
  for (let t = 12; t < 40; t++) {
    apu.tick()
    expectStatus(ram, 1, { pattern: 1 }, `tick ${t}`)
    assert.equal(ram[ROW], 0)
  }
})

test('a note triggered on the very tick its pattern is cut is released at once, from its age-0 envelope', () => {
  // Row 1 of channel 1's pattern falls on tick 3, the last tick of the order row: the
  // music step applies the event, then the row ends and the pattern is cut.
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 4 })
  instrument(ram, 1, { attack: 3, sustain: 15, release: 4 })
  pattern(ram, 0, 1, [[N('C-3'), 0, 15], null, null, null]) // lead: 4 ticks
  pattern(ram, 1, 3, [null, [N('G-3'), 0, 15], null])
  pattern(ram, 2, 3, [null, [N('G-3'), 1, 15], null])
  pattern(ram, 3, 9, [[N('D-3'), 0, 15]])
  order(ram, 0, [0, 1, 2, null])
  order(ram, 1, [3, null, null, null])
  song(ram, 0, 0, 1, null)
  apu.music(0)
  const seen = trace(apu, 8, () => [status(ram, 1).level, status(ram, 2).level, status(ram, 1).flags, status(ram, 2).flags])
  assert.deepEqual(seen, [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [255, 0, 1, 1], // tick 3: triggered and cut; instant attack releases from 255, attack 3 from 0
    [191, 0, 1, 1],
    [127, 0, 1, 1],
    [63, 0, 1, 1],
    [0, 0, 0, 0],
  ])
  assert.equal(voice(apu, 1).note, N('G-3'))
})

// ------------------------------------------------------------------ slots that had finished

test('a slot that finished exactly on the row boundary gets its one note-off there and nothing more', () => {
  // Channel 1's pattern lasts exactly as long as the lead. It has "played all its rows"
  // on the boundary tick: the slot is empty when the next row is entered, so there is
  // nothing to cut, and the voice is released exactly once (a second note-off would
  // be ignored by §2 anyway, so what this pins is one release, starting on that tick).
  for (const next of [null, 5]) {
    const { ram, apu } = makeChip()
    instrument(ram, 0, { sustain: 15, release: 4 })
    instrument(ram, 1, { decay: 20, sustain: 0, release: 5 })
    pattern(ram, 0, 1, [[N('C-3'), 0, 15], null, null, null]) // lead: 4 ticks
    pattern(ram, 1, 2, [[N('G-3'), 1, 15], null]) // 4 ticks as well
    pattern(ram, 2, 20, [[N('D-3'), 0, 15]])
    pattern(ram, 5, 20, [null]) // a pattern with no events
    order(ram, 0, [0, 1, null, null])
    order(ram, 1, [2, next, null, null])
    song(ram, 0, 0, 1, null)
    apu.music(0)
    const seen = trace(apu, 10, () => [status(ram, 1).level, voice(apu, 1).released, status(ram, 1).pattern])
    const after = next ?? NONE
    // decay 20 to sustain 0: env = 255 − floor(255 × age / 20) → 255, 243, 230, 217.
    // The note-off arrives at age 3: relStart = 217, release 5 → 217, 173, 130, 86, 43.
    assert.deepEqual(
      seen,
      [
        [255, false, 1],
        [243, false, 1],
        [230, false, 1],
        [217, true, after], // tick 3: pattern end = row boundary
        [173, true, after],
        [130, true, after],
        [86, true, after],
        [43, true, after],
        [0, true, after],
        [0, true, after],
      ],
      `next entry ${next}`
    )
  }
})

test('a slot that finished earlier in the row gets nothing at the row boundary: its release runs on undisturbed', () => {
  // Channel 2's pattern ends on tick 1 (note-off, release 6: 255, 212, 170, 127, 85, 42).
  // The order row ends on tick 3, in the middle of that release.
  for (const next of [null, 5]) {
    const { ram, apu } = makeChip()
    instrument(ram, 0, { sustain: 15, release: 4 })
    instrument(ram, 2, { sustain: 15, release: 6 })
    pattern(ram, 0, 1, [[N('C-3'), 0, 15], null, null, null]) // lead: 4 ticks
    pattern(ram, 1, 1, [[N('E-4'), 2, 15], null]) // 2 ticks
    pattern(ram, 2, 20, [[N('D-3'), 0, 15]])
    pattern(ram, 5, 20, [null])
    order(ram, 0, [0, null, 1, null])
    order(ram, 1, [2, null, next, null])
    song(ram, 0, 0, 1, null)
    apu.music(0)
    const level = trace(apu, 9, () => status(ram, 2).level)
    assert.deepEqual(level, [255, 255, 212, 170, 127, 85, 42, 0, 0], `next entry ${next}`)
    assert.equal(ram[ROW], 1)
  }
})

test('a voice already released by a note-off row keeps that release when its pattern is cut', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 4 })
  instrument(ram, 2, { sustain: 15, release: 6 })
  pattern(ram, 0, 1, [[N('C-3'), 0, 15], null, null, null]) // lead: 4 ticks
  pattern(ram, 1, 1, [[N('E-4'), 2, 15], null, OFF, null, null, null, null, null]) // off on tick 2; 8 ticks
  pattern(ram, 2, 20, [[N('D-3'), 0, 15]])
  order(ram, 0, [0, null, 1, null])
  order(ram, 1, [2, null, null, null])
  song(ram, 0, 0, 1, null)
  apu.music(0)
  const level = trace(apu, 9, () => status(ram, 2).level)
  // off on tick 2 → 255, 212 (tick 3, where the pattern is cut), 170, 127, 85, 42
  assert.deepEqual(level, [255, 255, 255, 212, 170, 127, 85, 42, 0])
})

// ------------------------------------------------------------------ under a sound effect

/**
 * Row 0 (4 ticks): channel 1 has a 16-tick pattern that is cut. Row 1 (10 ticks) gives
 * channel 1 `next`: nothing, or pattern 3 (E-3 on its tick 0, F-3 on its tick 5).
 * Pattern 5 is a 7-tick sound effect: one A-5 on instrument 1 (saw, release 3).
 */
function cutUnderSfx(next) {
  const chip = makeChip()
  const { ram } = chip
  instrument(ram, 0, { wave: 2, sustain: 15, release: 4 })
  instrument(ram, 1, { wave: 4, sustain: 15, release: 3 })
  pattern(ram, 0, 1, [[N('C-3'), 0, 15], null, null, null])
  pattern(ram, 1, 4, [[N('G-3'), 0, 15], null, null, null])
  pattern(ram, 2, 10, [[N('D-3'), 0, 15]])
  pattern(ram, 3, 5, [[N('E-3'), 0, 15], [N('F-3'), 0, 15]])
  pattern(ram, 5, 7, [[N('A-5'), 1, 15]])
  order(ram, 0, [0, 1, null, null])
  order(ram, 1, [2, next, null, null])
  song(ram, 0, 0, 1, null)
  return chip
}

test('a cut on a channel whose sfx slot is busy does not disturb the sfx (slot emptied)', () => {
  const { ram, apu } = cutUnderSfx(null)
  apu.music(0)
  apu.tick() // tick 0: G-3 on channel 1
  expectStatus(ram, 1, { freq: 196, pattern: 1, flags: 1 })
  apu.play(5, 1)
  for (let t = 1; t <= 6; t++) {
    apu.tick() // tick 3 enters order row 1 and empties channel 1's music slot
    expectStatus(ram, 1, { wave: 4, freq: 880, level: 255, pattern: 5, row: 0, instrument: 1, flags: 3 }, `tick ${t}`)
    const v = voice(apu, 1)
    assert.equal(v.released, false, `tick ${t}: the sfx note is not released`)
    assert.equal(v.age, t, `tick ${t}: the sfx note is not retriggered`)
    assert.equal(ram[ROW], t < 3 ? 0 : 1)
  }
  // tick 7: the sfx has played all its rows → its own note-off (release 3: 255, 170, 85)
  const seen = trace(apu, 5, () => {
    const s = status(ram, 1)
    return [s.pattern, s.freq, s.level, s.flags]
  })
  assert.deepEqual(seen, [
    [NONE, 880, 255, 1],
    [NONE, 880, 170, 1],
    [NONE, 880, 85, 1],
    [NONE, 0, 0, 0],
    [NONE, 0, 0, 0],
  ])
})

test('a cut on a channel whose sfx slot is busy does not disturb the sfx (slot loaded with another pattern)', () => {
  const { ram, apu } = cutUnderSfx(3)
  apu.music(0)
  apu.tick()
  apu.play(5, 1)
  for (let t = 1; t <= 6; t++) {
    apu.tick() // tick 3 loads pattern 3 into channel 1's music slot; tick 4 is its (ignored) E-3
    expectStatus(ram, 1, { wave: 4, freq: 880, level: 255, pattern: 5, row: 0, instrument: 1, flags: 3 }, `tick ${t}`)
    const v = voice(apu, 1)
    assert.equal(v.released, false, `tick ${t}: the sfx note is not released`)
    assert.equal(v.age, t, `tick ${t}: the sfx note is not retriggered`)
  }
  const seen = trace(apu, 4, () => {
    const s = status(ram, 1)
    return [s.pattern, s.row, s.freq, s.level, s.instrument, s.flags]
  })
  assert.deepEqual(seen, [
    [3, 0, 880, 255, 1, 1], // tick 7: the sfx ends (note-off); the music slot shows through
    [3, 0, 880, 170, 1, 1],
    [3, 1, 175, 255, 0, 1], // tick 9 = 4 + 5: F-3, the new pattern kept its place under the sfx
    [3, 1, 175, 255, 0, 1],
  ])
})

test('the sfx is the same, tick for tick, whether or not music patterns are cut underneath it', () => {
  // Same sound effect on channel 1, started before tick 1: once with no music at all,
  // once over the cut-to-nothing song and once over the cut-to-another-pattern song.
  const alone = cutUnderSfx(null)
  const runs = [cutUnderSfx(null), cutUnderSfx(3)]
  for (const r of runs) r.apu.music(0)
  const mirror = (ram) => Array.from(ram.subarray(STATUS + 8, STATUS + 16))
  for (let t = 0; t <= 6; t++) {
    if (t === 1) for (const r of [alone, ...runs]) r.apu.play(5, 1)
    for (const r of [alone, ...runs]) r.apu.tick()
    if (t === 0) continue
    for (const r of runs) {
      assert.deepEqual(mirror(r.ram), mirror(alone.ram), `tick ${t}`)
      assert.deepEqual(voice(r.apu, 1), voice(alone.apu, 1), `tick ${t}`)
    }
  }
})

// ------------------------------------------------------------------ music(n) over a playing song

/**
 * Song 0 (order row 0, 20 ticks, looping): C-3 on channel 0, G-3 on channel 1, and a
 * 2-tick E-4 on channel 2 that is over by tick 1. Song 1 (order row 5, 6 ticks,
 * looping): A-4 then A-5 on channel 1 and C-5 on channel 3. All on instrument 0.
 */
function twoSongs() {
  const chip = makeChip()
  const { ram } = chip
  instrument(ram, 0, { sustain: 15, release: 4 })
  pattern(ram, 0, 10, [[N('C-3'), 0, 15], null])
  pattern(ram, 1, 10, [[N('G-3'), 0, 15], null])
  pattern(ram, 2, 1, [[N('E-4'), 0, 15], null])
  pattern(ram, 7, 3, [[N('A-4'), 0, 15], [N('A-5'), 0, 15]])
  pattern(ram, 8, 3, [[N('C-5'), 0, 15], null])
  order(ram, 0, [0, 1, 2, null])
  order(ram, 5, [null, 7, null, 8])
  song(ram, 0, 0, 0, 0)
  song(ram, 1, 5, 5, 5)
  return chip
}

test("music(n) over a playing song cuts the old song's patterns: its notes are released, not left ringing", () => {
  const { ram, apu } = twoSongs()
  apu.music(0)
  ticks(apu, 3) // ticks 0–2. Channel 2's pattern ended on tick 1: 255, 191 so far
  expectStatus(ram, 2, { pattern: NONE, level: 191, flags: 1 })
  apu.music(1)
  const seen = trace(apu, 6, () => [0, 1, 2, 3].map((ch) => [status(ram, ch).pattern, status(ram, ch).freq, status(ram, ch).level]))
  assert.deepEqual(seen, [
    //  channel 0: cut, emptied   channel 1: cut, reloaded   channel 2: was empty   channel 3: new
    [[NONE, 131, 255], [7, 440, 255], [NONE, 330, 127], [8, 523, 255]], // tick 3
    [[NONE, 131, 191], [7, 440, 255], [NONE, 330, 63], [8, 523, 255]],
    [[NONE, 131, 127], [7, 440, 255], [NONE, 0, 0], [8, 523, 255]],
    [[NONE, 131, 63], [7, 880, 255], [NONE, 0, 0], [8, 523, 255]], // tick 6: A-5
    [[NONE, 0, 0], [7, 880, 255], [NONE, 0, 0], [8, 523, 255]],
    [[NONE, 0, 0], [7, 880, 255], [NONE, 0, 0], [8, 523, 255]],
  ])
  assert.equal(ram[SONG], 1)
  assert.equal(ram[ROW], 5)
})

test("after music(n) over a playing song, the next tick retriggers the new song's channels and only fades the others", () => {
  const { ram, apu } = twoSongs()
  apu.music(0)
  ticks(apu, 3)
  assert.deepEqual([0, 1, 2].map((ch) => voice(apu, ch).released), [false, false, true])
  assert.deepEqual([0, 1, 2].map((ch) => voice(apu, ch).age), [3, 3, 3])
  apu.music(1)
  apu.tick()
  const v = voice(apu, 1)
  assert.deepEqual([v.active, v.note, v.age, v.released, v.level], [true, N('A-4'), 1, false, 255], 'channel 1: a fresh A-4')
  expectStatus(ram, 1, { freq: 440 })
  assert.deepEqual([voice(apu, 0).released, voice(apu, 0).age, voice(apu, 0).note], [true, 4, N('C-3')], 'channel 0 just goes on, released')
  assert.deepEqual([voice(apu, 2).released, voice(apu, 2).age], [true, 4], 'channel 2 was fading already')
})

test('music(n) over a playing song does not disturb an sfx; when the sfx ends nothing of the old song is left', () => {
  const { ram, apu } = twoSongs()
  instrument(ram, 1, { wave: 4, sustain: 15, release: 3 })
  pattern(ram, 20, 8, [[N('A-6'), 1, 15]]) // an 8-tick sound effect
  apu.music(0)
  apu.tick() // tick 0
  apu.play(20, 0)
  ticks(apu, 2) // ticks 1–2: the sfx sounds on channel 0
  apu.music(1) // cuts channel 0's music pattern, under the sfx
  assert.equal(voice(apu, 0).released, false)
  for (let t = 3; t <= 7; t++) {
    apu.tick()
    expectStatus(ram, 0, { wave: 4, freq: 1760, level: 255, pattern: 20, instrument: 1, flags: 3 }, `tick ${t}`)
    assert.equal(voice(apu, 0).released, false, `tick ${t}`)
    assert.equal(voice(apu, 0).age, t, `tick ${t}: the sfx note is not retriggered`)
  }
  // tick 8: the sfx ends with its own note-off; no music pattern is waiting underneath
  const seen = trace(apu, 4, () => [status(ram, 0).pattern, status(ram, 0).freq, status(ram, 0).level, status(ram, 0).flags])
  assert.deepEqual(seen, [[NONE, 1760, 255, 1], [NONE, 1760, 170, 1], [NONE, 1760, 85, 1], [NONE, 0, 0, 0]])
})

test('the sfx override is judged when the cut happens: play() before music(n) shields the voice, play() after it does not', () => {
  // The sound effect starts with an empty row, so by itself it changes nothing on its
  // first three ticks; what the voice does then shows whether the cut reached it.
  const run = (calls) => {
    const { ram, apu } = twoSongs()
    pattern(ram, 21, 3, [null, [N('A-6'), 0, 15]])
    apu.music(0)
    ticks(apu, 3)
    calls(apu)
    return trace(apu, 4, () => [status(ram, 0).freq, status(ram, 0).level, voice(apu, 0).released, status(ram, 0).flags])
  }
  // sfx slot busy when music(1) cuts: no note-off; C-3 sounds on under the sfx until its A-6
  assert.deepEqual(
    run((apu) => {
      apu.play(21, 0)
      apu.music(1)
    }),
    [[131, 255, false, 3], [131, 255, false, 3], [131, 255, false, 3], [1760, 255, false, 3]]
  )
  // sfx slot still empty when music(1) cuts: note-off; C-3 fades under the sfx
  assert.deepEqual(
    run((apu) => {
      apu.music(1)
      apu.play(21, 0)
    }),
    [[131, 255, true, 3], [131, 191, true, 3], [131, 127, true, 3], [1760, 255, false, 3]]
  )
})

/**
 * Song 0: order row 0 (12 ticks: C-3, D-3, E-3 on channel 0; on channel 1 a pattern
 * whose first row is empty: G-3 on tick 3, A-3 on tick 9), then order row 1 (6 ticks:
 * F-3 on channel 0), looping.
 */
function restartable() {
  const chip = makeChip()
  const { ram } = chip
  instrument(ram, 0, { sustain: 15, release: 4 })
  pattern(ram, 0, 4, [[N('C-3'), 0, 15], [N('D-3'), 0, 15], [N('E-3'), 0, 15]])
  pattern(ram, 1, 3, [null, [N('G-3'), 0, 15], null, [N('A-3'), 0, 15]])
  pattern(ram, 2, 6, [[N('F-3'), 0, 15]])
  order(ram, 0, [0, 1, null, null])
  order(ram, 1, [2, null, null, null])
  song(ram, 0, 0, 1, 0)
  return chip
}

test('music(n) of the song that is playing restarts it cleanly: old notes are released and the song runs as from a fresh start', () => {
  const fresh = restartable()
  fresh.apu.music(0)
  const { ram, apu } = restartable()
  apu.music(0)
  ticks(apu, 8) // ticks 0–7: D-3 since tick 4 on channel 0, G-3 since tick 3 on channel 1
  expectStatus(ram, 0, { freq: 147, row: 1 })
  expectStatus(ram, 1, { freq: 196, level: 255, row: 2 })
  apu.music(0) // both patterns are cut

  const channel = (r, ch) => Array.from(r.subarray(STATUS + 8 * ch, STATUS + 8 * ch + 8))
  const old = []
  for (let k = 0; k < 60; k++) {
    apu.tick()
    fresh.apu.tick()
    const at = `tick ${k} after the restart`
    assert.equal(ram[SONG], 0, at)
    assert.equal(ram[ROW], fresh.ram[ROW], at)
    // channel 0 starts with a note, so it is a fresh start from the first tick
    assert.deepEqual(channel(ram, 0), channel(fresh.ram, 0), at)
    assert.deepEqual(voice(apu, 0), voice(fresh.apu, 0), at)
    // channel 1 starts with an empty row: the old G-3 fades through it (never A-3,
    // which the old position had due one tick after the call) …
    if (k < 3) old.push([status(ram, 1).pattern, status(ram, 1).row, status(ram, 1).freq, status(ram, 1).level, voice(apu, 1).released])
    // … and from the pattern's own G-3 on, the whole chip matches a fresh start
    else assert.deepEqual(registers(ram), registers(fresh.ram), at)
  }
  assert.deepEqual(old, [[1, 0, 196, 255, true], [1, 0, 196, 191, true], [1, 0, 196, 127, true]])
  // the row duration was counted afresh: 12 ticks of row 0 from the restart
  const again = restartable()
  again.apu.music(0)
  ticks(again.apu, 8)
  again.apu.music(0)
  const rows = trace(again.apu, 20, () => again.ram[ROW])
  assert.deepEqual(rows, [...rep(0, 11), ...rep(1, 6), ...rep(0, 3)])
})

test('music(n) right after an order row was entered cuts the freshly loaded patterns too', () => {
  // On tick 11 the song enters order row 1 and loads F-3's pattern, which has not run
  // yet. music(0) then replaces it: the slot "still holds a pattern", so it is a cut,
  // though channel 0's voice was already released when its old pattern played out.
  const fresh = restartable()
  fresh.apu.music(0)
  const { ram, apu } = restartable()
  apu.music(0)
  ticks(apu, 12)
  assert.equal(ram[ROW], 1)
  expectStatus(ram, 0, { pattern: 2, freq: 165 })
  assert.equal(voice(apu, 0).released, true)
  apu.music(0)
  const freq = trace(apu, 12, () => status(ram, 0).freq) // the 12 ticks of order row 0
  const want = trace(fresh.apu, 12, () => status(fresh.ram, 0).freq)
  assert.deepEqual(freq, want)
  assert.deepEqual(freq, [...rep(131, 4), ...rep(147, 4), ...rep(165, 4)])
  assert.ok(!freq.includes(175), 'F-3 of the replaced order row never sounds')
})

test('starting a song while none is playing cuts nothing', () => {
  // A stopped song has released its voices already; music(n) must not restart that
  // release, and a sound effect that is playing is not touched either.
  const { ram, apu } = twoSongs()
  instrument(ram, 2, { sustain: 15, release: 8 })
  pattern(ram, 0, 10, [[N('C-3'), 2, 15], null]) // channel 0 of song 0 on the slow release
  pattern(ram, 20, 30, [[N('A-6'), 0, 15]])
  apu.music(0)
  ticks(apu, 2)
  apu.music(-1) // stop: note-offs
  apu.play(20, 2)
  ticks(apu, 2) // release 8 from 255: 255, 223 so far
  expectStatus(ram, 0, { level: 223 })
  apu.music(1) // song 1 uses channels 1 and 3
  const seen = trace(apu, 7, () => [status(ram, 0).level, status(ram, 2).freq, voice(apu, 2).released])
  assert.deepEqual(seen, [
    [191, 1760, false],
    [159, 1760, false],
    [127, 1760, false],
    [95, 1760, false],
    [63, 1760, false],
    [31, 1760, false],
    [0, 1760, false],
  ])
  assert.equal(ram[SONG], 1)
})

test('a song started over another on an empty start row stops the music and releases everything not under an sfx', () => {
  const { ram, apu } = twoSongs()
  pattern(ram, 20, 30, [[N('A-6'), 0, 15]])
  song(ram, 3, 40, 41, 40) // order rows 40–41 hold nothing
  apu.music(0)
  apu.tick()
  apu.play(20, 1)
  ticks(apu, 2)
  apu.music(3)
  const seen = trace(apu, 5, () => [ram[SONG], status(ram, 0).level, status(ram, 1).level, voice(apu, 1).released])
  assert.deepEqual(seen, [
    [NONE, 255, 255, false],
    [NONE, 191, 255, false],
    [NONE, 127, 255, false],
    [NONE, 63, 255, false],
    [NONE, 0, 255, false],
  ])
})
