// Golden conformance tests: CPU and instruction set (docs/spec/01-machine.md).
// Owned by the architect — do not edit. Report disagreements in notes/issues/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runAsm, asmTrace } from '../helpers.js'
import { FAULTS, CYCLES_PER_TICK } from '../../src/spec/isa.js'

const END = 'PUSH8 0\nRET\n'
const T = 'SYS trace_int\nDROP\n'

test('push, add, trace', () => {
  assert.deepEqual(asmTrace('PUSH8 2\nPUSH8 3\nADD'), ['5'])
})

test('push forms sign-extend', () => {
  assert.deepEqual(asmTrace('PUSH8 -1'), ['-1'])
  assert.deepEqual(asmTrace('PUSH16 -300'), ['-300'])
  assert.deepEqual(asmTrace('PUSH16 32767'), ['32767'])
  assert.deepEqual(asmTrace('PUSH32 -123456789'), ['-123456789'])
  assert.deepEqual(asmTrace('PUSH32 0x7FFFFFFF\nPUSH8 1\nADD'), ['-2147483648'])
})

const BINOPS = [
  ['SUB', 7, 3, 4],
  ['MUL', 6, 7, 42],
  ['MUL', 65536, 65536, 0],
  ['MUL', 0x10001, 0x10001, 131073],
  ['MUL', -3, 5, -15],
  ['DIV', 7, 2, 3],
  ['DIV', -7, 2, -3],
  ['DIV', 7, -2, -3],
  ['DIV', -2147483648, -1, -2147483648],
  ['MOD', 7, 3, 1],
  ['MOD', -7, 3, -1],
  ['MOD', 7, -3, 1],
  ['MULF', 98304, 163840, 245760], // 1.5 * 2.5 = 3.75
  ['MULF', -98304, 163840, -245760],
  ['MULF', -1, 1, -1], // floor, not truncate
  ['MULF', 6553600, 6553600, 655360000], // 100.0 * 100.0 = 10000.0
  ['DIVF', 65536, 196608, 21845], // 1 / 3
  ['DIVF', -65536, 196608, -21845], // truncates toward zero
  ['DIVF', 458752, 131072, 229376], // 7 / 2 = 3.5
  ['AND', 12, 10, 8],
  ['OR', 12, 10, 14],
  ['XOR', 12, 10, 6],
  ['SHL', 1, 4, 16],
  ['SHL', 1, 33, 2], // count is masked to 5 bits
  ['SHR', -1, 28, 15],
  ['SAR', -16, 2, -4],
  ['EQ', 3, 3, 1],
  ['EQ', 3, 4, 0],
  ['NE', 3, 4, 1],
  ['LT', 2, 3, 1],
  ['LT', -1, 0, 1],
  ['LT', 3, 3, 0],
  ['LE', 3, 3, 1],
  ['GT', 2, 3, 0],
  ['GT', 0, -5, 1],
  ['GE', 2, 3, 0],
  ['GE', 3, 3, 1],
]

for (const [op, a, b, expected] of BINOPS) {
  test(`${op} ${a} ${b} = ${expected}`, () => {
    assert.deepEqual(asmTrace(`PUSH32 ${a}\nPUSH32 ${b}\n${op}`), [String(expected)])
  })
}

test('unary operators', () => {
  assert.deepEqual(asmTrace('PUSH8 5\nNEG'), ['-5'])
  assert.deepEqual(asmTrace('PUSH8 0\nNOT'), ['-1'])
  assert.deepEqual(asmTrace('PUSH8 0\nLNOT'), ['1'])
  assert.deepEqual(asmTrace('PUSH8 5\nLNOT'), ['0'])
})

test('stack manipulation', () => {
  assert.deepEqual(asmTrace('PUSH8 3\nDUP\nMUL'), ['9'])
  assert.deepEqual(asmTrace('PUSH8 10\nPUSH8 3\nSWAP\nSUB'), ['-7'])
  assert.deepEqual(asmTrace('PUSH8 2\nPUSH8 5\nOVER\nADD\nADD'), ['9'])
  assert.deepEqual(asmTrace('PUSH8 1\nPUSH8 2\nDROP'), ['1'])
})

test('locals, jumps and a counting loop', () => {
  const m = runAsm(`
    ENTER 2            ; local 0 = i, local 1 = sum
  loop:
    LOAD 0
    PUSH8 10
    LT
    JZ done
    LOAD 1
    LOAD 0
    ADD
    STORE 1
    LOAD 0
    PUSH8 1
    ADD
    STORE 0
    JMP loop
  done:
    LOAD 1
    ${T}
    ${END}`)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['45'])
})

test('JNZ jumps on non-zero', () => {
  const m = runAsm(`
    PUSH8 7
    JNZ yes
    PUSH8 0
    ${T}
    ${END}
  yes:
    PUSH8 1
    ${T}
    ${END}`)
  assert.deepEqual(m.traceLog, ['1'])
})

test('CALL passes arguments as locals and RET returns one value', () => {
  const m = runAsm(`
    PUSH8 4
    PUSH8 5
    CALL add 2
    ${T}
    ${END}
  add:
    LOAD 0
    LOAD 1
    ADD
    RET`)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['9'])
})

test('recursion: factorial', () => {
  const m = runAsm(`
    PUSH8 5
    CALL fact 1
    ${T}
    ${END}
  fact:
    LOAD 0
    PUSH8 2
    LT
    JZ rec
    PUSH8 1
    RET
  rec:
    LOAD 0
    LOAD 0
    PUSH8 1
    SUB
    CALL fact 1
    MUL
    RET`)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['120'])
})

test('RET discards the callee frame, including extra locals and temporaries', () => {
  const m = runAsm(`
    PUSH8 100
    PUSH8 1
    CALL f 1
    ADD
    ${T}
    ${END}
  f:
    ENTER 3
    PUSH8 9
    PUSH8 9
    LOAD 0
    PUSH8 41
    ADD
    RET`)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['142'])
})

test('global memory access is little-endian', () => {
  const m = runAsm(`
    PUSH32 0x11223344
    STG32 0x8000
    LDG8 0x8000
    ${T}
    LDG8 0x8003
    ${T}
    LDG32 0x8000
    ${T}
    PUSH16 0x1FF
    STG8 0x8010
    LDG32 0x8010
    ${T}
    ${END}`)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['68', '17', '287454020', '255'])
  assert.equal(m.ram[0x8001], 0x33)
})

test('indirect memory access; addresses wrap to 16 bits', () => {
  const m = runAsm(`
    PUSH32 0x9000
    PUSH16 0x1FF
    ST8
    PUSH32 0x9000
    LD8
    ${T}
    PUSH32 0x19000
    LD8
    ${T}
    PUSH32 0x9004
    PUSH8 -2
    ST32
    PUSH32 0x9004
    LD32
    ${T}
    PUSH32 0x9007
    LD8
    ${T}
    ${END}`)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['255', '255', '-2', '255'])
})

test('every syscall pushes exactly one result (0 for void)', () => {
  const m = runAsm(`
    PUSH8 7
    SYS trace_int
    ${T}
    ${END}`)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['7', '0'])
})

test('random numbers follow xorshift32', () => {
  const m = runAsm(`
    PUSH8 1
    SYS srand
    DROP
    PUSH8 100
    SYS rnd
    ${T}
    PUSH8 100
    SYS rnd
    ${T}
    ${END}`)
  assert.deepEqual(m.traceLog, ['69', '89'])
})

function expectFault(asm, name, pc) {
  const m = runAsm(asm)
  assert.equal(m.state, 'fault')
  assert.ok(m.fault, 'fault object must be set')
  assert.equal(m.fault.code, FAULTS[name])
  assert.equal(m.fault.name, name)
  if (pc !== undefined) assert.equal(m.fault.pc, pc)
  assert.equal(typeof m.fault.message, 'string')
  return m
}

test('fault: division by zero reports the faulting pc', () => {
  expectFault('PUSH8 1\nPUSH8 0\nDIV\n' + END, 'DIV_ZERO', 4)
  expectFault('PUSH8 1\nPUSH8 0\nMOD\n' + END, 'DIV_ZERO', 4)
  expectFault('PUSH8 1\nPUSH8 0\nDIVF\n' + END, 'DIV_ZERO', 4)
})

test('fault: BOUND', () => {
  expectFault('PUSH8 5\nBOUND 5\n' + END, 'BOUNDS', 2)
  expectFault('PUSH8 -1\nBOUND 5\n' + END, 'BOUNDS', 2)
  assert.deepEqual(asmTrace('PUSH8 4\nBOUND 5'), ['4'])
  assert.deepEqual(asmTrace('PUSH8 0\nBOUND 1'), ['0'])
})

test('fault: bad opcode, bad pc, bad syscall', () => {
  expectFault('.byte 255', 'BAD_OPCODE', 0)
  expectFault('NOP', 'BAD_PC')
  expectFault('SYS 200\n' + END, 'BAD_SYSCALL', 0)
})

test('fault: stack overflow, underflow, call overflow', () => {
  expectFault('l:\nPUSH8 1\nJMP l', 'STACK_OVERFLOW')
  expectFault('DROP\n' + END, 'STACK_UNDERFLOW', 0)
  expectFault('f:\nCALL f 0', 'CALL_OVERFLOW')
})

test('a faulted machine stays faulted and does no more work', () => {
  const m = expectFault('PUSH8 1\nPUSH8 0\nDIV\n' + END, 'DIV_ZERO')
  const cycles = m.cpu.cycles
  const r = m.tick(0, 0)
  assert.equal(r.presented, false)
  assert.equal(m.state, 'fault')
  assert.equal(m.cpu.cycles, cycles)
})

test('HALT stops the machine without a fault', () => {
  const m = runAsm('HALT')
  assert.equal(m.state, 'halted')
  assert.equal(m.fault, null)
  assert.equal(m.tick(0, 0).presented, false)
})

test('the cycle budget suspends a long-running entry', () => {
  const m = runAsm('l:\nJMP l', { ticks: 0 })
  const r1 = m.tick(0, 0)
  assert.equal(r1.presented, false)
  assert.equal(m.state, 'running')
  assert.equal(m.cpu.cycles, CYCLES_PER_TICK)
  m.tick(0, 0)
  assert.equal(m.cpu.cycles, 2 * CYCLES_PER_TICK)
})

test('a ROM with only init presents a frame every tick', () => {
  const m = runAsm(END, { ticks: 0 })
  assert.equal(m.state, 'running')
  assert.equal(m.tick(0, 0).presented, true)
  assert.equal(m.tick(0, 0).presented, true)
  assert.equal(m.state, 'running')
})
