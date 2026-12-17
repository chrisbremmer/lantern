import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recordScript } from '../../../src/host/bot.js'
import { runCart } from '../../../src/host/headless.js'
import { parseInputScript } from '../../../src/host/input.js'
import { cartWith } from './kit.js'

const CHASE = cartWith(`struct P { x: fix, y: fix }
var me: P
var goal = 0
var hits = 0
fn init() { goal = 60 }
fn update() {
  if held(BTN_RIGHT) { me.x += 1.5 }
  if held(BTN_LEFT) { me.x -= 1.5 }
  if pressed(BTN_A) { hits += 1 }
  if held(BTN_UP, 1) { me.y -= 1 }
  if int(me.x) == goal { goal = 10 + rnd(100) }
}`)

test('recordScript: a bot that reads globals by name; its script replays the run exactly', () => {
  const seen = []
  const { script, machine } = recordScript(
    CHASE,
    ({ tick, read }) => {
      seen.push(read('me.x'))
      const x = read('me.x')
      const goal = read('goal')
      if (tick % 50 === 10) return 'A'
      if (tick >= 100 && tick < 103) return [0, 1 << 2]
      return x < goal - 1 ? 'RIGHT' : x > goal + 1 ? 'LEFT' : '-'
    },
    { ticks: 200, seed: 5 }
  )
  assert.equal(seen[0], 0)
  assert.equal(typeof seen[1], 'number', 'fix globals are read as numbers')
  assert.doesNotThrow(() => parseInputScript(script))
  // On tick 0 the bot sees the machine before init() has run: goal is still 0.
  assert.match(script, /^0:- 1:RIGHT /)
  assert.match(script, / 100:2\.UP /)
  const replay = runCart(CHASE, { ticks: 200, input: script, seed: 5 })
  assert.deepEqual(replay.machine.ram, machine.ram)
})

test('recordScript: a bad button name is explained', () => {
  assert.throws(() => recordScript(CHASE, () => 'JUMP', { ticks: 2 }), /button names are LEFT RIGHT UP DOWN A B START/)
})
