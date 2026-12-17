// Generated scenarios (scenario.js): the chip is compared against the reference model
// after every tick of 60 different randomly built carts and call scripts.

import test from 'node:test'
import assert from 'node:assert/strict'
import { Apu, REG, STATUS, rng, voice, registers } from './kit.js'
import { RefApu } from './model.js'
import { generateData, chooseCalls, runScenario } from './scenario.js'

const SEEDS = Array.from({ length: 60 }, (_, i) => 0x1000 + i * 7919)

test('generated scenarios (safe): the status mirror and music registers match the model on every tick', () => {
  let n = 0
  for (const seed of SEEDS) n += runScenario({ Chip: Apu, seed, mode: 'safe', tickCount: 1500, check: 'mirror' })
  assert.ok(n >= SEEDS.length * 1500 * 4)
})

test('generated scenarios (safe): voices[] matches the model on every tick', () => {
  let n = 0
  for (const seed of SEEDS) n += runScenario({ Chip: Apu, seed, mode: 'safe', tickCount: 1500, check: 'voices' })
  assert.ok(n > 10000, `only ${n} active-voice comparisons`)
})

test('generated scenarios (literal: readings R4–R6 as well): mirror and voices match the model', () => {
  let n = 0
  for (const seed of SEEDS) n += runScenario({ Chip: Apu, seed: seed ^ 0x5a5a5a, mode: 'literal', tickCount: 1500, check: 'both' })
  assert.ok(n > 10000)
})

test('generated scenarios: the model comparison also holds when render() runs after every tick', () => {
  for (const seed of SEEDS.slice(0, 15)) runScenario({ Chip: Apu, seed, mode: 'safe', tickCount: 800, check: 'both', render: true })
})

test('sequencer results are identical whether or not render() is called in between', () => {
  for (const seed of SEEDS.slice(0, 25)) {
    for (const mode of ['safe', 'literal']) {
      const r = rng(seed + 17)
      const ramA = new Uint8Array(65536)
      generateData(ramA, r)
      const ramB = ramA.slice()
      const ramM = ramA.slice()
      const quiet = new Apu(ramA)
      const rendered = new Apu(ramB)
      quiet.reset()
      rendered.reset()
      const model = new RefApu(ramM) // only steers the script
      const sizes = [735, 800, 1, 0, 2048, 367, 368]
      const rates = [44100, 48000, 22050, 8000]
      for (let t = 0; t < 600; t++) {
        for (const [name, ...args] of chooseCalls(r, mode, model)) {
          quiet[name](...args)
          rendered[name](...args)
          model[name](...args)
        }
        quiet.tick()
        rendered.tick()
        model.tick()
        // sometimes not at all, sometimes several buffers of odd sizes and rates
        const calls = r.pick([0, 1, 1, 1, 2, 3])
        for (let k = 0; k < calls; k++) rendered.render(new Float32Array(r.pick(sizes)), r.pick(rates))
        assert.deepEqual(registers(ramB), registers(ramA), `seed ${seed} ${mode}, tick ${t}: registers`)
        for (let ch = 0; ch < 4; ch++) {
          assert.deepEqual(voice(rendered, ch), voice(quiet, ch), `seed ${seed} ${mode}, tick ${t}: voices[${ch}]`)
        }
      }
      // nothing but the registers ever differs from the model's RAM (render writes no RAM)
      for (let a = 0; a < 65536; a++) {
        if (a >= STATUS && a <= REG.MUSIC_ROW) continue
        if (ramB[a] !== ramM[a]) assert.fail(`render() or tick() changed RAM at 0x${a.toString(16)}`)
      }
    }
  }
})
