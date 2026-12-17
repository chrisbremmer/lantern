// Pattern positions and the sfx slot (docs/spec/03-audio.md §3–4).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chip, instrument, pattern, order, song, status, collect, ticks, OFF, NOTE } from './kit.js'

test("row r's event is applied on tick r × speed and the pattern lasts speed × length ticks", () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { release: 10 })
  pattern(ram, 5, 3, [[NOTE.A4, 0, 15], null, [NOTE.C5, 0, 15], null, null, [NOTE.C4, 0, 15]])
  apu.play(5, 0)
  const rows = []
  const freqs = []
  const busy = []
  const notes = []
  for (let t = 0; t < 20; t++) {
    apu.tick()
    const s = status(ram, 0)
    rows.push(s.row)
    freqs.push(s.freq)
    busy.push(s.sfx ? s.pattern : -1)
    notes.push(apu.voices[0].note)
  }
  // the mirror shows the row most recently reached; the slot is empty after tick 17
  assert.deepEqual(rows, [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 0, 0, 0])
  assert.deepEqual(notes.slice(0, 18), [46, 46, 46, 46, 46, 46, 49, 49, 49, 49, 49, 49, 49, 49, 49, 37, 37, 37])
  assert.deepEqual(freqs.slice(0, 18), [440, 440, 440, 440, 440, 440, 523, 523, 523, 523, 523, 523, 523, 523, 523, 262, 262, 262])
  assert.deepEqual(busy, new Array(17).fill(5).concat([-1, -1, -1]))
  assert.equal(status(ram, 0).pattern, 0xff)
})

test('speed 0 is treated as 1', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { release: 3 })
  pattern(ram, 0, 0, [[40, 0, 15], [41, 0, 15], [42, 0, 15], [43, 0, 15]])
  apu.play(0, 1)
  const notes = []
  for (let t = 0; t < 4; t++) {
    apu.tick()
    notes.push(apu.voices[1].note)
  }
  assert.deepEqual(notes, [40, 41, 42, 43])
  assert.equal(status(ram, 1).sfx, false)
})

test('when a pattern has played all its rows the slot empties and the voice gets a note-off', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { release: 5 })
  pattern(ram, 0, 4, [[NOTE.A4, 0, 15]])
  apu.play(0, 3)
  ticks(apu, 3)
  assert.equal(status(ram, 3).sfx, true)
  assert.equal(apu.voices[3].released, false)
  apu.tick() // tick 3 is the pattern's last
  assert.equal(status(ram, 3).sfx, false)
  assert.equal(status(ram, 3).pattern, 0xff)
  assert.equal(apu.voices[3].released, true)
  assert.equal(status(ram, 3).level, 255)
  assert.deepEqual(collect(apu, ram, 3, 'level', 5), [204, 153, 102, 51, 0])
  assert.equal(status(ram, 3).active, false)
})

test('a one-row pattern at speed 1 with instant release ends before it can sound', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { release: 0 })
  pattern(ram, 0, 1, [[NOTE.A4, 0, 15]])
  apu.play(0, 0)
  apu.tick()
  assert.equal(status(ram, 0).active, false)
  assert.equal(apu.voices[0].note, NOTE.A4)
})

test('note 0 and note values above 97 are not events', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { release: 9 })
  pattern(ram, 0, 2, [[NOTE.A4, 0, 15], [98, 3, 7], [255, 3, 7], [0, 3, 7], null])
  apu.play(0, 0)
  ticks(apu, 9)
  const v = apu.voices[0]
  assert.deepEqual([v.active, v.note, v.instrument, v.volume, v.released, v.age], [true, NOTE.A4, 0, 15, false, 9])
  assert.equal(status(ram, 0).row, 4)
})

test('a length byte above 32 plays 32 rows', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  pattern(ram, 0, 1, [[NOTE.A4, 0, 15]], 200)
  apu.play(0, 0)
  const busy = collect(apu, ram, 0, 'sfx', 33)
  assert.deepEqual(busy, new Array(31).fill(true).concat([false, false]))
})

test('play: patterns outside 0–47 and channels outside -1…3 do nothing', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  for (let p = 0; p < 48; p++) pattern(ram, p, 4, [[NOTE.A4, 0, 15], null])
  apu.play(-1, 0)
  apu.play(48, 0)
  apu.play(255, 0)
  apu.play(3, 4)
  apu.play(3, -2)
  apu.play(3, 100)
  apu.play(NaN, 0)
  apu.play(undefined)
  apu.play(1.5, 0)
  apu.play(3, 0.5)
  apu.play(3, NaN)
  apu.tick()
  for (let ch = 0; ch < 4; ch++) {
    assert.equal(status(ram, ch).sfx, false)
    assert.equal(status(ram, ch).active, false)
  }
  apu.play(47, 0)
  apu.tick()
  assert.equal(status(ram, 0).pattern, 47)
  assert.equal(status(ram, 0).active, true)
})

test('play: an empty pattern (length 0) plays nothing and leaves a running sfx alone', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  pattern(ram, 0, 4, [[NOTE.A4, 0, 15], null, null])
  pattern(ram, 1, 4, [[NOTE.C5, 0, 15]], 0)
  apu.play(1)
  apu.tick()
  for (let ch = 0; ch < 4; ch++) assert.equal(status(ram, ch).sfx, false)
  apu.play(0, 2)
  apu.tick()
  apu.play(1, 2)
  apu.tick()
  assert.equal(status(ram, 2).pattern, 0)
  assert.equal(status(ram, 2).freq, 440)
})

test('play: automatic channel choice is 3, 2, 1, 0, then 3 again', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  for (let p = 0; p < 6; p++) pattern(ram, p, 10, [[40 + p, 0, 15], null, null])
  apu.play(0)
  apu.tick()
  assert.deepEqual([0, 1, 2, 3].map((ch) => status(ram, ch).sfx), [false, false, false, true])
  apu.play(1)
  apu.play(2, -1)
  apu.tick()
  assert.deepEqual([0, 1, 2, 3].map((ch) => status(ram, ch).pattern), [0xff, 2, 1, 0])
  apu.play(3)
  apu.tick()
  assert.deepEqual([0, 1, 2, 3].map((ch) => status(ram, ch).pattern), [3, 2, 1, 0])
  apu.play(4) // all busy: channel 3 is replaced
  apu.tick()
  assert.deepEqual([0, 1, 2, 3].map((ch) => status(ram, ch).pattern), [3, 2, 1, 4])
  assert.equal(apu.voices[3].note, 44)
  // free channel 1: it is now the first empty one
  apu.silence(1)
  apu.play(5)
  apu.tick()
  assert.deepEqual([0, 1, 2, 3].map((ch) => status(ram, ch).pattern), [3, 5, 1, 4])
})

test('play: an explicit channel is used even when others are free, and music does not count as busy', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  pattern(ram, 0, 10, [[NOTE.A4, 0, 15], null, null])
  pattern(ram, 1, 10, [[NOTE.C5, 0, 15], null, null])
  order(ram, 0, [null, null, null, 0])
  song(ram, 0, 0, 0, 0)
  apu.music(0)
  apu.play(1, 1)
  apu.tick()
  assert.equal(status(ram, 1).pattern, 1)
  apu.play(1) // channel 3 only holds music, so it is still the first choice
  apu.tick()
  assert.equal(status(ram, 3).sfx, true)
  assert.equal(status(ram, 3).pattern, 1)
  assert.equal(status(ram, 3).freq, 523)
})

test('play: replaces a running sfx and starts from row 0', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  pattern(ram, 0, 2, [[40, 0, 15], [41, 0, 15], [42, 0, 15], [43, 0, 15]])
  pattern(ram, 1, 2, [null, [60, 0, 15], null])
  apu.play(0, 0)
  ticks(apu, 5)
  assert.equal(status(ram, 0).row, 2)
  apu.play(1, 0)
  apu.tick()
  // row 0 of the new pattern has no event, so the old note keeps sounding for now
  assert.deepEqual([status(ram, 0).pattern, status(ram, 0).row, apu.voices[0].note], [1, 0, 42])
  ticks(apu, 2)
  assert.deepEqual([status(ram, 0).row, apu.voices[0].note], [1, 60])
  ticks(apu, 3) // 6 ticks in all
  assert.equal(status(ram, 0).sfx, false)
})

test('syscalls take effect in the next tick, not before', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  pattern(ram, 0, 4, [[NOTE.A4, 0, 15]])
  apu.tick()
  apu.play(0, 0)
  assert.equal(apu.voices[0].active, false)
  assert.equal(status(ram, 0).sfx, false)
  apu.tick()
  assert.equal(apu.voices[0].active, true)
})

test('sfx overrides music on its channel; music keeps its place and resumes on its next note', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { wave: 3, release: 2 })
  instrument(ram, 1, { wave: 2, release: 3 })
  // music: a new note every 4 ticks
  pattern(ram, 0, 4, [0, 1, 2, 3, 4, 5, 6, 7].map((r) => [37 + r, 0, 12]))
  // sfx: 6 ticks long
  pattern(ram, 1, 2, [[NOTE.A5, 1, 15], null, [NOTE.C5, 1, 15]])
  order(ram, 0, [0, null, null, null])
  song(ram, 0, 0, 0, 0)
  apu.music(0)
  ticks(apu, 10) // ticks 0–9: music rows 0, 1, 2
  assert.deepEqual(status(ram, 0), {
    wave: 3, level: 204, freq: 294, pattern: 0, row: 2, instrument: 0, active: true, sfx: false,
  })
  apu.play(1, 0)
  apu.tick() // tick 10
  assert.deepEqual(status(ram, 0), {
    wave: 2, level: 255, freq: 880, pattern: 1, row: 0, instrument: 1, active: true, sfx: true,
  })
  ticks(apu, 2) // tick 12: music row 3 would trigger note 40 — ignored
  assert.equal(apu.voices[0].note, NOTE.A5)
  assert.equal(status(ram, 0).row, 1)
  ticks(apu, 2) // tick 14: sfx row 2
  assert.equal(apu.voices[0].note, NOTE.C5)
  apu.tick() // tick 15: the sfx ends, its voice is released
  assert.deepEqual(status(ram, 0), {
    wave: 2, level: 255, freq: 523, pattern: 0, row: 3, instrument: 1, active: true, sfx: false,
  })
  assert.equal(apu.voices[0].released, true)
  apu.tick() // tick 16: music row 4 is the next note
  assert.deepEqual(status(ram, 0), {
    wave: 3, level: 204, freq: 330, pattern: 0, row: 4, instrument: 0, active: true, sfx: false,
  })
  assert.equal(apu.voices[0].note, 41)
})

test('while sfx is busy, music note-offs and the end of the music pattern leave the voice alone', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { release: 0 })
  pattern(ram, 0, 2, [[NOTE.A4, 0, 15], OFF]) // music, 4 ticks, then the song stops
  pattern(ram, 1, 20, [[NOTE.C5, 0, 15]]) // sfx, 20 ticks
  order(ram, 0, [0, null, null, null])
  song(ram, 0, 0, 0, null)
  apu.music(0)
  apu.play(1, 0)
  const freqs = collect(apu, ram, 0, 'freq', 19)
  assert.ok(freqs.every((f) => f === 523), 'the sfx note sounds through the music note-off and the song stopping')
  assert.equal(ram[0x7180], 0xff)
  apu.tick()
  assert.equal(status(ram, 0).active, false)
})

test('sfx on one channel leaves music on the others alone', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, {})
  pattern(ram, 0, 3, [[40, 0, 15], [41, 0, 15], [42, 0, 15], [43, 0, 15]])
  pattern(ram, 1, 3, [[60, 0, 15], null])
  order(ram, 0, [0, 0, null, null])
  song(ram, 0, 0, 0, 0)
  apu.music(0)
  ticks(apu, 2)
  apu.play(1, 1)
  ticks(apu, 5) // through tick 6: music row 2
  assert.equal(apu.voices[0].note, 42)
  assert.equal(apu.voices[1].note, 60)
})

test('silence(channel) empties that sfx slot and releases its voice', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { release: 4 })
  pattern(ram, 0, 30, [[NOTE.A4, 0, 15], null])
  apu.play(0, 2)
  apu.play(0, 1)
  ticks(apu, 3)
  apu.silence(2)
  apu.tick()
  assert.deepEqual(status(ram, 2), {
    wave: 2, level: 255, freq: 440, pattern: 0xff, row: 0, instrument: 0, active: true, sfx: false,
  })
  assert.equal(apu.voices[2].released, true)
  assert.deepEqual(collect(apu, ram, 2, 'level', 4), [191, 127, 63, 0])
  assert.equal(status(ram, 2).active, false)
  // channel 1 was not touched
  assert.equal(status(ram, 1).sfx, true)
  assert.equal(apu.voices[1].released, false)
})

test('silence() with no argument or -1 silences all four channels; other values do nothing', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { release: 0 })
  pattern(ram, 0, 30, [[NOTE.A4, 0, 15], null])
  for (let ch = 0; ch < 4; ch++) apu.play(0, ch)
  ticks(apu, 2)
  apu.silence(4)
  apu.silence(-2)
  apu.silence(NaN)
  apu.silence(0.5)
  apu.tick()
  for (let ch = 0; ch < 4; ch++) assert.equal(status(ram, ch).sfx, true)
  apu.silence(-1)
  apu.tick()
  for (let ch = 0; ch < 4; ch++) {
    assert.equal(status(ram, ch).sfx, false)
    assert.equal(status(ram, ch).active, false)
  }
  for (let ch = 0; ch < 4; ch++) apu.play(0, ch)
  apu.tick()
  apu.silence()
  apu.tick()
  for (let ch = 0; ch < 4; ch++) assert.equal(status(ram, ch).sfx, false)
})

test('silence() releases a music voice too, but the music carries on with its next note', () => {
  const { apu, ram } = chip()
  instrument(ram, 0, { release: 0 })
  pattern(ram, 0, 4, [[40, 0, 15], [41, 0, 15], [42, 0, 15]])
  order(ram, 0, [0, null, null, null])
  song(ram, 0, 0, 0, 0)
  apu.music(0)
  ticks(apu, 2)
  apu.silence()
  apu.tick() // tick 2
  assert.equal(status(ram, 0).active, false)
  assert.equal(status(ram, 0).pattern, 0)
  assert.equal(ram[0x7180], 0)
  ticks(apu, 2) // tick 4: row 1
  assert.equal(status(ram, 0).active, true)
  assert.equal(apu.voices[0].note, 41)
})
