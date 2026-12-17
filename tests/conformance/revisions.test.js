// Golden tests for the rules added to the spec after the first build:
// syscall cycle costs (01 §2), cut patterns (03 §3), nil and forward use (04 §2–3),
// the ROM checksum and CR handling (06). Owned by the architect — do not edit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { boot, run, runAsm, traces, compileErrors } from '../helpers.js'
import { parseCart, serializeCart } from '../../src/cart/text.js'
import { buildCart } from '../../src/cart/build.js'
import { encodeRom, decodeRom } from '../../src/cart/rom.js'

/** Cycles used by init() of a one-call program. */
function cyclesOf(call) {
  const m = run(`fn init() { ${call} }`)
  assert.equal(m.fault, null)
  return m.cpu.cycles
}

/** Extra cycles of `call` compared with `baseline`, a call of the same shape that does no work. */
function extra(call, baseline) {
  return cyclesOf(call) - cyclesOf(baseline)
}

// ---------------------------------------------------------------- syscall costs

test('cost: fill charges one cycle per 32 pixels inside the clip rectangle', () => {
  assert.equal(extra('fill(0, 0, 192, 128, 3)', 'fill(0, 0, 0, 0, 3)'), 768)
  assert.equal(extra('fill(10, 10, 10, 10, 3)', 'fill(0, 0, 0, 0, 3)'), 3) // 100 px
  assert.equal(extra('fill(187, 0, 10, 10, 3)', 'fill(0, 0, 0, 0, 3)'), 1) // 5 columns visible: 50 px
  assert.equal(extra('fill(500, 500, 100, 100, 3)', 'fill(0, 0, 0, 0, 3)'), 0)
  assert.equal(extra('fill(0, 0, 32767, 32767, 3)', 'fill(0, 0, 0, 0, 3)'), 768)
})

test('cost: clear is 768', () => {
  assert.equal(extra('clear(1)', 'key(1)'), 768)
})

test('cost: line, rect and ring charge one cycle per pixel inside the clip rectangle', () => {
  assert.equal(extra('line(0, 0, 9, 0, 1)', 'line(0, 500, 9, 500, 1)'), 10)
  assert.equal(extra('line(182, 3, 201, 3, 1)', 'line(0, 500, 9, 500, 1)'), 10) // x 182 … 191 visible
  assert.equal(extra('line(0, 0, 9, 9, 1)', 'line(0, 500, 9, 500, 1)'), 10)
  assert.equal(extra('rect(0, 0, 4, 4, 1)', 'rect(0, 0, 0, 0, 1)'), 12)
  assert.equal(extra('rect(0, 0, 1, 1, 1)', 'rect(0, 0, 0, 0, 1)'), 1)
  // a ring of radius 0 is one pixel; the disc of radius 1 is 3 × 3 (dx² + dy² <= 2), its ring all but the centre
  assert.equal(extra('ring(50, 50, 0, 1)', 'ring(50, 500, 0, 1)'), 1)
  assert.equal(extra('ring(50, 50, 1, 1)', 'ring(50, 500, 1, 1)'), 8)
})

test('cost: disc charges one cycle per 32 pixels', () => {
  // r = 3: dx² + dy² <= 12 → rows of 3, 5, 7, 7, 7, 5, 3 = 37 pixels
  assert.equal(extra('disc(50, 50, 3, 1)', 'disc(50, 500, 3, 1)'), 1)
  assert.equal(extra('disc(96, 64, 2000, 1)', 'disc(50, 500, 3, 1)'), 768)
})

test('cost: sprite charges 32 per visible cell', () => {
  assert.equal(extra('sprite(0, 0, 0)', 'sprite(0, 500, 500)'), 32)
  assert.equal(extra('sprite(0, 0, 0, 0, 2, 2)', 'sprite(0, 500, 500, 0, 2, 2)'), 128)
  assert.equal(extra('sprite(0, 184, 0, 0, 2, 2)', 'sprite(0, 500, 500, 0, 2, 2)'), 64) // right column at x 192
  assert.equal(extra('sprite(0, 177, 0, 0, 2, 2)', 'sprite(0, 500, 500, 0, 2, 2)'), 128) // right column at x 185 … 192
  // sprite 15 is the last of its row: the second column of a 2-wide block is off the sheet
  assert.equal(extra('sprite(15, 0, 0, 0, 2, 1)', 'sprite(15, 500, 500, 0, 2, 1)'), 32)
})

test('cost: tiles charges 32 per visible map cell, drawn or not', () => {
  assert.equal(extra('tiles(0, 0, 0, 0, 24, 16)', 'tiles(0, 0, 1000, 1000, 24, 16)'), 12288)
  assert.equal(extra('tiles(0, 0, 0, 0, 128, 64)', 'tiles(0, 0, 5000, 5000, 128, 64)'), 12288)
  assert.equal(extra('tiles(0, 0, 4, 0, 1, 1)', 'tiles(0, 0, 1000, 1000, 1, 1)'), 32)
  // only the two columns that exist on the map (126 and 127) count
  assert.equal(extra('tiles(126, 0, 0, 0, 5, 1)', 'tiles(126, 0, 1000, 1000, 5, 1)'), 64)
})

test('cost: print charges 16 per character', () => {
  assert.equal(extra('print("HELLO", 0, 0, 5)', 'print("", 0, 0, 5)'), 80)
  assert.equal(extra('print("A B\\nC", 0, 0, 5)', 'print("", 0, 0, 5)'), 80)
  assert.equal(extra('print(1234, 0, 0, 5)', 'print("", 0, 0, 5)'), 64)
  assert.equal(extra('print(1.5, 0, 0, 5)', 'print("", 0, 0, 5)'), 64) // "1.50"
})

test('cost: memset, memcpy and len charge one cycle per 32 bytes', () => {
  assert.equal(extra('memset(0x9000, 0, 6400)', 'memset(0x9000, 0, 0)'), 200)
  assert.equal(extra('memset(0x9000, 0, 31)', 'memset(0x9000, 0, 0)'), 0)
  assert.equal(extra('memcpy(0x9000, 0xA000, 320)', 'memcpy(0x9000, 0xA000, 0)'), 10)
  assert.equal(extra('memcpy(0, 0, 9999999)', 'memcpy(0, 0, 0)'), 2048)
  const long = 'x'.repeat(100)
  assert.equal(extra(`len("${long}")`, 'len("")'), 3)
})

test('cost: other syscalls are free', () => {
  assert.equal(extra('plot(5, 5, 1)', 'plot(500, 500, 1)'), 0)
  assert.equal(extra('camera(3, 4)', 'camera(0, 0)'), 0)
})

test('cost: a costly syscall may overrun the budget; the next tick starts fresh', () => {
  // 10 instructions and 12,288 extra cycles per turn of the loop = 12,298.
  const m = runAsm(
    `l:
     PUSH8 0
     PUSH8 0
     PUSH8 0
     PUSH8 0
     PUSH8 24
     PUSH8 16
     PUSH8 0
     SYS tiles
     DROP
     JMP l`,
    { ticks: 0 }
  )
  m.tick(0, 0)
  // 40 turns = 491,920; then 7 pushes and the SYS: 491,928 + 12,288.
  assert.equal(m.cpu.cycles, 504216)
  assert.equal(m.state, 'running')
  m.tick(0, 0)
  // DROP, JMP, 40 turns, 7 pushes and the SYS again.
  assert.equal(m.cpu.cycles, 504216 + 504218)
})

// ---------------------------------------------------------------- cut patterns

function songRom() {
  const audio = new Uint8Array(3584)
  audio.fill(0xff, 0xce0, 0xde0)
  // instrument 0: square, instant attack, full sustain, instant release
  audio.set([2, 0, 0, 15, 0, 0, 0, 0], 0)
  const pattern = (n, speed, length, note) => {
    const at = 0x80 + 66 * n
    audio[at] = speed
    audio[at + 1] = length
    audio[at + 2] = note
    audio[at + 3] = 0x0f
  }
  pattern(0, 30, 4, 46) // 120 ticks
  pattern(1, 30, 4, 34) // 120 ticks
  pattern(2, 5, 2, 46) // 10 ticks
  const order = (row, cells) => audio.set(cells, 0xce0 + 4 * row)
  order(0, [0, 0xff, 0xff, 0xff])
  order(1, [0xff, 1, 0xff, 0xff])
  order(2, [2, 0, 0xff, 0xff])
  order(3, [2, 0xff, 0xff, 0xff])
  const song = (n, start, end, loop) => audio.set([start, end, loop, 0], 0xde0 + 4 * n)
  song(0, 0, 0, 0)
  song(1, 1, 1, 1)
  song(2, 2, 3, 2)
  return { audio }
}

const active = (m, ch) => m.ram[0x7160 + 8 * ch + 7] & 1
const level = (m, ch) => m.ram[0x7160 + 8 * ch + 1]

test('audio: starting a song over another releases the old song\'s notes', () => {
  const src = `
    var t = 0
    fn init() { music(0) }
    fn update() {
      t += 1
      if t == 6 { music(1) }
    }`
  const m = boot(src, { rom: songRom() })
  for (let i = 0; i < 4; i++) m.tick(0, 0)
  assert.equal(active(m, 0), 1)
  assert.equal(level(m, 0), 255)
  assert.equal(active(m, 1), 0)
  for (let i = 0; i < 16; i++) m.tick(0, 0)
  assert.equal(m.ram[0x7180], 1)
  assert.equal(active(m, 0), 0, 'channel 0 must not ring on under song 1')
  assert.equal(level(m, 0), 0)
  assert.equal(active(m, 1), 1)
})

test('audio: a pattern cut short by its order row is released', () => {
  // Row 2 lasts 10 ticks (channel 0's pattern); channel 1's 120-tick pattern is cut there
  // and row 3 has nothing for channel 1.
  const m = boot('fn init() { music(2) }', { rom: songRom() })
  for (let i = 0; i < 6; i++) m.tick(0, 0)
  assert.equal(active(m, 1), 1)
  for (let i = 0; i < 9; i++) m.tick(0, 0) // tick 15: inside row 3
  assert.equal(m.ram[0x7181], 3)
  assert.equal(active(m, 0), 1)
  assert.equal(active(m, 1), 0, 'channel 1 must not ring on into row 3')
  for (let i = 0; i < 10; i++) m.tick(0, 0) // tick 25: back in row 2
  assert.equal(m.ram[0x7181], 2)
  assert.equal(active(m, 1), 1)
})

// ---------------------------------------------------------------- nil and forward use

test('wick: nil is the null str and ref', () => {
  const log = traces(`
    struct P { hp: int }
    var a: P
    var r: ref P
    var s: str = nil
    var names: str[2] = ["x", nil]
    fn pick(i: int) -> ref P {
      if i == 0 { return nil }
      return &a
    }
    fn is_none(p: ref P) -> bool { return p == nil }
    fn init() {
      trace(r == nil)
      trace(s == nil)
      trace(nil != s)
      trace(names[0] == nil)
      trace(names[1] == nil)
      trace(pick(0) == nil)
      trace(pick(1) == nil)
      r = &a
      trace(r != nil)
      r = nil
      trace(is_none(r))
      trace(is_none(nil))
      trace(len(nil))
    }`)
  assert.deepEqual(log, ['1', '1', '0', '0', '1', '1', '0', '1', '1', '1', '0'])
})

test('wick: nil has no type of its own', () => {
  for (const src of [
    'fn init() { let x = nil }',
    'fn init() { trace(nil == nil) }',
    'fn init() { trace(nil) }',
    'var n: int = nil',
    'const N = nil',
    'fn init() { let x = 1 + nil }',
    'fn f() -> int { return nil }',
    'fn init() { let b = true\n b = nil }',
  ]) {
    assert.equal(compileErrors(src)[0].code, 'E_TYPE', src)
  }
  assert.equal(compileErrors('fn init() { let nil = 1 }')[0].code, 'E_SYNTAX')
})

test('wick: function bodies and signatures see every top-level declaration', () => {
  const log = traces(`
    fn init() {
      g = LIMIT + 1
      trace(g)
      box.w = 7
      trace(area(&box))
      table[1] = 5
      trace(table[1] + SIZE)
    }
    fn area(b: ref Box) -> int { return b.w * b.w }
    var g = 0
    const LIMIT = 41
    struct Box { w: int }
    var box: Box
    const SIZE = 3
    var table: int[SIZE]`)
  assert.deepEqual(log, ['42', '49', '8'])
})

test('wick: structs can refer to each other through ref', () => {
  const log = traces(`
    struct Node { next: ref Node, owner: ref List, v: int }
    struct List { head: ref Node, n: int }
    var list: List
    var nodes: Node[2]
    fn init() {
      nodes[0].v = 10
      nodes[1].v = 20
      nodes[0].next = &nodes[1]
      nodes[0].owner = &list
      list.head = &nodes[0]
      list.n = 2
      trace(list.head.next.v)
      trace(list.head.owner.n)
      trace(list.head.next.next == nil)
    }`)
  assert.deepEqual(log, ['20', '2', '1'])
})

test('wick: top level is still ordered', () => {
  assert.equal(compileErrors('const A = B + 1\nconst B = 2')[0].code, 'E_UNDEFINED')
  assert.equal(compileErrors('var p: P\nstruct P { x: int }')[0].code, 'E_UNDEFINED')
  assert.equal(compileErrors('var t: int[N]\nconst N = 4')[0].code, 'E_UNDEFINED')
  assert.equal(compileErrors('struct A { b: B }\nstruct B { x: int }')[0].code, 'E_UNDEFINED')
  assert.equal(compileErrors('var x = Y\nconst Y = 2')[0].code, 'E_UNDEFINED')
})

test('wick: globals keep declaration order whatever uses them first', () => {
  const m = run(`
    fn init() { b = 2\n a = 1 }
    var a = 0
    var b = 0`)
  assert.equal(m.ram[0x8000], 1)
  assert.equal(m.ram[0x8004], 2)
})

// ---------------------------------------------------------------- cart files

const hello = readFileSync(new URL('../../examples/hello.lantern', import.meta.url), 'utf8')

test('rom: the checksum covers the header fields', () => {
  const bytes = encodeRom(buildCart(hello).rom)
  decodeRom(bytes)
  for (const at of [5, 6, 7, 8, 9, 10, 11]) {
    const bad = bytes.slice()
    bad[at] ^= 0x01
    assert.throws(() => decodeRom(bad), `a changed byte ${at} must be rejected`)
  }
})

test('cart: any number of CRs before a line feed is ignored', () => {
  const canonical = serializeCart(parseCart(hello).cart)
  assert.equal(serializeCart(parseCart(hello.replace(/\n/g, '\r\n')).cart), canonical)
  assert.equal(serializeCart(parseCart(hello.replace(/\n/g, '\r\r\n')).cart), canonical)
})
