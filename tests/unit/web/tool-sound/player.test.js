import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SoundPlayer } from '../../../../web/tools/sound/player.js'
import { AudioOut } from '../../../../web/lib/audio-out.js'
import { emptyCart, parseCart } from '../../../../src/cart/text.js'
import * as A from '../../../../web/tools/sound/audio-data.js'

/** The few Web Audio calls AudioOut makes, recording every chunk it schedules. */
class FakeContext {
  constructor({ refuse = false } = {}) {
    if (refuse) throw new DOMException('not allowed', 'NotAllowedError')
    this.sampleRate = 48000
    this.state = 'running'
    this.currentTime = 0
    this.destination = {}
    this.chunks = []
  }
  createGain() {
    return { gain: { value: 1 }, connect() {}, disconnect() {} }
  }
  createBuffer(channels, frames) {
    const data = new Float32Array(frames)
    return { length: frames, data, copyToChannel: (src) => data.set(src) }
  }
  createBufferSource() {
    const ctx = this
    return { buffer: null, connect() {}, start(when) { ctx.chunks.push({ when, data: this.buffer.data.slice() }) } }
  }
  resume() {
    return Promise.resolve()
  }
}

function cartAudio() {
  const text = `lantern cart v1
title: t
author: a
desc: d

== code ==
fn draw() { }
== instruments ==
0: wave=2 attack=0 decay=4 sustain=10 release=3
1: wave=3 attack=1 decay=2 sustain=8 release=6
== patterns ==
# 0 speed=4
C-4 0 f
E-4 0 f
G-4 0 f
off
# 1 speed=2
C-3 1 c
...
== order ==
00 01 -- --
01 -- -- --
== songs ==
0: start=0 end=1 loop=none
`
  const parsed = parseCart(text)
  assert.ok(parsed.ok, JSON.stringify(parsed.errors))
  return parsed.cart.audio
}

/** A player driven by hand: no animation frames, tick() is called by the test. */
function manualPlayer(audioOut = null) {
  const player = new SoundPlayer({ audioOut, requestFrame: () => 1, cancelFrame: () => {}, now: () => 0 })
  player.load(cartAudio())
  return player
}

test('a pattern plays on channel 0 from row 0; the cursor advances one row every `speed` ticks', () => {
  const player = manualPlayer()
  assert.equal(player.playPattern(0), true)
  assert.equal(player.mode, 'pattern')
  const rows = []
  for (let t = 0; t < 16; t++) {
    player.tick()
    const pos = player.audible()
    rows.push(pos.channels[0].pattern === 0 ? pos.channels[0].row : -1)
  }
  assert.deepEqual(rows.slice(0, 15), [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3])
  assert.equal(rows[15], -1, 'after speed × length = 16 ticks the pattern has ended')
  assert.equal(player.mode, null)
  assert.ok(player.maxPeak > 0.1, `the pattern made sound (peak ${player.maxPeak})`)
})

test('a looping pattern comes back to row 0 and keeps playing until stopped', () => {
  const player = manualPlayer()
  player.playPattern(0, { loop: true })
  const seen = []
  for (let t = 0; t < 40; t++) {
    player.tick()
    seen.push(player.audible().channels[0].row)
  }
  assert.equal(player.mode, 'pattern')
  assert.deepEqual(seen.slice(16, 21), [0, 0, 0, 0, 1])
  player.stopPlayback()
  assert.equal(player.mode, null)
})

test('a song walks the order list; the cursor reports the order row and each channel', () => {
  const player = manualPlayer()
  assert.equal(player.playSong(0), true)
  const orderRows = []
  for (let t = 0; t < 30; t++) {
    player.tick()
    const pos = player.audible()
    orderRows.push(pos.orderRow)
    if (t === 0) {
      assert.equal(pos.channels[0].pattern, 0)
      assert.equal(pos.channels[1].pattern, 1)
      assert.equal(pos.channels[2].pattern, 255)
    }
  }
  // Row 0 lasts 16 ticks (pattern 0 on the lowest channel), row 1 lasts 4 (pattern 1).
  // The sequencer moves to the next order row at the end of the row's last tick.
  assert.equal(orderRows[14], 0)
  assert.equal(orderRows[15], 1)
  assert.equal(player.mode, null, 'loop=none: the song has stopped')
  const audio = cartAudio()
  A.setSong(audio, 2, { start: 5, end: 6, loop: null })
  player.load(audio)
  assert.equal(player.playSong(2), false, 'order row 5 has no pattern: the song stops at once')
  assert.equal(player.mode, null)
})

test('notes for the keyboard sound on the audition chip, alongside a playing pattern, and stop on noteOff', () => {
  const player = manualPlayer()
  player.playPattern(0)
  const ch = player.noteOn(46, 1, 15)
  player.tick()
  assert.equal(player.audition.voices[ch].active, true)
  assert.equal(player.audition.voices[ch].note, 46)
  assert.ok(Math.abs(player.audition.voices[ch].freq - 440) < 0.01, 'A-4 is 440 Hz')
  assert.equal(player.apu.voices[0].note, 37, 'the pattern still plays C-4 on the main chip')
  player.noteOff(ch)
  for (let t = 0; t < 10; t++) player.tick()
  assert.equal(player.audition.voices[ch].active, false, 'released (release 6) and gone')
  // A short note releases by itself.
  const c2 = player.noteOn(40, 0, 15, { ticks: 3 })
  for (let t = 0; t < 3; t++) player.tick()
  assert.equal(player.audition.voices[c2].released, true)
})

test('edits reach a playing pattern at once: load() while playing', () => {
  const player = manualPlayer()
  player.playPattern(0, { loop: true })
  player.tick()
  assert.equal(player.apu.voices[0].note, 37)
  const audio = cartAudio()
  A.setRow(audio, 0, 1, { note: 50, instrument: 0, volume: 15 })
  player.load(audio)
  for (let t = 0; t < 4; t++) player.tick()
  assert.equal(player.apu.voices[0].note, 50)
})

test('samples go to the real AudioOut queue and are not silent', () => {
  const ctx = new FakeContext()
  const out = new AudioOut({ createContext: () => ctx })
  const player = manualPlayer(out)
  assert.equal(player.unlock(), true)
  assert.equal(player.soundState, 'running')
  player.playPattern(0)
  for (let t = 0; t < 12; t++) {
    player.tick()
    ctx.currentTime += 1 / 60
  }
  assert.ok(ctx.chunks.length >= 10, `chunks scheduled: ${ctx.chunks.length}`)
  assert.equal(ctx.chunks[0].data.length, 800, '48000 / 60 samples per tick')
  const peak = Math.max(...ctx.chunks.map((c) => Math.max(...c.data.map(Math.abs))))
  assert.ok(peak > 0.1, `peak ${peak}`)
  // The cursor lags the sequencer by the output's lead (about 80 ms, ~4 ticks).
  assert.ok(player.delayTicks >= 3 && player.delayTicks <= 6, `delay ${player.delayTicks}`)
})

test('a refused sound card leaves playback running silently', () => {
  const out = new AudioOut({ createContext: () => new FakeContext({ refuse: true }) })
  const player = manualPlayer(out)
  assert.equal(player.unlock(), false)
  assert.equal(player.soundState, 'failed')
  assert.equal(player.playPattern(0), true)
  for (let t = 0; t < 5; t++) player.tick()
  assert.equal(player.audible().channels[0].row, 1)
  assert.ok(player.maxPeak > 0, 'the level is still measured')
  assert.equal(player.delayTicks, 0)
})

test('an empty pattern does not play; stop() silences everything and ends the loop', () => {
  let frames = 0
  const player = new SoundPlayer({ requestFrame: () => ++frames, cancelFrame: () => {}, now: () => 0 })
  player.load(emptyCart().audio)
  assert.equal(player.playPattern(3), false)
  player.load(cartAudio())
  player.playPattern(0)
  assert.equal(player.running, true)
  player.stop()
  assert.equal(player.running, false)
  assert.equal(player.busy, false)
})

test('the animation loop runs 60 ticks a second with at most 4 ticks of catch-up, and stops when quiet', () => {
  let time = 0
  let pending = null
  const player = new SoundPlayer({ requestFrame: (fn) => ((pending = fn), 1), cancelFrame: () => (pending = null), now: () => time })
  let stopped = 0
  player.onStop = () => stopped++
  player.load(cartAudio())
  player.playPattern(0)
  const frame = (ms) => {
    time += ms
    const fn = pending
    pending = null
    fn?.(time)
  }
  frame(1000 / 60)
  assert.equal(player.ticks, 1)
  frame(1000) // a long stall: only 4 ticks are caught up
  assert.equal(player.ticks, 5)
  for (let i = 0; i < 120 && pending; i++) frame(1000 / 60)
  assert.equal(pending, null, 'the loop ended by itself')
  assert.equal(stopped, 1)
  assert.equal(player.mode, null)
})
