// 03-audio.md §3–4: songs, order rows and music().
//
// Timing rule under test: an order row entered before tick T lasts D = speed × length
// ticks of its lead pattern (ticks T … T + D − 1). During tick T + D − 1 the patterns
// that have played all their rows end (note-off) and the song moves on, so the mirror
// written on that tick already shows the next order row and its freshly loaded patterns.

import test from 'node:test'
import assert from 'node:assert/strict'
import { makeChip, instrument, pattern, order, song, status, voice, expectStatus, registers, ticks, N, OFF, NONE, REG } from './kit.js'

const SONG = REG.MUSIC_SONG
const ROW = REG.MUSIC_ROW

/** One looping 12-tick pattern on channel 0: C-3 on tick 0, E-3 on tick 6. */
function simpleSong() {
  const chip = makeChip()
  const { ram } = chip
  instrument(ram, 0, { sustain: 15, release: 4 })
  pattern(ram, 0, 6, [[N('C-3'), 0, 15], [N('E-3'), 0, 15]])
  order(ram, 0, [0, null, null, null])
  song(ram, 0, 0, 0, 0)
  return chip
}

test('no music is playing until music() is called', () => {
  const { ram, apu } = simpleSong()
  ticks(apu, 5)
  assert.equal(ram[SONG], NONE)
  for (let ch = 0; ch < 4; ch++) expectStatus(ram, ch, { pattern: NONE, row: 0, level: 0, freq: 0, flags: 0 })
})

test("music(song) starts at the song's start row; its first events are applied on the next tick", () => {
  const { ram, apu } = simpleSong()
  ticks(apu, 3)
  apu.music(0)
  apu.tick()
  assert.equal(ram[SONG], 0)
  assert.equal(ram[ROW], 0)
  expectStatus(ram, 0, { wave: 2, level: 255, freq: 131, pattern: 0, row: 0, instrument: 0, flags: 1 })
  assert.equal(voice(apu, 0).age, 1, 'the note was triggered by this tick')
  for (const ch of [1, 2, 3]) expectStatus(ram, ch, { pattern: NONE, flags: 0, level: 0 })
})

test('a one-row song loops: the pattern ends with a note-off and starts again', () => {
  const { ram, apu } = simpleSong()
  apu.music(0)
  const seen = []
  for (let t = 0; t < 26; t++) {
    apu.tick()
    const s = status(ram, 0)
    seen.push([s.freq, s.level, s.pattern, s.row, s.flags, voice(apu, 0).released])
    assert.equal(ram[SONG], 0, `tick ${t}`)
    assert.equal(ram[ROW], 0, `tick ${t}`)
  }
  const cycle = [
    [131, 255, 0, 0, 1, false], // tick 0: row 0, C-3
    [131, 255, 0, 0, 1, false],
    [131, 255, 0, 0, 1, false],
    [131, 255, 0, 0, 1, false],
    [131, 255, 0, 0, 1, false],
    [131, 255, 0, 0, 1, false],
    [165, 255, 0, 1, 1, false], // tick 6: row 1, E-3
    [165, 255, 0, 1, 1, false],
    [165, 255, 0, 1, 1, false],
    [165, 255, 0, 1, 1, false],
    [165, 255, 0, 1, 1, false],
    [165, 255, 0, 0, 1, true], // tick 11: pattern end → note-off; row 0 re-entered, nothing applied yet
  ]
  assert.deepEqual(seen, [...cycle, ...cycle, cycle[0], cycle[1]])
})

test('order rows play in sequence and the song loops from end to its loop row', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 4 })
  pattern(ram, 1, 2, [[N('C-3'), 0, 15], [N('D-3'), 0, 15], [N('E-3'), 0, 15]]) // 6 ticks
  pattern(ram, 2, 1, [[N('G-3'), 0, 15], null, null, null]) // 4 ticks
  pattern(ram, 3, 5, [[N('A-3'), 0, 15], [N('B-3'), 0, 15]]) // 10 ticks
  order(ram, 2, [1, null, null, null])
  order(ram, 3, [2, null, null, null])
  order(ram, 4, [3, null, null, null])
  song(ram, 1, 2, 4, 3) // rows 2, 3, 4, then 3, 4, 3, 4 …
  apu.music(1)
  const rows = []
  const pats = []
  const freqs = []
  for (let t = 0; t < 34; t++) {
    apu.tick()
    assert.equal(ram[SONG], 1)
    rows.push(ram[ROW])
    pats.push(status(ram, 0).pattern)
    freqs.push(status(ram, 0).freq)
  }
  // row 2: ticks 0–5; row 3: 6–9; row 4: 10–19; row 3: 20–23; row 4: 24–33.
  // MUSIC_ROW switches on the last tick of each row.
  const rep = (v, n) => Array(n).fill(v)
  assert.deepEqual(rows, [...rep(2, 5), ...rep(3, 4), ...rep(4, 10), ...rep(3, 4), ...rep(4, 10), 3])
  assert.deepEqual(pats, [...rep(1, 5), ...rep(2, 4), ...rep(3, 10), ...rep(2, 4), ...rep(3, 10), 2])
  assert.deepEqual(freqs, [
    131, 131, 147, 147, 165, 165, // pattern 1: C-3, D-3, E-3
    196, 196, 196, 196, // pattern 2: G-3
    220, 220, 220, 220, 220, 247, 247, 247, 247, 247, // pattern 3: A-3, B-3
    196, 196, 196, 196,
    220, 220, 220, 220, 220, 247, 247, 247, 247, 247,
  ])
})

test('the lead channel sets the row duration: shorter patterns end early, longer ones are cut', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 4 })
  pattern(ram, 10, 3, [[N('C-3'), 0, 15], null, null, null]) // lead: 12 ticks
  pattern(ram, 11, 2, [[N('E-3'), 0, 15], null, null]) // shorter: 6 ticks
  pattern(ram, 12, 4, [[N('G-3'), 0, 15], [N('A-3'), 0, 15], [N('B-3'), 0, 15], [N('C-4'), 0, 15], [N('D-4'), 0, 15], null, null, null]) // longer: 32 ticks
  pattern(ram, 13, 1, [[N('D-3'), 0, 15], null, null, null, null]) // 5 ticks
  pattern(ram, 14, 1, [[N('F-3'), 0, 15], null, null, null, null]) // 5 ticks
  order(ram, 0, [null, 10, 11, 12]) // channel 0 has no pattern: channel 1 leads
  order(ram, 1, [null, 13, null, 14])
  song(ram, 0, 0, 1, 0)
  apu.music(0)

  const seen = []
  for (let t = 0; t < 30; t++) {
    apu.tick()
    seen.push({ row: ram[ROW], song: ram[SONG], ch: [0, 1, 2, 3].map((ch) => status(ram, ch)) })
  }
  const col = (ch, key) => seen.map((s) => s.ch[ch][key])
  const rep = (v, n) => Array(n).fill(v)

  // order row 0 = ticks 0–11 (lead pattern 10), row 1 = ticks 12–16, row 0 again = ticks 17–28
  assert.deepEqual(seen.map((s) => s.row), [...rep(0, 11), ...rep(1, 5), ...rep(0, 12), 1, 1])
  assert.ok(seen.every((s) => s.song === 0))

  // channel 0 never has a pattern
  assert.deepEqual(col(0, 'pattern'), rep(NONE, 30))
  assert.deepEqual(col(0, 'flags'), rep(0, 30))

  // channel 1, the lead
  assert.deepEqual(col(1, 'pattern'), [...rep(10, 11), ...rep(13, 5), ...rep(10, 12), 13, 13])
  assert.deepEqual(col(1, 'freq'), [...rep(131, 12), ...rep(147, 5), ...rep(131, 12), 147])

  // channel 2, the shorter pattern: its slot empties on tick 5 and its note is released
  // there (release 4: 255, 191, 127, 63, inactive); nothing in order row 1
  assert.deepEqual(col(2, 'pattern'), [...rep(11, 5), ...rep(NONE, 11), ...rep(11, 6), ...rep(NONE, 8)])
  assert.deepEqual(col(2, 'level'), [...rep(255, 6), 191, 127, 63, ...rep(0, 8), ...rep(255, 6), 191, 127, 63, 0, 0, 0, 0])
  assert.deepEqual(col(2, 'freq'), [...rep(165, 9), ...rep(0, 8), ...rep(165, 9), 0, 0, 0, 0])

  // channel 3, the longer pattern: rows 0–2 play (ticks 0, 4, 8); row 3 (C-4, due on
  // tick 12) and row 4 never do because the song has moved on to pattern 14
  assert.deepEqual(col(3, 'pattern'), [...rep(12, 11), ...rep(14, 5), ...rep(12, 12), 14, 14])
  assert.deepEqual(col(3, 'freq'), [
    ...rep(196, 4), ...rep(220, 4), ...rep(247, 4), // G-3, A-3, B-3
    ...rep(175, 5), // F-3 from pattern 14
    ...rep(196, 4), ...rep(220, 4), ...rep(247, 4),
    175,
  ])
  assert.ok(!col(3, 'freq').includes(262), 'C-4 (row 3 of the cut pattern) must never sound')
  assert.ok(!col(3, 'freq').includes(294), 'D-4 (row 4 of the cut pattern) must never sound')
})

test('a cut pattern gets a note-off on the last tick of its order row: the note fades into an empty order entry', () => {
  // §3 "Cut patterns". Channel 1's pattern is cut after 4 of its 16 ticks and the next
  // order row has nothing for it. (Before that paragraph existed the note rang on.)
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 4 })
  pattern(ram, 0, 1, [[N('C-3'), 0, 15], null, null, null]) // lead: 4 ticks
  pattern(ram, 1, 4, [[N('G-3'), 0, 15], null, null, null]) // 16 ticks
  pattern(ram, 2, 20, [[N('D-3'), 0, 15]])
  order(ram, 0, [0, 1, null, null])
  order(ram, 1, [2, null, null, null])
  song(ram, 0, 0, 1, null)
  apu.music(0)
  ticks(apu, 3) // ticks 0–2
  expectStatus(ram, 1, { pattern: 1, freq: 196, level: 255, flags: 1 })
  assert.equal(voice(apu, 1).released, false)
  apu.tick() // tick 3: order row 1 is entered; channel 1's slot is emptied
  assert.equal(ram[ROW], 1)
  expectStatus(ram, 1, { pattern: NONE, freq: 196, level: 255, flags: 1 }, 'tick 3')
  assert.equal(voice(apu, 1).released, true, 'the note-off arrives on the tick of the row change')
  // release 4 from full: 255 on the note-off tick, then 191, 127, 63, silence
  const level = []
  for (let t = 4; t < 12; t++) {
    apu.tick()
    level.push(status(ram, 1).level)
    expectStatus(ram, 1, { pattern: NONE }, `tick ${t}`)
  }
  assert.deepEqual(level, [191, 127, 63, 0, 0, 0, 0, 0])
  expectStatus(ram, 1, { flags: 0, freq: 0 })
  expectStatus(ram, 0, { pattern: 2, freq: 147, level: 255, flags: 1 }, 'the song itself plays on')
})

test('a channel whose pattern ended and has none in the next row just fades out', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 4 })
  pattern(ram, 0, 1, [[N('C-3'), 0, 15], null, null, null]) // 4 ticks
  pattern(ram, 1, 2, [[N('G-3'), 0, 15], null]) // 4 ticks as well
  pattern(ram, 2, 20, [[N('D-3'), 0, 15]])
  order(ram, 0, [0, 1, null, null])
  order(ram, 1, [2, null, null, null])
  song(ram, 0, 0, 1, null)
  apu.music(0)
  const level = []
  for (let t = 0; t < 9; t++) {
    apu.tick()
    level.push(status(ram, 1).level)
    if (t >= 3) expectStatus(ram, 1, { pattern: NONE }, `tick ${t}`)
  }
  assert.deepEqual(level, [255, 255, 255, 255, 191, 127, 63, 0, 0])
})

test('0xFF entries and empty patterns are skipped when looking for the lead channel', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 4 })
  pattern(ram, 20, 9, [[N('C-5'), 0, 15], null], 0) // data but length 0: empty
  pattern(ram, 21, 2, [[N('E-3'), 0, 15], null]) // 4 ticks
  pattern(ram, 22, 1, [[N('G-3'), 0, 15], null, null, null]) // 4 ticks
  order(ram, 0, [20, null, 21, 22])
  song(ram, 0, 0, 0, null) // no loop
  apu.music(0)
  for (let t = 0; t < 3; t++) {
    apu.tick()
    assert.equal(ram[SONG], 0, `tick ${t}`)
    expectStatus(ram, 0, { pattern: NONE, flags: 0, level: 0 }, 'the empty pattern on channel 0 is "none"')
    expectStatus(ram, 1, { pattern: NONE, flags: 0, level: 0 })
    expectStatus(ram, 2, { pattern: 21, freq: 165, flags: 1 })
    expectStatus(ram, 3, { pattern: 22, freq: 196, flags: 1 })
  }
  apu.tick() // tick 3: pattern 21 (the lead: 2 × 2 ticks) has ended → the song stops
  assert.equal(ram[SONG], NONE)
})

test('a lead pattern with speed 0 lasts `length` ticks', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 4 })
  pattern(ram, 0, 0, [[N('C-3'), 0, 15], [N('D-3'), 0, 15], [N('E-3'), 0, 15]])
  pattern(ram, 1, 0, [[N('G-3'), 0, 15], [N('A-3'), 0, 15]])
  order(ram, 0, [0, null, null, null])
  order(ram, 1, [1, null, null, null])
  song(ram, 0, 0, 1, 0)
  apu.music(0)
  const seen = []
  for (let t = 0; t < 10; t++) {
    apu.tick()
    seen.push([ram[ROW], status(ram, 0).freq])
  }
  assert.deepEqual(seen, [[0, 131], [0, 147], [1, 165], [1, 196], [0, 220], [0, 131], [0, 147], [1, 165], [1, 196], [0, 220]])
})

test('an order row with no patterns stops the song', () => {
  const build = (emptyRow) => {
    const chip = makeChip()
    const { ram } = chip
    instrument(ram, 0, { sustain: 15, release: 4 })
    pattern(ram, 1, 2, [[N('C-3'), 0, 15], [N('D-3'), 0, 15], [N('E-3'), 0, 15]]) // 6 ticks
    pattern(ram, 2, 1, [[N('G-3'), 0, 15], null, null, null])
    pattern(ram, 20, 3, [[N('C-6'), 0, 15]], 0) // length 0
    order(ram, 0, [1, 1, null, null])
    order(ram, 1, emptyRow)
    order(ram, 2, [2, 2, 2, 2])
    song(ram, 0, 0, 2, 0)
    return chip
  }
  for (const emptyRow of [[null, null, null, null], [20, 20, 20, 20], [null, 20, null, 20]]) {
    const { ram, apu } = build(emptyRow)
    apu.music(0)
    ticks(apu, 5) // ticks 0–4
    assert.equal(ram[SONG], 0)
    expectStatus(ram, 0, { pattern: 1, freq: 165, level: 255, flags: 1 })
    apu.tick() // tick 5: row 0 is over; row 1 has nothing → stop
    assert.equal(ram[SONG], NONE, `row ${JSON.stringify(emptyRow)}`)
    for (const ch of [0, 1]) {
      expectStatus(ram, ch, { pattern: NONE, freq: 165, level: 255, flags: 1 })
      assert.equal(voice(apu, ch).released, true)
    }
    // it stays stopped: order row 2 is never reached
    const level = []
    for (let t = 6; t < 30; t++) {
      apu.tick()
      assert.equal(ram[SONG], NONE, `tick ${t}`)
      level.push(status(ram, 0).level)
      for (let ch = 0; ch < 4; ch++) {
        assert.equal(status(ram, ch).pattern, NONE)
        assert.notEqual(status(ram, ch).freq, 196, 'G-3 from order row 2 must not play')
      }
    }
    assert.deepEqual(level.slice(0, 5), [191, 127, 63, 0, 0])
  }
})

test('music() on a song whose start row is empty leaves the music stopped', () => {
  const { ram, apu } = simpleSong()
  song(ram, 3, 7, 9, 7) // order rows 7–9 are all "none"
  apu.music(3)
  apu.tick()
  assert.equal(ram[SONG], NONE)
  for (let ch = 0; ch < 4; ch++) expectStatus(ram, ch, { pattern: NONE, flags: 0 })
  // and it replaces a song that was playing
  apu.music(0)
  ticks(apu, 2)
  assert.equal(ram[SONG], 0)
  apu.music(3)
  apu.tick()
  assert.equal(ram[SONG], NONE)
  expectStatus(ram, 0, { pattern: NONE })
})

test('a song with loop = 0xFF stops after its end row and releases its voices', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 4 })
  pattern(ram, 1, 2, [[N('C-3'), 0, 15], [N('D-3'), 0, 15], [N('E-3'), 0, 15]]) // 6 ticks
  pattern(ram, 2, 1, [[N('G-3'), 0, 15], null, null, null]) // 4 ticks
  pattern(ram, 3, 2, [[N('C-5'), 0, 9], null]) // 4 ticks, on channel 2 in the last row
  order(ram, 0, [1, null, null, null])
  order(ram, 1, [2, null, 3, null])
  song(ram, 0, 0, 1, null)
  apu.music(0)
  const seen = []
  for (let t = 0; t < 16; t++) {
    apu.tick()
    seen.push([ram[SONG], status(ram, 0).pattern, status(ram, 0).freq, status(ram, 0).level, status(ram, 2).level])
  }
  assert.deepEqual(seen, [
    [0, 1, 131, 255, 0],
    [0, 1, 131, 255, 0],
    [0, 1, 147, 255, 0],
    [0, 1, 147, 255, 0],
    [0, 1, 165, 255, 0],
    [0, 2, 165, 255, 0], // tick 5: row 0 over (note-off), row 1 entered
    [0, 2, 196, 255, 153], // tick 6: G-3; C-5 at volume 9 on channel 2
    [0, 2, 196, 255, 153],
    [0, 2, 196, 255, 153],
    [NONE, NONE, 196, 255, 153], // tick 9: end row over, no loop → stopped, note-offs
    [NONE, NONE, 196, 191, 114],
    [NONE, NONE, 196, 127, 76],
    [NONE, NONE, 196, 63, 37],
    [NONE, NONE, 0, 0, 0],
    [NONE, NONE, 0, 0, 0],
    [NONE, NONE, 0, 0, 0],
  ])
  for (let ch = 0; ch < 4; ch++) expectStatus(ram, ch, { flags: 0, pattern: NONE, row: 0 })
})

test('music with a song outside 0–7 stops the music', () => {
  for (const arg of [-1, -2, -100, 8, 9, 100, 255, 256, 0x7fffffff, -0x80000000]) {
    const { ram, apu } = makeChip()
    instrument(ram, 0, { sustain: 15, release: 4 })
    pattern(ram, 0, 10, [[N('C-3'), 0, 15], null, null])
    pattern(ram, 1, 10, [[N('G-3'), 0, 12], null, null])
    order(ram, 0, [0, null, 1, null])
    song(ram, 0, 0, 0, 0)
    apu.music(0)
    ticks(apu, 3)
    assert.equal(ram[SONG], 0)
    apu.music(arg)
    const level = []
    for (let t = 0; t < 6; t++) {
      apu.tick()
      assert.equal(ram[SONG], NONE, `music(${arg}), tick ${t}`)
      for (let ch = 0; ch < 4; ch++) expectStatus(ram, ch, { pattern: NONE, row: 0 }, `after music(${arg})`)
      level.push([status(ram, 0).level, status(ram, 2).level])
    }
    // release 4 from full, at volumes 15 and 12
    assert.deepEqual(level, [[255, 204], [191, 152], [127, 101], [63, 50], [0, 0], [0, 0]], `music(${arg})`)
    for (let ch = 0; ch < 4; ch++) expectStatus(ram, ch, { flags: 0, freq: 0 })
  }
})

test('music(-1) with nothing playing is harmless', () => {
  const { ram, apu } = simpleSong()
  apu.music(-1)
  apu.tick()
  assert.equal(ram[SONG], NONE)
  for (let ch = 0; ch < 4; ch++) expectStatus(ram, ch, { flags: 0, pattern: NONE, level: 0, freq: 0 })
})

test('music() while a song is playing restarts from the start row', () => {
  const fresh = simpleSong()
  fresh.apu.music(0)
  const { ram, apu } = simpleSong()
  apu.music(0)
  ticks(apu, 8) // ticks 0–7: E-3 has been playing since tick 6
  expectStatus(ram, 0, { freq: 165, row: 1 })
  apu.music(0)
  for (let k = 0; k < 30; k++) {
    apu.tick()
    fresh.apu.tick()
    assert.deepEqual(registers(ram), registers(fresh.ram), `tick ${k} after the restart`)
    if (k === 0) {
      expectStatus(ram, 0, { freq: 131, row: 0, pattern: 0, flags: 1 })
      assert.equal(voice(apu, 0).age, 1)
    }
  }
})

test('music() switches to another song', () => {
  const { ram, apu } = simpleSong()
  pattern(ram, 7, 4, [[N('A-4'), 0, 15], [N('A-5'), 0, 15]])
  order(ram, 9, [null, null, 7, null])
  song(ram, 5, 9, 9, 9)
  apu.music(0)
  ticks(apu, 4)
  assert.equal(ram[SONG], 0)
  apu.music(5)
  apu.tick()
  assert.equal(ram[SONG], 5)
  assert.equal(ram[ROW], 9)
  expectStatus(ram, 2, { pattern: 7, row: 0, freq: 440, flags: 1 })
  expectStatus(ram, 0, { pattern: NONE }, 'the old song no longer owns channel 0')
  assert.equal(voice(apu, 0).released, true, "the old song's pattern was cut: its note is released")
  ticks(apu, 4)
  expectStatus(ram, 2, { pattern: 7, row: 1, freq: 880 })
  ticks(apu, 4) // tick 8 of song 5: looped
  assert.equal(ram[SONG], 5)
  assert.equal(ram[ROW], 9)
  expectStatus(ram, 2, { pattern: 7, row: 0, freq: 440 })
})

test('a song can be restarted after it has stopped', () => {
  const { ram, apu } = simpleSong()
  song(ram, 0, 0, 0, null) // no loop: 12 ticks then stop
  apu.music(0)
  ticks(apu, 12)
  assert.equal(ram[SONG], NONE)
  ticks(apu, 10)
  apu.music(0)
  apu.tick()
  assert.equal(ram[SONG], 0)
  expectStatus(ram, 0, { freq: 131, level: 255, pattern: 0, row: 0, flags: 1 })
})

test('the loop row may be anywhere: rows then continue upward to the end row again', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 1 })
  for (let p = 0; p < 6; p++) pattern(ram, p, 1, [[N('C-3') + p, 0, 15], null]) // 2 ticks each
  for (let r = 0; r < 6; r++) order(ram, r, [r, null, null, null])
  song(ram, 2, 5, 5, 1) // row 5, then 1 2 3 4 5, 1 2 3 4 5 …
  apu.music(2)
  const rows = []
  for (let t = 0; t < 24; t += 2) {
    apu.tick() // first tick of the row
    rows.push(ram[ROW])
    assert.equal(status(ram, 0).pattern, rows[rows.length - 1])
    apu.tick()
  }
  assert.deepEqual(rows, [5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1])
})

test('looping to a row with no patterns stops the song', () => {
  const { ram, apu } = simpleSong()
  song(ram, 0, 0, 0, 40) // order row 40 is all "none"
  apu.music(0)
  ticks(apu, 11)
  assert.equal(ram[SONG], 0)
  apu.tick() // tick 11: the end of row 0 → loop to row 40 → nothing there
  assert.equal(ram[SONG], NONE)
  expectStatus(ram, 0, { pattern: NONE })
})

test('the last order row and the last song are at the documented addresses', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 4 })
  pattern(ram, 5, 3, [[N('A-4'), 0, 15], null])
  pattern(ram, 6, 3, [[N('A-5'), 0, 15], null])
  // order row 63 at 0x7EE0 + 63 × 4 = 0x7FDC; song 7 at 0x7FE0 + 7 × 4 = 0x7FFC
  ram.set([5, 0xff, 0xff, 6], 0x7fdc)
  ram.set([63, 63, 63, 0], 0x7ffc)
  apu.music(7)
  for (let t = 0; t < 14; t++) {
    apu.tick()
    assert.equal(ram[0x7180], 7, 'MUSIC_SONG is at 0x7180')
    assert.equal(ram[0x7181], 63, 'MUSIC_ROW is at 0x7181')
    expectStatus(ram, 0, { pattern: 5, freq: 440 })
    expectStatus(ram, 3, { pattern: 6, freq: 880 })
    expectStatus(ram, 1, { pattern: NONE, flags: 0 })
    expectStatus(ram, 2, { pattern: NONE, flags: 0 })
  }
  // song 0 at 0x7FE0, order row 0 at 0x7EE0, order row 1 at 0x7EE4
  ram.set([0xff, 6, 0xff, 0xff], 0x7ee4)
  ram.set([1, 1, 1, 0], 0x7fe0)
  apu.music(0)
  apu.tick()
  assert.equal(ram[0x7180], 0)
  assert.equal(ram[0x7181], 1)
  expectStatus(ram, 1, { pattern: 6, freq: 880, flags: 1 })
})

test('four channels of music with different instruments', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 1, { wave: 0, attack: 0, decay: 0, sustain: 15, release: 2 })
  instrument(ram, 2, { wave: 1, attack: 4, decay: 0, sustain: 15, release: 2 })
  instrument(ram, 3, { wave: 3, attack: 0, decay: 4, sustain: 5, release: 2 })
  instrument(ram, 4, { wave: 5, attack: 0, decay: 0, sustain: 15, release: 2, sweep: 16 })
  pattern(ram, 0, 8, [[N('C-3'), 1, 15], null])
  pattern(ram, 1, 8, [[N('E-3'), 2, 15], null])
  pattern(ram, 2, 8, [[N('G-3'), 3, 15], null])
  pattern(ram, 3, 8, [[N('A-4'), 4, 10], null])
  order(ram, 0, [0, 1, 2, 3])
  song(ram, 0, 0, 0, 0)
  apu.music(0)
  ticks(apu, 4) // ticks 0–3
  // ch1: attack 4 at age 3 → 191; ch2: decay 4 to 85 at age 3 → 255 − floor(170 × 3 / 4) = 128
  // ch3: sweep +16 for 3 ticks → C-5 (523 Hz); volume 10 → 170
  expectStatus(ram, 0, { wave: 0, level: 255, freq: 131, pattern: 0, instrument: 1, flags: 1 })
  expectStatus(ram, 1, { wave: 1, level: 191, freq: 165, pattern: 1, instrument: 2, flags: 1 })
  expectStatus(ram, 2, { wave: 3, level: 128, freq: 196, pattern: 2, instrument: 3, flags: 1 })
  expectStatus(ram, 3, { wave: 5, level: 170, freq: 523, pattern: 3, instrument: 4, flags: 1 })
})

test('note-off rows and the end of a non-lead pattern release music voices', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15, release: 3 })
  pattern(ram, 0, 4, [[N('C-3'), 0, 15], OFF, null, null, null]) // lead: 20 ticks, off on tick 4
  pattern(ram, 1, 3, [[N('G-3'), 0, 15], null]) // 6 ticks: note-off at its end, tick 5
  order(ram, 0, [0, 1, null, null])
  song(ram, 0, 0, 0, 0)
  apu.music(0)
  const a = []
  const b = []
  for (let t = 0; t < 10; t++) {
    apu.tick()
    a.push(status(ram, 0).level)
    b.push(status(ram, 1).level)
  }
  assert.deepEqual(a, [255, 255, 255, 255, 255, 170, 85, 0, 0, 0])
  assert.deepEqual(b, [255, 255, 255, 255, 255, 255, 170, 85, 0, 0])
  expectStatus(ram, 0, { pattern: 0, flags: 0 })
  expectStatus(ram, 1, { pattern: NONE, flags: 0 })
})

test('MUSIC_SONG and MUSIC_ROW follow the song from start to stop', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { sustain: 15 })
  pattern(ram, 0, 1, [[N('C-3'), 0, 15], null, null]) // 3 ticks
  for (let r = 10; r <= 13; r++) order(ram, r, [null, null, 0, null])
  song(ram, 6, 10, 13, null)
  apu.tick()
  assert.equal(ram[SONG], NONE)
  apu.music(6)
  const seen = []
  for (let t = 0; t < 12; t++) {
    apu.tick()
    seen.push(ram[SONG] === NONE ? 'stopped' : `${ram[SONG]}:${ram[ROW]}`)
  }
  assert.deepEqual(seen, ['6:10', '6:10', '6:11', '6:11', '6:11', '6:12', '6:12', '6:12', '6:13', '6:13', '6:13', 'stopped'])
})
