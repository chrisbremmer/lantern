// The chip as a whole: power-on state, reset(), the status mirror of idle channels,
// what the chip may write to, and determinism (03-audio.md §3, 01-machine.md §1).

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  Apu,
  makeChip,
  instrument,
  pattern,
  order,
  song,
  status,
  voice,
  expectStatus,
  registers,
  ticks,
  rng,
  N,
  OFF,
  NONE,
  REG,
  AUDIO,
  STATUS,
} from './kit.js'

/** A busy little cart: a two-row song on three channels and a few sfx patterns. */
function loadDemo(ram) {
  instrument(ram, 0, { wave: 3, attack: 2, decay: 10, sustain: 8, release: 12 })
  instrument(ram, 1, { wave: 2, attack: 0, decay: 6, sustain: 0, release: 4, sweep: -8 })
  instrument(ram, 2, { wave: 5, attack: 1, decay: 3, sustain: 6, release: 9, vibrato: 10, vibspeed: 7 })
  instrument(ram, 3, { wave: 0, attack: 0, decay: 0, sustain: 15, release: 0 })
  pattern(ram, 0, 3, [[N('C-3'), 0, 10], null, [N('G-3'), 0, 10], null, [N('E-3'), 0, 10], OFF])
  pattern(ram, 1, 2, [[N('C-2'), 3, 12], null, null, [N('G-2'), 3, 12], null, null, OFF, null, null])
  pattern(ram, 2, 6, [[N('E-5'), 2, 7], [N('D-5'), 2, 7], [N('C-5'), 2, 9]])
  pattern(ram, 3, 3, [[N('A-3'), 0, 15], [N('A-3'), 3, 5], null, OFF, [N('F-3'), 0, 11], null])
  pattern(ram, 8, 3, [[N('C-5'), 1, 15], [N('E-5'), 1, 15], [N('G-5'), 1, 15], [N('C-6'), 1, 12]])
  pattern(ram, 9, 1, [[N('A-6'), 3, 15], [N('A-5'), 3, 15], OFF, null, [N('A-4'), 2, 15]])
  pattern(ram, 10, 5, [null, [N('B-2'), 2, 15], null])
  order(ram, 0, [0, 1, 2, null])
  order(ram, 1, [3, 1, null, null])
  song(ram, 0, 0, 1, 0)
}

/** Calls made before the given tick of the demo script. */
function demoScript(apu, t) {
  if (t === 0) apu.music(0)
  if (t === 7) apu.play(8, -1)
  if (t === 9) apu.play(9, 0)
  if (t === 20) apu.play(10, 2)
  if (t === 24) apu.silence(2)
  if (t === 31) apu.play(8, -1)
  if (t === 32) apu.play(9, -1)
  if (t === 33) apu.play(8, -1)
  if (t === 34) apu.play(9, -1)
  if (t === 35) apu.play(10, -1)
  if (t === 50) apu.silence(-1)
  if (t === 61) apu.music(-1)
  if (t === 70) apu.music(0)
}

const IDLE = [0, 0, 0, 0, NONE, 0, 0, 0]

test('a newly constructed chip is silent: every mirror is idle and MUSIC_SONG is none', () => {
  const ram = new Uint8Array(65536)
  ram.fill(NONE, AUDIO.ORDER, AUDIO.ORDER + 256)
  const apu = new Apu(ram)
  apu.tick()
  assert.equal(ram[REG.MUSIC_SONG], NONE)
  for (let ch = 0; ch < 4; ch++) {
    assert.deepEqual(Array.from(ram.subarray(STATUS + 8 * ch, STATUS + 8 * ch + 8)), IDLE, `channel ${ch}`)
    const v = voice(apu, ch)
    assert.equal(v.active, false)
    assert.equal(v.level, 0)
  }
})

test('voices is an array of four entries with the documented fields', () => {
  const { apu } = makeChip()
  assert.equal(apu.voices.length, 4)
  for (let ch = 0; ch < 4; ch++) {
    const v = apu.voices[ch]
    for (const key of ['active', 'note', 'instrument', 'volume', 'age', 'released', 'level', 'freq']) {
      assert.ok(key in v, `voices[${ch}].${key}`)
    }
  }
})

test('an idle chip stays idle', () => {
  const { ram, apu } = makeChip()
  loadDemo(ram)
  for (let t = 0; t < 200; t++) {
    apu.tick()
    assert.equal(ram[REG.MUSIC_SONG], NONE)
    for (let ch = 0; ch < 4; ch++) expectStatus(ram, ch, { level: 0, freq: 0, pattern: NONE, row: 0, flags: 0 }, `tick ${t}`)
  }
})

test('reset() leaves MUSIC_SONG at "none" even before the first tick', () => {
  // After boot all RAM is zero; a program that peeks 0x7180 in init() must not see
  // "song 0 is playing".
  const ram = new Uint8Array(65536)
  const apu = new Apu(ram)
  ram[REG.MUSIC_SONG] = 0
  apu.reset()
  assert.equal(ram[REG.MUSIC_SONG], NONE)
})

test('reset() silences everything: no music, no sfx, no voices', () => {
  const { ram, apu } = makeChip()
  loadDemo(ram)
  for (let t = 0; t < 36; t++) {
    demoScript(apu, t)
    apu.tick()
  }
  // mid-flight: music on three channels, sfx on all four
  assert.equal(ram[REG.MUSIC_SONG], 0)
  assert.ok([0, 1, 2, 3].every((ch) => status(ram, ch).sfx), 'all four sfx slots are busy before the reset')
  assert.ok([0, 1, 2, 3].some((ch) => status(ram, ch).active))

  apu.reset()
  assert.equal(ram[REG.MUSIC_SONG], NONE)
  for (let t = 0; t < 120; t++) {
    apu.tick()
    assert.equal(ram[REG.MUSIC_SONG], NONE, `tick ${t} after reset`)
    for (let ch = 0; ch < 4; ch++) {
      expectStatus(ram, ch, { level: 0, freq: 0, pattern: NONE, row: 0, flags: 0 }, `tick ${t} after reset`)
      assert.equal(voice(apu, ch).active, false)
      assert.equal(voice(apu, ch).level, 0)
    }
  }
})

test('reset() frees every sfx slot: play(-1) starts at channel 3 again', () => {
  const { ram, apu } = makeChip()
  loadDemo(ram)
  for (let ch = 0; ch < 4; ch++) apu.play(2, ch)
  ticks(apu, 2)
  apu.reset()
  apu.play(8, -1)
  apu.tick()
  expectStatus(ram, 3, { pattern: 8, row: 0, freq: 523, flags: 3 })
  for (const ch of [0, 1, 2]) expectStatus(ram, ch, { pattern: NONE, flags: 0 })
})

test('reset() does not touch the sound data, or anything else outside the chip registers', () => {
  const ram = new Uint8Array(65536)
  const r = rng(0xfeed)
  for (let i = 0; i < ram.length; i++) ram[i] = r.int(256)
  ram.fill(NONE, AUDIO.ORDER, AUDIO.ORDER + 256)
  loadDemo(ram)
  const apu = new Apu(ram)
  const before = ram.slice()
  apu.reset()
  apu.music(0)
  ticks(apu, 5)
  apu.reset()
  for (let a = 0; a < ram.length; a++) {
    if (a >= STATUS && a <= REG.MUSIC_ROW) continue
    if (ram[a] !== before[a]) assert.fail(`reset() changed RAM at 0x${a.toString(16)}: ${before[a]} → ${ram[a]}`)
  }
})

test('after reset() the chip behaves exactly like a new one', () => {
  const fresh = makeChip()
  loadDemo(fresh.ram)
  const used = makeChip()
  loadDemo(used.ram)
  // give the used chip a past: different sfx, a stopped song, voices on every channel
  used.apu.music(0)
  for (let t = 0; t < 47; t++) {
    if (t % 5 === 0) used.apu.play(8 + (t % 3), -1)
    used.apu.tick()
  }
  used.apu.reset()
  for (let t = 0; t < 120; t++) {
    demoScript(fresh.apu, t)
    demoScript(used.apu, t)
    fresh.apu.tick()
    used.apu.tick()
    assert.deepEqual(registers(used.ram), registers(fresh.ram), `tick ${t}`)
    for (let ch = 0; ch < 4; ch++) {
      const a = voice(used.apu, ch)
      const b = voice(fresh.apu, ch)
      assert.equal(a.active, b.active, `voice ${ch} active, tick ${t}`)
      if (b.active) assert.deepEqual(a, b, `voice ${ch}, tick ${t}`)
    }
  }
})

test('the mirror of a channel that was never triggered', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 0, { wave: 0 })
  apu.tick()
  for (let ch = 0; ch < 4; ch++) {
    assert.deepEqual(Array.from(ram.subarray(STATUS + 8 * ch, STATUS + 8 * ch + 8)), IDLE, `channel ${ch}`)
  }
})

test('byte 0 is the wave of the voice\'s instrument even for an idle voice (instrument 0 after reset)', () => {
  // "Write the status mirror of every channel, active or not": only level and
  // frequency are documented as 0 for an inactive voice.
  const { ram, apu } = makeChip()
  instrument(ram, 0, { wave: 4 })
  apu.tick()
  for (let ch = 0; ch < 4; ch++) expectStatus(ram, ch, { wave: 4, instrument: 0, level: 0, freq: 0, flags: 0 })
})

test('the mirror of a voice that has died keeps its instrument and wave; level and frequency are 0', () => {
  const { ram, apu } = makeChip()
  instrument(ram, 6, { wave: 3, sustain: 15, release: 2 })
  pattern(ram, 4, 1, [[N('A-4'), 6, 15], OFF, null, null, null, null, null, null])
  apu.play(4, 1)
  ticks(apu, 3) // tick 0 note, tick 1 off (255), tick 2 (127)
  expectStatus(ram, 1, { wave: 3, level: 127, freq: 440, pattern: 4, row: 2, instrument: 6, flags: 3 })
  apu.tick() // tick 3: relAge 2 >= release 2 → inactive; the pattern is still running
  assert.deepEqual(Array.from(ram.subarray(STATUS + 8, STATUS + 16)), [3, 0, 0, 0, 4, 3, 6, 2])
  ticks(apu, 4) // ticks 4–7: the pattern ends on tick 7
  assert.deepEqual(Array.from(ram.subarray(STATUS + 8, STATUS + 16)), [3, 0, 0, 0, NONE, 0, 6, 0])
  ticks(apu, 50)
  assert.deepEqual(Array.from(ram.subarray(STATUS + 8, STATUS + 16)), [3, 0, 0, 0, NONE, 0, 6, 0])
  assert.equal(voice(apu, 1).active, false)
  assert.equal(voice(apu, 1).level, 0)
})

test('the status mirror is rewritten for every channel on every tick', () => {
  const clean = makeChip()
  loadDemo(clean.ram)
  const dirty = makeChip()
  loadDemo(dirty.ram)
  for (let t = 0; t < 100; t++) {
    demoScript(clean.apu, t)
    demoScript(dirty.apu, t)
    // scribble over the whole mirror before the tick: the chip must not read it back
    for (let a = STATUS; a < STATUS + 32; a++) dirty.ram[a] = (a * 37 + t * 11) & 0xff
    clean.apu.tick()
    dirty.apu.tick()
    assert.deepEqual(
      Array.from(dirty.ram.subarray(STATUS, STATUS + 32)),
      Array.from(clean.ram.subarray(STATUS, STATUS + 32)),
      `tick ${t}`
    )
  }
})

test('the chip writes nothing but APU_STATUS, MUSIC_SONG and MUSIC_ROW', () => {
  const ram = new Uint8Array(65536)
  const r = rng(0xbeef)
  for (let i = 0; i < ram.length; i++) ram[i] = r.int(256)
  ram.fill(0, AUDIO.INSTRUMENTS, 0x8000)
  ram.fill(NONE, AUDIO.ORDER, AUDIO.ORDER + 256)
  loadDemo(ram)
  const apu = new Apu(ram)
  apu.reset()
  const before = ram.slice()
  const out = new Float32Array(735)
  for (let t = 0; t < 120; t++) {
    demoScript(apu, t)
    apu.tick()
    apu.render(out, 44100)
  }
  for (let a = 0; a < ram.length; a++) {
    if (a >= STATUS && a <= REG.MUSIC_ROW) continue
    if (ram[a] !== before[a]) assert.fail(`the chip changed RAM at 0x${a.toString(16)}: ${before[a]} → ${ram[a]}`)
  }
  // and it really was running
  assert.equal(ram[REG.MUSIC_SONG], 0)
})

test('junk elsewhere in RAM does not change what the chip does', () => {
  const clean = makeChip()
  loadDemo(clean.ram)
  const noisy = makeChip()
  const r = rng(0xc0ffee)
  for (let i = 0; i < 0x7160; i++) noisy.ram[i] = r.int(256)
  for (let i = 0x7182; i < 0x7200; i++) noisy.ram[i] = r.int(256)
  for (let i = 0x8000; i < 0x10000; i++) noisy.ram[i] = r.int(256)
  loadDemo(noisy.ram)
  for (let t = 0; t < 120; t++) {
    demoScript(clean.apu, t)
    demoScript(noisy.apu, t)
    clean.apu.tick()
    noisy.apu.tick()
    assert.deepEqual(registers(noisy.ram), registers(clean.ram), `tick ${t}`)
  }
})

test('the sequencer is deterministic: the same data and calls give the same registers and voices', () => {
  const a = makeChip()
  const b = makeChip()
  loadDemo(a.ram)
  loadDemo(b.ram)
  for (let t = 0; t < 200; t++) {
    demoScript(a.apu, t)
    demoScript(b.apu, t)
    a.apu.tick()
    b.apu.tick()
    assert.deepEqual(registers(a.ram), registers(b.ram), `tick ${t}`)
    for (let ch = 0; ch < 4; ch++) assert.deepEqual(voice(a.apu, ch), voice(b.apu, ch), `voice ${ch}, tick ${t}`)
  }
})

test('two chips on separate RAM do not share state', () => {
  const a = makeChip()
  const b = makeChip()
  loadDemo(a.ram)
  loadDemo(b.ram)
  a.apu.music(0)
  a.apu.play(8, -1)
  for (let t = 0; t < 30; t++) {
    a.apu.tick()
    b.apu.tick()
    assert.equal(b.ram[REG.MUSIC_SONG], NONE)
    for (let ch = 0; ch < 4; ch++) expectStatus(b.ram, ch, { flags: 0, pattern: NONE }, `chip b, tick ${t}`)
  }
  assert.equal(a.ram[REG.MUSIC_SONG], 0)
})

test('the demo script: spot checks worked by hand', () => {
  // Ties the generic tests above to concrete numbers (the conformance cart's
  // instruments 0 and 1 and its two patterns' shapes).
  const { ram, apu } = makeChip()
  loadDemo(ram)
  const run = (from, to) => {
    for (let t = from; t <= to; t++) {
      demoScript(apu, t)
      apu.tick()
    }
  }
  run(0, 0)
  // instrument 0: attack 2 → env 0 at age 0
  expectStatus(ram, 0, { wave: 3, level: 0, freq: 131, pattern: 0, row: 0, instrument: 0, flags: 1 })
  expectStatus(ram, 1, { wave: 0, level: 204, freq: 65, pattern: 1, row: 0, instrument: 3, flags: 1 })
  expectStatus(ram, 2, { wave: 5, level: 0, freq: 659, pattern: 2, row: 0, instrument: 2, flags: 1 })
  expectStatus(ram, 3, { level: 0, freq: 0, pattern: NONE, flags: 0 })
  run(1, 2)
  expectStatus(ram, 0, { level: 170 }) // env 255 at volume 10
  // instrument 2: attack 1, decay 3, sustain 6 (102): age 2 → 255 − floor(153 × 1 / 3) = 204; volume 7 → 95
  expectStatus(ram, 2, { level: 95 })
  run(3, 7)
  // tick 7: play(8) took channel 3: C-5, instrument 1, instant attack
  expectStatus(ram, 3, { wave: 2, level: 255, freq: 523, pattern: 8, row: 0, instrument: 1, flags: 3 })
  run(8, 9)
  // tick 9: play(9, 0) → A-6 on channel 0 over the music; channel 3 is on tick 2 of its
  // note: sweep −8 × 2 → 493.88 Hz, decay 6 → 255 − 85 = 170
  expectStatus(ram, 0, { wave: 0, level: 255, freq: 1760, pattern: 9, row: 0, instrument: 3, flags: 3 })
  expectStatus(ram, 3, { level: 170, freq: 494, row: 0 })
  run(10, 10)
  expectStatus(ram, 3, { level: 255, freq: 659, row: 1 }) // E-5
  assert.equal(ram[REG.MUSIC_ROW], 0)
  run(11, 17)
  // the lead pattern (3 × 6 = 18 ticks) ends on tick 17 → order row 1
  assert.equal(ram[REG.MUSIC_ROW], 1)
  expectStatus(ram, 0, { pattern: 3 })
  expectStatus(ram, 2, { pattern: NONE })
})
