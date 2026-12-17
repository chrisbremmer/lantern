import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildCart } from '../../../../src/cart/build.js'
import { runCart } from '../../../../src/host/headless.js'
import { PosterRun, runPoster, checkDemo } from '../../../../web/lib/library/poster.js'

function rom(code) {
  const built = buildCart(`lantern cart v1\ntitle: T\n\n== code ==\n${code}\n`)
  assert.equal(built.ok, true, JSON.stringify(built.errors))
  return built.rom
}

// Paints the screen with a colour that says which buttons are held, and counts ticks.
const WATCHER = `
var ticks = 0
fn update() {
  ticks += 1
}
fn draw() {
  let c = 1
  if held(BTN_A) { c = 6 }
  if held(BTN_RIGHT) { c = 8 }
  if held(BTN_LEFT, 1) { c = 12 }
  clear(c)
  print(ticks, 0, 0, 5)
}`

test('checkDemo accepts input scripts and explains bad ones', () => {
  assert.equal(checkDemo(''), null)
  assert.equal(checkDemo('   '), null)
  assert.equal(checkDemo(undefined), null)
  assert.equal(checkDemo('0:- 30:RIGHT 90:RIGHT+A 96:2.LEFT'), null)
  assert.match(checkDemo('0:JUMP'), /JUMP/)
  assert.match(checkDemo('30:A 10:B'), /tick/i)
  assert.match(checkDemo('hello'), /hello/)
})

test('runPoster runs to the poster tick on the demo inputs', () => {
  const game = rom(WATCHER)
  const demo = '0:- 10:A 20:RIGHT 30:2.LEFT 40:-'
  const colourAt = (poster) => runPoster(game, { poster, demo }).machine.front[192 * 64]
  assert.equal(colourAt(5), 1)
  assert.equal(colourAt(11), 6, 'A is held on tick 10, the eleventh tick')
  assert.equal(colourAt(10), 1, 'ten ticks run ticks 0–9')
  assert.equal(colourAt(25), 8)
  assert.equal(colourAt(35), 12, 'pad 2 reaches the game too')
  assert.equal(colourAt(60), 1)

  const run = runPoster(game, { poster: 25, demo })
  assert.equal(run.tick, 25)
  assert.equal(run.presented, 25)
  assert.equal(run.fault, null)
  assert.equal(run.faultTick, -1)
  assert.equal(run.demoProblem, null)
})

test('the poster tick defaults to 120 and the demo to no input', () => {
  const run = runPoster(rom(WATCHER))
  assert.equal(run.tick, 120)
  assert.equal(run.machine.front[192 * 64], 1)
  assert.equal(runPoster(rom(WATCHER), { poster: 0 }).tick, 0)
})

test('a run can be carried on past the poster, one step at a time, for the hover animation', () => {
  const game = rom(WATCHER)
  const demo = '0:- 10:A 20:-'
  const stepped = new PosterRun(game, { demo })
  const frames = []
  for (let i = 0; i < 30; i++) frames.push(stepped.advance().machine.front[192 * 64])
  assert.deepEqual(frames, [...Array(10).fill(1), ...Array(10).fill(6), ...Array(10).fill(1)])
  assert.equal(stepped.tick, 30)

  const jumped = runPoster(game, { poster: 12, demo })
  jumped.advance(18)
  assert.deepEqual(jumped.machine.front, stepped.machine.front)
  assert.equal(jumped.runTo(5).tick, 30, 'runTo never goes backwards')
  assert.equal(jumped.runTo(31).tick, 31)
})

test('it shows what the headless runner shows for the same game and inputs', () => {
  const game = rom(WATCHER)
  const demo = '0:RIGHT 7:A+2.LEFT 15:-'
  const reference = runCart(game, { ticks: 40, input: demo, shots: [40] })
  const run = runPoster(game, { poster: 40, demo })
  assert.deepEqual(run.machine.front, reference.shots.get(40).front)
  assert.deepEqual(run.machine.frontPalette, reference.shots.get(40).palette)
})

test('the same ROM and demo give the same frame every time', () => {
  const game = rom('fn draw() {\n  clear(rnd(16))\n  plot(rnd(192), rnd(128), rnd(16))\n}')
  const a = runPoster(game, { poster: 50 })
  const b = runPoster(game, { poster: 50 })
  assert.deepEqual(a.machine.front, b.machine.front)
  const seeded = new PosterRun(game, { seed: 99 }).runTo(50)
  assert.notDeepEqual(seeded.machine.front, a.machine.front)
})

test('a fault is recorded with its tick, and the run carries on harmlessly', () => {
  const game = rom('var z = 0\nvar t = 0\nfn update() {\n  t += 1\n  if t == 8 { t = t / z }\n}\nfn draw() {\n  clear(2)\n}')
  const run = runPoster(game, { poster: 30 })
  assert.equal(run.tick, 30)
  assert.equal(run.fault.name, 'DIV_ZERO')
  assert.equal(run.faultTick, 7)
  assert.equal(run.presented, 7)
})

test('a demo script that does not parse is ignored and reported', () => {
  const run = runPoster(rom(WATCHER), { poster: 15, demo: '0:- 10:FIRE' })
  assert.match(run.demoProblem, /FIRE/)
  assert.equal(run.machine.front[192 * 64], 1)
  assert.equal(run.tick, 15)
})
