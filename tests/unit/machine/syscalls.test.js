// Syscall dispatch (docs/spec/05-syscalls.md): the calls the machine implements
// itself, and how the graphics and sound calls are handed to the GPU and APU.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SYSCALLS, TRACE_LIMIT } from '../../../src/spec/isa.js'
import { REG, DEFAULT_SEED } from '../../../src/spec/memory.js'
import { fsin, fcos, fatan2, fsqrt, mulf, xorshift32 } from '../../../src/machine/mathlib.js'
import { bootAsm, runAsm, evalAsm, sys, sysCall, peek32, cstr, END, T } from './util.js'

const FIX = (v) => Math.round(v * 65536)
const INT_MIN = -2147483648
const INT_MAX = 2147483647

test('every syscall in the table pops its arguments and pushes exactly one cell', () => {
  for (const s of SYSCALLS) {
    const args = s.params.map(() => 'PUSH8 0').join('\n')
    const m = runAsm(`PUSH32 12345\n${args}\nSYS ${s.id}\nDROP\n${T}${END}`, { spy: true })
    assert.equal(m.fault, null, `${s.name}: ${JSON.stringify(m.fault)}`)
    assert.equal(m.traceLog.at(-1), '12345', `${s.name} must leave the stack balanced`)
  }
  assert.equal(SYSCALLS.length, 58)
})

test('void syscalls push 0', () => {
  for (const s of SYSCALLS.filter((s) => s.returns === 'void')) {
    const args = s.params.map(() => 'PUSH8 1').join('\n')
    const m = runAsm(`${args}\nSYS ${s.name}\n${T}${END}`, { spy: true })
    assert.equal(m.traceLog.at(-1), '0', s.name)
  }
})

// ---------------------------------------------------------------------------
// Math

test('sin, cos, atan2, sqrt use the shared math library', () => {
  for (const t of [0, FIX(0.25), FIX(0.125), FIX(-0.3), 123456789, -1]) {
    assert.equal(sys('sin', t), fsin(t))
    assert.equal(sys('cos', t), fcos(t))
  }
  assert.equal(sys('sin', FIX(0.25)), 65536)
  assert.equal(sys('cos', FIX(0.5)), -65536)
  assert.equal(sys('atan2', FIX(1), 0), 16384)
  assert.equal(sys('atan2', 0, FIX(-1)), 32768)
  assert.equal(sys('atan2', 0, 0), 0)
  assert.equal(sys('atan2', -300, 700), fatan2(-300, 700), 'dy is the first argument')
  assert.equal(sys('sqrt', FIX(16)), FIX(4))
  assert.equal(sys('sqrt', FIX(2.25)), FIX(1.5))
  assert.equal(sys('sqrt', FIX(-4)), 0)
  assert.equal(sys('sqrt', INT_MAX), fsqrt(INT_MAX))
})

test('abs, min, max, clamp, sgn work on raw values', () => {
  assert.equal(sys('abs', -3), 3)
  assert.equal(sys('abs', 3), 3)
  assert.equal(sys('abs', FIX(-1.5)), FIX(1.5))
  assert.equal(sys('abs', 0), 0)
  assert.equal(sys('abs', INT_MIN), INT_MIN, 'wraps like NEG')
  assert.equal(sys('min', 3, 7), 3)
  assert.equal(sys('min', 7, 3), 3)
  assert.equal(sys('min', -1, INT_MIN), INT_MIN)
  assert.equal(sys('max', 3, 7), 7)
  assert.equal(sys('max', -3, -7), -3)
  assert.equal(sys('max', INT_MAX, 0), INT_MAX)
  assert.equal(sys('clamp', 15, 0, 10), 10)
  assert.equal(sys('clamp', -5, 0, 10), 0)
  assert.equal(sys('clamp', 5, 0, 10), 5)
  assert.equal(sys('clamp', FIX(-0.5), 0, FIX(1)), 0)
  assert.equal(sys('clamp', 5, 10, 0), 10, 'max(lo, min(x, hi)) when lo > hi')
  assert.equal(sys('sgn', FIX(-2.5)), -1)
  assert.equal(sys('sgn', 0), 0)
  assert.equal(sys('sgn', 1), 1)
  assert.equal(sys('sgn', INT_MIN), -1)
})

test('floor, ceil, round take a fix and return an int', () => {
  assert.equal(sys('floor', FIX(1.5)), 1)
  assert.equal(sys('floor', FIX(-1.5)), -2)
  assert.equal(sys('floor', FIX(3)), 3)
  assert.equal(sys('floor', -1), -1)
  assert.equal(sys('ceil', FIX(1.25)), 2)
  assert.equal(sys('ceil', FIX(-1.25)), -1)
  assert.equal(sys('ceil', FIX(3)), 3)
  assert.equal(sys('ceil', 1), 1)
  assert.equal(sys('round', FIX(2.5)), 3)
  assert.equal(sys('round', FIX(-2.5)), -2)
  assert.equal(sys('round', FIX(2.4999)), 2)
  assert.equal(sys('round', FIX(-2.75)), -3)
  assert.equal(sys('floor', INT_MIN), -32768)
  assert.equal(sys('floor', INT_MAX), 32767)
})

test('lerp(a, b, t) = a + MULF(b - a, t)', () => {
  assert.equal(sys('lerp', 0, FIX(10), FIX(0.5)), FIX(5))
  assert.equal(sys('lerp', FIX(10), 0, FIX(0.25)), FIX(7.5))
  assert.equal(sys('lerp', FIX(2), FIX(4), 0), FIX(2))
  assert.equal(sys('lerp', FIX(2), FIX(4), FIX(1)), FIX(4))
  assert.equal(sys('lerp', FIX(2), FIX(4), FIX(2)), FIX(6), 't is not clamped')
  assert.equal(sys('lerp', 0, -1, 1), -1, 'the multiply floors')
  const [a, b, t] = [INT_MAX, INT_MIN, FIX(0.5)]
  assert.equal(sys('lerp', a, b, t), (a + mulf((b - a) | 0, t)) | 0, 'everything wraps to 32 bits')
})

// ---------------------------------------------------------------------------
// Random numbers

test('rnd: xorshift32 on the RNG register, unsigned modulo', () => {
  for (const seed of [1, 12345, 0x80000000, 0xfffffffe, DEFAULT_SEED]) {
    const m = runAsm(`PUSH8 100\nSYS rnd\n${T}PUSH32 1000000\nSYS rnd\n${T}PUSH32 ${INT_MAX}\nSYS rnd\n${T}${END}`, { seed })
    let x = seed
    const expected = [100, 1000000, INT_MAX].map((n) => {
      x = xorshift32(x)
      return String(x % n)
    })
    assert.deepEqual(m.traceLog, expected, `seed ${seed}`)
    assert.equal(peek32(m, REG.RNG) >>> 0, x, 'the state lives in the RNG register')
  }
  assert.equal(xorshift32(1), 270369)
  assert.deepEqual(runAsm(`PUSH8 1\nSYS srand\nDROP\nPUSH8 100\nSYS rnd\n${T}PUSH8 100\nSYS rnd\n${T}${END}`).traceLog, ['69', '89'])
})

test('rnd(n) with n <= 0 is 0 but still advances the generator', () => {
  const m = runAsm(`PUSH8 0\nSYS rnd\n${T}PUSH8 -5\nSYS rnd\n${T}PUSH8 100\nSYS rnd\n${T}${END}`, { seed: 1 })
  const third = xorshift32(xorshift32(xorshift32(1)))
  assert.deepEqual(m.traceLog, ['0', '0', String(third % 100)])
})

test('rnd(1) is always 0; results stay below n', () => {
  const m = runAsm(
    `ENTER 1
     PUSH16 2000
     STORE 0
   loop:
     PUSH8 1
     SYS rnd
     JNZ bad
     PUSH8 7
     SYS rnd
     DUP
     PUSH8 0
     LT
     JNZ bad
     PUSH8 7
     GE
     JNZ bad
     LOAD 0
     PUSH8 1
     SUB
     DUP
     STORE 0
     JNZ loop
     ${END}
   bad:
     PUSH8 1
     ${T}${END}`
  )
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, [])
})

test('rndf: the top 16 bits of the new state, so 0 <= result < 1', () => {
  const m = runAsm(`SYS rndf\n${T}SYS rndf\n${T}${END}`, { seed: 0xcafe })
  const a = xorshift32(0xcafe)
  const b = xorshift32(a)
  assert.deepEqual(m.traceLog, [String(a >>> 16), String(b >>> 16)])
})

test('srand sets the state; 0 selects the default seed', () => {
  const state = (s) => peek32(runAsm(`PUSH32 ${s}\nSYS srand\nDROP\n${END}`), REG.RNG) >>> 0
  assert.equal(state(1), 1)
  assert.equal(state(-1), 0xffffffff)
  assert.equal(state(0), DEFAULT_SEED)
})

test('the RNG register is the truth: poking it changes the sequence', () => {
  const m = runAsm(`PUSH8 1\nSTG32 0x7158\nPUSH8 100\nSYS rnd\n${T}${END}`, { seed: 999 })
  assert.deepEqual(m.traceLog, ['69'])
})

// ---------------------------------------------------------------------------
// Input

const BUTTONS = { LEFT: 0, RIGHT: 1, UP: 2, DOWN: 3, A: 4, B: 5, START: 6 }

/** Run `ticks` of pad input through an update that traces syscall(b, p) for each pair. */
function inputTrace(name, pairs, pads) {
  const body = pairs.map(([b, p]) => `PUSH8 ${b}\nPUSH8 ${p}\nSYS ${name}\n${T}`).join('')
  const { m } = bootAsm(`update:\n${body}${END}`)
  const frames = []
  for (const [b0, b1] of pads) {
    m.traceLog.length = 0
    m.tick(b0, b1)
    frames.push(m.traceLog.join(''))
  }
  return frames
}

test('held: every button on both pads', () => {
  const pairs = []
  for (let p = 0; p < 2; p++) for (let b = 0; b < 7; b++) pairs.push([b, p])
  const frames = inputTrace('held', pairs, [[0b1010101, 0b0101010], [0, 0x7f], [1 << BUTTONS.START, 0]])
  assert.deepEqual(frames, ['1010101' + '0101010', '0000000' + '1111111', '0000001' + '0000000'])
})

test('pressed and released compare this frame with the previous one', () => {
  const A = 1 << BUTTONS.A
  const L = 1 << BUTTONS.LEFT
  const pads = [[A, 0], [A | L, L], [L, 0], [0, 0], [0, 0]]
  const pairs = [[BUTTONS.A, 0], [BUTTONS.LEFT, 0], [BUTTONS.LEFT, 1]]
  assert.deepEqual(inputTrace('held', pairs, pads), ['100', '111', '010', '000', '000'])
  assert.deepEqual(inputTrace('pressed', pairs, pads), ['100', '011', '000', '000', '000'])
  assert.deepEqual(inputTrace('released', pairs, pads), ['000', '000', '101', '010', '000'])
})

test('input syscalls: a button outside 0-6 or a pad outside 0-1 is false', () => {
  const bad = [[7, 0], [-1, 0], [8, 0], [31, 0], [32, 0], [0, 2], [0, -1], [4, 100]]
  for (const name of ['held', 'pressed', 'released']) {
    assert.deepEqual(inputTrace(name, bad, [[0x7f, 0x7f], [0, 0]]), ['00000000', '00000000'], name)
  }
  // bit 7 of the register is not a button even if a program pokes it
  const m = runAsm(`PUSH32 0xFF\nSTG8 0x7150\nPUSH8 7\nPUSH8 0\nSYS held\n${T}PUSH8 6\nPUSH8 0\nSYS held\n${T}${END}`)
  assert.deepEqual(m.traceLog, ['0', '1'])
})

test('input syscalls read the registers, so a poke is seen', () => {
  const m = runAsm(`PUSH8 16\nSTG8 0x7151\nPUSH8 4\nPUSH8 1\nSYS held\n${T}PUSH8 4\nPUSH8 1\nSYS pressed\n${T}${END}`)
  assert.deepEqual(m.traceLog, ['1', '1'])
})

// ---------------------------------------------------------------------------
// Memory

test('peek and poke: bytes, low byte only, addresses wrap', () => {
  const m = runAsm(`
    ${sysCall('poke', 0x9000, 0x1ff)}
    DROP
    ${sysCall('peek', 0x9000)}
    ${T}
    ${sysCall('peek', 0x19000)}
    ${T}
    ${sysCall('poke', -1, 0x42)}
    DROP
    ${sysCall('peek', 0xffff)}
    ${T}
    ${sysCall('peek', 0x9001)}
    ${T}
    ${END}`)
  assert.deepEqual(m.traceLog, ['255', '255', '66', '0'])
  assert.equal(m.ram[0xffff], 0x42)
})

test('peek32 and poke32: little-endian, signed, wrap around the top of memory', () => {
  const m = runAsm(`
    ${sysCall('poke32', 0x9000, 0x11223344)}
    DROP
    ${sysCall('peek32', 0x9000)}
    ${T}
    ${sysCall('poke32', 0x9010, -2)}
    DROP
    ${sysCall('peek32', 0x9010)}
    ${T}
    ${sysCall('poke32', 0xfffe, 0x0a0b0c0d)}
    DROP
    ${sysCall('peek32', 0x1fffe)}
    ${T}
    ${END}`)
  assert.deepEqual(m.traceLog, [String(0x11223344), '-2', String(0x0a0b0c0d)])
  assert.deepEqual([...m.ram.subarray(0x9000, 0x9004)], [0x44, 0x33, 0x22, 0x11])
  assert.deepEqual([m.ram[0xfffe], m.ram[0xffff], m.ram[0], m.ram[1]], [0x0d, 0x0c, 0x0b, 0x0a])
})

function memTest(setup, call) {
  const { m } = bootAsm(`${call}\nDROP\n${END}`, { spy: true })
  setup(m.ram)
  m.tick(0, 0)
  assert.equal(m.fault, null)
  return m.ram
}

test('memcpy copies n bytes; overlapping ranges behave as if copied through a buffer', () => {
  const fill = (ram) => {
    for (let i = 0; i < 16; i++) ram[0x9000 + i] = i + 1
  }
  let ram = memTest(fill, sysCall('memcpy', 0xa000, 0x9000, 16))
  assert.deepEqual([...ram.subarray(0xa000, 0xa011)], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 0])
  ram = memTest(fill, sysCall('memcpy', 0x9004, 0x9000, 8)) // forward overlap
  assert.deepEqual([...ram.subarray(0x9000, 0x9010)], [1, 2, 3, 4, 1, 2, 3, 4, 5, 6, 7, 8, 13, 14, 15, 16])
  ram = memTest(fill, sysCall('memcpy', 0x9000, 0x9004, 8)) // backward overlap
  assert.deepEqual([...ram.subarray(0x9000, 0x9010)], [5, 6, 7, 8, 9, 10, 11, 12, 9, 10, 11, 12, 13, 14, 15, 16])
  ram = memTest(fill, sysCall('memcpy', 0x9000, 0x9000, 16)) // onto itself
  assert.deepEqual([...ram.subarray(0x9000, 0x9004)], [1, 2, 3, 4])
})

test('memcpy: n <= 0 does nothing; addresses wrap; n is capped at 65,536', () => {
  const fill = (ram) => {
    for (let i = 0; i < 8; i++) ram[0x9000 + i] = i + 1
    ram[0xfffe] = 0xaa
    ram[0xffff] = 0xbb
    ram[0x0000] = 0xcc
    ram[0x0001] = 0xdd
  }
  for (const n of [0, -1, INT_MIN]) {
    const ram = memTest(fill, sysCall('memcpy', 0xa000, 0x9000, n))
    assert.ok(ram.subarray(0xa000, 0xa010).every((b) => b === 0), `n = ${n}`)
  }
  // source wraps past the top of memory
  let ram = memTest(fill, sysCall('memcpy', 0xa000, 0xfffe, 4))
  assert.deepEqual([...ram.subarray(0xa000, 0xa004)], [0xaa, 0xbb, 0xcc, 0xdd])
  // destination wraps, and addresses are taken modulo 65,536
  ram = memTest(fill, sysCall('memcpy', 0x1fffe, 0x19000, 4))
  assert.deepEqual([ram[0xfffe], ram[0xffff], ram[0], ram[1]], [1, 2, 3, 4])
  // overlapping and wrapping at once: shift the top of memory forward by one byte
  ram = memTest(fill, sysCall('memcpy', 0xffff, 0xfffe, 3))
  assert.deepEqual([ram[0xfffe], ram[0xffff], ram[0], ram[1]], [0xaa, 0xaa, 0xbb, 0xcc])
  // a huge n is a full rotation of memory at most: here a no-op shift by 0 …
  ram = memTest(fill, sysCall('memcpy', 0x9000, 0x9000, INT_MAX))
  assert.deepEqual([...ram.subarray(0x9000, 0x9008)], [1, 2, 3, 4, 5, 6, 7, 8])
  // … and a rotation by one byte copies exactly 65,536 bytes from a snapshot
  const before = new Uint8Array(65536)
  ram = memTest((r) => {
    fill(r)
    before.set(r)
  }, sysCall('memcpy', 1, 0, 70000))
  // the program itself ran after the snapshot but touches no RAM before the copy
  for (const a of [0x9001, 0x9005, 0x0000, 0x0001, 0x0002]) assert.equal(ram[a], before[(a - 1) & 0xffff], `address ${a}`)
})

test('memset fills n bytes with the low byte of v, with the same limits', () => {
  let ram = memTest(() => {}, sysCall('memset', 0x9000, 0x1ab, 4))
  assert.deepEqual([...ram.subarray(0x8fff, 0x9005)], [0, 0xab, 0xab, 0xab, 0xab, 0])
  for (const n of [0, -1]) {
    ram = memTest(() => {}, sysCall('memset', 0x9000, 7, n))
    assert.equal(ram[0x9000], 0)
  }
  ram = memTest(() => {}, sysCall('memset', 0xfffe, 9, 4)) // wraps
  assert.deepEqual([ram[0xfffd], ram[0xfffe], ram[0xffff], ram[0], ram[1], ram[2]], [0, 9, 9, 9, 9, 0])
  ram = memTest(() => {}, sysCall('memset', 0x12345, 5, INT_MAX)) // capped: all of memory, once
  // (the firmware then latches input and counts the frame, so skip those registers)
  assert.ok(ram.every((b, addr) => b === 5 || (addr >= REG.BTN0 && addr < REG.FRAME + 4)))
})

// ---------------------------------------------------------------------------
// System

test('frame() reads the FRAME register', () => {
  const m = runAsm(`update:\nSYS frame\n${T}${END}`, { ticks: 3 })
  assert.deepEqual(m.traceLog, ['0', '1', '2'])
  const poked = runAsm(`PUSH32 -5\nSTG32 0x715C\nSYS frame\n${T}${END}`)
  assert.deepEqual(poked.traceLog, ['-5'])
})

test('trace_int, trace_fix (4 digits) and trace_str', () => {
  const data = Uint8Array.from([...cstr('hello, lantern!'), ...cstr('')])
  const m = runAsm(
    `
    PUSH32 -42
    SYS trace_int
    DROP
    PUSH32 ${INT_MIN}
    SYS trace_int
    DROP
    PUSH32 ${FIX(-0.5)}
    SYS trace_fix
    DROP
    PUSH32 ${FIX(3.75)}
    SYS trace_fix
    DROP
    PUSH32 1
    SYS trace_fix
    DROP
    PUSH32 0x8000
    SYS trace_str
    DROP
    PUSH32 0x8010        ; the empty string
    SYS trace_str
    DROP
    PUSH8 0              ; null is the empty string too
    SYS trace_str
    DROP
    PUSH32 0x18000       ; string addresses wrap to 16 bits
    SYS trace_str
    DROP
    ${END}`,
    { rom: { data } }
  )
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['-42', '-2147483648', '-0.5000', '3.7500', '0.0000', 'hello, lantern!', '', '', 'hello, lantern!'])
})

test('trace: onTrace is called with each text', () => {
  const { m } = bootAsm(`update:\nSYS frame\n${T}${END}`)
  const seen = []
  m.onTrace = (text) => seen.push(text)
  m.tick(0, 0)
  m.tick(0, 0)
  assert.deepEqual(seen, ['0', '1'])
  assert.deepEqual(m.traceLog, ['0', '1'])
  m.onTrace = () => {
    throw new Error('host bug')
  }
  assert.doesNotThrow(() => m.tick(0, 0))
  assert.equal(m.fault, null, 'a failing listener does not disturb the machine')
  assert.deepEqual(m.traceLog, ['0', '1', '2'])
  m.onTrace = null
  m.tick(0, 0)
  assert.equal(m.traceLog.length, 4)
})

test('trace: the log keeps at most 10,000 entries', () => {
  const { m } = bootAsm(`
    ENTER 1
  loop:
    LOAD 0
    ${T}
    LOAD 0
    PUSH8 1
    ADD
    DUP
    STORE 0
    PUSH16 10050
    LT
    JNZ loop
    ${END}`)
  let calls = 0
  m.onTrace = () => calls++
  m.tick(0, 0)
  assert.equal(m.fault, null)
  assert.equal(m.traceLog.length, TRACE_LIMIT)
  assert.equal(m.traceLog[0], '0')
  assert.equal(m.traceLog[TRACE_LIMIT - 1], String(TRACE_LIMIT - 1), 'later traces are discarded, not earlier ones')
  assert.equal(calls, 10050, 'the listener still hears every trace')
})

test('len and char_at', () => {
  const data = Uint8Array.from([...cstr('lantern'), ...cstr(''), 200, 0])
  const m = runAsm(
    `
    ${sysCall('len', 0x8000)}
    ${T}
    ${sysCall('len', 0x8003)}
    ${T}
    ${sysCall('len', 0x8008)}
    ${T}
    ${sysCall('len', 0)}
    ${T}
    ${sysCall('len', 0x18000)}
    ${T}
    ${sysCall('char_at', 0x8000, 0)}
    ${T}
    ${sysCall('char_at', 0x8000, 6)}
    ${T}
    ${sysCall('char_at', 0x8000, 7)}
    ${T}
    ${sysCall('char_at', 0x8000, 9)}
    ${T}
    ${sysCall('char_at', 0x8000, -0x8000 + 0x8001)}
    ${T}
    ${sysCall('char_at', 0, 3)}
    ${T}
    ${sysCall('char_at', 0x8009, 0)}
    ${T}
    ${END}`,
    { rom: { data } }
  )
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['7', '4', '0', '0', '7', String('l'.charCodeAt(0)), String('n'.charCodeAt(0)), '0', '200', String('a'.charCodeAt(0)), '0', '200'])
})

test('null is the value 0 only: 0x10000 is address 0 and is read as a string there', () => {
  const m = runAsm(`
    PUSH8 90
    STG8 0x0000
    PUSH8 0
    SYS trace_str
    DROP
    PUSH32 0x10000
    SYS trace_str
    DROP
    ${sysCall('len', 0)}
    ${T}
    ${sysCall('len', 0x10000)}
    ${T}
    ${sysCall('char_at', 0, 0)}
    ${T}
    ${sysCall('char_at', 0x10000, 0)}
    ${T}
    ${END}`)
  assert.deepEqual(m.traceLog, ['', 'Z', '0', '1', '0', '90'])
})

test('len: a string that runs off the top of memory wraps; memory without a NUL stops at 65,536', () => {
  const { m } = bootAsm(`${sysCall('len', 0xfffe)}\n${T}${sysCall('len', 0x9000)}\n${T}${END}`)
  m.ram.fill(1)
  m.ram[0x0005] = 0
  m.tick(0, 0)
  assert.equal(m.traceLog[0], String(2 + 5))
  assert.equal(m.traceLog[1], String(0x10000 - 0x9000 + 5))
  const { m: full } = bootAsm(`${sysCall('len', 0x9000)}\nSTG32 0x9100\nl:\nJMP l`)
  full.ram.fill(1)
  full.tick(0, 0)
  assert.equal(full.fault, null)
  // the result was stored by STG32 before anything could be traced
  assert.equal(peek32(full, 0x9100), 65536)
})

test('save and load: 16 slots at 0x7190, other slots ignored', () => {
  const m = runAsm(`
    ${sysCall('save', 0, 123456789)}
    DROP
    ${sysCall('save', 15, -7)}
    DROP
    ${sysCall('save', 16, 111)}
    DROP
    ${sysCall('save', -1, 222)}
    DROP
    ${sysCall('load', 0)}
    ${T}
    ${sysCall('load', 15)}
    ${T}
    ${sysCall('load', 16)}
    ${T}
    ${sysCall('load', -1)}
    ${T}
    ${sysCall('load', 7)}
    ${T}
    ${END}`)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['123456789', '-7', '0', '0', '0'])
  assert.equal(peek32(m, REG.SAVE), 123456789)
  assert.equal(peek32(m, REG.SAVE + 60), -7)
  assert.equal(m.ram[REG.SAVE - 1], 0, 'slot -1 did not write below the block')
  assert.equal(m.ram[REG.SAVE + 64], 0, 'slot 16 did not write above the block')
  assert.deepEqual([...m.ram.subarray(REG.SAVE, REG.SAVE + 4)], [0x15, 0xcd, 0x5b, 0x07])
})

test('load reads what the host supplied; saves survive a reset', () => {
  const save = new Uint8Array(64)
  save.set([0x2a, 0, 0, 0], 8) // slot 2 = 42
  const { m } = bootAsm(`${sysCall('load', 2)}\n${T}${sysCall('load', 3)}\n${T}${sysCall('save', 3, 9)}\nDROP\n${END}`, { save })
  m.tick(0, 0)
  assert.deepEqual(m.traceLog, ['42', '0'])
  m.reset()
  m.tick(0, 0)
  assert.deepEqual(m.traceLog, ['42', '9'])
})

// ---------------------------------------------------------------------------
// Graphics and sound are delegated

function gpuCalls(asm, results) {
  const { m } = bootAsm(`${asm}\n${END}`, { spy: true, rom: { data: Uint8Array.from(cstr('Hi!')) } })
  if (results) Object.assign(m.gpu, results)
  m.gpu.calls.length = 0
  m.apu.calls.length = 0
  m.tick(0, 0)
  assert.equal(m.fault, null, JSON.stringify(m.fault))
  return m
}

test('graphics syscalls call the matching GPU method with the arguments in order', () => {
  const expectCall = (name, args, expected) => {
    const m = gpuCalls(`${sysCall(name, ...args)}\nDROP`)
    assert.deepEqual(m.gpu.calls, [expected], name)
  }
  expectCall('clear', [3], ['clear', 3])
  expectCall('plot', [1, 2, 3], ['plot', 1, 2, 3])
  expectCall('point', [-1, 2], ['point', -1, 2])
  expectCall('line', [1, 2, 3, 4, 5], ['line', 1, 2, 3, 4, 5])
  expectCall('rect', [1, 2, 3, 4, 5], ['rect', 1, 2, 3, 4, 5])
  expectCall('fill', [1, 2, 3, 4, 5], ['fill', 1, 2, 3, 4, 5])
  expectCall('ring', [1, 2, 3, 4], ['ring', 1, 2, 3, 4])
  expectCall('disc', [1, 2, 3, 4], ['disc', 1, 2, 3, 4])
  expectCall('sprite', [1, 2, 3, 4, 5, 6], ['sprite', 1, 2, 3, 4, 5, 6])
  expectCall('tiles', [1, 2, 3, 4, 5, 6, 7], ['tiles', 1, 2, 3, 4, 5, 6, 7])
  expectCall('tile', [1, 2], ['tile', 1, 2])
  expectCall('tile_set', [1, 2, 3], ['tileSet', 1, 2, 3])
  expectCall('flag', [9], ['flag', 9])
  expectCall('flag_set', [9, 0x81], ['flagSet', 9, 0x81])
  expectCall('camera', [-10, 20], ['camera', -10, 20])
  expectCall('clip', [1, 2, 3, 4], ['clip', 1, 2, 3, 4])
  expectCall('remap', [-1, 0], ['remap', -1, 0])
  expectCall('key', [-1], ['key', -1])
  expectCall('palette', [3, 255, 128, 0], ['palette', 3, 255, 128, 0])
})

test('graphics syscalls return what the GPU returns (0 for void calls)', () => {
  const result = (name, args, results) => {
    const { m } = bootAsm(`${sysCall(name, ...args)}\n${T}${END}`, { spy: true })
    Object.assign(m.gpu, results)
    m.tick(0, 0)
    return Number(m.traceLog[0])
  }
  assert.equal(result('point', [1, 2], { point: () => 11 }), 11)
  assert.equal(result('tile', [1, 2], { tile: () => 200 }), 200)
  assert.equal(result('flag', [1], { flag: () => 0x80 }), 0x80)
  assert.equal(result('print_int', [5, 10, 20, 7], { print: () => 16 }), 16)
  assert.equal(result('plot', [1, 2, 3], { plot: () => 99 }), 0)
  assert.equal(result('clear', [1], { clear: () => 99 }), 0)
})

test('print: strings are read from RAM and numbers are formatted before the GPU sees them', () => {
  const m = gpuCalls(`
    ${sysCall('print_str', 0x8000, 10, 20, 7)}
    ${T}
    ${sysCall('print_str', 0, 1, 2, 3)}
    DROP
    ${sysCall('print_int', -42, 0, 8, 6)}
    DROP
    ${sysCall('print_int', INT_MIN, 0, 8, 6)}
    DROP
    ${sysCall('print_fix', FIX(1.5), 4, 5, 6)}
    DROP
    ${sysCall('print_fix', FIX(-0.5), 4, 5, 6)}
    DROP
    ${sysCall('print_fix', 65535, 4, 5, 6)}
    DROP`)
  assert.deepEqual(m.traceLog, ['0'], 'the spy GPU returns 0 as the pen position')
  assert.deepEqual(m.gpu.calls, [
    ['print', 'Hi!', 10, 20, 7],
    ['print', '', 1, 2, 3],
    ['print', '-42', 0, 8, 6],
    ['print', '-2147483648', 0, 8, 6],
    ['print', '1.50', 4, 5, 6],
    ['print', '-0.50', 4, 5, 6],
    ['print', '0.99', 4, 5, 6],
  ])
})

test('coordinate arguments are clamped to -32768 … 32767; other arguments pass through', () => {
  const m = gpuCalls(`
    ${sysCall('plot', 40000, -40000, 99)}
    DROP
    ${sysCall('fill', INT_MIN, INT_MAX, 70000, -70000, -1)}
    DROP
    ${sysCall('sprite', 300, 100000, -100000, 7, 1000, -1000)}
    DROP
    ${sysCall('camera', 32768, -32769)}
    DROP
    ${sysCall('clip', 100000, -100000, 5, 6)}
    DROP`)
  assert.deepEqual(m.gpu.calls, [
    ['plot', 32767, -32768, 99],
    ['fill', -32768, 32767, 32767, -32768, -1],
    ['sprite', 300, 32767, -32768, 7, 1000, -1000],
    ['camera', 32767, -32768],
    ['clip', 100000, -100000, 5, 6],
  ])
})

test('sound syscalls call the APU', () => {
  const m = gpuCalls(`
    ${sysCall('play', 3, -1)}
    DROP
    ${sysCall('play', 47, 2)}
    DROP
    ${sysCall('music', 5)}
    DROP
    ${sysCall('music', -1)}
    DROP
    ${sysCall('silence', -1)}
    DROP
    ${sysCall('silence', 1)}
    DROP`)
  assert.deepEqual(m.apu.calls, [['play', 3, -1], ['play', 47, 2], ['music', 5], ['music', -1], ['silence', -1], ['silence', 1], ['tick']])
  assert.deepEqual(m.gpu.calls, [])
})
