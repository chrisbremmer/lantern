import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ConsoleRuntime, BTN, frameHash, rgbaHash } from '../../../../web/lib/runtime.js'
import { AudioOut } from '../../../../web/lib/audio-out.js'
import { safeStorage } from '../../../../web/lib/runtime/storage.js'
import { buildCart } from '../../../../src/cart/build.js'
import { assemble, disassemble } from '../../../../src/asm/assembler.js'
import { runCart, toRGBA } from '../../../../src/host/headless.js'
import { DEFAULT_PALETTE } from '../../../../src/spec/memory.js'
import { FakeAudioContext, fakeCanvas, fakeHost, fakeStore, cartText } from './fakes.js'

const HELLO = readFileSync(new URL('../../../../examples/hello.lantern', import.meta.url), 'utf8')
const TICK_MS = 1000 / 60

function rom(text) {
  const built = buildCart(text)
  assert.ok(built.ok, JSON.stringify(built.errors))
  return built.rom
}

const HELLO_ROM = rom(HELLO)

const COUNTER = rom(
  cartText(`var n = 0
fn init() { n = load(0) }
fn update() {
  if pressed(BTN_A) { n += 1; save(0, n) }
}
fn draw() { clear(1); print(n, 4, 4, 6) }`)
)

// Traces the two button registers every frame.
const PADS = rom(
  cartText(`fn update() {
  trace(peek(0x7150))
  trace(peek(0x7151))
}
fn draw() { clear(2) }`)
)

const FAULTY = rom(
  cartText(`var zero = 0
var t = 0
fn update() {
  t += 1
  if t == 5 { t = 10 / zero }
}
fn draw() { clear(t) }`)
)

// update needs about 1.3 ticks of CPU: a frame every second tick.
const SLOW = rom(
  cartText(`var acc = 0
fn update() {
  for i in 0..36000 { acc = (acc * 31 + i) ^ (acc >> 3) }
}
fn draw() { clear(3) }`)
)

const CHATTY = rom(
  cartText(`var t = 0
fn update() {
  t += 1
  if t == 2 { for i in 0..1000 { trace(i) } }
  if t == 3 { trace("three") }
}`)
)

const STUCK = rom(cartText(`fn update() { loop { } }`))

/** A console on a fake page. */
function make(opts = {}) {
  const host = opts.host ?? fakeHost()
  const canvas = opts.canvas === undefined ? fakeCanvas() : opts.canvas
  const ctx = new FakeAudioContext()
  host.audioContexts.push(ctx)
  const audio = new AudioOut({ createContext: () => ctx })
  const store = fakeStore()
  const runtime = new ConsoleRuntime({
    canvas,
    audio,
    storage: safeStorage(store),
    host,
    ...opts.runtime,
  })
  const events = []
  for (const type of ['state', 'fault', 'trace']) {
    runtime.addEventListener(type, (e) => events.push([type, e.detail]))
  }
  let frames = 0
  runtime.addEventListener('frame', () => frames++)
  return {
    runtime,
    host,
    canvas,
    ctx,
    audio,
    store,
    events,
    get frames() {
      return frames
    },
    states: () => events.filter((e) => e[0] === 'state').map((e) => e[1].state + (e[1].reason ? ':' + e[1].reason : '')),
    traces: () => events.filter((e) => e[0] === 'trace').map((e) => e[1]),
  }
}

function key(type, code) {
  return Object.assign(new Event(type, { cancelable: true }), { code, key: '', repeat: false })
}

// ---------------------------------------------------------------------------

test('a new console is off, with a dark 192 × 128 focusable screen', () => {
  const c = make()
  assert.equal(c.runtime.state, 'off')
  assert.equal(c.runtime.pauseReason, null)
  assert.equal(c.canvas.width, 192)
  assert.equal(c.canvas.height, 128)
  assert.equal(c.canvas.tabIndex, 0, 'the canvas must be able to take focus for keys')
  assert.deepEqual([...c.canvas.shown.subarray(0, 4)], [...DEFAULT_PALETTE[0], 255])
  assert.deepEqual(c.runtime.averageColor(), DEFAULT_PALETTE[0])
  assert.equal(c.host.pending, 0)
  assert.deepEqual(c.runtime.stats, {
    cycles: 0, budget: 500000, presented: 0, lagTicks: 0, fps: 0,
    ticks: 0, dropped: 0, peakCycles: 0, tickMs: 0, peakTickMs: 0,
  })
})

test('a canvas that already has a tabindex keeps it', () => {
  const canvas = fakeCanvas()
  canvas.attributes.add('tabindex')
  canvas.tabIndex = -1
  make({ canvas })
  assert.equal(canvas.tabIndex, -1)
})

test('without a ROM nothing starts', () => {
  const c = make()
  assert.equal(c.runtime.start(), false)
  assert.equal(c.runtime.reset(), false)
  assert.equal(c.runtime.pause(), false)
  assert.equal(c.runtime.resume(), false)
  assert.equal(c.runtime.stepFrame(), false)
  assert.equal(c.runtime.stepInstruction(), false)
  assert.equal(c.runtime.state, 'off')
  assert.deepEqual(c.events, [])
})

test('load() boots the ROM and leaves the console off; start() runs it', () => {
  const c = make()
  c.runtime.load(HELLO_ROM)
  assert.equal(c.runtime.state, 'off')
  assert.equal(c.runtime.machine.rom, HELLO_ROM)
  assert.equal(c.host.pending, 0)
  assert.equal(c.runtime.start(), true)
  assert.equal(c.runtime.state, 'running')
  assert.equal(c.host.pending, 1)
  assert.equal(c.runtime.start(), true, 'start() while running does nothing')
  assert.equal(c.host.pending, 1)
  assert.deepEqual(c.states(), ['running'])
})

test('one tick per animation frame at 60 Hz, and the canvas shows what the headless host shows', () => {
  const c = make()
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  for (const ticks of [1, 2, 60, 120]) {
    c.host.frames(ticks - c.runtime.stats.ticks)
    assert.equal(c.runtime.stats.ticks, ticks)
    const shot = runCart(HELLO_ROM, { ticks, shots: [ticks] }).shots.get(ticks)
    assert.deepEqual(new Uint8Array(c.canvas.shown), toRGBA(shot.front, shot.palette), `after ${ticks} ticks`)
    assert.equal(rgbaHash(c.canvas.shown), frameHash(shot.front, shot.palette))
  }
  assert.equal(c.frames, 120)
  assert.equal(c.runtime.stats.presented, 120)
  assert.equal(c.runtime.stats.lagTicks, 0)
  assert.equal(c.runtime.stats.dropped, 0)
  assert.equal(c.runtime.stats.fps, 60)
  assert.equal(c.runtime.stats.budget, 500000)
  // hello.lantern uses 956 cycles a tick (clear() is charged 768 extra cycles, 01-machine.md §2)
  assert.ok(c.runtime.stats.cycles > 0 && c.runtime.stats.cycles < 2000)
  assert.ok(c.runtime.stats.peakCycles >= c.runtime.stats.cycles)
})

test('the same machine object for the life of the runtime', () => {
  const c = make()
  const machine = c.runtime.machine
  const stats = c.runtime.stats
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(3)
  c.runtime.load(COUNTER)
  c.runtime.reset()
  assert.equal(c.runtime.machine, machine)
  assert.equal(c.runtime.stats, stats)
})

test('the frame event is one reused object: no allocation per frame', () => {
  const c = make()
  const seen = new Set()
  c.runtime.addEventListener('frame', (e) => seen.add(e))
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(30)
  assert.equal(seen.size, 1)
})

test('after a stall it catches up four ticks and drops the rest', () => {
  const c = make()
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(10)
  assert.equal(c.runtime.stats.ticks, 10)
  c.host.frame(400) // 24 ticks late
  assert.equal(c.runtime.stats.ticks, 14)
  assert.equal(c.runtime.stats.dropped, 20)
  assert.equal(c.frames, 11, 'four ticks, but one frame event and one paint')
  c.host.frames(5)
  assert.equal(c.runtime.stats.ticks, 19)
})

test('pause() freezes, resume() carries on without a burst', () => {
  const c = make()
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(10)
  assert.equal(c.runtime.pause(), true)
  assert.equal(c.runtime.state, 'paused')
  assert.equal(c.runtime.pauseReason, 'user')
  assert.equal(c.host.pending, 0, 'no animation frames are requested while paused')
  assert.equal(c.runtime.pause(), false)
  c.host.time += 5000
  assert.equal(c.runtime.resume(), true)
  assert.equal(c.runtime.state, 'running')
  c.host.frame()
  assert.equal(c.runtime.stats.ticks, 11, 'the five seconds paused are not owed')
  assert.equal(c.runtime.stats.dropped, 0)
  assert.equal(c.runtime.resume(), false)
  assert.deepEqual(c.states(), ['running', 'paused:user', 'running'])
})

test('a hidden tab pauses the console; it resumes when the tab is shown again', () => {
  const c = make()
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(5)
  c.host.setHidden(true)
  assert.equal(c.runtime.state, 'paused')
  assert.equal(c.runtime.pauseReason, 'hidden')
  assert.equal(c.host.pending, 0)
  c.host.time += 60_000
  c.host.setHidden(false)
  assert.equal(c.runtime.state, 'running')
  c.host.frames(2)
  assert.equal(c.runtime.stats.ticks, 7)
  assert.equal(c.runtime.stats.dropped, 0)
  assert.deepEqual(c.states(), ['running', 'paused:hidden', 'running'])
})

test('a console the player paused stays paused when the tab comes back', () => {
  const c = make()
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(5)
  c.runtime.pause()
  c.host.setHidden(true)
  c.host.setHidden(false)
  assert.equal(c.runtime.state, 'paused')
  assert.equal(c.runtime.pauseReason, 'user')
  // And an off console stays off.
  c.runtime.stop()
  c.host.setHidden(true)
  c.host.setHidden(false)
  assert.equal(c.runtime.state, 'off')
})

test('stop() switches off and darkens the screen; start() boots from the beginning', () => {
  const c = make()
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(40)
  c.runtime.stop()
  assert.equal(c.runtime.state, 'off')
  assert.equal(c.host.pending, 0)
  assert.equal(new Set(new Uint32Array(c.canvas.shown.buffer)).size, 1, 'the screen is one flat colour')
  assert.deepEqual([...c.canvas.shown.subarray(0, 4)], [...DEFAULT_PALETTE[0], 255])
  c.runtime.start()
  assert.equal(c.runtime.stats.ticks, 0)
  c.host.frames(7)
  const shot = runCart(HELLO_ROM, { ticks: 7, shots: [7] }).shots.get(7)
  assert.deepEqual(new Uint8Array(c.canvas.shown), toRGBA(shot.front, shot.palette))
  assert.deepEqual(c.states(), ['running', 'off', 'running'])
})

test('reset() reboots: running keeps running, paused stays paused at the start', () => {
  const c = make()
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(50)
  assert.equal(c.runtime.reset(), true)
  assert.equal(c.runtime.state, 'running')
  assert.equal(c.runtime.stats.ticks, 0)
  c.host.frames(3)
  assert.equal(c.runtime.stats.ticks, 3)
  const shot = runCart(HELLO_ROM, { ticks: 3, shots: [3] }).shots.get(3)
  assert.deepEqual(new Uint8Array(c.canvas.shown), toRGBA(shot.front, shot.palette))

  c.runtime.pause()
  c.runtime.reset()
  assert.equal(c.runtime.state, 'paused')
  assert.equal(c.runtime.stats.ticks, 0)
  assert.equal(c.runtime.machine.cpu.cycles, 0)
  assert.equal(c.host.pending, 0)
})

test('load() while running switches off and installs the new ROM', () => {
  const c = make()
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(5)
  c.runtime.load(COUNTER)
  assert.equal(c.runtime.state, 'off')
  assert.equal(c.host.pending, 0)
  assert.equal(c.runtime.machine.rom, COUNTER)
  assert.equal(c.runtime.stats.ticks, 0)
})

test('load() of a malformed ROM throws and the console carries on as it was', () => {
  const c = make()
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(5)
  assert.throws(() => c.runtime.load({ code: new Uint8Array(70000), entries: {} }), /at most 65536/)
  assert.throws(() => c.runtime.load(null), /expected a ROM object/)
  assert.equal(c.runtime.state, 'running')
  assert.equal(c.runtime.machine.rom, HELLO_ROM)
  c.host.frames(5)
  assert.equal(c.runtime.stats.ticks, 10)
})

// ---------------------------------------------------------------------------
// Faults, halts, traces

test('a faulting cart raises fault with machine.fault, after the state change', () => {
  const c = make()
  c.runtime.load(FAULTY)
  c.runtime.start()
  c.host.frames(20)
  assert.equal(c.runtime.state, 'fault')
  assert.equal(c.runtime.stats.ticks, 5)
  assert.equal(c.host.pending, 0, 'the loop stops')
  const [stateEvent, faultEvent] = c.events.slice(-2)
  assert.deepEqual(stateEvent, ['state', { state: 'fault', previous: 'running', reason: null }])
  assert.equal(faultEvent[0], 'fault')
  assert.equal(faultEvent[1], c.runtime.machine.fault)
  assert.equal(faultEvent[1].name, 'DIV_ZERO')
  assert.match(faultEvent[1].message, /division by zero at pc 0x/)
  assert.equal(c.events.filter((e) => e[0] === 'fault').length, 1, 'exactly one fault event')
  // The last good frame stays on screen (clear(4) → colour 4).
  assert.deepEqual([...c.canvas.shown.subarray(0, 3)], DEFAULT_PALETTE[4])
})

test('after a fault: pause and resume do nothing, reset() runs the cart again', () => {
  const c = make()
  c.runtime.load(FAULTY)
  c.runtime.start()
  c.host.frames(10)
  assert.equal(c.runtime.pause(), false)
  assert.equal(c.runtime.resume(), false)
  assert.equal(c.runtime.stepFrame(), false)
  assert.equal(c.runtime.reset(), true)
  assert.equal(c.runtime.state, 'running')
  assert.equal(c.runtime.machine.fault, null)
  c.host.frames(10)
  assert.equal(c.runtime.state, 'fault')
  assert.equal(c.events.filter((e) => e[0] === 'fault').length, 2)
  // start() does the same.
  assert.equal(c.runtime.start(), true)
  assert.equal(c.runtime.state, 'running')
})

test('a program that halts leaves the console halted', () => {
  const { code } = assemble('PUSH8 7\nSYS clear\nHALT')
  const c = make()
  c.runtime.load({ code, entries: { init: 0, update: 0xffff, draw: 0xffff } })
  c.runtime.start()
  c.host.frames(5)
  assert.equal(c.runtime.state, 'halted')
  assert.equal(c.host.pending, 0)
  assert.deepEqual(c.states(), ['running', 'halted'])
  assert.equal(c.runtime.reset(), true)
  assert.equal(c.runtime.state, 'running')
})

test('trace() becomes trace events, in order', () => {
  const c = make()
  c.runtime.load(PADS)
  c.runtime.start()
  c.host.frames(3)
  assert.deepEqual(c.traces(), ['0', '0', '0', '0', '0', '0'])
})

test('a tick that traces without end sends 200 events and one summary', () => {
  const c = make()
  c.runtime.load(CHATTY)
  c.runtime.start()
  c.host.frames(3)
  const traces = c.traces()
  assert.equal(traces.length, 202)
  assert.deepEqual(traces.slice(0, 3), ['0', '1', '2'])
  assert.equal(traces[199], '199')
  assert.match(traces[200], /^\(800 more traces this tick are not shown; machine\.traceLog has them\)$/)
  assert.equal(traces[201], 'three', 'the next tick is heard again')
  assert.equal(c.runtime.machine.traceLog.length, 1001)
})

// ---------------------------------------------------------------------------
// Pads

test('key presses on the canvas change the button bits, and the machine sees them', () => {
  const c = make()
  c.runtime.load(PADS)
  c.runtime.start()
  c.host.frame()
  assert.equal(c.runtime.buttons, 0)
  c.canvas.dispatchEvent(key('keydown', 'ArrowRight'))
  c.canvas.dispatchEvent(key('keydown', 'KeyZ'))
  assert.equal(c.runtime.buttons, BTN.RIGHT | BTN.A)
  c.host.frame()
  c.canvas.dispatchEvent(key('keyup', 'ArrowRight'))
  assert.equal(c.runtime.buttons, BTN.A)
  c.host.frame()
  c.canvas.dispatchEvent(new Event('blur'))
  assert.equal(c.runtime.buttons, 0)
  c.host.frame()
  assert.deepEqual(c.traces(), ['0', '0', String(BTN.RIGHT | BTN.A), '0', String(BTN.A), '0', '0', '0'])
})

test('a key tapped between two ticks is seen by the game for exactly one tick', () => {
  const c = make()
  c.runtime.load(COUNTER)
  c.runtime.start()
  c.host.frames(2)
  for (let i = 0; i < 3; i++) {
    c.canvas.dispatchEvent(key('keydown', 'KeyZ'))
    c.canvas.dispatchEvent(key('keyup', 'KeyZ'))
    c.host.frames(2)
  }
  assert.equal(c.runtime.machine.ram[0x7190], 3, 'three taps, three counts')
})

test('touch buttons merge into pad 1', () => {
  const c = make()
  c.runtime.load(PADS)
  c.runtime.start()
  c.runtime.setTouchButtons(BTN.B | BTN.DOWN)
  c.canvas.dispatchEvent(key('keydown', 'Enter'))
  assert.equal(c.runtime.buttons, BTN.B | BTN.DOWN | BTN.START)
  c.host.frame()
  assert.deepEqual(c.traces(), [String(BTN.B | BTN.DOWN | BTN.START), '0'])
})

test('gamepads: the first plays pad 1, the second pad 2', () => {
  const host = fakeHost()
  const pad = (down) => ({
    connected: true,
    buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: down.includes(i) })),
    axes: [0, 0],
  })
  const before = globalThis.navigator
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { getGamepads: () => [pad([0]), pad([1, 9])] },
  })
  try {
    const runtime = new ConsoleRuntime({ audio: false, storage: false, host })
    const traces = []
    runtime.addEventListener('trace', (e) => traces.push(e.detail))
    runtime.load(PADS)
    runtime.start()
    host.frame()
    assert.deepEqual(traces, [String(BTN.A), String(BTN.B | BTN.START)])
    assert.equal(runtime.buttons, BTN.A)
    assert.equal(runtime.buttons2, BTN.B | BTN.START)
  } finally {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: before })
  }
})

test('keyTarget: false means no keys; another element can be the target', () => {
  const canvas = fakeCanvas()
  const a = make({ canvas, runtime: { keyTarget: false } })
  canvas.dispatchEvent(key('keydown', 'KeyZ'))
  assert.equal(a.runtime.buttons, 0)
  assert.equal(canvas.tabIndex, -1, 'a canvas that takes no keys is not made focusable')

  const wrapper = new EventTarget()
  const canvas2 = fakeCanvas()
  const b = make({ canvas: canvas2, runtime: { keyTarget: wrapper } })
  canvas2.dispatchEvent(key('keydown', 'KeyZ'))
  assert.equal(b.runtime.buttons, 0)
  wrapper.dispatchEvent(key('keydown', 'KeyZ'))
  assert.equal(b.runtime.buttons, BTN.A)
})

test('a demo script plays the game from boot, together with the player', () => {
  const c = make()
  c.runtime.load(PADS, { demo: '1:RIGHT 3:A+2.LEFT 4:-' })
  c.runtime.start()
  c.host.frames(2)
  c.canvas.dispatchEvent(key('keydown', 'ArrowUp'))
  c.host.frames(3)
  const pairs = []
  const traces = c.traces()
  for (let i = 0; i < traces.length; i += 2) pairs.push([Number(traces[i]), Number(traces[i + 1])])
  assert.deepEqual(pairs, [
    [0, 0],
    [BTN.RIGHT, 0],
    [BTN.RIGHT | BTN.UP, 0],
    [BTN.A | BTN.UP, BTN.LEFT],
    [BTN.UP, 0],
  ])
  // A reset plays it again from the top.
  c.canvas.dispatchEvent(key('keyup', 'ArrowUp'))
  c.runtime.reset()
  c.events.length = 0
  c.host.frames(2)
  assert.deepEqual(c.traces(), ['0', '0', String(BTN.RIGHT), '0'])
})

test('setDemo: a broken script is refused and ignored; null stops the demo', () => {
  const c = make()
  c.runtime.load(PADS)
  assert.equal(c.runtime.setDemo('0:JUMP'), false)
  assert.equal(c.runtime.setDemo('0:A'), true)
  c.runtime.start()
  c.host.frame()
  assert.equal(c.runtime.buttons, BTN.A)
  assert.equal(c.runtime.setDemo(null), true)
  assert.equal(c.runtime.buttons, 0)
  c.host.frame()
  assert.deepEqual(c.traces(), [String(BTN.A), '0', '0', '0'])
})

// ---------------------------------------------------------------------------
// Battery

test('SAVE bytes are written under lantern.save.<saveKey> when they change', () => {
  const c = make()
  c.runtime.load(COUNTER, { saveKey: 'counter' })
  c.runtime.start()
  c.host.frames(40)
  assert.equal(c.store.writes, 0, 'nothing changed, nothing written')
  c.canvas.dispatchEvent(key('keydown', 'KeyZ'))
  c.host.frame()
  assert.equal(c.store.writes, 1)
  assert.deepEqual([...c.store.map.keys()], ['lantern.save.counter'])
  assert.equal(c.store.map.get('lantern.save.counter'), '"01000000' + '00'.repeat(60) + '"')
})

test('a save is restored on load, and survives a new console', () => {
  const c = make()
  c.runtime.load(COUNTER, { saveKey: 'counter' })
  c.runtime.start()
  for (let i = 0; i < 3; i++) {
    c.canvas.dispatchEvent(key('keydown', 'KeyZ'))
    c.host.frame()
    c.canvas.dispatchEvent(key('keyup', 'KeyZ'))
    c.host.frame()
  }
  c.runtime.stop()

  const d = make()
  d.store.map.set('lantern.save.counter', c.store.map.get('lantern.save.counter'))
  d.runtime.load(COUNTER, { saveKey: 'counter' })
  assert.equal(d.runtime.machine.ram[0x7190], 3)
  d.runtime.start()
  d.host.frames(2)
  // The cart read the slot in init and prints it: same screen as a headless run with that save.
  const save = new Uint8Array(64)
  save[0] = 3
  const shot = runCart(COUNTER, { ticks: 2, save, shots: [2] }).shots.get(2)
  assert.deepEqual(new Uint8Array(d.canvas.shown), toRGBA(shot.front, shot.palette))
  assert.equal(d.store.writes, 0, 'restoring is not a change')
})

test('a cart that saves every frame is written at most twice a second, and on pause', () => {
  const busy = rom(cartText(`var n = 0\nfn update() { n += 1; save(3, n) }`))
  const c = make()
  c.runtime.load(busy, { saveKey: 'busy' })
  c.runtime.start()
  c.host.frames(120)
  assert.ok(c.store.writes >= 3 && c.store.writes <= 4, `${c.store.writes} writes in two seconds`)
  c.host.frames(7)
  const before = c.store.writes
  c.runtime.pause()
  assert.equal(c.store.writes, before + 1, 'pausing writes what is pending')
  const stored = JSON.parse(c.store.map.get('lantern.save.busy'))
  assert.equal(parseInt(stored.slice(24, 26), 16), 127, 'slot 3 holds the count of the last tick')
  c.runtime.pause()
  c.runtime.stop()
  assert.equal(c.store.writes, before + 1, 'nothing new, nothing written')
})

test('pending saves are written when the tab is hidden, the page goes away, or the console stops', () => {
  const busy = rom(cartText(`var n = 0\nfn update() { n += 1; save(0, n) }`))
  for (const leave of ['hidden', 'pagehide', 'stop', 'load', 'reset', 'destroy']) {
    const c = make()
    c.runtime.load(busy, { saveKey: 'k' })
    c.runtime.start()
    c.host.frames(40)
    const before = c.store.writes
    if (leave === 'hidden') c.host.setHidden(true)
    else if (leave === 'pagehide') c.host.window.dispatchEvent(new Event('pagehide'))
    else if (leave === 'load') c.runtime.load(HELLO_ROM)
    else c.runtime[leave]()
    assert.equal(c.store.writes, before + 1, leave)
    assert.equal(parseInt(JSON.parse(c.store.map.get('lantern.save.k')).slice(0, 2), 16), 40, leave)
  }
})

test('reset() keeps the SAVE bytes; a cart without a save key writes nothing', () => {
  const c = make()
  c.runtime.load(COUNTER)
  c.runtime.start()
  c.canvas.dispatchEvent(key('keydown', 'KeyZ'))
  c.host.frames(2)
  c.runtime.reset()
  assert.equal(c.runtime.machine.ram[0x7190], 1)
  c.runtime.stop()
  assert.equal(c.store.writes, 0)
  assert.equal(c.store.map.size, 0)
})

test('loading another cart does not leak the previous cart\'s save', () => {
  const c = make()
  c.runtime.load(COUNTER, { saveKey: 'one' })
  c.runtime.start()
  c.canvas.dispatchEvent(key('keydown', 'KeyZ'))
  c.host.frames(2)
  c.runtime.load(COUNTER, { saveKey: 'two' })
  assert.equal(c.runtime.machine.ram[0x7190], 0)
  c.runtime.load(COUNTER, { saveKey: 'one' })
  assert.equal(c.runtime.machine.ram[0x7190], 1)
})

test('storage that throws on every access never disturbs the game', () => {
  const boom = () => {
    throw new DOMException('insecure', 'SecurityError')
  }
  const c = make({ runtime: { storage: safeStorage({ getItem: boom, setItem: boom, removeItem: boom }) } })
  c.runtime.load(COUNTER, { saveKey: 'counter' })
  c.runtime.start()
  c.canvas.dispatchEvent(key('keydown', 'KeyZ'))
  c.host.frames(40)
  c.runtime.stop()
  assert.equal(c.runtime.machine.ram[0x7190], 1)
  // The page's memory still carries the save to the next load.
  c.runtime.load(COUNTER, { saveKey: 'counter' })
  assert.equal(c.runtime.machine.ram[0x7190], 1)
})

test('storage: false keeps nothing', () => {
  const c = make({ runtime: { storage: false } })
  c.runtime.load(COUNTER, { saveKey: 'counter' })
  c.runtime.start()
  c.canvas.dispatchEvent(key('keydown', 'KeyZ'))
  c.host.frames(40)
  c.runtime.load(COUNTER, { saveKey: 'counter' })
  assert.equal(c.runtime.machine.ram[0x7190], 0)
})

// ---------------------------------------------------------------------------
// Sound

test('no AudioContext until a user gesture; then one chunk of sound per tick', () => {
  const c = make()
  c.host.navigator = { userActivation: { isActive: false } }
  const runtime = new ConsoleRuntime({ audio: c.audio, storage: false, host: c.host })
  runtime.load(HELLO_ROM)
  runtime.start()
  c.host.frames(10)
  assert.equal(c.audio.state, 'none', 'start() outside a gesture must not create the context')
  assert.equal(c.ctx.started.length, 0)

  c.host.document.dispatchEvent(new Event('pointerdown'))
  assert.equal(c.audio.state, 'running')
  c.host.frames(30)
  assert.equal(c.ctx.started.length, 30)
  assert.equal(c.ctx.started[0].frames, 800)
  for (let i = 1; i < 30; i++) {
    assert.ok(Math.abs(c.ctx.started[i].when - c.ctx.started[i - 1].end) < 1e-9, 'back to back')
  }
  const loudest = Math.max(...c.ctx.started.flatMap((s) => [...s.samples]).map(Math.abs))
  assert.ok(loudest > 0.01, 'hello.lantern plays music: the chunks are not silence')
})

test('start() inside a gesture unlocks the sound at once', () => {
  const c = make()
  c.host.navigator = { userActivation: { isActive: true } }
  const runtime = new ConsoleRuntime({ audio: c.audio, storage: false, host: c.host })
  runtime.load(HELLO_ROM)
  runtime.start()
  assert.equal(c.audio.state, 'running')
  c.host.frames(3)
  assert.equal(c.ctx.started.length, 3)
})

test('a key press also counts as the gesture; gestures while off do nothing', () => {
  const c = make()
  c.host.navigator = { userActivation: { isActive: false } }
  const runtime = new ConsoleRuntime({ audio: c.audio, storage: false, host: c.host })
  runtime.load(HELLO_ROM)
  c.host.document.dispatchEvent(new Event('pointerdown'))
  assert.equal(c.audio.state, 'none', 'the console is off: no reason to make sound yet')
  runtime.start()
  c.host.document.dispatchEvent(new Event('keydown'))
  assert.equal(c.audio.state, 'running')
})

test('the sound is what the headless host records', () => {
  const c = make()
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(60)
  const heard = c.ctx.started.flatMap((s) => [...s.samples])
  const recorded = runCart(HELLO_ROM, { ticks: 60, sampleRate: 48000 }).audio
  assert.equal(heard.length, recorded.length)
  assert.deepEqual(Float32Array.from(heard), recorded)
})

test('volume and muted reach the output; a muted console renders nothing', () => {
  const c = make()
  c.runtime.volume = 0.4
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  assert.equal(c.ctx.gains[0].gain.value, 0.4)
  c.host.frames(5)
  assert.equal(c.ctx.started.length, 5)
  c.runtime.muted = true
  assert.equal(c.runtime.muted, true)
  assert.equal(c.ctx.gains[0].gain.value, 0)
  c.host.frames(5)
  assert.equal(c.ctx.started.length, 5)
  c.runtime.muted = false
  c.runtime.volume = 7
  assert.equal(c.runtime.volume, 1)
  assert.equal(c.ctx.gains[0].gain.value, 1)
  c.host.frames(2)
  assert.equal(c.ctx.started.length, 7)
})

test('a browser that refuses audio in every way leaves a silent, working console', () => {
  const host = fakeHost()
  const audio = new AudioOut({
    createContext: () => {
      throw new DOMException('no audio for you', 'NotSupportedError')
    },
  })
  const runtime = new ConsoleRuntime({ audio, storage: false, host })
  runtime.load(HELLO_ROM)
  runtime.start()
  host.document.dispatchEvent(new Event('pointerdown'))
  host.frames(10)
  assert.equal(runtime.state, 'running')
  assert.equal(runtime.stats.ticks, 10)
  assert.equal(audio.state, 'failed')
})

test('audio: false makes a silent console that never touches Web Audio', () => {
  const host = fakeHost()
  const runtime = new ConsoleRuntime({ audio: false, storage: false, host })
  assert.equal(runtime.audio, null)
  runtime.volume = 0.5
  runtime.muted = true
  runtime.load(HELLO_ROM)
  runtime.start()
  host.document.dispatchEvent(new Event('pointerdown'))
  host.frames(5)
  assert.equal(runtime.stats.ticks, 5)
  assert.equal(runtime.volume, 0.5)
})

// ---------------------------------------------------------------------------
// Statistics

test('a game too slow for one tick shows as lag ticks and half the frame rate', () => {
  const c = make()
  c.runtime.load(SLOW)
  c.runtime.start()
  c.host.frames(120)
  const stats = c.runtime.stats
  assert.equal(stats.ticks, 120)
  assert.equal(stats.presented, 60)
  assert.equal(stats.lagTicks, 60)
  assert.ok(stats.fps >= 29 && stats.fps <= 32, `fps ${stats.fps}: half a second holds 15 or 16 of its frames`)
  assert.equal(stats.peakCycles, 500000)
  assert.equal(c.frames, 60)
})

test('tickMs measures the host time of a tick with the host clock', () => {
  const host = fakeHost()
  // Every look at the clock is 2 ms after the previous one: a tick takes 2 ms.
  let looks = 0
  host.now = () => host.time + looks++ * 2
  const c = make({ host })
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(120)
  assert.ok(Math.abs(c.runtime.stats.tickMs - 2) < 0.01, `tickMs ${c.runtime.stats.tickMs}`)
  assert.equal(c.runtime.stats.peakTickMs, 2)
})

// ---------------------------------------------------------------------------
// Debugging

function addressOf(romObject, name) {
  return romObject.debug.functions.find((f) => f.name === name).addr
}

test('a breakpoint pauses the console with reason breakpoint, before the instruction', () => {
  const c = make()
  c.runtime.load(COUNTER)
  const update = addressOf(COUNTER, 'update')
  c.runtime.machine.breakpoints.add(update)
  c.runtime.start()
  c.host.frames(3)
  assert.equal(c.runtime.state, 'paused')
  assert.equal(c.runtime.pauseReason, 'breakpoint')
  assert.equal(c.runtime.machine.cpu.pc, update)
  assert.equal(c.runtime.stats.ticks, 1)
  assert.equal(c.host.pending, 0)
  assert.deepEqual(c.states(), ['running', 'paused:breakpoint'])
})

test('resume() runs on to the next time the breakpoint is reached', () => {
  const c = make()
  c.runtime.load(COUNTER)
  const update = addressOf(COUNTER, 'update')
  c.runtime.machine.breakpoints.add(update)
  c.runtime.start()
  c.host.frames(2)
  assert.equal(c.runtime.stats.presented, 0)
  c.runtime.resume()
  assert.equal(c.runtime.state, 'running')
  c.host.frames(3)
  assert.equal(c.runtime.state, 'paused')
  assert.equal(c.runtime.pauseReason, 'breakpoint')
  assert.equal(c.runtime.machine.cpu.pc, update)
  assert.equal(c.runtime.stats.presented, 1, 'exactly one frame ran in between')
  // Without the breakpoint it runs freely again.
  c.runtime.machine.breakpoints.clear()
  c.runtime.resume()
  c.host.frames(10)
  assert.equal(c.runtime.state, 'running')
  assert.equal(c.runtime.stats.presented, 11)
})

test('stepInstruction() executes one instruction at a time', () => {
  const c = make()
  c.runtime.load(COUNTER)
  const update = addressOf(COUNTER, 'update')
  c.runtime.machine.breakpoints.add(update)
  c.runtime.start()
  c.host.frame()
  const cpu = c.runtime.machine.cpu
  const cycles = cpu.cycles
  assert.equal(c.runtime.stepInstruction(), true)
  assert.equal(cpu.cycles, cycles + 1)
  assert.notEqual(cpu.pc, update)
  assert.equal(c.runtime.state, 'paused')
  assert.equal(c.runtime.pauseReason, 'step')
  assert.equal(c.runtime.stepInstruction(), true)
  assert.equal(cpu.cycles, cycles + 2)
  assert.equal(c.host.pending, 0)
})

test('stepping through a whole frame shows it the moment it is complete', () => {
  const c = make()
  c.runtime.load(COUNTER)
  c.runtime.machine.breakpoints.add(addressOf(COUNTER, 'update'))
  c.runtime.start()
  c.host.frame()
  assert.equal(c.frames, 0)
  let steps = 0
  while (c.frames === 0 && steps < 10_000) {
    c.runtime.stepInstruction()
    steps++
  }
  assert.ok(steps > 5 && steps < 2000, `${steps} steps to finish the frame`)
  assert.equal(c.runtime.stats.presented, 1)
  assert.deepEqual([...c.canvas.shown.subarray(0, 3)], DEFAULT_PALETTE[1], 'clear(1) is on screen')
})

test('stepping onto a breakpoint and resuming does not stick on it', () => {
  const c = make()
  c.runtime.load(COUNTER)
  // The second instruction of update (a step that enters a function also executes its
  // first instruction, so the machine never rests on the first).
  const inside = disassemble(COUNTER.code).find((i) => i.pc > addressOf(COUNTER, 'update')).pc
  c.runtime.start()
  c.host.frames(2)
  c.runtime.pause()
  let guard = 0
  while (c.runtime.machine.cpu.pc !== inside && guard++ < 10_000) c.runtime.stepInstruction()
  assert.equal(c.runtime.machine.cpu.pc, inside)
  c.runtime.machine.breakpoints.add(inside)
  const presented = c.runtime.stats.presented
  c.runtime.resume()
  c.host.frames(3)
  assert.equal(c.runtime.state, 'paused')
  assert.equal(c.runtime.pauseReason, 'breakpoint')
  assert.equal(c.runtime.machine.cpu.pc, inside)
  assert.equal(c.runtime.stats.presented, presented + 1, 'it ran one whole frame before stopping there again')
})

test('stepFrame() runs exactly one frame while paused', () => {
  const c = make()
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(10)
  c.runtime.pause()
  const framesBefore = c.frames
  assert.equal(c.runtime.stepFrame(), true)
  assert.equal(c.runtime.stats.ticks, 11)
  assert.equal(c.runtime.state, 'paused')
  assert.equal(c.runtime.pauseReason, 'step')
  assert.equal(c.frames, framesBefore + 1)
  const shot = runCart(HELLO_ROM, { ticks: 11, shots: [11] }).shots.get(11)
  assert.deepEqual(new Uint8Array(c.canvas.shown), toRGBA(shot.front, shot.palette))
  assert.equal(c.host.pending, 0)
  assert.equal(c.ctx.started.length, 10, 'single steps make no sound')
})

test('stepFrame() gives a slow game the ticks it needs to finish its frame', () => {
  const c = make()
  c.runtime.load(SLOW)
  c.runtime.start()
  c.host.frames(2)
  c.runtime.pause()
  assert.equal(c.runtime.stepFrame(), true)
  assert.equal(c.runtime.stats.ticks, 4)
  assert.equal(c.runtime.stats.presented, 2)
})

test('stepFrame() gives up on a game stuck in a loop after 16 ticks', () => {
  const c = make()
  c.runtime.load(STUCK)
  c.runtime.start()
  c.host.frame()
  c.runtime.pause()
  assert.equal(c.runtime.stepFrame(), false)
  assert.equal(c.runtime.stats.ticks, 17)
  assert.equal(c.runtime.state, 'paused')
})

test('stepFrame() stops at a breakpoint, and steps over the one it stands on', () => {
  const c = make()
  c.runtime.load(COUNTER)
  const update = addressOf(COUNTER, 'update')
  const draw = addressOf(COUNTER, 'draw')
  c.runtime.machine.breakpoints.add(update)
  c.runtime.start()
  c.host.frame()
  assert.equal(c.runtime.machine.cpu.pc, update)
  // From the breakpoint: one frame is finished, then the breakpoint is reached again.
  assert.equal(c.runtime.stepFrame(), true)
  assert.equal(c.runtime.stats.presented, 1)
  assert.equal(c.runtime.pauseReason, 'step')
  c.runtime.machine.breakpoints.add(draw)
  c.runtime.stepFrame()
  assert.equal(c.runtime.pauseReason, 'breakpoint')
  assert.equal(c.runtime.machine.cpu.pc, update)
  c.runtime.stepFrame()
  assert.equal(c.runtime.machine.cpu.pc, draw)
  assert.equal(c.runtime.stats.presented, 1)
})

test('a fault while stepping raises fault', () => {
  const c = make()
  c.runtime.load(FAULTY)
  c.runtime.start()
  c.host.frames(3)
  c.runtime.pause()
  assert.equal(c.runtime.stepFrame(), true)
  assert.equal(c.runtime.stepFrame(), false)
  assert.equal(c.runtime.state, 'fault')
  assert.equal(c.events.at(-1)[0], 'fault')

  const d = make()
  d.runtime.load(FAULTY)
  d.runtime.start()
  d.host.frames(4)
  d.runtime.pause()
  let guard = 0
  while (d.runtime.state === 'paused' && guard++ < 10_000) d.runtime.stepInstruction()
  assert.equal(d.runtime.state, 'fault')
  assert.equal(d.events.at(-1)[1].name, 'DIV_ZERO')
  assert.equal(d.runtime.stepInstruction(), false)
})

test('a paused console can be reset and stepped from the very first instruction', () => {
  const c = make()
  c.runtime.load(COUNTER)
  c.runtime.start()
  c.host.frames(5)
  c.runtime.pause()
  c.runtime.reset()
  assert.equal(c.runtime.machine.cpu.cycles, 0)
  assert.equal(c.runtime.stepInstruction(), true)
  assert.equal(c.runtime.machine.cpu.cycles, 1)
  assert.equal(c.runtime.machine.cpu.pc > addressOf(COUNTER, 'init'), true)
})

// ---------------------------------------------------------------------------
// Screen

test('averageColor() is the mean colour of the frame on screen', () => {
  const c = make()
  c.runtime.load(FAULTY)
  c.runtime.start()
  c.host.frames(3)
  assert.deepEqual(c.runtime.averageColor(), DEFAULT_PALETTE[3])
  const mine = [0, 0, 0]
  assert.equal(c.runtime.averageColor(mine), mine)
  assert.deepEqual(mine, DEFAULT_PALETTE[3])
  c.host.frame()
  assert.deepEqual(c.runtime.averageColor(), DEFAULT_PALETTE[4])
  c.runtime.stop()
  assert.deepEqual(c.runtime.averageColor(), DEFAULT_PALETTE[0])
})

test('screenshot() is a new 192 × 128 canvas with the frame on screen', () => {
  const c = make()
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(30)
  const shot = c.runtime.screenshot()
  assert.notEqual(shot, c.canvas)
  assert.equal(shot.width, 192)
  assert.equal(shot.height, 128)
  assert.deepEqual(shot.shown, c.canvas.shown)
  // It is a snapshot: the console moves on, the screenshot does not.
  const copy = shot.shown.slice()
  c.host.frames(30)
  assert.deepEqual(shot.shown, copy)
  assert.notDeepEqual(c.canvas.shown, copy)
})

test('framePixels and framePalette describe the frame on screen', () => {
  const c = make()
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(12)
  const shot = runCart(HELLO_ROM, { ticks: 12, shots: [12] }).shots.get(12)
  assert.deepEqual(c.runtime.framePixels, shot.front)
  assert.deepEqual(c.runtime.framePalette, shot.palette)
})

test('a console with no canvas runs all the same', () => {
  const c = make({ canvas: null })
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(60)
  assert.equal(c.runtime.stats.presented, 60)
  assert.equal(c.frames, 60)
  const shot = runCart(HELLO_ROM, { ticks: 60, shots: [60] }).shots.get(60)
  assert.equal(frameHash(c.runtime.framePixels, c.runtime.framePalette), frameHash(shot.front, shot.palette))
})

test('a canvas that gives no 2D context is tolerated', () => {
  const canvas = fakeCanvas()
  canvas.getContext = () => null
  const c = make({ canvas })
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(3)
  assert.equal(c.runtime.stats.presented, 3)
})

// ---------------------------------------------------------------------------
// Leaving

test('destroy() stops everything and lets go of the page', () => {
  const c = make()
  c.runtime.load(PADS)
  c.runtime.start()
  c.host.frames(3)
  c.runtime.destroy()
  assert.equal(c.runtime.state, 'off')
  assert.equal(c.host.pending, 0)
  assert.equal(c.ctx.gains[0].connectedTo, null)
  c.canvas.dispatchEvent(key('keydown', 'KeyZ'))
  assert.equal(c.runtime.buttons, 0)
  c.host.setHidden(true)
  c.host.setHidden(false)
  c.host.document.dispatchEvent(new Event('pointerdown'))
  assert.equal(c.runtime.start(), false)
  assert.equal(c.runtime.state, 'off')
  c.runtime.destroy()
})

test('a listener that throws does not stop the console', async () => {
  const c = make()
  // Node reports an exception in an event listener as an uncaught exception, later.
  const errors = []
  const onError = (err) => errors.push(err)
  const others = process.listeners('uncaughtException')
  process.removeAllListeners('uncaughtException')
  process.on('uncaughtException', onError)
  try {
    for (const type of ['frame', 'state', 'trace']) {
      c.runtime.addEventListener(type, () => {
        throw new Error('listener bug')
      })
    }
    c.runtime.load(PADS)
    c.runtime.start()
    c.host.frames(5)
    assert.equal(c.runtime.stats.ticks, 5)
    assert.equal(c.runtime.state, 'running')
    assert.equal(c.frames, 5)
    await new Promise((resolve) => setImmediate(resolve))
    assert.ok(errors.length >= 5 && errors.every((e) => e.message === 'listener bug'))
  } finally {
    process.off('uncaughtException', onError)
    for (const listener of others) process.on('uncaughtException', listener)
  }
})

test('a listener may pause and step from inside a frame event', () => {
  const c = make()
  let stepped = false
  c.runtime.addEventListener('frame', () => {
    if (stepped) return
    stepped = true
    c.runtime.pause()
    c.runtime.stepFrame()
  })
  c.runtime.load(HELLO_ROM)
  c.runtime.start()
  c.host.frames(3)
  assert.equal(c.runtime.state, 'paused')
  assert.equal(c.runtime.stats.ticks, 2)
  assert.equal(c.frames, 2)
})
