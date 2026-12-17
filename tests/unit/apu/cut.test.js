// Cut patterns (docs/spec/03-audio.md §3, added after the first build): a music slot
// that still holds a pattern gets a note-off for its voice, unless sfx is busy on the
// channel, whenever it is loaded again or emptied: on entering an order row, or when
// music(n) starts over a playing song.
//
// The black-box tests of the rule are in tests/spec/audio/cut.test.js. These look at
// what only this chip shows: relStart and relAge of the voices, the moment a music()
// call takes effect, bytes outside their documented ranges, and the synthesiser.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chip, instrument, pattern, order, song, status, ticks, OFF, NOTE } from './kit.js'

const MUSIC_SONG = 0x7180
const MUSIC_ROW = 0x7181

/**
 * Song 0: order row 0 lasts 4 ticks (channel 0). Channel 1 plays a 16-tick pattern on
 * instrument 1 (attack 8, release 4) that the row cuts; channel 2 a 2-tick pattern on
 * instrument 2 (release 10) that is over by tick 1; channel 3 one exactly 4 ticks long.
 * Order row 1 (20 ticks) has a pattern for channel 0 only. Song 1 is order row 5: one
 * pattern on channel 3.
 */
function cutSong() {
  const c = chip()
  const { ram } = c
  instrument(ram, 0, { release: 4 })
  instrument(ram, 1, { attack: 8, release: 4 })
  instrument(ram, 2, { release: 10 })
  pattern(ram, 0, 1, [[NOTE.C3, 0, 15], null, null, null])
  pattern(ram, 1, 4, [[NOTE.G3, 1, 15], null, null, null])
  pattern(ram, 2, 1, [[NOTE.C4, 2, 15], null])
  pattern(ram, 3, 2, [[NOTE.A4, 2, 15], null])
  pattern(ram, 4, 20, [[NOTE.C5, 0, 15]])
  pattern(ram, 9, 5, [[NOTE.A5, 0, 15], null])
  order(ram, 0, [0, 1, 2, 3])
  order(ram, 1, [4, null, null, null])
  order(ram, 5, [null, null, null, 9])
  song(ram, 0, 0, 1, null)
  song(ram, 1, 5, 5, 5)
  return c
}

test('a cut at a row change releases from the envelope the voice has on that tick', () => {
  const { apu, ram } = cutSong()
  apu.music(0)
  ticks(apu, 3)
  const v = apu.voices[1]
  assert.deepEqual([v.released, v.age], [false, 3])
  apu.tick() // tick 3: order row 1 is entered and channel 1's pattern is cut
  assert.equal(ram[MUSIC_ROW], 1)
  // attack 8 at age 3: floor(255 × 3 / 8) = 95, and that is the level this tick mirrors
  assert.deepEqual([v.released, v.relStart, v.relAge, v.age], [true, 95, 1, 4])
  assert.deepEqual([status(ram, 1).level, status(ram, 1).pattern, status(ram, 1).active], [95, 0xff, true])
  const levels = []
  for (let t = 4; t < 9; t++) {
    apu.tick()
    levels.push(status(ram, 1).level)
  }
  assert.deepEqual(levels, [71, 47, 23, 0, 0]) // floor(95 × 3 / 4), × 2 / 4, × 1 / 4, over
  assert.equal(v.active, false)
})

test('slots that had played all their rows are not cut again: relStart stays and relAge counts on', () => {
  const { apu, ram } = cutSong()
  apu.music(0)
  const early = apu.voices[2] // its pattern ends on tick 1
  const onTime = apu.voices[3] // its pattern ends on tick 3, with the order row
  const seen = []
  for (let t = 0; t < 7; t++) {
    apu.tick()
    seen.push([early.released, early.relStart, early.relAge, onTime.released, onTime.relStart, onTime.relAge])
  }
  assert.deepEqual(seen, [
    [false, 0, 0, false, 0, 0],
    [true, 255, 1, false, 0, 0], // tick 1: channel 2's pattern is over
    [true, 255, 2, false, 0, 0],
    [true, 255, 3, true, 255, 1], // tick 3: channel 3's pattern is over; the row changes
    [true, 255, 4, true, 255, 2],
    [true, 255, 5, true, 255, 3],
    [true, 255, 6, true, 255, 4],
  ])
  // release 10 from 255 at relAge 6 (computed before the increment: relAge 5 → 127)
  assert.equal(status(ram, 2).level, 127)
})

test('music(n) over a playing song cuts at the call: voices are released and the registers change before tick()', () => {
  const { apu, ram } = cutSong()
  apu.music(0)
  ticks(apu, 3)
  const before = apu.voices.map((v) => ({ ...v }))
  apu.music(1)
  assert.equal(ram[MUSIC_SONG], 1)
  assert.equal(ram[MUSIC_ROW], 5)
  // channels 0, 1 and 3 still held patterns; channel 2's was over (released on tick 1)
  assert.deepEqual(apu.voices.map((v) => v.released), [true, true, true, true])
  assert.deepEqual(apu.voices.map((v) => v.relAge), [0, 0, 2, 0])
  assert.deepEqual(apu.voices.map((v) => v.relStart), [255, 95, 255, 255])
  // nothing else about the voices moved, and nothing is triggered until the tick
  for (let ch = 0; ch < 4; ch++) {
    for (const key of ['active', 'note', 'instrument', 'volume', 'age', 'sweepOffset', 'env', 'level', 'freq', 'wave']) {
      assert.equal(apu.voices[ch][key], before[ch][key], `voices[${ch}].${key}`)
    }
  }
  apu.tick()
  assert.deepEqual([apu.voices[3].note, apu.voices[3].age, apu.voices[3].released], [NOTE.A5, 1, false])
  assert.deepEqual([0, 1, 2, 3].map((ch) => status(ram, ch).pattern), [0xff, 0xff, 0xff, 9])
})

test('a cut under a busy sfx slot leaves every field of the voice alone', () => {
  for (const viaCall of [true, false]) {
    const { apu, ram } = cutSong()
    instrument(ram, 3, { wave: 4, attack: 2, decay: 9, sustain: 6, release: 5, vibrato: 7, vibspeed: 5, sweep: 3 })
    pattern(ram, 20, 30, [[NOTE.A4, 3, 12]])
    apu.music(0)
    apu.tick()
    apu.play(20, 1)
    ticks(apu, 2) // ticks 1–2
    const twin = chip() // the same sfx with no music at all
    twin.ram.set(ram.subarray(0x7200, 0x8000), 0x7200)
    twin.apu.tick()
    twin.apu.play(20, 1)
    ticks(twin.apu, 2)
    assert.deepEqual({ ...apu.voices[1] }, { ...twin.apu.voices[1] })
    const snapshot = { ...apu.voices[1] }
    if (viaCall) {
      apu.music(1) // cuts channel 1's music pattern, at the call
      assert.deepEqual({ ...apu.voices[1] }, snapshot)
    }
    for (let t = 3; t < 12; t++) {
      apu.tick() // without the call: tick 3 enters order row 1, which empties channel 1
      twin.apu.tick()
      assert.deepEqual({ ...apu.voices[1] }, { ...twin.apu.voices[1] }, `tick ${t}, ${viaCall ? 'music(n)' : 'order row'}`)
      assert.deepEqual(status(ram, 1), status(twin.ram, 1), `tick ${t}`)
    }
  }
})

// The spec gives order entries 0–47 and 0xFF, and says a slot is "emptied if the entry
// is 0xFF or the pattern's length is 0". This chip treats entries 48–254 as "none" too.
// Whatever empties the slot, a pattern that was still in it has been cut.
test('emptying a slot by an empty pattern or an out-of-range entry cuts just like 0xFF', () => {
  for (const entry of [0xff, 30, 48, 0xfe]) {
    const { apu, ram } = cutSong()
    pattern(ram, 30, 3, [[NOTE.B8, 0, 15], null], 0) // data, but length 0
    order(ram, 1, [4, entry, null, null])
    apu.music(0)
    ticks(apu, 4)
    assert.equal(ram[MUSIC_ROW], 1)
    assert.equal(status(ram, 1).pattern, 0xff, `entry ${entry}`)
    assert.equal(apu.voices[1].released, true, `entry ${entry}`)
    assert.equal(apu.voices[1].relStart, 95, `entry ${entry}`)
  }
})

test('a cut pattern followed by an order row with nothing in it: the stop releases each voice once', () => {
  const { apu, ram } = cutSong()
  order(ram, 1, [null, null, null, null])
  apu.music(0)
  ticks(apu, 4) // tick 3 enters the empty row: the cut and the stop both ask for a note-off
  assert.equal(ram[MUSIC_SONG], 0xff)
  assert.deepEqual(apu.voices.map((v) => [v.released, v.relStart, v.relAge]), [[true, 255, 1], [true, 95, 1], [true, 255, 3], [true, 255, 1]])
})

test('a pattern with a note-off row that is cut later is not released a second time', () => {
  const { apu, ram } = cutSong()
  instrument(ram, 1, { release: 10 })
  pattern(ram, 1, 1, [[NOTE.G3, 1, 15], OFF, null, null, null, null, null, null]) // off on tick 1; 8 ticks
  apu.music(0)
  const seen = []
  for (let t = 0; t < 6; t++) {
    apu.tick()
    seen.push([apu.voices[1].relAge, status(ram, 1).level])
  }
  // release 10 from 255: 255, 229, 204 (tick 3, the cut), 178, 153
  assert.deepEqual(seen, [[0, 255], [1, 255], [2, 229], [3, 204], [4, 178], [5, 153]])
})

test('render: notes cut with release 0 fade over one buffer instead of stopping dead', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { wave: 3, release: 0 }) // triangle, the wave with no edges of its own
  pattern(ram, 0, 1, [[NOTE.C4, 0, 15], null, null, null]) // lead: 4 ticks
  pattern(ram, 1, 4, [[NOTE.A4, 0, 15], null, null, null]) // 16 ticks, cut after 4
  order(ram, 0, [0, 1, null, null])
  song(ram, 0, 0, 0, 0)
  apu.music(0)
  const out = new Float32Array(735)
  const all = []
  const levels = []
  for (let t = 0; t < 12; t++) {
    apu.tick()
    apu.render(out, 44100)
    all.push(...out)
    levels.push(status(ram, 1).level)
  }
  // both channels are silent on the boundary ticks 3, 7 and 11 (release 0)
  assert.deepEqual(levels, [255, 255, 255, 0, 255, 255, 255, 0, 255, 255, 255, 0])
  // a 440 Hz and a 262 Hz triangle at 0.25 each climb at most 4 × 0.25 × (440 + 262) / 44100
  // = 0.016 per sample; the level ramps add at most 0.5 / 735. A click would be far more.
  let worst = 0
  for (let i = 1; i < all.length; i++) worst = Math.max(worst, Math.abs(all[i] - all[i - 1]))
  assert.ok(worst < 0.02, `largest step between samples is ${worst}`)
  const boundary = all.slice(3 * 735, 4 * 735)
  assert.ok(Math.abs(boundary[0]) + Math.abs(boundary[1]) > 0, 'the cut notes are still fading at the start of the boundary buffer')
  assert.ok(Math.abs(boundary[733]) < 0.001 && boundary[734] === 0, 'and are gone by its end')
})
