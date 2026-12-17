import { test } from 'node:test'
import assert from 'node:assert/strict'
import { profileCart, formatProfile, CYCLES_PER_TICK } from '../../../src/host/profile.js'
import { runCart, toRom } from '../../../src/host/headless.js'
import { HELLO, cartWith } from './kit.js'

/** Cycles and presents per tick of an ordinary run, for comparison. */
function plainRun(source, ticks, input) {
  const cycles = []
  const presented = []
  let last = 0
  let lastFrame = 0
  runCart(source, {
    ticks,
    input,
    onTick(m) {
      cycles.push(m.cpu.cycles - last)
      last = m.cpu.cycles
      const frame = m.ram[0x715c] | (m.ram[0x715d] << 8)
      presented.push(frame !== lastFrame ? 1 : 0)
      lastFrame = frame
    },
  })
  return { cycles, presented }
}

const NESTED = `var a: int[50]
var n = 0
fn inner() {
  for i in 0..50 { a[i] += i }
}
fn middle() {
  inner()
  inner()
  inner()
}
fn update() {
  middle()
  n += 1
}
fn draw() {
  clear(1)
  fill(0, 0, 64, 32, 6)
}`

test('hello: the profiled run uses the same cycles on every tick as an ordinary run, and ends identical', () => {
  const p = profileCart(HELLO, { ticks: 200, input: '0:- 20:A 26:- 90:A 96:-' })
  const plain = plainRun(HELLO, 200, '0:- 20:A 26:- 90:A 96:-')
  assert.deepEqual(Array.from(p.cycles), plain.cycles)
  assert.deepEqual(Array.from(p.presented), plain.presented)
  assert.equal(p.exact, true)
  assert.equal(p.frames, 200)
  assert.deepEqual(p.lagTicks, [])
  assert.equal(p.cycleCount, plain.cycles.reduce((x, y) => x + y, 0))
})

test('hello: clear() costs 768 extra cycles plus its SYS instruction, every frame', () => {
  const p = profileCart(HELLO, { ticks: 60 })
  const clear = p.builtins.find((b) => b.name === 'clear')
  assert.equal(clear.calls, 60)
  assert.equal(clear.cycles, 60 * 769)
  const draw = p.functions.find((f) => f.name === 'draw')
  assert.equal(draw.calls, 60)
  // print is reported under its surface name, not print_str
  assert.ok(p.builtins.some((b) => b.name === 'print'))
  assert.ok(!p.builtins.some((b) => b.name === 'print_str'))
})

test('self and total: a function\'s total is its own cycles plus its callees\' totals', () => {
  const p = profileCart(cartWith(NESTED), { ticks: 30 })
  const f = Object.fromEntries(p.functions.map((x) => [x.name, x]))
  assert.equal(f.inner.calls, 90)
  assert.equal(f.middle.calls, 30)
  assert.equal(f.inner.total, f.inner.self, 'inner calls nothing')
  assert.equal(f.middle.total, f.middle.self + f.inner.total)
  assert.equal(f.update.total, f.update.self + f.middle.total)
  // Everything is inside one of the entries.
  assert.equal(f.update.total + f.draw.total + (f.init?.total ?? 0), p.cycleCount)
  assert.equal(p.functions[0].name, 'update', 'sorted by total, busiest first')
  // fill of 64 x 32 pixels: 2048 / 32 = 64 extra cycles
  assert.equal(p.builtins.find((b) => b.name === 'fill').cycles, 30 * 65)
  // the busiest line is the loop body in inner
  assert.equal(p.lines[0].fn, 'inner')
})

test('lag: a frame that needs more than the budget is reported tick by tick, exactly as the machine runs it', () => {
  const slow = `var a: int[100]
fn update() {
  for k in 0..300 {
    for i in 0..100 { a[i] = a[i] + k }
  }
}
fn draw() { clear(2) }`
  const p = profileCart(cartWith(slow), { ticks: 40 })
  const plain = plainRun(cartWith(slow), 40)
  assert.deepEqual(Array.from(p.cycles), plain.cycles)
  assert.deepEqual(Array.from(p.presented), plain.presented)
  assert.equal(p.exact, true)
  assert.ok(p.frames < 40 && p.frames > 0, `${p.frames} frames`)
  assert.ok(p.lagTicks.length > 0)
  assert.ok(p.peak >= CYCLES_PER_TICK)
  for (const t of p.lagTicks) assert.equal(p.presented[t], 0)
  const text = formatProfile(p)
  assert.match(text, /lag: \d+ ticks without a frame/)
})

test('a fault is reported with its tick and stops the lag count', () => {
  const faulty = `var d = 3
fn update() {
  d -= 1
  trace(10 / d)
}`
  const p = profileCart(cartWith(faulty), { ticks: 20 })
  assert.equal(p.state, 'fault')
  assert.equal(p.fault.name, 'DIV_ZERO')
  assert.equal(p.fault.tick, 2)
  assert.deepEqual(p.lagTicks, [])
  assert.equal(p.exact, true)
})

test('input and seed reach the game as in an ordinary run', () => {
  const game = `var hits = 0
var r = 0
fn update() {
  if pressed(BTN_A) { hits += 1 }
  if held(BTN_LEFT, 1) { hits += 100 }
  r = rnd(1000)
}`
  const rom = toRom(cartWith(game))
  const p = profileCart(rom, { ticks: 30, input: '0:- 5:A 6:- 9:A 10:2.LEFT 12:-', seed: 7 })
  assert.equal(p.exact, true)
  const plain = runCart(rom, { ticks: 30, input: '0:- 5:A 6:- 9:A 10:2.LEFT 12:-', seed: 7 })
  const hits = plain.machine.ram[0x8000]
  assert.equal(hits, 202)
})

test('formatProfile: the report names the parts a maker needs', () => {
  const p = profileCart(cartWith(NESTED), { ticks: 120 })
  const text = formatProfile(p, { code: NESTED, top: 4 })
  assert.match(text, /^120 ticks, 120 frames \(100\.0%\)/)
  assert.match(text, /cycles per tick: average [\d,]+ \(\d+\.\d% of 500,000\), peak/)
  assert.match(text, /lag: none/)
  assert.match(text, /functions — cycles per frame/)
  assert.match(text, /^  update:11 +1\.0 /m)
  assert.match(text, /^  inner:3 +3\.0 /m)
  assert.match(text, /built-in calls/)
  assert.match(text, /^  fill +1\.0 +65 /m)
  assert.match(text, /a\[i\] \+= i/, 'the busiest line is shown with its text')
  assert.match(text, /load per second[^\n]*\n  [▁▂▃▄▅▆▇█!]{2}\n/)
})
