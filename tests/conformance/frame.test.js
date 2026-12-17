// Golden conformance tests: the frame loop and input (docs/spec/01-machine.md §3).
// Owned by the architect — do not edit. Report disagreements in notes/issues/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boot, run, peek32 } from '../helpers.js'

const BTN = { LEFT: 1, RIGHT: 2, UP: 4, DOWN: 8, A: 16, B: 32, START: 64 }

test('init runs once, then update and draw run every frame', () => {
  const m = boot(`
    var n = 0
    fn init() { trace(100) }
    fn update() { n += 1 }
    fn draw() { clear(n) }
  `)
  const r1 = m.tick(0, 0)
  assert.equal(r1.presented, true)
  assert.deepEqual(m.traceLog, ['100'])
  assert.ok(m.front.every((c) => c === 1))
  m.tick(0, 0)
  m.tick(0, 0)
  assert.ok(m.front.every((c) => c === 3))
  assert.equal(peek32(m, 0x715c), 3)
  assert.deepEqual(m.traceLog, ['100'])
})

test('frame() counts presented frames and is 0 during the first update', () => {
  const m = run('fn update() { trace(frame()) }', { ticks: 3 })
  assert.deepEqual(m.traceLog, ['0', '1', '2'])
})

test('update runs before draw', () => {
  const m = run('fn draw() { trace(2) }\nfn update() { trace(1) }', { ticks: 2 })
  assert.deepEqual(m.traceLog, ['1', '2', '1', '2'])
})

test('the front buffer only changes when a frame is presented', () => {
  const m = boot(`
    var n = 0
    fn update() {
      n += 1
      clear(n)
      if n == 2 {
        let i = 0
        while i < 200000 { i += 1 }
      }
    }
  `)
  assert.equal(m.tick(0, 0).presented, true)
  assert.equal(m.front[0], 1)
  // the second frame is too slow for one tick: VRAM is already 2 but nothing is presented
  assert.equal(m.tick(0, 0).presented, false)
  assert.equal(m.pixel(0, 0), 2)
  assert.equal(m.front[0], 1)
  let presented = false
  for (let i = 0; i < 20 && !presented; i++) presented = m.tick(0, 0).presented
  assert.equal(presented, true)
  assert.equal(m.front[0], 2)
  assert.equal(peek32(m, 0x715c), 2)
})

test('input: held, pressed and released', () => {
  const m = run(
    `
    fn update() {
      if pressed(BTN_A) { trace(1) }
      if held(BTN_LEFT) { trace(2) }
      if released(BTN_A) { trace(3) }
    }
  `,
    { ticks: 4, buttons: [BTN.A, BTN.A | BTN.LEFT, BTN.LEFT, 0] }
  )
  assert.deepEqual(m.traceLog, ['1', '2', '2', '3'])
})

test('input: every button, both pads, and out-of-range arguments', () => {
  const m = boot(`
    fn update() {
      let bits = 0
      for b in 0..7 {
        if held(b) { bits |= 1 << b }
      }
      trace(bits)
      let bits2 = 0
      for b in 0..7 {
        if held(b, 1) { bits2 |= 1 << b }
      }
      trace(bits2)
      trace(held(7))
      trace(held(-1))
      trace(held(BTN_A, 2))
    }
  `)
  m.tick(0b1010101, 0b0101010)
  assert.deepEqual(m.traceLog, ['85', '42', '0', '0', '0'])
  assert.equal(m.ram[0x7150], 0b1010101)
  assert.equal(m.ram[0x7151], 0b0101010)
})

test('input: button registers keep the previous frame', () => {
  const m = boot('fn update() { }')
  m.tick(BTN.A, 0)
  m.tick(BTN.B, BTN.START)
  assert.equal(m.ram[0x7150], BTN.B)
  assert.equal(m.ram[0x7152], BTN.A)
  assert.equal(m.ram[0x7151], BTN.START)
  assert.equal(m.ram[0x7153], 0)
})

test('the machine is deterministic', () => {
  const src = `
    struct Dot { x: fix, y: fix, vx: fix, vy: fix }
    var dots: Dot[32]
    fn init() {
      for i in 0..32 {
        dots[i].x = rnd(192)
        dots[i].y = rnd(128)
        dots[i].vx = rndf() * 2 - 1
        dots[i].vy = sin(rndf())
      }
    }
    fn update() {
      for i in 0..32 {
        let d = &dots[i]
        d.x += d.vx
        d.y += d.vy
        if held(BTN_A) { d.x += 1 }
      }
    }
    fn draw() {
      clear(1)
      for i in 0..32 { disc(dots[i].x, dots[i].y, 2, 6 + i % 4) }
    }
  `
  const buttons = Array.from({ length: 40 }, (_, i) => (i % 7 < 3 ? BTN.A : 0))
  const a = run(src, { ticks: 40, buttons, seed: 777 })
  const b = run(src, { ticks: 40, buttons, seed: 777 })
  const c = run(src, { ticks: 40, buttons, seed: 778 })
  assert.equal(a.fault, null)
  assert.deepEqual(a.front, b.front)
  assert.deepEqual(a.ram, b.ram)
  assert.notDeepEqual(a.front, c.front)
})

test('reset reboots the same ROM', () => {
  const m = boot('var n = 0\nfn init() { trace(7) }\nfn update() { n += 1 }\nfn draw() { clear(n) }')
  m.tick(0, 0)
  m.tick(0, 0)
  assert.equal(m.front[0], 2)
  m.reset()
  assert.equal(m.state, 'running')
  assert.equal(peek32(m, 0x715c), 0)
  m.tick(0, 0)
  assert.equal(m.front[0], 1)
  assert.equal(m.traceLog.filter((t) => t === '7').length >= 1, true)
})

test('load copies ROM sections into RAM and zeroes the rest', () => {
  const sprites = new Uint8Array(8192)
  sprites[5] = 0xab
  const map = new Uint8Array(8192)
  map[130] = 9
  const flags = new Uint8Array(256)
  flags[2] = 0x80
  const audio = new Uint8Array(3584)
  audio[0] = 3
  const m = boot('var g = 0x55\nfn init() { }', { rom: { sprites, map, flags, audio } })
  assert.equal(m.ram[0x3005], 0xab)
  assert.equal(m.ram[0x5000 + 130], 9)
  assert.equal(m.ram[0x7002], 0x80)
  assert.equal(m.ram[0x7200], 3)
  assert.equal(m.ram[0x8000], 0x55)
  assert.equal(m.ram[0x0000], 0)
  assert.equal(m.ram[0xffff], 0)
  // boot defaults
  assert.equal(m.ram[0x7140], 0)
  assert.equal(m.ram[0x7130 + 15], 15)
  assert.deepEqual([...m.ram.slice(0x7146, 0x714a)], [0, 0, 192, 128])
})

test('the seed option sets the RNG register; default seed is 0x6C616E74', () => {
  const a = boot('fn init() { }', { seed: 0x01020304 })
  assert.equal(peek32(a, 0x7158), 0x01020304)
  const b = boot('fn init() { }')
  assert.equal(peek32(b, 0x7158), 0x6c616e74)
})

test('save bytes supplied by the host appear in the SAVE block and survive reset', () => {
  const save = new Uint8Array(64)
  save[4] = 42
  const m = boot('fn init() { trace(load(1)) }', { save })
  m.tick(0, 0)
  assert.deepEqual(m.traceLog, ['42'])
  m.ram[0x7190] = 9
  m.reset()
  assert.equal(m.ram[0x7190], 9)
  assert.equal(m.ram[0x7194], 42)
})
