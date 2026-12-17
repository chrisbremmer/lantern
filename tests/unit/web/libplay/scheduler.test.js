// The frame scheduler and the poster job, driven by hand: a fake clock, frames pumped
// one at a time.
import test from 'node:test'
import assert from 'node:assert/strict'
import { FrameScheduler } from '../../../../web/views/library/scheduler.js'
import { posterJob } from '../../../../web/views/library/poster-job.js'
import { buildCart } from '../../../../src/cart/build.js'
import { renderPoster } from '../../../../web/lib/runtime/poster.js'
import { frameHash } from '../../../../web/lib/runtime/video.js'

/** A clock and a frame pump under the test's control. */
function harness(budgetMs = 6) {
  const h = {
    time: 0,
    frames: [],
    cancelled: 0,
    errors: [],
    /** Run the pending frame callback, if any. @returns {boolean} whether there was one */
    frame() {
      const callback = h.frames.shift()
      if (!callback) return false
      callback()
      return true
    },
    /** Let promise continuations run. */
    async settle() {
      for (let i = 0; i < 5; i++) await Promise.resolve()
      await new Promise((resolve) => setImmediate(resolve))
    },
  }
  h.scheduler = new FrameScheduler({
    budgetMs,
    now: () => h.time,
    requestFrame: (callback) => {
      h.frames.push(callback)
      return callback
    },
    cancelFrame: (handle) => {
      const i = h.frames.indexOf(handle)
      if (i >= 0) h.frames.splice(i, 1)
      h.cancelled++
    },
    onError: (id, error) => h.errors.push([id, String(error?.message ?? error)]),
  })
  return h
}

/** A job that needs `units` units of work, each costing `cost` ms of the fake clock. */
function work(h, units, cost, log, name) {
  let left = units
  return {
    step(expired) {
      while (left > 0) {
        h.time += cost
        left--
        log.push(name)
        if (left > 0 && expired()) return 'more'
      }
      return 'done'
    },
  }
}

test('nothing is asked of the page until there is work', () => {
  const h = harness()
  assert.equal(h.frames.length, 0)
  h.scheduler.add('a', work(h, 1, 1, [], 'a'))
  assert.equal(h.frames.length, 1, 'one frame requested')
  h.scheduler.add('b', work(h, 1, 1, [], 'b'))
  assert.equal(h.frames.length, 1, 'not two')
  h.frame()
  assert.equal(h.scheduler.size, 0)
  assert.equal(h.frames.length, 0, 'and none when the work is done')
})

test('a frame does at most its budget of work, and long jobs are spread over frames', () => {
  const h = harness(6)
  const log = []
  h.scheduler.add('long', work(h, 10, 2, log, 'long'))
  let frames = 0
  while (h.frame()) {
    frames++
    assert.ok(log.length <= frames * 3, `frame ${frames} did ${log.length} units in all: at most 3 per 6 ms frame`)
  }
  assert.equal(log.length, 10)
  assert.equal(frames, 4, '10 units of 2 ms in 6 ms frames')
})

test('every frame makes progress even when one unit of work is longer than the budget', () => {
  const h = harness(6)
  const log = []
  h.scheduler.add('slow', work(h, 3, 50, log, 'slow'))
  let frames = 0
  while (h.frame()) frames++
  assert.equal(frames, 3)
  assert.equal(log.length, 3)
})

test('short jobs share a frame; lower priority numbers go first, then first come first served', () => {
  const h = harness(6)
  const log = []
  h.scheduler.add('c', work(h, 1, 1, log, 'c'), 5)
  h.scheduler.add('a', work(h, 1, 1, log, 'a'), 1)
  h.scheduler.add('b', work(h, 1, 1, log, 'b'), 1)
  h.scheduler.add('d', work(h, 1, 1, log, 'd'), 5)
  h.frame()
  assert.deepEqual(log, ['a', 'b', 'c', 'd'])
  assert.equal(h.frames.length, 0)
})

test('setPriority moves a waiting job ahead; remove drops one', () => {
  const h = harness(6)
  const log = []
  h.scheduler.add('a', work(h, 2, 6, log, 'a'), 1)
  h.scheduler.add('b', work(h, 1, 6, log, 'b'), 2)
  h.scheduler.add('c', work(h, 1, 6, log, 'c'), 3)
  h.frame() // a (one unit, then out of time)
  h.scheduler.setPriority('c', 0)
  assert.equal(h.scheduler.remove('b'), true)
  assert.equal(h.scheduler.remove('nope'), false)
  while (h.frame());
  assert.deepEqual(log, ['a', 'c', 'a'])
  assert.equal(h.scheduler.has('a'), false)
})

test('a job that waits for a promise holds the queue without burning frames', async () => {
  const h = harness()
  const log = []
  let release
  const gate = new Promise((resolve) => (release = resolve))
  let phase = 0
  h.scheduler.add('fetcher', {
    step() {
      if (phase === 0) {
        phase = 1
        log.push('ask')
        return gate.then(() => {
          phase = 2
        })
      }
      log.push(`resumed in phase ${phase}`)
      return 'done'
    },
  })
  h.scheduler.add('other', work(h, 1, 1, log, 'other'))
  h.frame()
  assert.deepEqual(log, ['ask'])
  assert.equal(h.frames.length, 0, 'no frames are requested while waiting')
  await h.settle()
  assert.equal(h.frames.length, 0)
  release()
  await h.settle()
  assert.equal(h.frames.length, 1, 'the frame loop starts again when the promise settles')
  h.frame()
  assert.deepEqual(log, ['ask', 'resumed in phase 2', 'other'])
})

test('removing the job that is waiting lets the next one run; its promise is ignored', async () => {
  const h = harness()
  const log = []
  let release
  h.scheduler.add('stuck', {
    step() {
      log.push('stuck asks')
      return new Promise((resolve) => (release = resolve))
    },
  })
  h.scheduler.add('next', work(h, 1, 1, log, 'next'))
  h.frame()
  h.scheduler.remove('stuck')
  assert.equal(h.frames.length, 1)
  h.frame()
  assert.deepEqual(log, ['stuck asks', 'next'])
  release()
  await h.settle()
  assert.equal(h.frames.length, 0, 'the late promise starts nothing')
})

test('a job that throws or whose promise rejects is dropped and reported; the rest carry on', async () => {
  const h = harness()
  const log = []
  h.scheduler.add('thrower', {
    step() {
      throw new Error('boom')
    },
  })
  h.scheduler.add('rejecter', { step: () => Promise.reject(new Error('nope')) })
  h.scheduler.add('fine', work(h, 1, 1, log, 'fine'))
  h.frame()
  await h.settle()
  while (h.frame());
  assert.deepEqual(log, ['fine'])
  assert.deepEqual(h.errors, [
    ['thrower', 'boom'],
    ['rejecter', 'nope'],
  ])
  assert.equal(h.scheduler.size, 0)
})

test('destroy cancels the pending frame and forgets everything', () => {
  const h = harness()
  h.scheduler.add('a', work(h, 5, 10, [], 'a'))
  h.scheduler.destroy()
  assert.equal(h.cancelled, 1)
  assert.equal(h.frames.length, 0)
  assert.equal(h.scheduler.size, 0)
  h.scheduler.add('b', work(h, 1, 1, [], 'b'))
  assert.equal(h.frames.length, 0, 'a destroyed scheduler takes no more work')
})

// --- the poster job ----------------------------------------------------------

const CART = `lantern cart v1
title: Counter

== code ==
var t = 0

fn update() {
  t += 1
}

fn draw() {
  clear(t % 16)
  print(t, 4, 4, 5)
}
`

const FAULTY = `lantern cart v1
title: Faulty

== code ==
var t = 0
var zero = 0

fn update() {
  t += 1
  if t == 10 { t = 1 / zero }
}

fn draw() {
  clear(3)
}
`

test('a poster job loads, boots and runs to the poster tick across frames, and matches renderPoster', async () => {
  const h = harness(6)
  const built = buildCart(CART)
  assert.equal(built.ok, true)
  const game = { ok: true, slug: 'counter', rom: built.rom, text: CART }
  let result = null
  let ticksPerStep = []
  const job = posterJob({
    load: async () => game,
    tick: 40,
    done: (r) => (result = r),
    boot: (rom, opts) => {
      // Each tick costs 1 ms of the fake clock, so a 6 ms frame runs 6 of them.
      const real = new (PosterRunProxy())(rom, opts, () => (h.time += 1))
      return real
    },
  })
  h.scheduler.add('counter', job)
  let frames = 0
  for (let guard = 0; guard < 200 && result === null; guard++) {
    if (h.frame()) frames++
    else await h.settle()
  }
  assert.ok(result, 'the job finished')
  assert.equal(result.ok, true)
  assert.equal(result.run.tick, 40)
  assert.ok(frames >= 7, `40 ticks at 6 per frame take at least 7 frames (took ${frames})`)
  const direct = renderPoster(built.rom, { tick: 40 })
  assert.equal(frameHash(result.run.pixels, result.run.palette), frameHash(direct.pixels, direct.palette), 'the same picture as renderPoster')
  assert.equal(h.scheduler.size, 0)
  void ticksPerStep
})

test('a poster job reports a game that does not build, one that cannot boot, and one that faults early', async () => {
  const h = harness()
  const results = {}
  const failed = { ok: false, slug: 'bad', stage: 'compile', message: 'Bad has an error on code line 2: nope', errors: [{}], text: 'x' }
  h.scheduler.add('bad', posterJob({ load: async () => failed, tick: 10, done: (r) => (results.bad = r) }))
  h.scheduler.add(
    'unbootable',
    posterJob({
      load: async () => ({ ok: true, rom: {}, text: 'y' }),
      tick: 10,
      title: 'Odd',
      done: (r) => (results.unbootable = r),
      boot: () => {
        throw new Error('the ROM has no code')
      },
    })
  )
  h.scheduler.add('rejects', posterJob({ load: () => Promise.reject(new Error('offline')), tick: 10, title: 'Far', done: (r) => (results.rejects = r) }))
  const built = buildCart(FAULTY)
  assert.equal(built.ok, true)
  h.scheduler.add('faulty', posterJob({ load: async () => ({ ok: true, rom: built.rom, text: FAULTY }), tick: 60, done: (r) => (results.faulty = r) }))
  for (let guard = 0; guard < 200 && Object.keys(results).length < 4; guard++) {
    if (!h.frame()) await h.settle()
  }
  assert.equal(results.bad.ok, false)
  assert.equal(results.bad.failure, failed)
  assert.equal(results.unbootable.ok, false)
  assert.equal(results.unbootable.failure.stage, 'boot')
  assert.match(results.unbootable.failure.message, /Odd could not be started \(the ROM has no code\)/)
  assert.equal(results.unbootable.failure.text, 'y')
  assert.equal(results.rejects.ok, false)
  assert.match(results.rejects.failure.message, /Far could not be loaded \(offline\)/)
  assert.equal(results.faulty.ok, true, 'a game that faults still has a picture')
  assert.equal(results.faulty.run.fault.name, 'DIV_ZERO')
  assert.ok(results.faulty.run.tick < 60)
  assert.deepEqual(h.errors, [])
})

/** PosterRun with a hook after every tick (to move the fake clock). */
function PosterRunProxy() {
  return class {
    constructor(rom, opts, afterTick) {
      this._afterTick = afterTick
      this._ready = import('../../../../web/lib/runtime/poster.js')
      this._run = null
      this._rom = rom
      this._opts = opts
      // PosterRun is loaded already (imported at the top through renderPoster's module).
      this._run = new PosterRunClass(rom, opts)
    }
    get tick() {
      return this._run.tick
    }
    get alive() {
      return this._run.alive
    }
    get pixels() {
      return this._run.pixels
    }
    get palette() {
      return this._run.palette
    }
    get fault() {
      return this._run.fault
    }
    advance(n) {
      const ran = this._run.advance(n)
      for (let i = 0; i < ran; i++) this._afterTick()
      return ran
    }
  }
}
import { PosterRun as PosterRunClass } from '../../../../web/lib/runtime/poster.js'
