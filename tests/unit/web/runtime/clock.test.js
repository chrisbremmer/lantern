import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TickClock, TICK_MS, TICK_HZ, MAX_CATCH_UP } from '../../../../web/lib/runtime/clock.js'

/** Feed a list of callback times and collect the ticks asked for each. */
function feed(clock, times) {
  return times.map((t) => clock.advance(t))
}

/** Deterministic noise in [-1, 1). */
function noise(seed) {
  let x = seed >>> 0
  return () => {
    x ^= x << 13
    x >>>= 0
    x ^= x >>> 17
    x ^= x << 5
    x >>>= 0
    return x / 0x80000000 - 1
  }
}

test('constants: 60 ticks per second, catch up at most 4', () => {
  assert.equal(TICK_HZ, 60)
  assert.equal(TICK_MS, 1000 / 60)
  assert.equal(MAX_CATCH_UP, 4)
})

test('the first callback runs one tick at once', () => {
  const clock = new TickClock()
  assert.equal(clock.advance(123456.7), 1)
})

test('a steady 60 Hz display gets exactly one tick per callback', () => {
  const clock = new TickClock()
  const times = Array.from({ length: 600 }, (_, i) => 1000 + i * TICK_MS)
  assert.deepEqual(feed(clock, times), new Array(600).fill(1))
  assert.equal(clock.totalDropped, 0)
})

test('a jittery 60 Hz display still gets one tick per callback, never 0 or 2', () => {
  const clock = new TickClock()
  const jitter = noise(42)
  // Each callback up to 3 ms early or late around its ideal time.
  const times = Array.from({ length: 2000 }, (_, i) => 500 + i * TICK_MS + jitter() * 3)
  assert.deepEqual(feed(clock, times), new Array(2000).fill(1))
})

test('a 120 Hz display gets a tick on every other callback', () => {
  const clock = new TickClock()
  const jitter = noise(7)
  const times = Array.from({ length: 1200 }, (_, i) => i * (TICK_MS / 2) + jitter() * 1.5)
  const ticks = feed(clock, times)
  assert.equal(ticks[0], 1)
  for (let i = 1; i + 1 < ticks.length; i += 2) {
    assert.equal(ticks[i] + ticks[i + 1], 1, `callbacks ${i} and ${i + 1} should share one tick`)
  }
})

test('a 30 Hz page gets two ticks per callback', () => {
  const clock = new TickClock()
  const times = Array.from({ length: 300 }, (_, i) => i * TICK_MS * 2)
  assert.deepEqual(feed(clock, times).slice(1), new Array(299).fill(2))
})

for (const hz of [50, 59.94, 60.05, 75, 90, 144, 165, 240]) {
  test(`a ${hz} Hz display runs the game at 60 ticks per second`, () => {
    const clock = new TickClock()
    const jitter = noise(hz * 100)
    const seconds = 20
    const count = Math.round(hz * seconds)
    let total = 0
    let last = 0
    for (let i = 0; i <= count; i++) {
      last = (i * 1000) / hz + (i === 0 || i === count ? 0 : jitter() * 0.5)
      total += clock.advance(last)
    }
    // One for the tick the first callback runs at once, then 60 per second.
    const expected = 1 + (last / 1000) * 60
    assert.ok(Math.abs(total - expected) <= 1, `ran ${total} ticks in ${seconds} s, expected about ${expected}`)
    assert.equal(clock.totalDropped, 0)
  })
}

test('slow display drift doubles a tick now and then, without flapping', () => {
  // 59.94 Hz: every callback is 0.0167 ms late; after about 16 s one tick is owed.
  const clock = new TickClock()
  const jitter = noise(99)
  const ticks = []
  for (let i = 0; i < 3600; i++) ticks.push(clock.advance((i * 1000) / 59.94 + jitter() * 1))
  const doubles = ticks.filter((n) => n === 2).length
  const zeros = ticks.filter((n) => n === 0).length
  assert.equal(zeros, 0, 'a slow display never skips a tick')
  assert.ok(doubles >= 2 && doubles <= 5, `expected 3 or 4 doubled ticks in a minute, got ${doubles}`)
})

test('after a stall it catches up by at most 4 ticks and drops the rest', () => {
  const clock = new TickClock()
  clock.advance(0)
  clock.advance(TICK_MS)
  // Half a second without a callback: 30 ticks owed.
  assert.equal(clock.advance(TICK_MS + 500), 4)
  assert.equal(clock.dropped, 26)
  assert.equal(clock.totalDropped, 26)
  // The debt is forgotten: straight back to one tick per callback.
  assert.equal(clock.advance(TICK_MS * 2 + 500), 1)
  assert.equal(clock.dropped, 0)
  assert.equal(clock.totalDropped, 26)
})

test('a short hiccup is caught up in full', () => {
  const clock = new TickClock()
  clock.advance(0)
  assert.equal(clock.advance(TICK_MS * 3), 3)
  assert.equal(clock.advance(TICK_MS * 7), 4)
  assert.equal(clock.totalDropped, 0)
})

test('reset() forgets the time spent paused', () => {
  const clock = new TickClock()
  clock.advance(0)
  clock.advance(TICK_MS)
  clock.reset()
  // Ten seconds later: no burst, one tick, nothing dropped.
  assert.equal(clock.advance(10_000), 1)
  assert.equal(clock.advance(10_000 + TICK_MS), 1)
  assert.equal(clock.totalDropped, 0)
})

test('a clock that stands still or runs backwards owes nothing', () => {
  const clock = new TickClock()
  clock.advance(1000)
  assert.equal(clock.advance(1000), 0)
  assert.equal(clock.advance(990), 0)
  assert.equal(clock.advance(990 + TICK_MS), 1)
})

test('tick length and catch-up limit can be chosen', () => {
  const clock = new TickClock({ tickMs: 10, maxCatchUp: 2 })
  clock.advance(0)
  assert.equal(clock.advance(10), 1)
  assert.equal(clock.advance(110), 2)
  assert.equal(clock.dropped, 8)
})
