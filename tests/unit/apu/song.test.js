// Songs, order rows and reset (docs/spec/03-audio.md §3–4).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Apu } from '../../../src/machine/apu.js'
import { chip, instrument, pattern, order, song, status, ticks, OFF, NOTE } from './kit.js'

const MUSIC_SONG = 0x7180
const MUSIC_ROW = 0x7181

/** Song 0 = rows 2–3 looping to 2. Row 2 lasts 8 ticks, row 3 lasts 6. */
function twoRowSong() {
  const c = chip()
  const { ram } = c
  instrument(ram, 0, { release: 6 })
  pattern(ram, 0, 2, [[40, 0, 15], null, [42, 0, 15], null]) // 8 ticks
  pattern(ram, 1, 4, [[50, 0, 15], null, null, null]) // 16 ticks: cut short by the row
  pattern(ram, 2, 3, [[45, 0, 15], [47, 0, 15]]) // 6 ticks
  pattern(ram, 3, 1, [[60, 0, 15], null, null]) // 3 ticks: ends early
  order(ram, 2, [0, 1, null, null])
  order(ram, 3, [2, null, null, 3])
  song(ram, 0, 2, 3, 2)
  return c
}

test('music(song) starts at the start row; its first events are applied on the next tick', () => {
  const { apu, ram } = twoRowSong()
  apu.tick()
  assert.equal(ram[MUSIC_SONG], 0xff)
  apu.music(0)
  assert.equal(ram[MUSIC_SONG], 0)
  assert.equal(ram[MUSIC_ROW], 2)
  assert.equal(apu.voices[0].active, false)
  apu.tick()
  assert.deepEqual(status(ram, 0), {
    wave: 2, level: 255, freq: Math.round(32.7032 * 2 ** (39 / 12)), pattern: 0, row: 0, instrument: 0, active: true, sfx: false,
  })
  assert.equal(apu.voices[1].note, 50)
  assert.equal(status(ram, 1).pattern, 1)
  assert.equal(status(ram, 2).pattern, 0xff)
  assert.equal(status(ram, 3).active, false)
  assert.equal(ram[MUSIC_SONG], 0)
  assert.equal(ram[MUSIC_ROW], 2)
})

test('the song moves on when the row duration has elapsed, and loops', () => {
  const { apu, ram } = twoRowSong()
  apu.music(0)
  const rows = []
  const lead = []
  for (let t = 0; t < 44; t++) {
    apu.tick()
    rows.push(ram[MUSIC_ROW])
    lead.push(apu.voices[0].note)
  }
  // row 2 occupies ticks 0–7, row 3 ticks 8–13, then row 2 again from tick 14
  assert.deepEqual(rows.slice(0, 16), [2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 2, 2, 2])
  for (let t = 0; t < 44; t++) assert.equal(rows[t], (t + 1) % 14 < 8 ? 2 : 3, `row after tick ${t}`)
  assert.deepEqual(lead.slice(0, 16), [40, 40, 40, 40, 42, 42, 42, 42, 45, 45, 45, 47, 47, 47, 40, 40])
  assert.deepEqual(lead.slice(14, 28), lead.slice(0, 14))
  assert.equal(ram[MUSIC_SONG], 0)
})

test('the mirror shows each channel\'s pattern and row as the order rows change', () => {
  const { apu, ram } = twoRowSong()
  apu.music(0)
  ticks(apu, 7) // ticks 0–6
  assert.deepEqual([status(ram, 0).pattern, status(ram, 0).row], [0, 3])
  assert.deepEqual([status(ram, 1).pattern, status(ram, 1).row], [1, 1])
  apu.tick() // tick 7: row 2 is over, row 3 is loaded
  assert.deepEqual([0, 1, 2, 3].map((ch) => status(ram, ch).pattern), [2, 0xff, 0xff, 3])
  assert.deepEqual([0, 1, 2, 3].map((ch) => status(ram, ch).row), [0, 0, 0, 0])
  ticks(apu, 3) // ticks 8–10: pattern 3 (3 ticks) has played out
  assert.equal(status(ram, 3).pattern, 0xff)
  assert.equal(apu.voices[3].released, true)
  assert.equal(apu.voices[0].released, false)
})

test('a pattern that finishes releases its voice, and so does a pattern cut short by the row change', () => {
  const { apu, ram } = twoRowSong() // release 6
  apu.music(0)
  ticks(apu, 7)
  assert.equal(apu.voices[0].released, false)
  assert.equal(apu.voices[1].released, false)
  apu.tick() // tick 7: pattern 0 has played all its rows; channel 1's pattern is cut after 8 of 16 ticks
  assert.equal(apu.voices[0].released, true)
  assert.equal(apu.voices[1].released, true) // 03-audio.md §3, "Cut patterns"
  assert.deepEqual([status(ram, 1).pattern, status(ram, 1).active, status(ram, 1).level], [0xff, true, 255])
  apu.tick() // tick 8: channel 0 gets its next note
  assert.equal(apu.voices[0].released, false)
  assert.equal(apu.voices[0].note, 45)
  // channel 1 has no pattern in row 3: its note fades (release 6) instead of ringing on
  const levels = [status(ram, 1).level]
  for (let t = 9; t <= 13; t++) {
    apu.tick()
    levels.push(status(ram, 1).level)
  }
  assert.deepEqual(levels, [212, 170, 127, 85, 42, 0]) // ticks 8–13
  assert.deepEqual([status(ram, 1).pattern, status(ram, 1).active], [1, false]) // row 2 was entered on tick 13
  apu.tick() // tick 14: row 2 again, channel 1 retriggers
  assert.equal(apu.voices[1].age, 1)
  assert.equal(apu.voices[1].released, false)
  // stopping the song releases it
  apu.music(-1)
  assert.equal(apu.voices[1].released, true)
})

test('the row duration comes from the lowest-numbered channel that has a pattern', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  pattern(ram, 0, 5, [[40, 0, 15], null]) // 10 ticks
  pattern(ram, 1, 2, [[50, 0, 15], null]) // 4 ticks
  pattern(ram, 2, 0, [[60, 0, 15], null, null]) // speed 0 → 3 ticks
  order(ram, 0, [null, 1, 0, null]) // 4 ticks (channel 1)
  order(ram, 1, [null, null, 0, 1]) // 10 ticks (channel 2)
  order(ram, 2, [2, 0, 0, 0]) // 3 ticks (channel 0)
  song(ram, 0, 0, 2, 0)
  apu.music(0)
  const rows = []
  for (let t = 0; t < 36; t++) {
    apu.tick()
    rows.push(ram[MUSIC_ROW])
  }
  const expected = []
  for (let t = 0; t < 36; t++) {
    const at = (t + 1) % 17
    expected.push(at < 4 ? 0 : at < 14 ? 1 : 2)
  }
  assert.deepEqual(rows, expected)
})

test('a song whose loop is 0xFF stops after its end row', () => {
  const { apu, ram } = twoRowSong()
  song(ram, 0, 2, 3, null)
  apu.music(0)
  ticks(apu, 13)
  assert.equal(ram[MUSIC_SONG], 0)
  assert.equal(apu.voices[0].released, false)
  apu.tick() // tick 13 is the last of row 3
  assert.equal(ram[MUSIC_SONG], 0xff)
  for (let ch = 0; ch < 4; ch++) assert.equal(status(ram, ch).pattern, 0xff)
  assert.equal(apu.voices[0].released, true)
  ticks(apu, 6)
  for (let ch = 0; ch < 4; ch++) assert.equal(status(ram, ch).active, false)
  ticks(apu, 40)
  assert.equal(ram[MUSIC_SONG], 0xff)
  for (let ch = 0; ch < 4; ch++) assert.equal(status(ram, ch).active, false)
})

test('a one-row song with loop = its own row repeats that row', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { release: 2 })
  pattern(ram, 7, 3, [[40, 0, 15], [41, 0, 15], OFF])
  order(ram, 0, [7, null, null, null])
  song(ram, 5, 0, 0, 0)
  apu.music(5)
  const notes = []
  const actives = []
  for (let t = 0; t < 18; t++) {
    apu.tick()
    notes.push(apu.voices[0].note)
    actives.push(status(ram, 0).active)
    assert.equal(ram[MUSIC_SONG], 5)
    assert.equal(ram[MUSIC_ROW], 0)
  }
  assert.deepEqual(notes, [40, 40, 40, 41, 41, 41, 41, 41, 41, 40, 40, 40, 41, 41, 41, 41, 41, 41])
  // off on tick 6, release 2 → inactive on tick 8
  assert.deepEqual(actives.slice(0, 10), [true, true, true, true, true, true, true, true, false, true])
})

test('music() with no argument, -1 or anything outside 0–7 stops the music', () => {
  for (const arg of [undefined, -1, 8, 255, -100, NaN, 0.5]) {
    const { apu, ram } = twoRowSong()
    apu.music(0)
    ticks(apu, 3)
    if (arg === undefined) apu.music()
    else apu.music(arg)
    assert.equal(ram[MUSIC_SONG], 0xff, `music(${arg})`)
    assert.equal(apu.voices[0].released, true)
    assert.equal(apu.voices[1].released, true)
    apu.tick()
    for (let ch = 0; ch < 4; ch++) assert.equal(status(ram, ch).pattern, 0xff)
    ticks(apu, 6)
    for (let ch = 0; ch < 4; ch++) assert.equal(status(ram, ch).active, false)
  }
})

test('song 7 is a valid song', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  pattern(ram, 47, 2, [[NOTE.A4, 0, 15], null])
  order(ram, 63, [null, null, 47, null])
  song(ram, 7, 63, 63, 63)
  apu.music(7)
  ticks(apu, 9)
  assert.equal(ram[MUSIC_SONG], 7)
  assert.equal(ram[MUSIC_ROW], 63)
  assert.equal(status(ram, 2).freq, 440)
})

test('stopping the song does not release a voice that sfx is overriding', () => {
  const { apu, ram } = twoRowSong()
  pattern(ram, 9, 30, [[NOTE.A5, 0, 15], null])
  apu.music(0)
  ticks(apu, 2)
  apu.play(9, 0)
  apu.tick()
  apu.music(-1)
  apu.tick()
  assert.equal(apu.voices[0].released, false)
  assert.equal(status(ram, 0).freq, 880)
  assert.equal(status(ram, 0).sfx, true)
  assert.equal(apu.voices[1].released, true)
})

test('an order row with no patterns stops the song', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { release: 9 })
  pattern(ram, 0, 2, [[NOTE.A4, 0, 15], null])
  pattern(ram, 1, 2, [[NOTE.C5, 0, 15], null], 0) // length 0: empty, counts as no pattern
  order(ram, 0, [0, null, null, null])
  order(ram, 1, [null, 1, 0xfe, 48]) // an empty pattern and two out-of-range entries
  song(ram, 0, 0, 5, 0)
  apu.music(0)
  ticks(apu, 3)
  assert.equal(ram[MUSIC_SONG], 0)
  apu.tick() // row 0 ends; row 1 has nothing playable
  assert.equal(ram[MUSIC_SONG], 0xff)
  assert.equal(apu.voices[0].released, true)
  assert.equal(ram[MUSIC_ROW], 0) // MUSIC_ROW is only written while a song plays
  // and starting a song on an empty row stops at once
  song(ram, 1, 9, 9, 9)
  apu.music(1)
  assert.equal(ram[MUSIC_SONG], 0xff)
  apu.tick()
  assert.equal(ram[MUSIC_SONG], 0xff)
  assert.equal(ram[MUSIC_ROW], 0)
})

test('rows past the end of the order list hold no patterns', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  pattern(ram, 0, 1, [[NOTE.A4, 0, 15], null])
  order(ram, 63, [0, null, null, null])
  ram[0x7fe0 + 4] = 0 // song 1's bytes sit right after order row 63 and must not be read as row 64
  song(ram, 0, 63, 200, 0)
  apu.music(0)
  ticks(apu, 2)
  assert.equal(ram[MUSIC_SONG], 0xff)
  song(ram, 2, 64, 64, 64)
  apu.music(2)
  assert.equal(ram[MUSIC_SONG], 0xff)
})

test('an empty pattern in an order row leaves that channel silent but the song plays', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  pattern(ram, 0, 4, [[NOTE.A4, 0, 15], null], 0)
  pattern(ram, 1, 4, [[NOTE.C5, 0, 15], null])
  order(ram, 0, [0, 1, null, null])
  song(ram, 0, 0, 0, 0)
  apu.music(0)
  const rows = []
  for (let t = 0; t < 10; t++) {
    apu.tick()
    rows.push(status(ram, 1).row)
    // "emptied if the entry is 0xFF or the pattern's length is 0": the slot never holds
    // the empty pattern, so its row 0 (which has a note in it) is never applied
    assert.equal(status(ram, 0).pattern, 0xff, `tick ${t}`)
    assert.equal(status(ram, 0).active, false, `tick ${t}`)
    assert.equal(apu.voices[0].note, 0, `tick ${t}`)
  }
  assert.deepEqual(rows, [0, 0, 0, 0, 1, 1, 1, 0, 0, 0]) // duration 8 comes from channel 1
})

// 03-audio.md §3: "After the duration: if the current row is the song's `end`, go to
// `loop` (or stop if `loop` is `0xFF`); otherwise go to the next row." Read literally,
// only the end row itself loops: a song that starts or loops past its end row walks
// on upwards until it meets a row with no patterns (or the end of the order list).
test('only the end row loops: a song that starts or loops past its end walks on to the next rows', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  pattern(ram, 0, 1, [[NOTE.A4, 0, 15], null])
  for (const row of [2, 5, 6, 7]) order(ram, row, [0, null, null, null])
  // rows 3, 4 and 8 are empty
  const walk = (n) => {
    apu.music(n)
    const seen = []
    for (let t = 0; t < 12 && ram[MUSIC_SONG] !== 0xff; t++) {
      seen.push(ram[MUSIC_ROW])
      apu.tick()
    }
    assert.equal(ram[MUSIC_SONG], 0xff, 'the song has stopped')
    return seen
  }
  song(ram, 0, 5, 2, 2) // starts past its end
  assert.deepEqual(walk(0), [5, 5, 6, 6, 7, 7])
  song(ram, 1, 2, 2, 6) // loops to a row past its end
  assert.deepEqual(walk(1), [2, 2, 6, 6, 7, 7])
  song(ram, 2, 5, 6, 5) // the ordinary case for comparison: 5, 6, 5, 6, … for ever
  apu.music(2)
  const seen = []
  for (let t = 0; t < 10; t++) {
    seen.push(ram[MUSIC_ROW])
    apu.tick()
  }
  assert.deepEqual(seen, [5, 5, 6, 6, 5, 5, 6, 6, 5, 5])
  assert.equal(ram[MUSIC_SONG], 2)
})

test('calling music(song) again restarts the song from its start row', () => {
  const { apu, ram } = twoRowSong()
  apu.music(0)
  ticks(apu, 11)
  assert.equal(ram[MUSIC_ROW], 3)
  apu.music(0)
  assert.equal(ram[MUSIC_ROW], 2)
  apu.tick()
  assert.equal(apu.voices[0].note, 40)
  assert.equal(apu.voices[0].age, 1)
  assert.deepEqual([status(ram, 0).pattern, status(ram, 0).row], [0, 0])
  ticks(apu, 7)
  assert.equal(ram[MUSIC_ROW], 3)
})

test('switching songs loads the new song\'s row', () => {
  const { apu, ram } = twoRowSong()
  order(ram, 10, [null, null, 3, null])
  song(ram, 4, 10, 10, null)
  apu.music(0)
  ticks(apu, 3)
  apu.music(4)
  assert.equal(ram[MUSIC_SONG], 4)
  assert.equal(ram[MUSIC_ROW], 10)
  apu.tick()
  assert.equal(apu.voices[2].note, 60)
  assert.deepEqual([0, 1, 2, 3].map((ch) => status(ram, ch).pattern), [0xff, 0xff, 3, 0xff])
  // channels 0 and 1 lost their patterns: they were cut, so their notes are fading
  // (release 6: 255 on this tick, then 212, 170)
  assert.equal(apu.voices[0].released, true)
  assert.equal(apu.voices[1].released, true)
  assert.deepEqual([status(ram, 0).level, status(ram, 1).level], [255, 255])
  ticks(apu, 2)
  assert.deepEqual([status(ram, 0).level, status(ram, 1).level], [170, 170])
  assert.equal(ram[MUSIC_SONG], 0xff) // 3 ticks, no loop
  assert.equal(ram[MUSIC_ROW], 10) // the row register keeps its last value
  for (let ch = 0; ch < 3; ch++) assert.equal(apu.voices[ch].released, true)
})

test('reset() silences everything and clears the mirror', () => {
  const { apu, ram } = twoRowSong()
  pattern(ram, 9, 30, [[NOTE.A5, 0, 15], null])
  apu.music(0)
  apu.play(9)
  ticks(apu, 5)
  assert.equal(status(ram, 3).sfx, true)
  apu.reset()
  assert.equal(ram[MUSIC_SONG], 0xff)
  assert.equal(ram[MUSIC_ROW], 0)
  for (let pass = 0; pass < 2; pass++) {
    for (let ch = 0; ch < 4; ch++) {
      assert.deepEqual(status(ram, ch), {
        wave: 2, level: 0, freq: 0, pattern: 0xff, row: 0, instrument: 0, active: false, sfx: false,
      })
      assert.equal(apu.voices[ch].active, false)
      assert.equal(apu.voices[ch].age, 0)
    }
    ticks(apu, 20)
  }
  // and it plays again afterwards
  apu.music(0)
  apu.tick()
  assert.equal(apu.voices[0].note, 40)
})

test('the voices array and its objects keep their identity across ticks and reset', () => {
  const { apu, ram } = twoRowSong()
  const list = apu.voices
  const first = apu.voices[0]
  apu.music(0)
  ticks(apu, 5)
  apu.reset()
  assert.equal(apu.voices, list)
  assert.equal(apu.voices[0], first)
  assert.equal(ram[MUSIC_SONG], 0xff)
})

test('the sequencer is deterministic: two chips fed the same calls mirror the same bytes', () => {
  const a = twoRowSong()
  const b = twoRowSong()
  for (const c of [a, b]) {
    instrument(c.ram, 1, { wave: 5, attack: 3, decay: 9, sustain: 4, release: 11, vibrato: 9, vibspeed: 7, sweep: -3 })
    pattern(c.ram, 10, 2, [[70, 1, 13], null, [60, 1, 9], OFF, [50, 1, 15]])
  }
  for (let t = 0; t < 200; t++) {
    for (const c of [a, b]) {
      if (t === 0) c.apu.music(0)
      if (t % 23 === 5) c.apu.play(10)
      if (t === 90) c.apu.silence(3)
      if (t === 150) c.apu.music(-1)
      c.apu.tick()
    }
    assert.deepEqual(a.ram.slice(0x7160, 0x7182), b.ram.slice(0x7160, 0x7182), `tick ${t}`)
  }
})

test('tick() only writes the status mirror and the two music registers', () => {
  const { apu, ram } = twoRowSong()
  pattern(ram, 9, 3, [[NOTE.A5, 0, 15], null])
  const before = ram.slice()
  apu.music(0)
  for (let t = 0; t < 60; t++) {
    if (t % 9 === 0) apu.play(9)
    apu.tick()
  }
  for (let i = 0; i < 65536; i++) {
    if (i >= 0x7160 && i <= 0x7181) continue
    if (ram[i] !== before[i]) assert.fail(`RAM byte 0x${i.toString(16)} changed`)
  }
})

test('nothing in RAM can make tick() throw or leave the registers', () => {
  // every byte of the audio region set to each of a few awkward values
  for (const fill of [0x00, 0x01, 0x2f, 0x30, 0x61, 0x7f, 0x80, 0xfe, 0xff]) {
    const ram = new Uint8Array(65536).fill(fill, 0x7200, 0x8000)
    const apu = new Apu(ram)
    for (let s = 0; s < 8; s++) {
      apu.music(s)
      for (let p = 0; p < 48; p += 5) apu.play(p)
      for (let t = 0; t < 50; t++) apu.tick()
    }
    for (const v of apu.voices) {
      assert.ok(Number.isInteger(v.level) && v.level >= 0 && v.level <= 255)
      assert.ok(v.freq >= 0)
    }
    const out = new Float32Array(735)
    apu.render(out, 44100)
    assert.ok(out.every((s) => s >= -1 && s <= 1))
  }
})
