// The CPU: every opcode and every fault (docs/spec/01-machine.md §2).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OPCODES, FAULTS, FAULT_NAMES, STACK_CELLS, CALL_DEPTH } from '../../../src/spec/isa.js'
import { Machine } from '../../../src/machine/machine.js'
import { assemble } from '../../../src/asm/assembler.js'
import { runAsm, bootAsm, evalAsm, END, T } from './util.js'

const INT_MIN = -2147483648
const INT_MAX = 2147483647

/** [assembly leaving one value, expected value] */
const CASES = [
  ['NOP\nPUSH8 7\nNOP', 7],
  ['PUSH8 127', 127],
  ['PUSH8 -128', -128],
  ['PUSH16 -32768', -32768],
  ['PUSH16 32767', 32767],
  [`PUSH32 ${INT_MIN}`, INT_MIN],
  [`PUSH32 ${INT_MAX}`, INT_MAX],
  ['PUSH32 0xFFFFFFFF', -1],
  ['PUSH8 4\nDUP\nADD', 8],
  ['PUSH8 4\nPUSH8 9\nDROP', 4],
  ['PUSH8 4\nPUSH8 9\nSWAP\nDROP', 9],
  ['PUSH8 4\nPUSH8 9\nOVER\nSUB\nADD', 9],
  ['ENTER 3\nPUSH8 42\nSTORE 2\nLOAD 2\nLOAD 0\nADD', 42],
  ['PUSH32 0x12345678\nSTG32 0x8100\nLDG8 0x8101', 0x56],
  ['PUSH32 -2\nSTG32 0x8100\nLDG32 0x8100', -2],
  ['PUSH32 0x1234\nSTG8 0x8100\nLDG32 0x8100', 0x34],
  ['PUSH32 0x80FF\nSTG8 0x8100\nLDG8 0x8100', 0xff],
  ['PUSH32 0x8200\nPUSH32 0x1AB\nST8\nPUSH32 0x8200\nLD8', 0xab],
  ['PUSH32 0x8200\nPUSH32 -123456\nST32\nPUSH32 0x8200\nLD32', -123456],
  [`PUSH32 ${INT_MAX}\nPUSH8 1\nADD`, INT_MIN],
  [`PUSH32 ${INT_MIN}\nPUSH8 1\nSUB`, INT_MAX],
  ['PUSH32 123456789\nPUSH32 987654321\nMUL', Math.imul(123456789, 987654321)],
  [`PUSH32 ${INT_MIN}\nPUSH8 -1\nMUL`, INT_MIN],
  ['PUSH8 -7\nPUSH8 -2\nDIV', 3],
  [`PUSH32 ${INT_MIN}\nPUSH8 -1\nDIV`, INT_MIN],
  [`PUSH32 ${INT_MIN}\nPUSH8 -1\nMOD`, 0],
  [`PUSH32 ${INT_MAX}\nPUSH32 ${INT_MIN}\nDIV`, 0],
  ['PUSH8 -7\nPUSH8 -3\nMOD', -1],
  ['PUSH8 0\nPUSH8 5\nMOD', 0],
  [`PUSH32 ${INT_MIN}\nNEG`, INT_MIN],
  ['PUSH8 0\nNEG', 0],
  ['PUSH32 -32768\nPUSH32 131072\nMULF', -65536],
  ['PUSH32 1\nPUSH32 1\nMULF', 0],
  [`PUSH32 ${INT_MIN}\nPUSH32 ${INT_MIN}\nMULF`, 0],
  ['PUSH32 65536\nPUSH32 1\nDIVF', 0],
  [`PUSH32 ${INT_MIN}\nPUSH32 65536\nDIVF`, INT_MIN],
  ['PUSH32 -458752\nPUSH32 131072\nDIVF', -229376],
  ['PUSH32 0x0FF0\nPUSH32 0x00FF\nAND', 0x00f0],
  ['PUSH32 0x0FF0\nPUSH32 0x00FF\nOR', 0x0fff],
  ['PUSH32 0x0FF0\nPUSH32 0x00FF\nXOR', 0x0f0f],
  ['PUSH32 0x0FF0\nNOT', ~0x0ff0],
  ['PUSH8 1\nPUSH8 31\nSHL', INT_MIN],
  ['PUSH8 1\nPUSH8 32\nSHL', 1],
  ['PUSH8 3\nPUSH8 -1\nSHL', INT_MIN], // -1 & 31 = 31
  ['PUSH8 -1\nPUSH8 0\nSHR', -1],
  ['PUSH8 -1\nPUSH8 1\nSHR', INT_MAX],
  ['PUSH8 -1\nPUSH8 33\nSHR', INT_MAX],
  [`PUSH32 ${INT_MIN}\nPUSH8 31\nSAR`, -1],
  ['PUSH8 -8\nPUSH8 33\nSAR', -4],
  ['PUSH8 5\nPUSH8 5\nEQ', 1],
  ['PUSH8 5\nPUSH8 5\nNE', 0],
  [`PUSH32 ${INT_MIN}\nPUSH32 ${INT_MAX}\nLT`, 1],
  ['PUSH8 -1\nPUSH8 1\nLT', 1],
  ['PUSH8 4\nPUSH8 3\nLE', 0],
  ['PUSH8 -3\nPUSH8 -3\nLE', 1],
  ['PUSH8 4\nPUSH8 3\nGT', 1],
  ['PUSH8 -4\nPUSH8 3\nGE', 0],
  ['PUSH8 -4\nPUSH8 -4\nGE', 1],
  ['PUSH8 -4\nLNOT', 0],
  ['PUSH8 0\nLNOT', 1],
  ['JMP over\nPUSH8 1\nSYS trace_int\nover:\nPUSH8 2', 2],
  ['PUSH8 0\nJZ a\nPUSH8 1\nJMP b\na:\nPUSH8 2\nb:', 2],
  ['PUSH8 9\nJZ a\nPUSH8 1\nJMP b\na:\nPUSH8 2\nb:', 1],
  ['PUSH8 0\nJNZ a\nPUSH8 1\nJMP b\na:\nPUSH8 2\nb:', 1],
  ['PUSH8 -1\nJNZ a\nPUSH8 1\nJMP b\na:\nPUSH8 2\nb:', 2],
  ['PUSH8 6\nPUSH8 7\nCALL f 2\nJMP done\nf:\nLOAD 0\nLOAD 1\nMUL\nRET\ndone:', 42],
  ['PUSH8 3\nBOUND 4', 3],
  ['PUSH32 65534\nBOUND 65535', 65534],
  ['PUSH8 9\nSYS trace_int\nDROP\nPUSH8 5\nSYS abs', 5],
]

for (const [asm, expected] of CASES) {
  test(`${asm.replace(/\n/g, ' ; ')}  →  ${expected}`, () => {
    const m = runAsm(`${asm}\n${T}${END}`)
    assert.equal(m.fault, null, JSON.stringify(m.fault))
    assert.equal(Number(m.traceLog.at(-1)), expected)
  })
}

test('the cases above exercise every opcode in the table', () => {
  const used = new Set(['HALT', 'RET', 'SYS', 'DROP'])
  for (const [asm] of CASES) for (const line of asm.split('\n')) used.add(line.trim().split(/\s+/)[0])
  for (const o of OPCODES) assert.ok(used.has(o.name), `${o.name} is not covered`)
})

test('every opcode byte in the table is implemented; every other byte is BAD_OPCODE', () => {
  const known = new Set(OPCODES.map((o) => o.op))
  for (let op = 0; op < 256; op++) {
    const code = new Uint8Array(16)
    code[0] = op
    const m = new Machine()
    m.load({ code, entries: { init: 0, update: 0xffff, draw: 0xffff } })
    m.tick(0, 0)
    const bad = m.fault !== null && m.fault.code === FAULTS.BAD_OPCODE
    assert.equal(bad, !known.has(op), `opcode 0x${op.toString(16)}`)
    if (bad) assert.equal(m.fault.pc, 0)
  }
})

test('LOAD and STORE address locals relative to FP', () => {
  const m = runAsm(`
    PUSH8 10
    PUSH8 20
    PUSH8 30
    CALL f 2          ; locals 0, 1 = 20, 30; the 10 below is out of reach
    ${T}
    ${T}
    ${END}
  f:
    ENTER 1
    LOAD 0
    LOAD 1
    ADD
    STORE 2
    LOAD 2
    RET`)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['50', '10'])
})

test('ENTER zeroes the cells it reserves, even if they held old values', () => {
  const m = runAsm(`
    PUSH8 11
    PUSH8 22
    PUSH8 33
    DROP
    DROP
    DROP
    ENTER 3
    LOAD 0
    LOAD 1
    ADD
    LOAD 2
    ADD
    ${T}
    ${END}`)
  assert.deepEqual(m.traceLog, ['0'])
})

test('RET at the top level ends the entry and resets SP to 0', () => {
  const m = runAsm('PUSH8 1\nPUSH8 2\nPUSH8 3\nRET')
  assert.equal(m.fault, null)
  assert.equal(m.state, 'running')
  assert.equal(m.cpu.sp, 0)
  assert.equal(m.cpu.callDepth, 0)
})

test('nested calls restore FP and continue after the CALL', () => {
  const m = runAsm(`
    ENTER 1
    PUSH8 5
    STORE 0
    PUSH8 1
    CALL outer 1
    LOAD 0            ; the caller's local is intact
    ADD
    ${T}
    ${END}
  outer:
    LOAD 0
    PUSH8 10
    CALL inner 2
    LOAD 0
    ADD
    RET
  inner:
    LOAD 0
    LOAD 1
    ADD
    RET`)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['17']) // inner 11, outer 11 + 1, top 12 + 5
})

test('memory addresses wrap at 64 KB for 32-bit accesses', () => {
  const m = runAsm(`
    PUSH32 0x11223344
    STG32 0xFFFE
    LDG32 0xFFFE
    ${T}
    PUSH32 0xFFFF
    LD32
    ${T}
    PUSH32 -1
    PUSH32 0x0A0B0C0D
    ST32
    ${END}`)
  assert.equal(m.fault, null)
  assert.equal(m.ram[0xfffe], 0x44)
  assert.equal(m.ram[0x0000], 0x0c) // overwritten by the ST32 at 0xFFFF
  assert.equal(m.traceLog[0], String(0x11223344))
  assert.equal(m.traceLog[1], String(0x112233)) // bytes 0xFFFF, 0x0000, 0x0001, 0x0002
  assert.equal(m.ram[0xffff], 0x0d)
  assert.equal(m.ram[0x0002], 0x0a)
})

test('every instruction costs one cycle, syscalls included', () => {
  const m = runAsm('PUSH8 1\nPUSH8 2\nADD\nSYS trace_int\nDROP\nNOP\nPUSH8 0\nRET')
  assert.equal(m.cpu.cycles, 8)
})

// ---------------------------------------------------------------------------
// Faults

function expectFault(asm, name, pc, opts) {
  const m = runAsm(asm, opts)
  assert.equal(m.state, 'fault', `expected ${name}`)
  assert.ok(m.fault, 'fault object must be set')
  assert.equal(m.fault.name, name)
  assert.equal(m.fault.code, FAULTS[name])
  assert.equal(FAULT_NAMES[m.fault.code], name)
  if (pc !== undefined) assert.equal(m.fault.pc, pc, 'faulting pc')
  assert.equal(typeof m.fault.message, 'string')
  assert.ok(m.fault.message.length > 10, 'the message explains the fault')
  assert.equal(m.cpu.pc, m.fault.pc, 'the cpu view still points at the faulting instruction')
  return m
}

test('BAD_OPCODE: pc of the bad byte', () => {
  expectFault('.byte 0x31', 'BAD_OPCODE', 0)
  expectFault('NOP\nNOP\n.byte 0xFF', 'BAD_OPCODE', 2)
  const m = expectFault('PUSH8 1\nJMP data\nNOP\ndata:\n.byte 0x99 1 2', 'BAD_OPCODE', 6)
  assert.match(m.fault.message, /0x99/)
})

test('STACK_OVERFLOW: the 4097th cell, for every pushing instruction', () => {
  // 16 × ENTER 255 + ENTER 16 fills the stack to exactly 4096 cells.
  const fill = 'ENTER 255\n'.repeat(16) + 'ENTER 16\n'
  const fillBytes = 17 * 2
  const full = runAsm(fill + 'l:\nJMP l')
  assert.equal(full.fault, null, 'exactly 4096 cells is fine')
  assert.equal(full.cpu.sp, STACK_CELLS)
  for (const push of ['PUSH8 1', 'PUSH16 1', 'PUSH32 1', 'DUP', 'OVER', 'LOAD 0', 'LDG8 0x8000', 'LDG32 0x8000', 'ENTER 1', 'SYS rndf', 'SYS frame']) {
    const m = expectFault(fill + push + '\n' + END, 'STACK_OVERFLOW', fillBytes)
    assert.equal(m.cpu.sp, STACK_CELLS, `${push}: the stack is left as it was`)
  }
  // Instructions that do not grow the stack still work when it is full.
  const ok = runAsm(fill + 'STORE 0\nPUSH8 7\nSWAP\nNEG\nADD\nSYS abs\nDUP\nDROP\nPUSH8 0\nRET')
  assert.equal(ok.fault, null)
})

test('STACK_OVERFLOW: ENTER that would cross the limit pushes nothing', () => {
  const m = expectFault('ENTER 255\n'.repeat(16) + 'ENTER 17\n' + END, 'STACK_OVERFLOW', 32)
  assert.equal(m.cpu.sp, 4080)
})

test('STACK_OVERFLOW: LOAD and STORE beyond the stack', () => {
  // FP = 4000 inside f (4000 cells below it), so local 96 is cell 4096.
  const deep = 'ENTER 250\n'.repeat(16) + 'CALL f 0\n' + END + 'f:\n'
  const at = 16 * 2 + 4 + 3
  assert.equal(runAsm(deep + 'LOAD 95\nRET').fault, null)
  expectFault(deep + 'LOAD 96\nRET', 'STACK_OVERFLOW', at)
  expectFault(deep + 'PUSH8 1\nSTORE 96\n' + END, 'STACK_OVERFLOW', at + 2)
  assert.equal(runAsm(deep + 'PUSH8 1\nSTORE 95\n' + END).fault, null)
})

test('STACK_UNDERFLOW: every popping instruction on an empty stack', () => {
  const ONE = ['DROP', 'DUP', 'STORE 0', 'STG8 0x8000', 'STG32 0x8000', 'LD8', 'LD32', 'NEG', 'NOT', 'LNOT', 'JZ 0', 'JNZ 0', 'RET', 'BOUND 5', 'SYS abs', 'SYS trace_int']
  const TWO = ['SWAP', 'OVER', 'ST8', 'ST32', 'ADD', 'SUB', 'MUL', 'DIV', 'MOD', 'MULF', 'DIVF', 'AND', 'OR', 'XOR', 'SHL', 'SHR', 'SAR', 'EQ', 'NE', 'LT', 'LE', 'GT', 'GE', 'SYS min', 'SYS poke']
  for (const op of [...ONE, ...TWO]) {
    const m = expectFault(`${op}\n${END}`, 'STACK_UNDERFLOW', 0)
    assert.equal(m.cpu.cycles, 0, `${op}: a faulting instruction is not counted`)
  }
  for (const op of TWO) expectFault(`PUSH8 1\n${op}\n${END}`, 'STACK_UNDERFLOW', 2)
  expectFault(`PUSH8 1\nPUSH8 1\nSYS clamp\n${END}`, 'STACK_UNDERFLOW', 4)
})

test('STACK_UNDERFLOW: CALL with more arguments than the stack holds', () => {
  expectFault('PUSH8 1\nCALL f 2\nf:\n' + END, 'STACK_UNDERFLOW', 2)
})

test('CALL_OVERFLOW: 256 nested calls are fine, the 257th faults at its CALL', () => {
  const recurse = (depth) => `
    PUSH16 ${depth}
    CALL f 1
    ${T}
    ${END}
  f:
    LOAD 0
    PUSH8 1
    LE
    JNZ base
    LOAD 0
    PUSH8 1
    SUB
  inner:
    CALL f 1
    PUSH8 1
    ADD
    RET
  base:
    PUSH8 1
    RET`
  const ok = runAsm(recurse(CALL_DEPTH))
  assert.equal(ok.fault, null)
  assert.deepEqual(ok.traceLog, [String(CALL_DEPTH)])
  const { labels } = bootAsm(recurse(CALL_DEPTH + 1))
  const m = expectFault(recurse(CALL_DEPTH + 1), 'CALL_OVERFLOW', labels.inner)
  assert.equal(m.cpu.callDepth, CALL_DEPTH)
})

test('DIV_ZERO: DIV, MOD and DIVF; the operands stay on the stack', () => {
  for (const op of ['DIV', 'MOD', 'DIVF']) {
    const m = expectFault(`NOP\nPUSH8 9\nPUSH8 0\n${op}\n${END}`, 'DIV_ZERO', 5)
    assert.equal(m.cpu.sp, 2)
    assert.equal(m.cpu.cycles, 3)
    assert.match(m.fault.message, new RegExp(op))
  }
  assert.equal(evalAsm('PUSH8 0\nPUSH8 9\nDIV'), 0, 'a zero dividend is fine')
})

test('BOUNDS: index outside 0 … n-1', () => {
  expectFault('NOP\nPUSH8 5\nBOUND 5\n' + END, 'BOUNDS', 3)
  expectFault('PUSH8 -1\nBOUND 65535\n' + END, 'BOUNDS', 2)
  expectFault('PUSH8 0\nBOUND 0\n' + END, 'BOUNDS', 2)
  const m = expectFault('PUSH32 70000\nBOUND 65535\n' + END, 'BOUNDS', 5)
  assert.match(m.fault.message, /70000/)
})

test('BAD_PC: running off the end, jumping out, truncated instructions, bad entries', () => {
  assert.equal(expectFault('NOP\nNOP', 'BAD_PC').fault.pc, 2)
  assert.equal(expectFault('JMP 0x1234', 'BAD_PC').fault.pc, 0x1234)
  assert.equal(expectFault('PUSH8 0\nJZ 0xFFFE', 'BAD_PC').fault.pc, 0xfffe)
  assert.equal(expectFault('CALL 500 0', 'BAD_PC').fault.pc, 500)
  // an instruction whose operands run past the end of the ROM
  assert.equal(expectFault('NOP\n.byte 0x04 1 2 3', 'BAD_PC').fault.pc, 1) // PUSH32 with 3 of 4 operand bytes
  assert.equal(expectFault('.byte 0x02', 'BAD_PC').fault.pc, 0) // PUSH8 with no operand
  assert.equal(expectFault('NOP\nNOP\n.byte 0x29 0', 'BAD_PC').fault.pc, 2) // JMP with half an address
  // an unknown byte at the very end is a bad opcode, not a bad pc
  expectFault('NOP\n.byte 0x77', 'BAD_OPCODE', 1)
  // an empty ROM and an entry outside the ROM
  for (const rom of [
    { code: new Uint8Array(0), entries: { init: 0, update: 0xffff, draw: 0xffff } },
    { code: assemble(END).code, entries: { init: 100, update: 0xffff, draw: 0xffff } },
    { code: assemble(END).code, entries: { init: 0xffff, update: 0xffff, draw: 0x8000 } },
  ]) {
    const m = new Machine()
    m.load(rom)
    m.tick(0, 0)
    assert.equal(m.fault?.name, 'BAD_PC')
    assert.equal(m.fault.pc, rom.code.length === 0 ? 0 : rom.entries.init === 100 ? 100 : 0x8000)
  }
})

test('BAD_PC: code can use all 65,536 bytes', () => {
  const code = new Uint8Array(65536).fill(0x01) // NOPs
  code.set([0x29, 0x00, 0x00], 65533) // JMP 0 as the last instruction
  const m = new Machine()
  m.load({ code, entries: { init: 0, update: 0xffff, draw: 0xffff } })
  m.tick(0, 0)
  assert.equal(m.fault, null)
  assert.equal(m.cpu.cycles, 500000)
  code.set([0x01, 0x01, 0x01], 65533) // now it runs off the end
  m.load({ code, entries: { init: 0, update: 0xffff, draw: 0xffff } })
  m.tick(0, 0)
  assert.equal(m.fault?.name, 'BAD_PC')
  assert.equal(m.fault.pc, 65536)
})

test('BAD_SYSCALL: ids outside the table', () => {
  expectFault('NOP\nSYS 58\n' + END, 'BAD_SYSCALL', 1)
  const m = expectFault('PUSH8 1\nPUSH8 2\nSYS 255\n' + END, 'BAD_SYSCALL', 4)
  assert.equal(m.cpu.sp, 2, 'nothing was popped')
  assert.match(m.fault.message, /255/)
})

test('a fault freezes the machine: later ticks change nothing', () => {
  const m = expectFault('PUSH8 3\nSYS trace_int\nDROP\nPUSH8 1\nPUSH8 0\nDIV\n' + END, 'DIV_ZERO')
  const snapshot = { ram: m.ram.slice(), cycles: m.cpu.cycles, fault: m.fault, log: [...m.traceLog] }
  for (let i = 0; i < 3; i++) assert.deepEqual(m.tick(0x7f, 0x7f), { presented: false })
  assert.equal(m.cpu.cycles, snapshot.cycles)
  assert.equal(m.fault, snapshot.fault)
  assert.deepEqual(m.traceLog, snapshot.log)
  assert.deepEqual(m.ram, snapshot.ram)
})

test('HALT stops for good, counts as an instruction and is not a fault', () => {
  const m = runAsm('PUSH8 1\nSYS trace_int\nHALT\nPUSH8 2\nSYS trace_int', { ticks: 3 })
  assert.equal(m.state, 'halted')
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['1'])
  assert.equal(m.cpu.cycles, 3)
  assert.equal(m.cpu.pc, 4)
})
