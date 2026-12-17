// Black-box tests: operand encodings (docs/spec/01-machine.md §2, "Instruction encoding").
// Operands are little-endian; i8/i16/i32 are signed, u8/u16 are unsigned.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { OP, SYSCALLS } from '../../../src/spec/isa.js'
import {
  boot,
  run,
  noFault,
  traceOf,
  stackAfter,
  evalAll,
  assertTable,
  placed,
  prng,
  EDGES,
  INT_MIN,
  INT_MAX,
  END,
} from './util.js'

const T = 'SYS trace_int\nDROP\n'

describe('immediate operands', () => {
  test('PUSH8: all 256 operand bytes, sign-extended', () => {
    const bytes = Array.from({ length: 256 }, (_, b) => b)
    const got = evalAll(bytes.map((b) => `.byte ${OP.PUSH8} ${b}`))
    assertTable(
      got,
      bytes.map((b) => (b < 128 ? b : b - 256)),
      (i) => `PUSH8 with operand byte 0x${i.toString(16)}`
    )
  })

  test('PUSH16: raw little-endian encodings, sign-extended from 16 bits', () => {
    const cases = [
      [0x00, 0x00, 0],
      [0x01, 0x00, 1],
      [0xff, 0x00, 255],
      [0x80, 0x00, 128],
      [0x00, 0x01, 256],
      [0x34, 0x12, 0x1234],
      [0xff, 0x7f, 32767],
      [0x00, 0x80, -32768],
      [0x01, 0x80, -32767],
      [0xff, 0xff, -1],
      [0x00, 0xff, -256],
      [0x7f, 0xff, -129],
      [0xfe, 0xca, 0xcafe - 0x10000],
    ]
    const got = evalAll(cases.map(([lo, hi]) => `.byte ${OP.PUSH16} ${lo} ${hi}`))
    assertTable(
      got,
      cases.map((c) => c[2]),
      (i) => `PUSH16 bytes ${cases[i][0]},${cases[i][1]}`
    )
  })

  test('PUSH16: a sweep of the whole range', () => {
    const values = []
    for (let v = -32768; v <= 32767; v += 37) values.push(v)
    values.push(32767, -1, 0, 127, 128, -128, -129, 255, 256)
    const got = evalAll(values.map((v) => `PUSH16 ${v}`))
    assertTable(got, values, (i) => `PUSH16 ${values[i]}`)
  })

  test('PUSH32: raw little-endian encodings', () => {
    const cases = [
      [[0x78, 0x56, 0x34, 0x12], 0x12345678],
      [[0xff, 0xff, 0xff, 0xff], -1],
      [[0x00, 0x00, 0x00, 0x80], INT_MIN],
      [[0xff, 0xff, 0xff, 0x7f], INT_MAX],
      [[0xff, 0x00, 0x00, 0x00], 255],
      [[0x00, 0xff, 0x00, 0x00], 0xff00],
      [[0x00, 0x00, 0xff, 0x00], 0xff0000],
      [[0x00, 0x00, 0x00, 0xff], -0x1000000],
      [[0x80, 0x00, 0x00, 0x00], 128],
      [[0x00, 0x80, 0x00, 0x00], 32768],
      [[0x00, 0x00, 0x00, 0x00], 0],
      [[0xef, 0xbe, 0xad, 0xde], 0xdeadbeef - 0x100000000],
    ]
    const got = evalAll(cases.map(([b]) => `.byte ${OP.PUSH32} ${b.join(' ')}`))
    assertTable(
      got,
      cases.map((c) => c[1]),
      (i) => `PUSH32 bytes ${cases[i][0]}`
    )
  })

  test('PUSH32: edge values and 2,000 pseudo-random values survive a round trip', () => {
    const rng = prng(0xab5c155a)
    const values = [...EDGES]
    for (let i = 0; i < 2000; i++) values.push(i % 2 ? rng.i32() : rng.varied())
    const got = evalAll(values.map((v) => `PUSH32 ${v}`))
    assertTable(got, values, (i) => `PUSH32 ${values[i]}`)
  })

  test('PUSH32 written as an unsigned number is the same bit pattern', () => {
    assert.deepEqual(stackAfter('PUSH32 0xFFFFFFFF\nPUSH32 0x80000000\nPUSH32 4294967294'), [-1, INT_MIN, -2])
  })

  test('the three push forms agree wherever their ranges overlap', () => {
    for (const v of [-128, -1, 0, 1, 127]) {
      assert.deepEqual(stackAfter(`PUSH8 ${v}\nPUSH16 ${v}\nPUSH32 ${v}`), [v, v, v])
    }
    for (const v of [-32768, -129, 128, 255, 32767]) {
      assert.deepEqual(stackAfter(`PUSH16 ${v}\nPUSH32 ${v}`), [v, v])
    }
  })
})

describe('u8 operands are unsigned', () => {
  test('ENTER 128 and ENTER 255 reserve that many cells', () => {
    assert.equal(run('ENTER 128\nHALT').cpu.sp, 128)
    assert.equal(run('ENTER 255\nHALT').cpu.sp, 255)
    assert.equal(run('ENTER 200\nENTER 200\nHALT').cpu.sp, 400)
  })

  test('LOAD 200 and STORE 200 address local 200', () => {
    const m = run('ENTER 250\nPUSH8 9\nSTORE 200\nPUSH8 4\nSTORE 128\nLOAD 200\nLOAD 128\nHALT')
    noFault(m)
    assert.equal(m.cpu.stack[200], 9)
    assert.equal(m.cpu.stack[128], 4)
    assert.deepEqual([...m.cpu.stack.subarray(250, m.cpu.sp)], [9, 4])
  })

  test('CALL with 200 arguments: they are locals 0..199 in push order', () => {
    const pushes = Array.from({ length: 200 }, (_, i) => `PUSH16 ${1000 + i}`).join('\n')
    assert.deepEqual(
      traceOf(`
        PUSH8 55
        ${pushes}
        CALL f 200
        ${T}
        ${T}
        JMP done
      f:
        LOAD 0
        ${T}
        LOAD 199
        ${T}
        LOAD 128
        ${T}
        PUSH8 7
        RET
      done:`),
      ['1000', '1199', '1128', '7', '55']
    )
  })

  test('CALL with 255 arguments', () => {
    const pushes = Array.from({ length: 255 }, (_, i) => `PUSH16 ${i + 1}`).join('\n')
    // the callee adds up all of its arguments
    const adds = Array.from({ length: 254 }, (_, i) => `LOAD ${i + 1}\nADD`).join('\n')
    const m = run(`
      ${pushes}
      CALL f 255
      HALT
    f:
      LOAD 0
      ${adds}
      RET`)
    noFault(m)
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [(255 * 256) / 2])
  })

  test('SYS takes its id as a number or by table name', () => {
    for (const s of SYSCALLS) {
      if (s.params.length !== 1 || s.returns === 'void') continue
      if (!['abs', 'sgn', 'floor', 'ceil', 'round', 'sqrt', 'sin', 'cos'].includes(s.name)) continue
      const byName = stackAfter(`PUSH32 -196608\nSYS ${s.name}`)
      const byId = stackAfter(`PUSH32 -196608\nSYS ${s.id}`)
      const raw = stackAfter(`PUSH32 -196608\n.byte ${OP.SYS} ${s.id}`)
      assert.deepEqual(byId, byName, s.name)
      assert.deepEqual(raw, byName, s.name)
    }
  })
})

describe('u16 operands are unsigned', () => {
  test('LDG and STG reach 0xFFFF', () => {
    const m = run('PUSH8 77\nSTG8 0xFFFF\nPUSH8 66\nSTG8 0x8000\nLDG8 0xFFFF\nLDG8 0x8000\nHALT')
    noFault(m)
    assert.equal(m.ram[0xffff], 77)
    assert.equal(m.ram[0x8000], 66)
    assert.deepEqual([...m.cpu.stack.subarray(0, 2)], [77, 66])
  })

  test('raw LDG8 / STG8 encodings are little-endian', () => {
    // STG8 0x9A01 is bytes 0D 01 9A; LDG8 0x9A01 is 0B 01 9A
    const m = run(`PUSH8 5\n.byte ${OP.STG8} 0x01 0x9A\n.byte ${OP.LDG8} 0x01 0x9A\nHALT`)
    noFault(m)
    assert.equal(m.ram[0x9a01], 5)
    assert.equal(m.ram[0x019a], 0)
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [5])
  })

  test('JMP, JZ and JNZ reach code at and above 0x8000', () => {
    const text = placed([
      [0, 'PUSH8 0\nJZ 0x8000'],
      [0x10, `PUSH8 4\n${T}${END}`],
      [0x8000, `PUSH8 1\n${T}PUSH8 1\nJNZ 0xC000`],
      [0xc000, `PUSH8 2\n${T}JMP 0xFFF0`],
      [0xfff0, `PUSH8 3\n${T}JMP 0x0010`],
    ])
    const m = run(text)
    noFault(m)
    assert.deepEqual(m.traceLog, ['1', '2', '3', '4'])
  })

  test('raw JMP encoding is little-endian', () => {
    // JMP 0x0102 is bytes 29 02 01
    const text = placed([
      [0, `.byte ${OP.JMP} 0x02 0x01`],
      [0x0102, `PUSH8 1\n${T}${END}`],
      [0x0201, `PUSH8 2\n${T}${END}`],
    ])
    assert.deepEqual(run(text).traceLog, ['1'])
  })

  test('CALL reaches high code and returns to a high address', () => {
    const text = placed([
      [0, `PUSH8 5\nCALL 0xE000 1\n${T}${END}`],
      [0x9000, 'LOAD 0\nPUSH8 2\nMUL\nRET'],
      [0xe000, 'LOAD 0\nPUSH8 1\nADD\nCALL 0x9000 1\nPUSH8 100\nADD\nRET'],
    ])
    const m = run(text)
    noFault(m)
    assert.deepEqual(m.traceLog, ['112'])
  })

  test('raw CALL encoding: address little-endian, then the argument count', () => {
    // CALL 0x0120 2 is bytes 2C 20 01 02
    const text = placed([
      [0, `PUSH8 30\nPUSH8 12\n.byte ${OP.CALL} 0x20 0x01 0x02\n${T}${END}`],
      [0x0120, 'LOAD 0\nLOAD 1\nSUB\nRET'],
    ])
    assert.deepEqual(run(text).traceLog, ['18'])
  })

  test('entries may sit anywhere in the 64 KB code ROM', () => {
    const text = placed([
      [0x8000, `PUSH8 2\n${T}${END}`],
      [0xc000, `PUSH8 3\n${T}${END}`],
      [0xfff0, `PUSH8 1\n${T}${END}`],
    ])
    const m = run(text, { entries: { init: 0xfff0, update: 0x8000, draw: 0xc000 }, ticks: 2 })
    noFault(m)
    assert.deepEqual(m.traceLog, ['1', '2', '3', '2', '3'])
  })

  test('a full 65,536-byte ROM runs, down to an instruction in its last byte', () => {
    const text = placed([
      [0, 'JMP 0xFFFD'],
      [0xfffd, 'PUSH8 0\nRET'],
    ])
    const { m, rom } = boot(text)
    assert.equal(rom.code.length, 65536)
    assert.equal(m.tick(0, 0).presented, true)
    noFault(m)
    assert.equal(m.cpu.cycles, 3)
    assert.equal(m.tick(0, 0).presented, true)
  })

  test('BOUND compares against an unsigned 16-bit limit', () => {
    assert.deepEqual(stackAfter('PUSH32 32767\nBOUND 32768'), [32767])
    assert.deepEqual(stackAfter('PUSH32 40000\nBOUND 65535'), [40000])
    assert.deepEqual(stackAfter('PUSH32 65534\nBOUND 65535'), [65534])
    // BOUND 0x0201 is bytes 30 01 02: 513, not 258
    assert.deepEqual(stackAfter(`PUSH16 512\n.byte ${OP.BOUND} 0x01 0x02`), [512])
  })
})

describe('instruction lengths', () => {
  test('operand bytes are never executed, whatever they look like', () => {
    // every operand below is made of bytes that are themselves opcodes (HALT, RET, …)
    const m = run(`
      PUSH32 0
      PUSH16 0x2E2E
      PUSH8 0x2E
      LDG8 0x0000
      LDG32 0x2F2F
      ENTER 0
      LOAD 0
      JMP next
    next:
      PUSH8 0
      JZ after
    after:
      CALL f 0
      PUSH8 0
      SYS 44
      PUSH8 0
      BOUND 0x2E00
      PUSH8 99
      SYS trace_int
      HALT
    f:
      PUSH8 0
      RET`)
    noFault(m)
    assert.equal(m.state, 'halted')
    assert.deepEqual(m.traceLog, ['99'])
    // PUSH32, PUSH16, PUSH8, LDG8, LDG32, LOAD, CALL result, peek result, BOUND index, trace result
    assert.equal(m.cpu.sp, 10)
    assert.deepEqual([...m.cpu.stack.subarray(0, 3)], [0, 0x2e2e, 0x2e])
  })

  test('PC advances by 1 + the operand sizes', () => {
    const m = run(`
      NOP
      PUSH8 1
      PUSH16 1
      PUSH32 1
      LOAD 0
      LDG8 0x8000
      BOUND 9
      DROP
      DROP
      DROP
      DROP
      DROP
      .byte 49
    `)
    // 1 + 2 + 3 + 5 + 2 + 3 + 3 + 5 single-byte DROPs = 24: the bad byte is at pc 24
    assert.equal(m.state, 'fault')
    assert.equal(m.fault.name, 'BAD_OPCODE')
    assert.equal(m.fault.pc, 24)
  })
})
