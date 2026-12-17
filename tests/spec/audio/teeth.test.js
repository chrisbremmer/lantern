// Do the generated scenarios have teeth? Each mutant in mutants.js is the reference
// model with one rule of 03-audio.md broken; the scenario runner must notice every one.
// This test does not involve the real chip at all: it guards the fuzz tests themselves.

import test from 'node:test'
import assert from 'node:assert/strict'
import { RefApu } from './model.js'
import { MUTANTS } from './mutants.js'
import { runScenario } from './scenario.js'

const SEEDS = Array.from({ length: 60 }, (_, i) => 0x1000 + i * 7919)

/** Number of seeds (out of SEEDS) on which the scenario runner reports a difference. */
function kills(Chip, mode, check) {
  let n = 0
  for (const seed of SEEDS) {
    try {
      runScenario({ Chip, seed: mode === 'literal' ? seed ^ 0x5a5a5a : seed, mode, tickCount: 1500, check })
    } catch (err) {
      if (!(err instanceof assert.AssertionError)) throw err
      n++
    }
  }
  return n
}

test('the unmodified model passes every generated scenario', () => {
  assert.equal(kills(RefApu, 'safe', 'both'), 0)
  assert.equal(kills(RefApu, 'literal', 'both'), 0)
})

for (const [i, mutant] of MUTANTS.entries()) {
  test(`mutant ${i} is caught by the ${mutant.mode} scenarios: ${mutant.name}`, () => {
    const caught = kills(mutant.Chip, mutant.mode, 'mirror')
    assert.ok(caught > 0, `no scenario noticed the mutant "${mutant.name}"`)
    if (mutant.mode === 'literal') {
      // by construction the safe scripts cannot tell: that is what makes them safe
      assert.equal(kills(mutant.Chip, 'safe', 'both'), 0, 'a safe script depended on one of the readings R4–R6')
    }
  })
}
