// Every syscall, from Wick source through the compiler and the CPU into the real
// graphics and sound hardware.
//
// The machine's own tests check dispatch against spy hardware, the Gpu and Apu tests
// call the hardware directly, and the compiler's tests look at the code it emits. This
// file checks the joins: a Wick call must end up as the right hardware call with the
// arguments in the right order, converted as 05-syscalls.md §1 says, with the defaults
// of `SYSCALLS` filled in, and its result must come back to the program.
//
// Method: run the Wick program on a Machine; separately take the RAM of a machine
// that booted the same assets and ran nothing, and make the equivalent calls on a
// fresh Gpu or Apu by hand. The two memories must then be the same.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Gpu } from '../../src/machine/gpu.js'
import { Apu } from '../../src/machine/apu.js'
import { SYSCALLS } from '../../src/spec/isa.js'
import { MEM, REG, DEFAULT_SEED } from '../../src/spec/memory.js'
import { Machine } from '../../src/machine/machine.js'
import { runWick, bootRam, firstDifference, vramPixel, assets, bytes, compileOk } from './kit.js'

/** Everything the graphics hardware owns: VRAM, sheet, map, flags, registers up to the pads. */
const GFX_END = REG.BTN0

const covered = new Set()

// ---------------------------------------------------------------------------
// Graphics (ids 0–21)

/**
 * @type {{ sys: string, wick: string, direct: (g: Gpu) => (number | void)[] | void,
 *          unchanged?: boolean }[]}
 * `wick` is the body of init(); trace(...) lines must match the values `direct` returns.
 */
const GRAPHICS = [
  { sys: 'clear', wick: 'clear(5)', direct: (g) => g.clear(5) },
  { sys: 'clear', wick: 'remap(0, 9)\nclear()', direct: (g) => (g.remap(0, 9), g.clear(0)) },
  { sys: 'plot', wick: 'plot(10, 20, 7)', direct: (g) => g.plot(10, 20, 7) },
  // a fix coordinate is floored, toward minus infinity
  { sys: 'plot', wick: 'plot(11.75, 21.25, 8)', direct: (g) => g.plot(11, 21, 8) },
  {
    sys: 'plot',
    wick: 'camera(-8, -8)\nlet x = -2.5\nlet y = -0.25\nplot(x, y, 9)',
    direct: (g) => (g.camera(-8, -8), g.plot(-3, -1, 9)),
  },
  {
    sys: 'point',
    wick: 'plot(10, 20, 7)\ntrace(point(10, 20))\ntrace(point(20, 10))\ntrace(point(10.9, 20.9))',
    direct: (g) => (g.plot(10, 20, 7), [g.point(10, 20), g.point(20, 10), g.point(10, 20)]),
  },
  { sys: 'line', wick: 'line(3, 5, 60, 22, 4)', direct: (g) => g.line(3, 5, 60, 22, 4) },
  { sys: 'rect', wick: 'rect(7, 9, 30, 12, 6)', direct: (g) => g.rect(7, 9, 30, 12, 6) },
  { sys: 'fill', wick: 'fill(40, 50, 21, 9, 11)', direct: (g) => g.fill(40, 50, 21, 9, 11) },
  { sys: 'fill', wick: 'fill(-2.5, 3.5, 20.9, 5.1, 9)', direct: (g) => g.fill(-3, 3, 20, 5, 9) },
  { sys: 'ring', wick: 'ring(100, 60, 17, 12)', direct: (g) => g.ring(100, 60, 17, 12) },
  { sys: 'disc', wick: 'disc(50, 70, 13, 14)', direct: (g) => g.disc(50, 70, 13, 14) },
  { sys: 'sprite', wick: 'sprite(37, 21, 43, 1, 2, 3)', direct: (g) => g.sprite(37, 21, 43, 1, 2, 3) },
  { sys: 'sprite', wick: 'sprite(37, 21, 43)', direct: (g) => g.sprite(37, 21, 43, 0, 1, 1) },
  { sys: 'sprite', wick: 'sprite(5, 100.5, 9.99, 2)', direct: (g) => g.sprite(5, 100, 9, 2, 1, 1) },
  { sys: 'tiles', wick: 'tiles(3, 2, 17, 11, 5, 4, 2)', direct: (g) => g.tiles(3, 2, 17, 11, 5, 4, 2) },
  { sys: 'tiles', wick: 'tiles(3, 2, 17, 11, 5, 4)', direct: (g) => g.tiles(3, 2, 17, 11, 5, 4, 0) },
  { sys: 'tile', wick: 'trace(tile(9, 4))\ntrace(tile(4, 9))', direct: (g) => [g.tile(9, 4), g.tile(4, 9)] },
  {
    sys: 'tile_set',
    wick: 'tile_set(9, 4, 77)\ntrace(tile(9, 4))\ntrace(tile(4, 9))',
    direct: (g) => (g.tileSet(9, 4, 77), [g.tile(9, 4), g.tile(4, 9)]),
  },
  { sys: 'flag', wick: 'trace(flag(23))\ntrace(flag(200))', direct: (g) => [g.flag(23), g.flag(200)] },
  {
    sys: 'flag_set',
    wick: 'flag_set(23, 0x5a)\ntrace(flag(23))',
    direct: (g) => (g.flagSet(23, 0x5a), [g.flag(23)]),
  },
  {
    sys: 'print_str',
    wick: 'trace(print("Wick!", 13, 27, 9))',
    direct: (g) => [g.print('Wick!', 13, 27, 9)],
  },
  {
    sys: 'print_str',
    wick: 'let x = print("ab\\ncd", 30.5, 40.5, 6)\ntrace(print("ef", x, 60, 7))',
    direct: (g) => [g.print('ef', g.print('ab\ncd', 30, 40, 6), 60, 7)],
  },
  {
    sys: 'print_int',
    wick: 'let n = -1234\ntrace(print(n, 13, 27, 9))',
    direct: (g) => [g.print('-1234', 13, 27, 9)],
  },
  {
    // 01-machine.md §5: print shows a fix with two digits, floor of the fraction
    sys: 'print_fix',
    wick: 'trace(print(-0.5, 13, 27, 9))\ntrace(print(3.14159, 13, 47, 10))',
    direct: (g) => [g.print('-0.50', 13, 27, 9), g.print('3.14', 13, 47, 10)],
  },
  { sys: 'camera', wick: 'camera(5, -7)\nplot(10, 10, 3)', direct: (g) => (g.camera(5, -7), g.plot(10, 10, 3)) },
  { sys: 'camera', wick: 'camera(2.5, -2.5)', direct: (g) => g.camera(2, -3) },
  {
    sys: 'camera',
    wick: 'camera(5, -7)\ncamera()\nplot(10, 10, 4)',
    direct: (g) => (g.camera(5, -7), g.camera(0, 0), g.plot(10, 10, 4)),
  },
  { sys: 'clip', wick: 'clip(10, 20, 50, 30)\nclear(6)', direct: (g) => (g.clip(10, 20, 50, 30), g.clear(6)) },
  {
    sys: 'clip',
    wick: 'clip(10, 20, 50, 30)\nclip()\nclear(6)',
    direct: (g) => (g.clip(10, 20, 50, 30), g.clip(0, 0, 192, 128), g.clear(6)),
  },
  { sys: 'remap', wick: 'remap(3, 12)\nfill(0, 0, 9, 9, 3)', direct: (g) => (g.remap(3, 12), g.fill(0, 0, 9, 9, 3)) },
  {
    sys: 'remap',
    wick: 'remap(3, 12)\nremap()\nfill(0, 0, 9, 9, 3)',
    direct: (g) => (g.remap(3, 12), g.remap(-1, 0), g.fill(0, 0, 9, 9, 3)),
  },
  { sys: 'key', wick: 'key(2)\nsprite(37, 0, 0)', direct: (g) => (g.key(2), g.sprite(37, 0, 0, 0, 1, 1)) },
  { sys: 'key', wick: 'key(-1)\nsprite(37, 0, 0)', direct: (g) => (g.key(-1), g.sprite(37, 0, 0, 0, 1, 1)) },
  {
    sys: 'key',
    wick: 'key(2)\nkey()\nsprite(37, 0, 0)',
    direct: (g) => (g.key(2), g.key(0), g.sprite(37, 0, 0, 0, 1, 1)),
  },
  { sys: 'palette', wick: 'palette(3, 10, 20, 30)', direct: (g) => g.palette(3, 10, 20, 30) },
  {
    sys: 'palette',
    wick: 'palette(3, 10, 20, 30)\npalette()',
    direct: (g) => (g.palette(3, 10, 20, 30), g.palette(-1, 0, 0, 0)),
    unchanged: true,
  },
]

for (const c of GRAPHICS) {
  test(`graphics: ${c.wick.replaceAll('\n', '; ')}`, () => {
    const { m, used } = runWick(`fn init() {\n${c.wick}\n}\n`)
    assert.equal(m.fault, null, `unexpected fault: ${m.fault?.message}`)
    assert.ok(used.has(c.sys), `the program must contain SYS ${c.sys}; it has ${[...used].join(', ')}`)
    for (const name of used) covered.add(name)

    const boot = bootRam()
    const ram = boot.slice()
    const results = c.direct(new Gpu(ram))
    const expectedTraces = Array.isArray(results) ? results.map(String) : []
    assert.deepEqual(m.traceLog, expectedTraces, 'results that came back to the program')
    assert.equal(
      firstDifference(m.ram, ram, 0, GFX_END),
      null,
      'graphics memory after the Wick program versus after the same calls made by hand'
    )
    const readOnly = c.sys === 'point' || c.sys === 'tile' || c.sys === 'flag'
    if (!c.unchanged && !readOnly) {
      assert.notEqual(firstDifference(ram, boot, 0, GFX_END), null, 'the case must change something, or it proves nothing')
    }
  })
}

test('graphics: results are real values, not zero placeholders', () => {
  // point and tile and flag above are compared with the Gpu; make sure the Gpu's
  // answers for the chosen arguments are distinctive, so a constant 0 would fail.
  const g = new Gpu(bootRam())
  assert.notEqual(g.tile(9, 4), g.tile(4, 9))
  assert.notEqual(g.tile(9, 4), 0)
  assert.equal(g.flag(23), (23 * 7 + 3) & 0xff)
  assert.equal(g.print('Wick!', 13, 27, 9), 13 + 5 * 6)
})

test('present: the front buffer and palette are what the program left in VRAM', () => {
  const { m } = runWick(`
fn init() { palette(2, 1, 2, 3) }
fn draw() {
  clear(1)
  fill(3, 5, 4, 2, 9)
  plot(191, 127, 14)
  palette(15, 200, 100, 50)
}`)
  assert.equal(m.fault, null)
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 192; x++) {
      const inFill = x >= 3 && x < 7 && y >= 5 && y < 7
      const want = x === 191 && y === 127 ? 14 : inFill ? 9 : 1
      assert.equal(m.front[y * 192 + x], want, `front (${x}, ${y})`)
      assert.equal(m.pixel(x, y), want, `pixel(${x}, ${y})`)
      assert.equal(vramPixel(m.ram, x, y), want, `VRAM (${x}, ${y})`)
    }
  }
  assert.deepEqual([...m.frontPalette.subarray(6, 9)], [1, 2, 3])
  assert.deepEqual([...m.frontPalette.subarray(45, 48)], [200, 100, 50])
  assert.deepEqual([...m.frontPalette], [...m.ram.subarray(REG.PALETTE, REG.PALETTE + 48)])
})

// ---------------------------------------------------------------------------
// Sound (ids 25–27)

const SOUND_END = REG.MUSIC_ROW + 1

/** @type {{ sys: string, wick: string, direct: (a: Apu) => void, silent?: boolean }[]} */
const SOUND = [
  { sys: 'play', wick: 'play(1, 2)', direct: (a) => a.play(1, 2) },
  { sys: 'play', wick: 'play(1)', direct: (a) => a.play(1, -1) },
  { sys: 'play', wick: 'play(0, 3)\nplay(1, 0)', direct: (a) => (a.play(0, 3), a.play(1, 0)) },
  { sys: 'music', wick: 'music(0)', direct: (a) => a.music(0) },
  { sys: 'music', wick: 'music(0)\nmusic()', direct: (a) => (a.music(0), a.music(-1)), silent: true },
  { sys: 'silence', wick: 'play(1, 2)\nplay(0, 3)\nsilence(2)', direct: (a) => (a.play(1, 2), a.play(0, 3), a.silence(2)) },
  { sys: 'silence', wick: 'play(1, 2)\nplay(0, 3)\nsilence()', direct: (a) => (a.play(1, 2), a.play(0, 3), a.silence(-1)), silent: true },
  { sys: 'silence', wick: 'music(0)\nplay(1, 0)\nsilence(0)', direct: (a) => (a.music(0), a.play(1, 0), a.silence(0)) },
]

for (const c of SOUND) {
  test(`sound: ${c.wick.replaceAll('\n', '; ')}`, () => {
    const { m, used } = runWick(`fn init() {\n${c.wick}\n}\n`, { ticks: 0 })
    assert.ok(used.has(c.sys), `the program must contain SYS ${c.sys}`)
    for (const name of used) covered.add(name)

    const ram = bootRam()
    const apu = new Apu(ram)
    apu.reset()
    c.direct(apu)

    let heard = false
    for (let tick = 1; tick <= 120; tick++) {
      m.tick(0, 0) // tick 1 runs init, then every tick steps the sound chip once
      apu.tick()
      assert.equal(m.fault, null)
      assert.equal(
        firstDifference(m.ram, ram, REG.APU_STATUS, SOUND_END),
        null,
        `sound registers after tick ${tick}: machine versus the same calls made by hand`
      )
      assert.deepEqual(m.apu.voices, apu.voices, `voices after tick ${tick}`)
      if (apu.voices.some((v) => v.active && v.level > 0)) heard = true
    }
    assert.equal(heard, !c.silent, c.silent ? 'this case must stay silent' : 'this case must make a sound, or it proves nothing')
  })
}

test('sound: the samples a host renders are those of the same calls made by hand', () => {
  const { m } = runWick('fn init() { music(0)\nplay(1, 3) }', { ticks: 0 })
  const ram = bootRam()
  const apu = new Apu(ram)
  apu.reset()
  apu.music(0)
  apu.play(1, 3)
  let energy = 0
  for (let tick = 0; tick < 40; tick++) {
    m.tick(0, 0)
    apu.tick()
    const got = new Float32Array(735)
    const want = new Float32Array(735)
    m.apu.render(got, 44100)
    apu.render(want, 44100)
    for (let i = 0; i < 735; i++) {
      if (got[i] !== want[i]) assert.fail(`sample ${i} of tick ${tick}: ${got[i]} versus ${want[i]}`)
      energy += got[i] * got[i]
    }
  }
  assert.ok(energy > 1, `the rendered sound must not be silence (energy ${energy})`)
})

// ---------------------------------------------------------------------------
// Input (ids 22–24)

test('input: held, pressed and released on both pads follow the buttons given to each tick', () => {
  const source = `
fn update() {
  for p in 0..2 {
    let h = 0
    let d = 0
    let u = 0
    for b in 0..7 {
      if held(b, p) { h |= 1 << b }
      if pressed(b, p) { d |= 1 << b }
      if released(b, p) { u |= 1 << b }
    }
    trace(h); trace(d); trace(u)
  }
  // the pad defaults to 0; buttons outside 0-6 and pads outside 0-1 are false
  trace(held(BTN_A)); trace(pressed(BTN_A)); trace(released(BTN_A))
  trace(held(7) || held(-1) || held(BTN_A, 2) || held(BTN_A, -1))
}`
  const buttons = [
    [0b0010000, 0b0000001],
    [0b0010011, 0b1000001],
    [0b0000011, 0b1000000],
    [0b1111111, 0b0000000],
    [0b0000000, 0b1111111],
    [0b0010000, 0b1111111],
  ]
  const { m, used } = runWick(source, { ticks: buttons.length, buttons })
  assert.equal(m.fault, null)
  for (const name of used) covered.add(name)
  const want = []
  let prev = [0, 0]
  for (const now of buttons) {
    for (let p = 0; p < 2; p++) want.push(now[p], now[p] & ~prev[p], ~now[p] & prev[p] & 0x7f)
    const a = 1 << 4
    want.push((now[0] & a) !== 0 ? 1 : 0, (now[0] & ~prev[0] & a) !== 0 ? 1 : 0, (~now[0] & prev[0] & a) !== 0 ? 1 : 0, 0)
    prev = now
  }
  assert.deepEqual(m.traceLog, want.map(String))
  assert.equal(m.ram[REG.BTN0], buttons.at(-1)[0])
  assert.equal(m.ram[REG.BTN1], buttons.at(-1)[1])
  assert.equal(m.ram[REG.BTN0_PREV], buttons.at(-2)[0])
  assert.equal(m.ram[REG.BTN1_PREV], buttons.at(-2)[1])
})

// ---------------------------------------------------------------------------
// Math (ids 28–43). Values go through variables so that nothing can be folded away;
// expectations are worked out from 01-machine.md §4–5, not taken from the machine.

test('math: every function, from Wick, with the results the spec gives', () => {
  const source = `
var quarter = 0.25
var four = 4.0
var neg = -3
var negf = -1.5
var a = 2
var b = 4
fn init() {
  trace(sin(quarter))          // sin(0.25) = 1.0
  trace(cos(quarter))          // cos(0.25) = sin(0.5) = 0
  trace(cos(quarter - 0.25))   // cos(0) = 1.0
  trace(atan2(four, 0))        // straight down the y axis: a quarter turn
  trace(atan2(0, neg))         // negative x axis: half a turn
  trace(sqrt(four))            // 2.0
  trace(sqrt(negf))            // 0 for negative input
  trace(abs(neg)); trace(abs(negf))
  trace(min(a, b)); trace(max(a, b)); trace(min(a, negf)); trace(max(negf, a))
  trace(clamp(b, 0, 3)); trace(clamp(neg, 0, 3)); trace(clamp(quarter, 0, 3))
  trace(sgn(neg)); trace(sgn(quarter)); trace(sgn(a - 2))
  trace(floor(negf)); trace(ceil(negf)); trace(round(negf))
  trace(floor(quarter + 2)); trace(ceil(quarter + 2)); trace(round(quarter + 2.25))
  trace(lerp(a, b, quarter))   // 2 + (4 - 2) * 0.25 = 2.5
  srand(1)
  trace(rnd(1000))             // first state from seed 1 is 270369
  trace(rndf())                // second state 67634689 >>> 16 = 1032 raw
  trace(peek32(0x7158))
  srand(0)                     // 0 selects the default seed
  trace(peek32(0x7158))
}`
  const { m, used } = runWick(source)
  assert.equal(m.fault, null, m.fault?.message)
  for (const name of used) covered.add(name)
  assert.deepEqual(m.traceLog, [
    '1.0000', '0.0000', '1.0000',
    '0.2500', '0.5000',
    '2.0000', '0.0000',
    '3', '1.5000',
    '2', '4', '-1.5000', '2.0000',
    '3', '0', '0.2500',
    '-1', '1', '0',
    '-2', '-1', '-1',
    '2', '3', '3',
    '2.5000',
    '369',
    '0.0157', // floor(1032 × 10^4 / 65536) = 157
    '67634689',
    String(DEFAULT_SEED),
  ])
})

// ---------------------------------------------------------------------------
// Memory (ids 44–49) and system (ids 50–57)

test('memory: peek, poke, peek32, poke32, memcpy and memset from Wick', () => {
  const source = `
var buf: byte[16] = [1, 2, 3, 4, 5, 6, 7, 8]
fn init() {
  trace(peek(0x8002))              // buf[2]
  poke(0x8002, 0x1ff)              // low byte only
  trace(buf[2])
  trace(peek32(0x8004))            // 05 06 07 08 little-endian
  poke32(0x8008, -2)
  trace(buf[8] + buf[11] * 256)
  trace(peek32(0x8008))
  memcpy(0x8001, 0x8000, 4)        // overlapping: as if through a buffer
  trace(peek32(0x8000))            // 01 01 02 ff
  memset(0x800c, 0x1ab, 3)         // low byte, three bytes
  trace(peek32(0x800c))
  poke(0x10000 + 0x8000, 9)        // addresses wrap to 16 bits
  trace(buf[0])
}`
  const { m, used } = runWick(source)
  assert.equal(m.fault, null, m.fault?.message)
  for (const name of used) covered.add(name)
  assert.deepEqual(m.traceLog, [
    '3',
    '255',
    String(0x08070605),
    String(0xfe + 0xff * 256),
    '-2',
    String((0xff << 24) | (0x02 << 16) | (0x01 << 8) | 0x01 | 0),
    String(0x00ababab),
    '9',
  ])
})

test('memcpy: any ranges, wrapping or overlapping, copy as if through a buffer', () => {
  // The machine moves blocks; this compares it with the definition, byte by byte.
  // Memory is noisy from boot (assets plus a data image) and the program is stepped,
  // so neither the firmware nor the sound chip writes anything in between.
  let x = 12345
  const pick = (n) => ((x = (Math.imul(x, 1103515245) + 12345) >>> 0), (x >>> 8) % n)
  const cases = [
    [1, 0, 65536], [0, 1, 65536], [65535, 65534, 3], [65534, 65535, 3], [0, 65530, 20],
    [65530, 0, 20], [65000, 64000, 5000], [64000, 65000, 5000], [100, 100, 70000], [5, 65531, 65536],
    [0x7000, 0x7100, 0x300], [0, 0, 0], [10, 20, -5],
  ]
  for (let i = 0; i < 60; i++) cases.push([pick(65536), pick(65536), pick(4) === 0 ? 60000 + pick(8000) : pick(3000)])
  const rom = (code) => ({ code, entries: { init: 0 }, ...assets(), data: bytes(32768, 9) })
  for (const [dst, src, n] of cases) {
    const compiled = compileOk(`fn init() {\n  memcpy(${dst}, ${src}, ${n})\n  loop { }\n}`)
    assert.equal(compiled.data.length, 0, 'the program must not bring a data image of its own')
    const m = new Machine()
    m.load(rom(compiled.code))
    const ref = m.ram.slice()
    for (let i = 0; i < 12; i++) assert.equal(m.step(), true)
    assert.equal(m.fault, null)
    const count = Math.max(0, Math.min(n, 65536))
    // twelve instructions, and ⌊n / 32⌋ extra cycles for the copy (01-machine.md §2)
    assert.equal(m.cpu.cycles, 12 + (count >> 5))

    const tmp = new Uint8Array(count)
    for (let i = 0; i < count; i++) tmp[i] = ref[(src + i) & 0xffff]
    for (let i = 0; i < count; i++) ref[(dst + i) & 0xffff] = tmp[i]
    assert.equal(firstDifference(m.ram, ref, 0, 65536), null, `memcpy(${dst}, ${src}, ${n})`)
  }
})

test('system: frame, trace of every type, len, char_at, save and load from Wick', () => {
  const source = `
var name = "lantern"
var none: str
var n = 0
fn init() {
  trace(frame())
  trace(name); trace(-7); trace(-0.5); trace(true); trace(false)
  trace(len(name)); trace(len(none)); trace(len(""))
  trace(char_at(name, 1)); trace(char_at(name, 7)); trace(char_at(none, 3))
  trace(load(3))                   // supplied by the host
  save(3, load(3) + 1)
  save(15, -99)
  save(16, 5)                      // no such slot: nothing
  save(-1, 5)
  poke32(0x71d0, 77)               // the bytes just past slot 15 and just before slot 0
  poke32(0x718c, 55)               // are not slots
  trace(load(3)); trace(load(15)); trace(load(16)); trace(load(-1))
}
fn update() {
  n += 1
  if n == 3 { trace(frame()) }
}`
  const save = new Uint8Array(64)
  save[12] = 41 // slot 3
  const { m, used } = runWick(source, { ticks: 3, save })
  assert.equal(m.fault, null, m.fault?.message)
  for (const name of used) covered.add(name)
  assert.deepEqual(m.traceLog, [
    '0',
    'lantern', '-7', '-0.5000', '1', '0',
    '7', '0', '0',
    String('a'.charCodeAt(0)), '0', '0',
    '41',
    '42', '-99', '0', '0',
    '2', // two frames were presented before the third update
  ])
  // the host reads save memory at 0x7190–0x71CF (07-interfaces.md §1)
  const bytes = m.ram.subarray(REG.SAVE, REG.SAVE + 64)
  assert.equal(bytes[12], 42)
  assert.deepEqual([...bytes.subarray(60, 64)], [0x9d, 0xff, 0xff, 0xff])
  assert.equal(bytes.reduce((a, v) => a + v, 0), 42 + 0x9d + 3 * 0xff, 'no other slot was touched')
})

// ---------------------------------------------------------------------------

test('every syscall in the table was exercised from Wick in this file', () => {
  const missing = SYSCALLS.filter((s) => !covered.has(s.name)).map((s) => `${s.id} ${s.name}`)
  assert.deepEqual(missing, [], 'add a case above for each syscall listed here')
  assert.equal(MEM.PROGRAM, 0x8000)
})
