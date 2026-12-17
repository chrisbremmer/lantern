import { test } from 'node:test'
import assert from 'node:assert/strict'
import { heldEnvelope, releasedEnvelope, envelopeCurve, pictureHold, waveShape, ticksText } from '../../../../web/tools/sound/envelope.js'
import { Apu } from '../../../../src/machine/apu.js'
import { AUDIO } from '../../../../src/spec/memory.js'

test('the held envelope follows the formula of 03-audio.md §2', () => {
  const inst = { attack: 4, decay: 8, sustain: 6, release: 10 }
  assert.deepEqual([0, 1, 2, 3].map((a) => heldEnvelope(inst, a)), [0, 63, 127, 191])
  assert.equal(heldEnvelope(inst, 4), 255)
  assert.equal(heldEnvelope(inst, 8), 255 - Math.floor(((255 - 102) * 4) / 8))
  assert.equal(heldEnvelope(inst, 12), 102)
  assert.equal(heldEnvelope(inst, 500), 102)
  assert.equal(heldEnvelope({ attack: 0, decay: 0, sustain: 15 }, 0), 255, 'instant attack, no decay')
  assert.equal(releasedEnvelope(inst, 200, 0), 200)
  assert.equal(releasedEnvelope(inst, 200, 5), 100)
  assert.equal(releasedEnvelope(inst, 200, 10), -1)
  assert.equal(releasedEnvelope({ release: 0 }, 200, 0), -1, 'release 0 is instant')
})

/** Run a real Apu: one note held for `hold` ticks, then a note-off; collect each tick's env. */
function apuEnvelope(inst, hold) {
  const ram = new Uint8Array(0x10000)
  const i = AUDIO.INSTRUMENTS
  ram.set([2, inst.attack, inst.decay, inst.sustain, inst.release, 0, 0, 0], i)
  const p = AUDIO.PATTERNS
  ram[p] = 1 // speed 1: row r is applied on tick r
  ram[p + 1] = hold + 1
  ram[p + 2] = 37
  ram[p + 3] = 0x0f
  ram[p + 2 + hold * 2] = AUDIO.NOTE_OFF
  const apu = new Apu(ram)
  apu.play(0, 0)
  const values = []
  for (let t = 0; t < 2000; t++) {
    apu.tick()
    if (!apu.voices[0].active) break
    values.push(apu.voices[0].env)
  }
  return values
}

test('envelopeCurve gives exactly the values the sound chip computes, tick by tick', () => {
  const cases = [
    { attack: 4, decay: 8, sustain: 6, release: 10 },
    { attack: 0, decay: 6, sustain: 0, release: 4 },
    { attack: 2, decay: 10, sustain: 8, release: 12 },
    { attack: 30, decay: 0, sustain: 15, release: 0 },
    { attack: 7, decay: 3, sustain: 3, release: 25 },
  ]
  for (const inst of cases) {
    // A pattern has at most 32 rows, so the note-off row is at most row 31.
    for (const hold of [1, 3, 10, 31]) {
      const { values, releaseAt } = envelopeCurve(inst, hold)
      assert.deepEqual(values, apuEnvelope(inst, hold), `${JSON.stringify(inst)} held ${hold}`)
      assert.equal(releaseAt, hold)
    }
  }
})

test('the picture holds the note long enough to show attack, decay and some sustain', () => {
  assert.equal(pictureHold({ attack: 0, decay: 0, release: 0 }), 8)
  const inst = { attack: 20, decay: 30, release: 40 }
  assert.ok(pictureHold(inst) > 50)
})

test('wave shapes: duty of the pulses, triangle and saw ranges, noise from the 15-bit LFSR', () => {
  const highs = (w) => waveShape(w, 64, 1).filter((s) => s > 0).length
  assert.equal(highs(0), 8)
  assert.equal(highs(1), 16)
  assert.equal(highs(2), 32)
  const tri = waveShape(3, 64, 1)
  assert.equal(Math.min(...tri), -1)
  assert.equal(Math.max(...tri), 1)
  const saw = waveShape(4, 64, 1)
  assert.equal(saw[0], -1)
  assert.ok(saw[63] > 0.9)
  const noise = waveShape(5, 16)
  // 0x7fff: bit 0 is 1 for the first 15 steps, then the first 0 bit comes out.
  assert.deepEqual(noise.slice(0, 15), new Array(15).fill(1))
  assert.equal(noise[15], -1)
})

test('ticks read as time', () => {
  assert.equal(ticksText(0), 'instant')
  assert.equal(ticksText(1), '1 tick · 17 ms')
  assert.equal(ticksText(120), '120 ticks · 2.00 s')
})
