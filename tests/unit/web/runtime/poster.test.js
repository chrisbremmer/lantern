import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { renderPoster, renderPosterAsync, PosterRun, DEFAULT_POSTER_TICK } from '../../../../web/lib/runtime/poster.js'
import { frameHash } from '../../../../web/lib/runtime/video.js'
import { buildCart } from '../../../../src/cart/build.js'
import { runCart } from '../../../../src/host/headless.js'
import { cartText } from './fakes.js'

const HELLO = readFileSync(new URL('../../../../examples/hello.lantern', import.meta.url), 'utf8')

function rom(text) {
  const built = buildCart(text)
  assert.ok(built.ok, JSON.stringify(built.errors))
  return built.rom
}

// A square that the player moves: the poster depends on the demo script.
const MOVER = cartText(`var x = 10
var y = 60
fn update() {
  if held(BTN_RIGHT) { x += 1 }
  if held(BTN_DOWN) { y += 1 }
  if held(BTN_A, 1) { y -= 1 }
}
fn draw() {
  clear(1)
  fill(x, y, 8, 8, 6)
}`)

const FAULTY = cartText(`var zero = 0
var t = 0
fn update() {
  t += 1
  if t == 5 { t = 10 / zero }
}
fn draw() { clear(t) }`)

test('the default poster tick is 120', () => {
  assert.equal(DEFAULT_POSTER_TICK, 120)
})

test('renderPoster gives the frame the headless host shows at the same tick', () => {
  const hello = rom(HELLO)
  for (const tick of [0, 1, 60, 120, 240]) {
    const poster = renderPoster(hello, { tick })
    const shot = runCart(hello, { ticks: tick, shots: [tick] }).shots.get(tick)
    assert.equal(poster.pixels.length, 192 * 128)
    assert.equal(poster.palette.length, 48)
    assert.deepEqual(poster.pixels, shot.front, `tick ${tick}`)
    assert.deepEqual(poster.palette, shot.palette, `tick ${tick}`)
    assert.equal(poster.tick, tick)
    assert.equal(poster.fault, null)
    assert.equal(poster.demoError, null)
  }
})

test('renderPoster runs 120 ticks when no tick is given', () => {
  const hello = rom(HELLO)
  assert.equal(renderPoster(hello).tick, 120)
  assert.deepEqual(renderPoster(hello).pixels, renderPoster(hello, { tick: 120 }).pixels)
})

test('the demo script plays the game, on both pads', () => {
  const mover = rom(MOVER)
  const demo = '0:- 10:RIGHT 40:RIGHT+DOWN 60:2.A 70:-'
  const poster = renderPoster(mover, { tick: 100, demo })
  const shot = runCart(mover, { ticks: 100, input: demo, shots: [100] }).shots.get(100)
  assert.deepEqual(poster.pixels, shot.front)
  assert.notEqual(frameHash(poster.pixels, poster.palette), frameHash(renderPoster(mover, { tick: 100 }).pixels, poster.palette))
  // x: 50 ticks of RIGHT from 10; y: 20 down, 10 up from 60.
  assert.equal(poster.pixels[70 * 192 + 60], 6)
  assert.equal(poster.pixels[70 * 192 + 59], 1)
  assert.equal(poster.pixels[69 * 192 + 60], 1)
})

test('a broken demo script gives a poster with nobody playing, and says why', () => {
  const mover = rom(MOVER)
  const poster = renderPoster(mover, { tick: 30, demo: '0:RIHGT' })
  assert.match(poster.demoError, /unknown button "RIHGT".*Did you mean RIGHT\?/)
  assert.deepEqual(poster.pixels, renderPoster(mover, { tick: 30 }).pixels)
})

test('an empty or missing demo is no demo', () => {
  const mover = rom(MOVER)
  for (const demo of ['', '   ', null, undefined]) {
    const poster = renderPoster(mover, { tick: 20, demo })
    assert.equal(poster.demoError, null)
  }
})

test('a game that faults stops there: the poster is its last frame, with the fault', () => {
  const poster = renderPoster(rom(FAULTY), { tick: 120 })
  assert.equal(poster.fault.name, 'DIV_ZERO')
  assert.equal(poster.tick, 5, 'the fault happens during the fifth tick')
  assert.equal(poster.pixels[0], 4, 'the frame of the fourth tick is still on screen')
})

test('the seed is passed on', () => {
  const noise = rom(cartText(`fn draw() {
  clear(0)
  for i in 0..64 { plot(rnd(192), rnd(128), 1 + rnd(15)) }
}`))
  const a = renderPoster(noise, { tick: 3, seed: 1 })
  const b = renderPoster(noise, { tick: 3, seed: 2 })
  const a2 = renderPoster(noise, { tick: 3, seed: 1 })
  assert.deepEqual(a.pixels, a2.pixels)
  assert.notDeepEqual(a.pixels, b.pixels)
})

test('bad arguments are refused with a clear message', () => {
  const hello = rom(HELLO)
  assert.throws(() => renderPoster(hello, { tick: -1 }), /tick must be a whole number, 0 or more \(got -1\)/)
  assert.throws(() => renderPoster(hello, { tick: 1.5 }), /tick must be a whole number/)
  assert.throws(() => renderPoster({}, { tick: 1 }), /rom\.code is missing/)
  assert.throws(() => renderPoster(null), /expected a ROM object/)
})

test('PosterRun animates: each advance moves the game on, pixels follow', () => {
  const hello = rom(HELLO)
  const run = new PosterRun(hello)
  assert.equal(run.tick, 0)
  assert.equal(run.alive, true)
  assert.equal(run.advance(60), 60)
  const at60 = run.pixels
  assert.deepEqual(at60, renderPoster(hello, { tick: 60 }).pixels)
  assert.equal(run.advance(), 1)
  assert.equal(run.tick, 61)
  assert.notEqual(run.pixels, at60, 'a new frame is a new array; the old one is a stable snapshot')
  assert.deepEqual(run.pixels, renderPoster(hello, { tick: 61 }).pixels)
  assert.deepEqual(at60, renderPoster(hello, { tick: 60 }).pixels)
  assert.equal(run.poster().tick, 61)
})

test('PosterRun.advance stops when the game stops', () => {
  const run = new PosterRun(rom(FAULTY))
  assert.equal(run.advance(100), 5)
  assert.equal(run.alive, false)
  assert.equal(run.advance(100), 0)
  assert.equal(run.fault.name, 'DIV_ZERO')
})

test('renderPosterAsync gives the same poster, in slices', async () => {
  const hello = rom(HELLO)
  let time = 0
  let pauses = 0
  const poster = await renderPosterAsync(hello, {
    tick: 100,
    sliceMs: 5,
    now: () => (time += 1), // every look at the clock is a millisecond later
    pause: async () => void pauses++,
  })
  assert.deepEqual(poster.pixels, renderPoster(hello, { tick: 100 }).pixels)
  assert.equal(poster.tick, 100)
  assert.ok(pauses >= 15 && pauses <= 30, `expected about 20 slices, paused ${pauses} times`)
})

test('renderPosterAsync with the real clock and timers', async () => {
  const hello = rom(HELLO)
  const poster = await renderPosterAsync(hello, { tick: 30 })
  assert.deepEqual(poster.pixels, renderPoster(hello, { tick: 30 }).pixels)
})

test('renderPosterAsync stops when aborted', async () => {
  const hello = rom(HELLO)
  const controller = new AbortController()
  let pauses = 0
  let time = 0
  const pending = renderPosterAsync(hello, {
    tick: 10_000,
    sliceMs: 2,
    signal: controller.signal,
    now: () => (time += 1),
    pause: async () => {
      if (++pauses === 3) controller.abort()
    },
  })
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(pauses, 3)
})

test('renderPosterAsync refuses an already aborted signal without running', async () => {
  const controller = new AbortController()
  controller.abort(new Error('scrolled away'))
  await assert.rejects(renderPosterAsync(rom(HELLO), { tick: 10, signal: controller.signal }), /scrolled away/)
})

test('renderPosterAsync ends early for a game that faults', async () => {
  const poster = await renderPosterAsync(rom(FAULTY), { tick: 500 })
  assert.equal(poster.fault.name, 'DIV_ZERO')
  assert.equal(poster.tick, 5)
})
