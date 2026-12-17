// Black-box tests: every fault and the PC it reports (docs/spec/01-machine.md §2,
// "Faults"), plus HALT. "The PC reported is the address of the faulting instruction."
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { OPCODES, SYSCALLS, FAULTS, FAULT_NAMES, OP } from '../../../src/spec/isa.js'
import { REG } from '../../../src/spec/memory.js'
import {
  Machine,
  boot,
  run,
  noFault,
  expectFault,
  faultOf,
  sizeOf,
  placed,
  rd32,
  INT_MIN,
  INT_MAX,
  END,
} from './util.js'

const T = 'SYS trace_int\nDROP\n'

/** 4,096 cells: 16 × ENTER 255 + ENTER 16. Assembles to 34 bytes. */
const FULL = 'ENTER 255\n'.repeat(16) + 'ENTER 16\n'
const FULL_SIZE = 34

describe('the fault table', () => {
  test('has the eight documented faults', () => {
    assert.deepEqual(FAULTS, {
      BAD_OPCODE: 1,
      STACK_OVERFLOW: 2,
      STACK_UNDERFLOW: 3,
      CALL_OVERFLOW: 4,
      DIV_ZERO: 5,
      BOUNDS: 6,
      BAD_PC: 7,
      BAD_SYSCALL: 8,
    })
    assert.equal(FAULT_NAMES[5], 'DIV_ZERO')
    assert.equal(sizeOf(FULL), FULL_SIZE)
  })
})

describe('BAD_OPCODE (1)', () => {
  test('every byte from 0x31 to 0xFF is not an instruction', () => {
    for (let byte = OPCODES.length; byte <= 0xff; byte++) {
      faultOf(`.byte ${byte}`, 'BAD_OPCODE', 0)
    }
  })

  test('the reported pc is the address of the bad byte', () => {
    faultOf('NOP\nNOP\nNOP\n.byte 0x31', 'BAD_OPCODE', 3)
    faultOf('PUSH32 1\nPUSH16 1\n.byte 0xFF\nHALT', 'BAD_OPCODE', 8)
    const text = placed([
      [0, 'JMP 0xABCD'],
      [0xabcd, '.byte 0x80'],
    ])
    faultOf(text, 'BAD_OPCODE', 0xabcd)
  })

  test('work done before the fault is kept', () => {
    const m = faultOf(`PUSH8 5\n${T}PUSH8 9\nSTG8 0x9000\n.byte 0x99`, 'BAD_OPCODE', 10)
    assert.deepEqual(m.traceLog, ['5'])
    assert.equal(m.ram[0x9000], 9)
  })
})

describe('STACK_OVERFLOW (2)', () => {
  test('the 4,097th cell faults, whichever instruction pushes it', () => {
    const pushers = [
      'PUSH8 1',
      'PUSH16 1',
      'PUSH32 1',
      'DUP',
      'OVER',
      'LOAD 0',
      'LDG8 0x8000',
      'LDG32 0x8000',
      'ENTER 1',
      'ENTER 255',
      'SYS rndf',
      'SYS frame',
    ]
    for (const instr of pushers) {
      const m = faultOf(`${FULL}${instr}\nHALT`, 'STACK_OVERFLOW', FULL_SIZE)
      assert.equal(m.fault.pc, FULL_SIZE, instr)
    }
  })

  test('exactly 4,096 cells is fine, and so is anything that does not grow a full stack', () => {
    for (const instr of ['NOP', 'SWAP', 'NEG', 'DROP', 'ADD', 'ENTER 0', 'SYS abs', 'STORE 0']) {
      const m = run(`${FULL}${instr}\nHALT`)
      noFault(m)
      assert.equal(m.state, 'halted', instr)
    }
  })

  test('ENTER faults when only part of it would fit', () => {
    const almost = 'ENTER 255\n'.repeat(16) + 'ENTER 10\n' // 4,090 cells, 34 bytes
    faultOf(`${almost}ENTER 7\nHALT`, 'STACK_OVERFLOW', 34)
    const ok = run(`${almost}ENTER 6\nHALT`)
    noFault(ok)
    assert.equal(ok.cpu.sp, 4096)
  })

  test('an endless push loop faults at the push', () => {
    faultOf('l:\nPUSH8 1\nJMP l', 'STACK_OVERFLOW', 0)
    faultOf('PUSH8 3\nl:\nDUP\nJMP l', 'STACK_OVERFLOW', 2)
  })

  // 4,000 cells and a call with no arguments put FP at 4,000, so local 96 would be
  // stack[4096]
  const HIGH_FRAME = 'ENTER 255\n'.repeat(15) + 'ENTER 175\nCALL f 0\nHALT\nf:\n'
  const F_ADDR = 32 + 4 + 1

  test('LOAD beyond the data stack faults', () => {
    assert.equal(sizeOf('ENTER 255\n'.repeat(15) + 'ENTER 175\nCALL 0 0\nHALT\n'), F_ADDR)
    faultOf(`${HIGH_FRAME}LOAD 96\nHALT`, 'STACK_OVERFLOW', F_ADDR)
    faultOf(`${HIGH_FRAME}NOP\nLOAD 255\nHALT`, 'STACK_OVERFLOW', F_ADDR + 1)
  })

  test('STORE beyond the data stack faults', () => {
    faultOf(`${HIGH_FRAME}PUSH8 1\nSTORE 96\nHALT`, 'STACK_OVERFLOW', F_ADDR + 2)
    faultOf(`${HIGH_FRAME}PUSH8 1\nSTORE 255\nHALT`, 'STACK_OVERFLOW', F_ADDR + 2)
  })

  test('LOAD and STORE of the last cell, stack[4095], do not fault', () => {
    const m = run(`${HIGH_FRAME}PUSH8 42\nSTORE 95\nLOAD 95\nHALT`)
    noFault(m)
    assert.equal(m.state, 'halted')
    assert.equal(m.cpu.fp, 4000)
    assert.equal(m.cpu.stack[4095], 42)
    assert.equal(m.cpu.sp, 4001)
    assert.equal(m.cpu.stack[4000], 42)
  })
})

describe('STACK_UNDERFLOW (3)', () => {
  const NEEDS_ONE = [
    'DUP',
    'DROP',
    'STORE 0',
    'STG8 0x8000',
    'STG32 0x8000',
    'LD8',
    'LD32',
    'NEG',
    'NOT',
    'LNOT',
    'JZ 0',
    'JNZ 0',
    'BOUND 5',
  ]
  const NEEDS_TWO = [
    'SWAP',
    'OVER',
    'ST8',
    'ST32',
    'ADD',
    'SUB',
    'MUL',
    'DIV',
    'MOD',
    'MULF',
    'DIVF',
    'AND',
    'OR',
    'XOR',
    'SHL',
    'SHR',
    'SAR',
    'EQ',
    'NE',
    'LT',
    'LE',
    'GT',
    'GE',
  ]

  test('the two lists cover every instruction that pops', () => {
    const covered = new Set([...NEEDS_ONE, ...NEEDS_TWO].map((s) => s.split(' ')[0]))
    const never = ['HALT', 'NOP', 'PUSH8', 'PUSH16', 'PUSH32', 'LOAD', 'LDG8', 'LDG32', 'JMP', 'ENTER']
    const separate = ['CALL', 'RET', 'SYS']
    for (const { name } of OPCODES) {
      assert.ok(covered.has(name) || never.includes(name) || separate.includes(name), name)
    }
  })

  for (const instr of [...NEEDS_ONE, ...NEEDS_TWO]) {
    test(`${instr} on an empty stack`, () => {
      faultOf(`${instr}\nHALT`, 'STACK_UNDERFLOW', 0)
      faultOf(`NOP\nNOP\n${instr}\nHALT`, 'STACK_UNDERFLOW', 2)
    })
  }

  for (const instr of NEEDS_TWO) {
    test(`${instr} with only one cell`, () => {
      faultOf(`PUSH8 1\n${instr}\nHALT`, 'STACK_UNDERFLOW', 2)
    })
  }

  test('one cell too few after real work', () => {
    faultOf('PUSH8 1\nPUSH8 2\nADD\nADD\nHALT', 'STACK_UNDERFLOW', 5)
    faultOf('PUSH8 1\nDROP\nDROP\nHALT', 'STACK_UNDERFLOW', 3)
    faultOf('PUSH8 1\nPUSH8 2\nPUSH8 3\nMUL\nSUB\nXOR\nHALT', 'STACK_UNDERFLOW', 8)
  })

  test('RET in a function with nothing to return', () => {
    // CALL f 0 from an empty stack: FP = SP = 0 inside f, so RET has no value to pop
    faultOf('CALL f 0\nHALT\nf:\nRET', 'STACK_UNDERFLOW', 5)
  })

  for (const sys of SYSCALLS) {
    const n = sys.params.length
    if (n === 0) continue
    test(`SYS ${sys.name} with ${n - 1} of its ${n} argument(s)`, () => {
      const pushes = 'PUSH8 0\n'.repeat(n - 1)
      faultOf(`${pushes}SYS ${sys.name}\nHALT`, 'STACK_UNDERFLOW', 2 * (n - 1))
    })
  }
})

describe('CALL_OVERFLOW (4)', () => {
  const sum = (n) => `
      PUSH16 ${n}
      CALL sum 1
      ${T}
      ${END}
    sum:
      LOAD 0
      JNZ more
      PUSH8 0
      RET
    more:
      LOAD 0
      LOAD 0
      PUSH8 1
      SUB
    again:
      CALL sum 1
      ADD
      RET`

  test('the 257th nested call faults at its CALL', () => {
    const ok = run(sum(255))
    noFault(ok)
    assert.deepEqual(ok.traceLog, ['32640'])
    const { m, labels } = boot(sum(256))
    m.tick(0, 0)
    expectFault(m, 'CALL_OVERFLOW', labels.again)
  })

  test('endless recursion faults at the CALL', () => {
    faultOf('f:\nCALL f 0', 'CALL_OVERFLOW', 0)
    faultOf('NOP\nNOP\nf:\nPUSH8 1\nCALL f 1', 'CALL_OVERFLOW', 4)
  })

  test('calls that return do not use up the call stack', () => {
    // 2,000 calls in a loop, never more than one deep
    const m = run(`
        PUSH16 2000
      l:
        CALL f 0
        DROP
        PUSH8 1
        SUB
        DUP
        JNZ l
        ${T}
        ${END}
      f:
        PUSH8 0
        RET`)
    noFault(m)
    assert.deepEqual(m.traceLog, ['0'])
  })
})

describe('DIV_ZERO (5)', () => {
  for (const op of ['DIV', 'MOD', 'DIVF']) {
    test(`${op} by zero, whatever the dividend`, () => {
      for (const a of [0, 1, -1, INT_MIN, INT_MAX, 0x10000]) {
        faultOf(`PUSH32 ${a}\nPUSH8 0\n${op}\nHALT`, 'DIV_ZERO', 7)
      }
    })
  }

  test('a computed zero divisor', () => {
    faultOf('PUSH8 9\nPUSH8 4\nPUSH8 4\nSUB\nDIV\nHALT', 'DIV_ZERO', 7)
    faultOf('PUSH8 9\nPUSH32 0x10000\nPUSH8 16\nSHL\nMOD\nHALT', 'DIV_ZERO', 10)
  })

  test('a zero dividend is not a fault', () => {
    const m = run('PUSH8 0\nPUSH8 5\nDIV\nPUSH8 0\nPUSH8 5\nMOD\nPUSH8 0\nPUSH8 5\nDIVF\nHALT')
    noFault(m)
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [0, 0, 0])
  })

  test('inside a function the pc is still the dividing instruction', () => {
    const { m, labels } = boot('PUSH8 0\nCALL f 1\nHALT\nf:\nPUSH8 1\nLOAD 0\nhere:\nMOD\nRET')
    m.tick(0, 0)
    expectFault(m, 'DIV_ZERO', labels.here)
  })
})

describe('BOUNDS (6)', () => {
  test('index equal to or above the limit', () => {
    faultOf('PUSH8 5\nBOUND 5\nHALT', 'BOUNDS', 2)
    faultOf('PUSH8 6\nBOUND 5\nHALT', 'BOUNDS', 2)
    faultOf(`PUSH32 ${INT_MAX}\nBOUND 65535\nHALT`, 'BOUNDS', 5)
    faultOf('PUSH32 65535\nBOUND 65535\nHALT', 'BOUNDS', 5)
    faultOf('PUSH32 65536\nBOUND 65535\nHALT', 'BOUNDS', 5)
  })

  test('negative index', () => {
    faultOf('PUSH8 -1\nBOUND 5\nHALT', 'BOUNDS', 2)
    faultOf(`PUSH32 ${INT_MIN}\nBOUND 65535\nHALT`, 'BOUNDS', 5)
    faultOf('PUSH32 -65536\nBOUND 65535\nHALT', 'BOUNDS', 5)
  })

  test('BOUND 0 rejects everything', () => {
    faultOf('PUSH8 0\nBOUND 0\nHALT', 'BOUNDS', 2)
    faultOf('PUSH8 1\nBOUND 0\nHALT', 'BOUNDS', 2)
  })

  test('the last valid index passes and the pc of a later failure is right', () => {
    faultOf('PUSH8 4\nBOUND 5\nDROP\nPUSH8 5\nBOUND 5\nHALT', 'BOUNDS', 8)
  })
})

describe('BAD_PC (7)', () => {
  test('running off the end of the code', () => {
    faultOf('NOP', 'BAD_PC', 1)
    faultOf('PUSH8 1\nDROP\nNOP', 'BAD_PC', 4)
    faultOf('PUSH32 7\nSTG32 0x8000', 'BAD_PC', 8)
  })

  test('a function that falls off the end', () => {
    faultOf('CALL f 0\nHALT\nf:\nPUSH8 1', 'BAD_PC', 7)
  })

  test('jumping outside the code', () => {
    faultOf('JMP 0x1234', 'BAD_PC', 0x1234)
    faultOf('JMP 0xFFFF', 'BAD_PC', 0xffff)
    faultOf('NOP\nJMP 4', 'BAD_PC', 4)
    faultOf('PUSH8 0\nJZ 0x8000\nHALT', 'BAD_PC', 0x8000)
    faultOf('PUSH8 1\nJNZ 0x4000\nHALT', 'BAD_PC', 0x4000)
    faultOf('CALL 0x9999 0\nHALT', 'BAD_PC', 0x9999)
  })

  test('a conditional jump that is not taken never looks at its target', () => {
    const m = run('PUSH8 1\nJZ 0x8000\nPUSH8 0\nJNZ 0x8000\nHALT')
    noFault(m)
    assert.equal(m.state, 'halted')
  })

  test('an instruction whose operand bytes are cut off by the end of the ROM', () => {
    // the opcode is inside the ROM but its operand is not: still "running off the end"
    for (const cut of [`.byte ${OP.PUSH32} 1 2`, `.byte ${OP.PUSH8}`, `.byte ${OP.JMP} 0`, `.byte ${OP.CALL} 0 0`]) {
      const m = run(`NOP\n${cut}`)
      expectFault(m, 'BAD_PC')
    }
  })

  test('running off the end of a full 65,536-byte ROM', () => {
    const lines = []
    for (let i = 0; i < 1024; i++) lines.push('.byte' + ' 1'.repeat(64)) // 65,536 NOPs
    const { m, rom } = boot(lines.join('\n'))
    assert.equal(rom.code.length, 65536)
    m.tick(0, 0)
    expectFault(m, 'BAD_PC', 65536)
  })
})

describe('BAD_SYSCALL (8)', () => {
  test('every id from 58 to 255 is not a system call', () => {
    for (let id = SYSCALLS.length; id <= 255; id++) {
      faultOf(`SYS ${id}\nHALT`, 'BAD_SYSCALL', 0)
    }
  })

  test('ids 0..57 are all defined', () => {
    assert.equal(SYSCALLS.length, 58)
    SYSCALLS.forEach((s, i) => assert.equal(s.id, i))
  })

  test('the reported pc is the address of the SYS instruction', () => {
    faultOf('PUSH8 1\nPUSH8 2\nPUSH8 3\nSYS 99\nHALT', 'BAD_SYSCALL', 6)
    faultOf('NOP\nSYS 255\nHALT', 'BAD_SYSCALL', 1)
  })
})

describe('a faulted machine', () => {
  const crashed = () => faultOf(`PUSH8 3\n${T}PUSH8 1\nPUSH8 0\nDIV\n${END}`, 'DIV_ZERO', 9)

  test('stays faulted and does no more work', () => {
    const m = crashed()
    const cycles = m.cpu.cycles
    const fault = { ...m.fault }
    for (let i = 0; i < 3; i++) {
      const r = m.tick(0x7f, 0x7f)
      assert.equal(r.presented, false)
    }
    assert.equal(m.state, 'fault')
    assert.equal(m.cpu.cycles, cycles)
    assert.deepEqual({ ...m.fault }, fault)
    assert.equal(rd32(m.ram, REG.FRAME), 0)
  })

  test('cannot be stepped', () => {
    const m = crashed()
    const cycles = m.cpu.cycles
    assert.equal(m.step(), false)
    assert.equal(m.cpu.cycles, cycles)
    assert.equal(m.state, 'fault')
  })

  test('keeps its trace log', () => {
    assert.deepEqual(crashed().traceLog, ['3'])
  })

  test('tick does not throw for a fault', () => {
    const { m } = boot('.byte 0xEE')
    assert.doesNotThrow(() => m.tick(0, 0))
    assert.equal(m.state, 'fault')
  })

  test('is running again after reset(), with fault cleared', () => {
    const m = crashed()
    m.reset()
    assert.equal(m.state, 'running')
    assert.equal(m.fault, null)
    m.tick(0, 0)
    expectFault(m, 'DIV_ZERO', 9)
  })

  test('a fault in update on the third frame: two frames presented, then nothing', () => {
    const { m, labels } = boot(
      `
      update:
        LDG32 ${REG.FRAME}
        PUSH8 2
        EQ
        JZ fine
        PUSH8 1
        PUSH8 0
      boom:
        DIV
      fine:
        ${END}
      draw:
        LDG32 ${REG.FRAME}
        ${T}
        ${END}`,
      { entries: { update: 'update', draw: 'draw' } }
    )
    assert.equal(m.tick(0, 0).presented, true)
    assert.equal(m.tick(0, 0).presented, true)
    assert.equal(m.state, 'running')
    assert.equal(m.tick(0, 0).presented, false)
    expectFault(m, 'DIV_ZERO', labels.boom)
    assert.equal(rd32(m.ram, REG.FRAME), 2)
    assert.deepEqual(m.traceLog, ['0', '1'])
    assert.equal(m.tick(0, 0).presented, false)
  })

  test('a fresh machine has no fault', () => {
    const { m } = boot(END)
    assert.equal(m.fault, null)
    assert.equal(m.state, 'running')
    assert.ok(new Machine() instanceof Machine)
  })
})

describe('HALT', () => {
  test('stops the machine without a fault', () => {
    const m = run('PUSH8 1\nHALT\nPUSH8 2')
    assert.equal(m.state, 'halted')
    assert.equal(m.fault, null)
    assert.equal(m.cpu.sp, 1)
    assert.equal(m.cpu.cycles, 2)
  })

  test('a halted machine does no more work, presents nothing and cannot be stepped', () => {
    const { m } = boot(`PUSH8 5\n${T}HALT\nPUSH8 6\n${T}${END}`)
    assert.equal(m.tick(0, 0).presented, false)
    const cycles = m.cpu.cycles
    assert.equal(cycles, 4)
    for (let i = 0; i < 3; i++) assert.equal(m.tick(1, 1).presented, false)
    assert.equal(m.step(), false)
    assert.equal(m.cpu.cycles, cycles)
    assert.equal(m.state, 'halted')
    assert.deepEqual(m.traceLog, ['5'])
    assert.equal(rd32(m.ram, REG.FRAME), 0)
  })

  test('HALT in draw: that frame is never presented', () => {
    const { m } = boot(
      `
      update:
        ${END}
      draw:
        LDG32 ${REG.FRAME}
        PUSH8 1
        EQ
        JZ fine
        PUSH8 0x77
        STG8 0x0000
        HALT
      fine:
        ${END}`,
      { entries: { update: 'update', draw: 'draw' } }
    )
    assert.equal(m.tick(0, 0).presented, true)
    assert.equal(m.tick(0, 0).presented, false)
    assert.equal(m.state, 'halted')
    assert.equal(m.pixel(0, 0), 7)
    assert.equal(m.front[0], 0, 'the front buffer still shows the last presented frame')
    assert.equal(rd32(m.ram, REG.FRAME), 1)
  })

  test('a HALT inside a function halts the whole machine', () => {
    const m = run(`CALL f 0\n${T}${END}\nf:\nHALT`)
    assert.equal(m.state, 'halted')
    assert.deepEqual(m.traceLog, [])
    assert.equal(m.cpu.callDepth, 1)
  })

  test('reset() restarts a halted machine', () => {
    const m = run(`PUSH8 5\n${T}HALT`)
    assert.equal(m.state, 'halted')
    m.reset()
    assert.equal(m.state, 'running')
    assert.deepEqual(m.traceLog, [])
    m.tick(0, 0)
    assert.equal(m.state, 'halted')
    assert.deepEqual(m.traceLog, ['5'])
  })
})
