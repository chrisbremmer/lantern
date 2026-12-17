import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AudioOut, DEFAULT_LEAD, DEFAULT_MAX_LEAD } from '../../../../web/lib/audio-out.js'
import { FakeAudioContext } from './fakes.js'

const TICK = 1 / 60

function setup(ctxOpts = {}, outOpts = {}) {
  const ctx = new FakeAudioContext(ctxOpts)
  let created = 0
  const out = new AudioOut({
    createContext: () => {
      created++
      return ctx
    },
    ...outOpts,
  })
  return { ctx, out, created: () => created }
}

/** unlock(), on a context whose clock is already moving (as it is a moment after a click). */
function unlockMoving(ctx, out) {
  out.unlock()
  ctx.currentTime += 128 / ctx.sampleRate
}

/** One machine tick: render a recognisable ramp and hand it over. */
function tick(out, value = 0.5) {
  const buffer = out.begin()
  if (buffer === null) return 0
  buffer.fill(value)
  out.commit()
  return buffer.length
}

/** Run `n` ticks with the audio clock advancing `dt` seconds per tick. */
function run(ctx, out, n, dt = TICK) {
  let frames = 0
  for (let i = 0; i < n; i++) {
    frames += tick(out, (i % 100) / 100)
    ctx.currentTime += dt
  }
  return frames
}

test('defaults: about 80 ms of lead', () => {
  assert.equal(DEFAULT_LEAD, 0.08)
  assert.ok(DEFAULT_MAX_LEAD > DEFAULT_LEAD * 2)
})

test('before unlock() there is no context and nothing to render', () => {
  const { out, created } = setup()
  assert.equal(out.state, 'none')
  assert.equal(out.running, false)
  assert.equal(out.sampleRate, 0)
  assert.equal(out.context, null)
  assert.equal(out.begin(), null)
  out.commit() // harmless
  assert.equal(created(), 0, 'the AudioContext must only be created from a user gesture')
})

test('unlock() creates the context once and wires gain → destination', () => {
  const { ctx, out, created } = setup()
  assert.equal(out.unlock(), true)
  assert.equal(out.unlock(), true)
  assert.equal(created(), 1)
  assert.equal(out.state, 'running')
  assert.equal(out.running, true)
  assert.equal(out.sampleRate, 48000)
  assert.equal(out.context, ctx)
  assert.equal(ctx.gains.length, 1)
  assert.equal(out.output, ctx.gains[0])
  assert.equal(ctx.gains[0].connectedTo, ctx.destination)
})

test('unlock() resumes a suspended context', async () => {
  const { ctx, out } = setup({ state: 'suspended' })
  out.unlock()
  assert.equal(ctx.resumeCalls, 1)
  assert.equal(out.running, true)
})

test('a browser with no audio: unlock() returns false and nothing throws', () => {
  const out = new AudioOut({
    createContext: () => {
      throw new Error('this browser has no Web Audio')
    },
  })
  assert.equal(out.unlock(), false)
  assert.equal(out.state, 'failed')
  assert.equal(out.running, false)
  assert.equal(out.begin(), null)
  out.commit()
  out.volume = 0.5
  out.muted = true
  out.close()
})

test('a refused resume() is swallowed, and a later gesture can try again', async () => {
  const { ctx, out } = setup({ state: 'suspended' })
  ctx.rejectResume = true
  const unhandled = []
  const onUnhandled = (reason) => unhandled.push(reason)
  process.on('unhandledRejection', onUnhandled)
  try {
    assert.equal(out.unlock(), true)
    assert.equal(out.running, false)
    assert.equal(out.begin(), null)
    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(unhandled, [])
    ctx.rejectResume = false
    out.unlock()
    assert.equal(out.running, true)
    assert.notEqual(out.begin(), null)
  } finally {
    process.off('unhandledRejection', onUnhandled)
  }
})

test('one tick is sampleRate / 60 samples', () => {
  for (const [rate, frames] of [[48000, 800], [44100, 735], [96000, 1600]]) {
    const { out } = setup({ sampleRate: rate })
    out.unlock()
    assert.equal(out.begin().length, frames, `${rate} Hz`)
  }
})

test('rates that 60 does not divide alternate two chunk lengths and lose no sample', () => {
  for (const rate of [22050, 16000, 32000, 11025, 8000, 47999]) {
    const { ctx, out } = setup({ sampleRate: rate })
    out.unlock()
    const frames = run(ctx, out, 600)
    assert.equal(frames, rate * 10, `${rate} Hz: ten seconds of ticks must give ten seconds of samples`)
    const lengths = new Set(ctx.started.map((s) => s.frames))
    assert.deepEqual([...lengths].sort(), [Math.floor(rate / 60), Math.floor(rate / 60) + 1], `${rate} Hz`)
  }
})

test('the first chunk starts 80 ms ahead and every chunk starts where the last one ends', () => {
  const { ctx, out } = setup({ sampleRate: 44100 })
  ctx.currentTime = 12.5
  out.unlock()
  run(ctx, out, 300)
  assert.equal(ctx.started.length, 300)
  assert.ok(Math.abs(ctx.started[0].when - (12.5 + 0.08)) < 1e-12)
  for (let i = 1; i < ctx.started.length; i++) {
    const gap = ctx.started[i].when - ctx.started[i - 1].end
    assert.ok(Math.abs(gap) < 1e-9, `chunk ${i} starts ${gap} s after the previous one ends`)
  }
  assert.equal(out.stats.chunks, 300)
  assert.equal(out.stats.resyncs, 1)
  assert.equal(out.stats.skipped, 0)
})

test('chunk start times do not accumulate rounding error', () => {
  const { ctx, out } = setup({ sampleRate: 44100 })
  out.unlock()
  run(ctx, out, 36000) // ten minutes
  const last = ctx.started.at(-1)
  const expected = 0.08 + (35999 * 735) / 44100
  assert.ok(Math.abs(last.when - expected) < 1e-9, `off by ${last.when - expected}`)
  assert.equal(out.stats.resyncs, 1)
})

test('the samples scheduled are the samples rendered, into this output\'s gain', () => {
  const { ctx, out } = setup()
  unlockMoving(ctx, out)
  const buffer = out.begin()
  for (let i = 0; i < buffer.length; i++) buffer[i] = Math.sin(i / 10)
  const expected = buffer.slice()
  out.commit()
  assert.deepEqual(ctx.started[0].samples, expected)
  assert.equal(ctx.started[0].into, out.output)
})

test('in step with the sound card the lead stays about 80 ms', () => {
  const { ctx, out } = setup()
  unlockMoving(ctx, out)
  for (let i = 0; i < 600; i++) {
    tick(out)
    assert.ok(Math.abs(out.stats.lead - (0.08 + TICK)) < 1e-6, `lead ${out.stats.lead} at tick ${i}`)
    ctx.currentTime += TICK
  }
})

test('a context whose clock has not started yet: chunks wait, then play with the usual lead', () => {
  // Chrome says "running" a few ticks before currentTime moves off 0.
  const { ctx, out } = setup()
  out.unlock()
  for (let i = 0; i < 4; i++) tick(out, (i + 1) / 10)
  assert.equal(ctx.started.length, 0, 'nothing is scheduled on a clock that stands still')
  assert.equal(out.stats.chunks, 0)
  ctx.currentTime = 0.005 // the device has started
  tick(out, 0.5)
  assert.equal(ctx.started.length, 5, 'the four chunks that waited, and this one')
  assert.deepEqual(ctx.started.map((c) => Math.round(c.samples[0] * 10)), [1, 2, 3, 4, 5], 'in the order they were rendered')
  for (let i = 1; i < 5; i++) assert.ok(Math.abs(ctx.started[i].when - ctx.started[i - 1].end) < 1e-9, 'back to back')
  assert.ok(ctx.started[0].when >= ctx.currentTime + 0.005, 'none of it in the past')
  // The newest chunk starts the usual 80 ms ahead: the wait has not become extra delay.
  assert.ok(Math.abs(ctx.started[4].when - (ctx.currentTime + 0.08)) < 1e-9, `newest chunk starts ${ctx.started[4].when - ctx.currentTime} s ahead`)
  assert.ok(Math.abs(out.stats.lead - (0.08 + TICK)) < 1e-9)
  assert.equal(out.stats.resyncs, 1)
})

test('a clock that takes long to start: only the newest four chunks are kept', () => {
  const { ctx, out } = setup()
  out.unlock()
  for (let i = 0; i < 30; i++) tick(out, i / 100)
  assert.equal(ctx.started.length, 0)
  ctx.currentTime = 0.02
  tick(out, 0.3)
  assert.deepEqual(ctx.started.map((c) => Math.round(c.samples[0] * 100)), [26, 27, 28, 29, 30])
  assert.ok(ctx.started[0].when >= ctx.currentTime + 0.005)
  assert.ok(out.stats.lead <= 0.08 + TICK + 1e-9, `lead ${out.stats.lead}`)
  // From here on it is an ordinary queue.
  ctx.currentTime += TICK
  run(ctx, out, 100)
  assert.equal(out.stats.resyncs, 1)
  assert.ok(Math.abs(out.stats.lead - (0.08 + TICK)) < 1e-6)
})

test('the wait for the clock also applies after a resume, and uses both chunk lengths', () => {
  const { ctx, out } = setup({ sampleRate: 22050 })
  unlockMoving(ctx, out)
  run(ctx, out, 20)
  ctx.state = 'suspended'
  tick(out)
  ctx.state = 'running' // resumed, but the clock has not moved since
  const before = ctx.started.length
  for (let i = 0; i < 3; i++) tick(out)
  assert.equal(ctx.started.length, before)
  ctx.currentTime += 0.01
  tick(out)
  assert.equal(ctx.started.length, before + 4)
  const fresh = ctx.started.slice(before)
  for (let i = 1; i < 4; i++) assert.ok(Math.abs(fresh[i].when - fresh[i - 1].end) < 1e-9)
  assert.deepEqual([...new Set(fresh.map((c) => c.frames))].sort(), [367, 368])
})

test('after a stall the queue starts again 80 ms ahead instead of playing late', () => {
  const { ctx, out } = setup()
  out.unlock()
  run(ctx, out, 60)
  ctx.currentTime += 2 // the tab froze for two seconds
  const now = ctx.currentTime
  tick(out)
  const chunk = ctx.started.at(-1)
  assert.ok(Math.abs(chunk.when - (now + 0.08)) < 1e-9)
  assert.equal(out.stats.resyncs, 2)
  // And it is gapless again from there.
  ctx.currentTime += TICK
  tick(out)
  assert.ok(Math.abs(ctx.started.at(-1).when - chunk.end) < 1e-9)
  assert.equal(out.stats.resyncs, 2)
})

test('a chunk is never scheduled in the past', () => {
  const { ctx, out } = setup()
  unlockMoving(ctx, out)
  // The page runs at 50 ticks per second: the queue drains and must resync, never overlap.
  for (let i = 0; i < 3000; i++) {
    tick(out)
    const chunk = ctx.started.at(-1)
    assert.ok(chunk.when >= chunk.at, `chunk ${i} scheduled ${chunk.at - chunk.when} s in the past`)
    if (i > 0) assert.ok(chunk.when >= ctx.started.at(-2).end - 1e-9, `chunk ${i} overlaps the previous one`)
    ctx.currentTime += 1 / 50
  }
  assert.ok(out.stats.resyncs > 1)
})

test('a game running ahead of the sound card has chunks left out, not an ever longer queue', () => {
  const { ctx, out } = setup()
  unlockMoving(ctx, out)
  // 66 ticks for every 60 the sound card plays.
  let longest = 0
  for (let i = 0; i < 6000; i++) {
    tick(out)
    longest = Math.max(longest, out.stats.lead)
    ctx.currentTime += 1 / 66
  }
  assert.ok(longest <= DEFAULT_MAX_LEAD + TICK + 1e-9, `the queue grew to ${longest} s`)
  assert.ok(out.stats.skipped > 0)
  assert.equal(out.stats.resyncs, 1, 'leaving chunks out must not break the queue')
  for (let i = 1; i < ctx.started.length; i++) {
    assert.ok(Math.abs(ctx.started[i].when - ctx.started[i - 1].end) < 1e-9)
  }
})

test('a burst of four catch-up ticks is queued back to back', () => {
  const { ctx, out } = setup()
  out.unlock()
  run(ctx, out, 30)
  ctx.currentTime += 3 * TICK // a hiccup, then four ticks at once
  for (let i = 0; i < 4; i++) tick(out)
  const burst = ctx.started.slice(-4)
  for (let i = 1; i < 4; i++) assert.ok(Math.abs(burst[i].when - burst[i - 1].end) < 1e-9)
  assert.equal(out.stats.resyncs, 1, 'three ticks late is within the lead: no resync')
})

test('steady playback reuses its buffers', () => {
  const { ctx, out } = setup()
  out.unlock()
  run(ctx, out, 3600)
  assert.ok(ctx.buffersCreated <= 16, `created ${ctx.buffersCreated} buffers for 3600 chunks`)
})

test('a buffer is never reused before its sound is over', () => {
  for (const rate of [48000, 22050]) {
    const { ctx, out } = setup({ sampleRate: rate })
    unlockMoving(ctx, out)
    const busyUntil = new Map()
    for (let i = 0; i < 2000; i++) {
      tick(out)
      const chunk = ctx.started.at(-1)
      const previousEnd = busyUntil.get(chunk.buffer)
      if (previousEnd !== undefined) {
        assert.ok(previousEnd < ctx.currentTime, `buffer rewritten ${previousEnd - ctx.currentTime} s before it finished`)
      }
      busyUntil.set(chunk.buffer, chunk.end)
      ctx.currentTime += i % 7 === 0 ? TICK * 1.6 : TICK * 0.9
    }
  }
})

test('muted: nothing is rendered and the gain is zero; unmuting restores the volume', () => {
  const { ctx, out } = setup()
  out.volume = 0.6
  out.unlock()
  assert.equal(ctx.gains[0].gain.value, 0.6)
  out.muted = true
  assert.equal(out.muted, true)
  assert.equal(ctx.gains[0].gain.value, 0)
  assert.equal(out.begin(), null)
  out.muted = false
  assert.equal(ctx.gains[0].gain.value, 0.6)
  assert.notEqual(out.begin(), null)
})

test('volume is clamped to 0–1 and set before or after unlock', () => {
  const { ctx, out } = setup()
  out.muted = true
  out.unlock()
  assert.equal(ctx.gains[0].gain.value, 0, 'muted before the context existed')
  out.muted = false
  out.volume = 2
  assert.equal(out.volume, 1)
  out.volume = -3
  assert.equal(out.volume, 0)
  out.volume = 'loud'
  assert.equal(out.volume, 0)
  out.volume = 0.25
  assert.equal(ctx.gains[0].gain.value, 0.25)
})

test('a suspended context gets no chunks; when it runs again the queue resyncs', () => {
  const { ctx, out } = setup()
  unlockMoving(ctx, out)
  run(ctx, out, 10)
  ctx.state = 'suspended'
  assert.equal(out.running, false)
  assert.equal(out.begin(), null)
  ctx.state = 'interrupted' // a phone call, on some phones
  assert.equal(out.begin(), null)
  ctx.currentTime += 5
  ctx.state = 'running'
  tick(out)
  assert.ok(Math.abs(ctx.started.at(-1).when - (ctx.currentTime + 0.08)) < 1e-9)
})

test('a failure while scheduling silences the output without throwing; unlock() revives it', () => {
  const { ctx, out } = setup()
  unlockMoving(ctx, out)
  ctx.failStart = true
  tick(out)
  assert.equal(out.state, 'failed')
  assert.equal(out.running, false)
  assert.equal(out.begin(), null)
  ctx.failStart = false
  assert.equal(out.unlock(), true)
  assert.equal(tick(out), 800)
})

test('commit() without begin(), or twice, schedules nothing', () => {
  const { ctx, out } = setup()
  unlockMoving(ctx, out)
  out.commit()
  tick(out)
  out.commit()
  assert.equal(ctx.started.length, 1)
})

test('close() disconnects this output and leaves the context alone', () => {
  const { ctx, out } = setup()
  out.unlock()
  out.close()
  assert.equal(ctx.gains[0].connectedTo, null)
  assert.equal(ctx.state, 'running')
  assert.equal(out.state, 'none')
  assert.equal(out.begin(), null)
  out.close()
})

test('a closed context is replaced on the next unlock()', () => {
  const first = new FakeAudioContext()
  const second = new FakeAudioContext({ sampleRate: 44100 })
  const contexts = [first, second]
  const out = new AudioOut({ createContext: () => contexts.shift() })
  out.unlock()
  assert.equal(out.begin().length, 800)
  out.commit()
  first.state = 'closed'
  assert.equal(out.begin(), null)
  out.unlock()
  assert.equal(out.context, second)
  assert.equal(out.begin().length, 735)
})

test('lead and maxLead can be chosen', () => {
  const { ctx, out } = setup({}, { lead: 0.05, maxLead: 0.12 })
  unlockMoving(ctx, out)
  tick(out)
  assert.ok(Math.abs(ctx.started[0].when - (ctx.currentTime + 0.05)) < 1e-12)
  let longest = 0
  for (let i = 0; i < 600; i++) {
    tick(out)
    longest = Math.max(longest, out.stats.lead)
    ctx.currentTime += TICK / 2
  }
  assert.ok(longest <= 0.12 + TICK + 1e-9)
})

test('without a createContext option it uses the page\'s AudioContext, once for every output', () => {
  let constructed = 0
  class PageContext extends FakeAudioContext {
    constructor(options) {
      super()
      constructed++
      this.options = options
    }
  }
  const before = globalThis.AudioContext
  globalThis.AudioContext = PageContext
  try {
    const a = new AudioOut()
    const b = new AudioOut()
    assert.equal(a.unlock(), true)
    assert.equal(b.unlock(), true)
    assert.equal(constructed, 1, 'two consoles on a page share one AudioContext')
    assert.equal(a.context, b.context)
    assert.notEqual(a.output, b.output, 'each has its own volume')
    assert.deepEqual(a.context.options, { latencyHint: 'interactive' })
  } finally {
    if (before === undefined) delete globalThis.AudioContext
    else globalThis.AudioContext = before
  }
})
