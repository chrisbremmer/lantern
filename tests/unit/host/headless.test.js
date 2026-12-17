import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runCart, toRGBA, toRom, CartBuildError } from '../../../src/host/headless.js'
import { parseCart } from '../../../src/cart/text.js'
import { buildCart } from '../../../src/cart/build.js'
import { encodeRom } from '../../../src/cart/rom.js'
import { DEFAULT_PALETTE } from '../../../src/spec/memory.js'
import { HELLO, cartWith, at } from './kit.js'

const LANTERN = 6, FLAME = 7, PLUM = 1

test('hello.lantern runs for 120 ticks and shows the lantern and the word', () => {
  const r = runCart(HELLO, { ticks: 120, shots: [120] })
  assert.equal(r.fault, null)
  assert.equal(r.faultTick, -1)
  assert.equal(r.ticks, 120)
  assert.equal(r.presentedFrames, 120)
  assert.equal(r.machine.state, 'running')
  assert.deepEqual(r.traces, [])
  const { front, palette } = r.shots.get(120)
  assert.equal(front.length, 192 * 128)
  assert.equal(palette.length, 48)
  assert.deepEqual([...palette], DEFAULT_PALETTE.flat())
  // background
  assert.equal(at(front, 0, 0), PLUM)
  assert.equal(at(front, 191, 127), PLUM)
  // after 120 updates t = 120, sin(1 turn) = 0, so the sprite is at (92, 56)
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map((x) => at(front, 92 + x, 56)), [1, 1, 6, 6, 6, 6, 1, 1])
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map((x) => at(front, 92 + x, 58)), [1, 6, 7, 7, 7, 7, 6, 1])
  assert.equal(at(front, 95, 59), LANTERN)
  assert.equal(at(front, 93, 59), FLAME)
  // "LANTERN" is printed at (75, 100) in colour 6: seven 6 × 8 cells
  let textPixels = 0
  for (let y = 100; y < 108; y++) for (let x = 75; x < 75 + 42; x++) if (at(front, x, y) === LANTERN) textPixels++
  assert.ok(textPixels > 60, `expected text pixels, found ${textPixels}`)
  // the L's vertical stroke: one column lit down the cell
  let column = 0
  for (let y = 100; y < 107; y++) if (at(front, 75, y) === LANTERN || at(front, 76, y) === LANTERN) column++
  assert.ok(column >= 6)
})

test('accepts cart text, a cart object, a ROM object and .rom bytes alike', () => {
  const cart = parseCart(HELLO).cart
  const rom = buildCart(HELLO).rom
  const bytes = encodeRom(rom)
  const fronts = [HELLO, cart, rom, bytes].map((source) => {
    const r = runCart(source, { ticks: 30, shots: [30] })
    assert.equal(r.fault, null)
    assert.equal(r.presentedFrames, 30)
    return r.shots.get(30).front
  })
  for (const f of fronts.slice(1)) assert.deepEqual(f, fronts[0])
  assert.equal(runCart(rom, { ticks: 1 }).rom, rom)
})

test('defaults: 60 ticks, no input, no shots, no audio', () => {
  const r = runCart(HELLO)
  assert.equal(r.ticks, 60)
  assert.equal(r.presentedFrames, 60)
  assert.equal(r.shots.size, 0)
  assert.equal(r.audio, null)
})

// 07-interfaces §8: runCart → { machine, presentedFrames, shots: Map, fault, traces }.
test('the result has every field the interface names, also with no options at all', () => {
  for (const r of [runCart(HELLO), runCart(HELLO, undefined), runCart(HELLO, null), runCart(HELLO, {})]) {
    assert.equal(r.machine.constructor.name, 'Machine')
    assert.equal(r.presentedFrames, 60)
    assert.ok(r.shots instanceof Map)
    assert.equal(r.fault, null)
    assert.deepEqual(r.traces, [])
    assert.equal(r.machine.front.length, 192 * 128)
  }
})

test('shots that the run never reaches, or that are not tick counts, are simply absent', () => {
  const r = runCart(HELLO, { ticks: 3, shots: [2, 3, 4, 99, -1, 1.5] })
  assert.deepEqual([...r.shots.keys()], [2, 3])
  // each entry is { front, palette } with the sizes toRGBA expects
  assert.equal(r.shots.get(3).front.length, 192 * 128)
  assert.equal(r.shots.get(3).palette.length, 48)
})

test('shot n is the screen after n ticks; 0 is the blank screen at boot', () => {
  const code = `
var n = 0
fn update() { n += 1 }
fn draw() { clear(0); plot(n, 0, 5) }`
  const r = runCart(cartWith(code), { ticks: 10, shots: [0, 1, 2, 10, 11, 50] })
  assert.deepEqual([...r.shots.keys()], [0, 1, 2, 10])
  assert.ok(r.shots.get(0).front.every((c) => c === 0))
  for (const n of [1, 2, 10]) {
    const front = r.shots.get(n).front
    assert.equal(at(front, n, 0), 5, `shot ${n}`)
    assert.equal(front.filter((c) => c === 5).length, 1, `shot ${n}`)
  }
})

test('shots are snapshots, not views of the live screen', () => {
  const code = `
var n = 0
fn update() { n += 1 }
fn draw() { clear(n & 15) }`
  const r = runCart(cartWith(code), { ticks: 6, shots: [2, 4] })
  assert.ok(r.shots.get(2).front.every((c) => c === 2))
  assert.ok(r.shots.get(4).front.every((c) => c === 4))
  assert.ok(r.machine.front.every((c) => c === 6))
  assert.notEqual(r.shots.get(2).front, r.machine.front)
})

test('a shot captures the palette that was presented', () => {
  const code = `fn draw() { clear(3); palette(3, 10, 20, 30) }`
  const r = runCart(cartWith(code), { ticks: 2, shots: [2] })
  const { front, palette } = r.shots.get(2)
  assert.deepEqual([...palette.subarray(9, 12)], [10, 20, 30])
  assert.deepEqual([...toRGBA(front, palette).subarray(0, 4)], [10, 20, 30, 255])
})

const INPUT_CODE = `
fn update() {
  if pressed(BTN_A) { trace("A") }
  if held(BTN_RIGHT) { trace(frame()) }
  if held(BTN_LEFT, 1) { trace("P2") }
}`

test('an input script drives the buttons tick by tick', () => {
  const r = runCart(cartWith(INPUT_CODE), { ticks: 12, input: '0:- 3:RIGHT 5:A 7:A+2.LEFT 8:-' })
  // RIGHT is held on ticks 3 and 4; A goes down on tick 5 and stays down (one press); pad 2 on tick 7
  assert.deepEqual(r.traces, ['3', '4', 'A', 'P2'])
})

test('input can be a function of the tick', () => {
  const seen = []
  const r = runCart(cartWith(INPUT_CODE), {
    ticks: 6,
    input: (tick) => {
      seen.push(tick)
      return tick % 2 === 0 ? [16, 0] : [0, 1]
    },
  })
  assert.deepEqual(seen, [0, 1, 2, 3, 4, 5])
  assert.deepEqual(r.traces, ['A', 'P2', 'A', 'P2', 'A', 'P2'])
})

test('a bad input script or a bad input type is refused before running', () => {
  assert.throws(() => runCart(HELLO, { input: '0:FIRE' }), /unknown button "FIRE"/)
  assert.throws(() => runCart(HELLO, { input: 42 }), /input must be/)
  assert.throws(() => runCart(HELLO, { ticks: -1 }), /ticks must be/)
  assert.throws(() => runCart(HELLO, { ticks: 1.5 }), /ticks must be/)
})

test('the seed decides the random numbers; the same seed repeats them', () => {
  const code = `fn init() { trace(rnd(100000)); trace(rnd(100000)) }`
  const a = runCart(cartWith(code), { ticks: 1, seed: 1234 }).traces
  const b = runCart(cartWith(code), { ticks: 1, seed: 1234 }).traces
  const c = runCart(cartWith(code), { ticks: 1, seed: 99 }).traces
  const d = runCart(cartWith(code), { ticks: 1 }).traces
  const e = runCart(cartWith(code), { ticks: 1, seed: 0x6c616e74 }).traces
  assert.equal(a.length, 2)
  assert.deepEqual(a, b)
  assert.notDeepEqual(a, c)
  assert.deepEqual(d, e, 'the default seed is 0x6C616E74')
})

test('save memory goes in through opts.save and can be read back from RAM', () => {
  const code = `fn init() { trace(load(0)); save(1, 7) }`
  const save = new Uint8Array(64)
  save[0] = 42
  const r = runCart(cartWith(code), { ticks: 1, save })
  assert.deepEqual(r.traces, ['42'])
  assert.deepEqual([...r.machine.ram.subarray(0x7190, 0x7198)], [42, 0, 0, 0, 7, 0, 0, 0])
})

test('onTick is called after every tick with the machine and the 0-based tick', () => {
  const code = `
var n = 0
fn update() { n += 1 }`
  const calls = []
  const r = runCart(cartWith(code), {
    ticks: 4,
    onTick: (machine, tick) => calls.push([tick, machine.ram[0x8000], machine === undefined]),
  })
  assert.deepEqual(calls, [[0, 1, false], [1, 2, false], [2, 3, false], [3, 4, false]])
  assert.equal(r.machine.ram[0x8000], 4)
})

test('a fault stops the program; the tick and the traces before it are reported', () => {
  const code = `
var d = 3
fn update() {
  d -= 1
  trace(10 / d)
}`
  const r = runCart(cartWith(code), { ticks: 10, shots: [10] })
  assert.equal(r.machine.state, 'fault')
  assert.equal(r.fault.name, 'DIV_ZERO')
  assert.equal(r.fault.code, 5)
  assert.equal(r.faultTick, 2)
  assert.deepEqual(r.traces, ['5', '10'])
  assert.equal(r.presentedFrames, 2)
  assert.equal(r.ticks, 10)
  assert.ok(r.shots.has(10), 'shots after the fault still show the last frame')
})

test('a slow game presents fewer frames than ticks', () => {
  const code = `
var x = 0
fn update() {
  let i = 0
  while i < 60000 { x += i; i += 1 }
}`
  const r = runCart(cartWith(code), { ticks: 20 })
  assert.equal(r.fault, null)
  assert.ok(r.presentedFrames > 0 && r.presentedFrames < 20, `presented ${r.presentedFrames} of 20`)
})

test('a cart that does not build throws CartBuildError with the diagnostics', () => {
  assert.throws(
    () => runCart(cartWith('fn update() { nope() }')),
    (err) => {
      assert.ok(err instanceof CartBuildError)
      assert.equal(err.name, 'CartBuildError')
      assert.equal(err.errors.length, 1)
      assert.equal(err.errors[0].code, 'E_UNDEFINED')
      assert.match(err.message, /does not build/)
      assert.match(err.message, /E_UNDEFINED/)
      assert.match(err.message, /nope/)
      return true
    }
  )
  assert.throws(() => runCart('not a cart'), CartBuildError)
})

test('things that are not a game are refused', () => {
  assert.throws(() => runCart(42), TypeError)
  assert.throws(() => runCart(null), TypeError)
  assert.throws(() => runCart({}), /cart text, a cart object/)
  assert.throws(() => toRom(new Uint8Array([1, 2, 3, 4])), Error)
})

test('sound is recorded at sampleRate / 60 samples per tick', () => {
  const r = runCart(HELLO, { ticks: 90, sampleRate: 44100 })
  assert.ok(r.audio instanceof Float32Array)
  assert.equal(r.audio.length, 90 * 735)
  let peak = 0
  for (const s of r.audio) peak = Math.max(peak, Math.abs(s))
  assert.ok(peak > 0.01, 'the song should be audible')
  assert.ok(peak <= 1)
  // the music starts with the first tick, so the first tenth of a second is not silent
  assert.ok(r.audio.subarray(0, 4410).some((s) => s !== 0))
  // a rate that 60 does not divide loses no samples
  assert.equal(runCart(HELLO, { ticks: 7, sampleRate: 22050 }).audio.length, Math.floor((7 * 22050) / 60))
  assert.equal(runCart(HELLO, { ticks: 60, sampleRate: 8000 }).audio.length, 8000)
  assert.throws(() => runCart(HELLO, { sampleRate: 0 }), /sampleRate/)
})

test('a silent cart records silence', () => {
  const r = runCart(cartWith('fn draw() { clear(2) }'), { ticks: 10, sampleRate: 44100 })
  assert.ok(r.audio.every((s) => s === 0))
})

test('runs are deterministic: same cart, seed and input, same pixels and memory', () => {
  const opts = { ticks: 200, input: '0:- 20:A 21:- 100:A', seed: 7, shots: [50, 200] }
  const a = runCart(HELLO, opts)
  const b = runCart(HELLO, opts)
  assert.deepEqual(a.shots.get(50), b.shots.get(50))
  assert.deepEqual(a.shots.get(200), b.shots.get(200))
  assert.deepEqual(a.machine.ram, b.machine.ram)
})

test('toRGBA maps colour indices through the palette', () => {
  const front = new Uint8Array(192 * 128)
  front[0] = 6
  front[1] = 15
  front[192] = 1
  front[192 * 128 - 1] = 8
  const rgba = toRGBA(front, Uint8Array.from(DEFAULT_PALETTE.flat()))
  assert.equal(rgba.length, 192 * 128 * 4)
  assert.deepEqual([...rgba.subarray(0, 4)], [0xff, 0xd8, 0x66, 255])
  assert.deepEqual([...rgba.subarray(4, 8)], [0x8f, 0xe0, 0xe8, 255])
  assert.deepEqual([...rgba.subarray(8, 12)], [0x0d, 0x0b, 0x1a, 255])
  assert.deepEqual([...rgba.subarray(192 * 4, 192 * 4 + 4)], [0x2b, 0x21, 0x40, 255])
  assert.deepEqual([...rgba.subarray(rgba.length - 4)], [0xe8, 0x55, 0x3a, 255])
  // the palette defaults to Lantern-16
  assert.deepEqual(toRGBA(front), rgba)
  // a custom palette
  const custom = new Uint8Array(48)
  custom.set([1, 2, 3], 18)
  assert.deepEqual([...toRGBA(front, custom).subarray(0, 4)], [1, 2, 3, 255])
})

test('toRGBA checks its arguments', () => {
  assert.throws(() => toRGBA(new Uint8Array(10)), /front must hold 24576/)
  assert.throws(() => toRGBA(new Uint8Array(192 * 128), new Uint8Array(3)), /palette must hold 48/)
})
