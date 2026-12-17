// Black-box tests: every instruction, with edge values (docs/spec/01-machine.md §2, §5).
// Expectations come from the spec text and from BigInt reference code in this file.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { OPCODES } from '../../../src/spec/isa.js'
import {
  boot,
  run,
  noFault,
  traceOf,
  stackAfter,
  evalAll,
  evalOne,
  assertTable,
  s32,
  refMulf,
  refDivf,
  rd32,
  EDGES,
  pairs,
  prng,
  INT_MIN,
  INT_MAX,
  END,
} from './util.js'

const B = BigInt
const u32 = (a) => BigInt.asUintN(32, B(a))

/** What each two-operand instruction must compute, straight from the opcode table. */
const BINARY = {
  ADD: (a, b) => s32(B(a) + B(b)),
  SUB: (a, b) => s32(B(a) - B(b)),
  MUL: (a, b) => s32(B(a) * B(b)),
  DIV: (a, b) => s32(B(a) / B(b)), // BigInt division truncates toward zero
  MOD: (a, b) => s32(B(a) % B(b)), // BigInt remainder takes the sign of a
  MULF: refMulf,
  DIVF: refDivf,
  AND: (a, b) => s32(u32(a) & u32(b)),
  OR: (a, b) => s32(u32(a) | u32(b)),
  XOR: (a, b) => s32(u32(a) ^ u32(b)),
  SHL: (a, n) => s32(u32(a) << B(n & 31)),
  SHR: (a, n) => s32(u32(a) >> B(n & 31)),
  SAR: (a, n) => s32(B(a) >> B(n & 31)),
  EQ: (a, b) => (a === b ? 1 : 0),
  NE: (a, b) => (a !== b ? 1 : 0),
  LT: (a, b) => (a < b ? 1 : 0),
  LE: (a, b) => (a <= b ? 1 : 0),
  GT: (a, b) => (a > b ? 1 : 0),
  GE: (a, b) => (a >= b ? 1 : 0),
}
const DIVIDES = new Set(['DIV', 'MOD', 'DIVF'])

const UNARY = {
  NEG: (a) => s32(-B(a)),
  NOT: (a) => s32(~B(a)),
  LNOT: (a) => (a === 0 ? 1 : 0),
}

// ---------------------------------------------------------------------------
// The reference functions themselves, checked against values worked out by hand from
// the spec. The same list is then run on the machine.

const I = INT_MIN
const X = INT_MAX
const BY_HAND = [
  // wrapping add / subtract
  ['ADD', X, 1, I],
  ['ADD', I, -1, X],
  ['ADD', I, I, 0],
  ['ADD', X, X, -2],
  ['ADD', -1, 1, 0],
  ['SUB', I, 1, X],
  ['SUB', 0, I, I],
  ['SUB', X, -1, I],
  ['SUB', -1, X, I],
  ['SUB', 3, 7, -4],
  // low 32 bits of the product
  ['MUL', X, 2, -2],
  ['MUL', I, -1, I],
  ['MUL', I, 2, 0],
  ['MUL', 46341, 46341, -2147479015],
  ['MUL', -46341, 46341, 2147479015],
  ['MUL', X, X, 1],
  ['MUL', 0x10000, 0x8000, I],
  ['MUL', -1, -1, 1],
  // truncating division
  ['DIV', -7, -2, 3],
  ['DIV', 1, 2, 0],
  ['DIV', -1, 2, 0],
  ['DIV', I, 2, -1073741824],
  ['DIV', X, -1, -X],
  ['DIV', I, 1, I],
  ['DIV', I, -1, I],
  ['DIV', I, I, 1],
  ['DIV', 5, I, 0],
  ['DIV', X, I, 0],
  ['DIV', I, X, -1],
  // remainder: sign follows the dividend
  ['MOD', -7, -3, -1],
  ['MOD', I, -1, 0],
  ['MOD', I, X, -1],
  ['MOD', X, I, X],
  ['MOD', 5, 5, 0],
  ['MOD', -5, 5, 0],
  ['MOD', -1, I, -1],
  ['MOD', I, 3, -2],
  ['MOD', 7, 1, 0],
  // 16.16 multiply: floor, then low 32 bits
  ['MULF', 1, 1, 0],
  ['MULF', -1, -1, 0],
  ['MULF', 1, -1, -1],
  ['MULF', -1, 65535, -1],
  ['MULF', 65536, 0x12345678, 0x12345678],
  ['MULF', -65536, 0x12345678, -0x12345678],
  ['MULF', 32768, 3, 1],
  ['MULF', -32768, 3, -2],
  ['MULF', X, X, -65536],
  ['MULF', I, I, 0],
  ['MULF', I, 65536, I],
  ['MULF', I, -65536, I],
  ['MULF', I, 32768, -1073741824],
  ['MULF', 0x7fff0000, 0x20000, -131072],
  // 16.16 divide: toward zero, then low 32 bits
  ['DIVF', 1, 65536, 1],
  ['DIVF', 1, -65536, -1],
  ['DIVF', -1, 2, -32768],
  ['DIVF', -1, 0x20000, 0],
  ['DIVF', 1, 0x20000, 0],
  ['DIVF', 3, 0x20000, 1],
  ['DIVF', -3, 0x20000, -1],
  ['DIVF', I, 65536, I],
  ['DIVF', I, -65536, I],
  ['DIVF', X, 1, -65536],
  ['DIVF', I, 1, 0],
  ['DIVF', I, -1, 0],
  ['DIVF', 65536, 1, 0],
  ['DIVF', 65536, 2, I],
  ['DIVF', 0, 5, 0],
  ['DIVF', 5, I, 0],
  ['DIVF', 0x30000, 0x8000, 0x60000],
  // bitwise
  ['AND', -1, 0x0f0f, 0x0f0f],
  ['AND', I, X, 0],
  ['AND', I, -1, I],
  ['OR', I, 1, -X],
  ['OR', I, X, -1],
  ['XOR', -1, -1, 0],
  ['XOR', I, -1, X],
  ['XOR', 0x55555555, -1, -0x55555556],
  // shifts: the count is masked to 5 bits
  ['SHL', 1, 31, I],
  ['SHL', 1, 32, 1],
  ['SHL', 1, 63, I],
  ['SHL', 1, 64, 1],
  ['SHL', 1, -1, I],
  ['SHL', -1, 31, I],
  ['SHL', 3, 31, I],
  ['SHL', 0x40000000, 1, I],
  ['SHL', 5, 0, 5],
  ['SHL', -1, 4, -16],
  ['SHR', -1, 0, -1],
  ['SHR', -1, 1, X],
  ['SHR', -1, 31, 1],
  ['SHR', -1, 32, -1],
  ['SHR', I, 31, 1],
  ['SHR', I, 63, 1],
  ['SHR', -2, 33, X],
  ['SHR', 256, 4, 16],
  ['SHR', I, 1, 0x40000000],
  ['SAR', -1, 31, -1],
  ['SAR', I, 31, -1],
  ['SAR', I, 1, -1073741824],
  ['SAR', X, 31, 0],
  ['SAR', -256, 4, -16],
  ['SAR', -1, 100, -1],
  ['SAR', X, 33, 0x3fffffff],
  ['SAR', -5, 1, -3],
  ['SAR', 5, 1, 2],
  // signed comparisons
  ['LT', I, X, 1],
  ['LT', X, I, 0],
  ['LT', -1, 1, 1],
  ['LT', 1, -1, 0],
  ['LE', I, I, 1],
  ['LE', 0, -1, 0],
  ['LE', -2, -1, 1],
  ['GT', X, I, 1],
  ['GT', I, X, 0],
  ['GT', -1, -1, 0],
  ['GE', -1, 0, 0],
  ['GE', X, X, 1],
  ['GE', 0, I, 1],
  ['EQ', -1, -1, 1],
  ['EQ', I, I, 1],
  ['EQ', I, X, 0],
  ['EQ', 0, 1, 0],
  ['NE', 0, 0, 0],
  ['NE', I, X, 1],
  ['NE', -1, 0xffff, 1],
]

const binarySnippet = (op, a, b) => `PUSH32 ${a}\nPUSH32 ${b}\n${op}`

describe('reference arithmetic agrees with values worked out by hand', () => {
  test('binary operators', () => {
    for (const [op, a, b, expected] of BY_HAND) {
      assert.equal(BINARY[op](a, b), expected, `reference ${op}(${a}, ${b})`)
    }
  })
})

describe('binary operators', () => {
  test('hand-computed edge cases', () => {
    const got = evalAll(BY_HAND.map(([op, a, b]) => binarySnippet(op, a, b)))
    assertTable(
      got,
      BY_HAND.map((row) => row[3]),
      (i) => `${BY_HAND[i][0]}(${BY_HAND[i][1]}, ${BY_HAND[i][2]})`
    )
  })

  const edgePairs = pairs(EDGES)
  for (const op of Object.keys(BINARY)) {
    test(`${op}: every pair of ${EDGES.length} edge values`, () => {
      const cases = DIVIDES.has(op) ? edgePairs.filter(([, b]) => b !== 0) : edgePairs
      const got = evalAll(cases.map(([a, b]) => binarySnippet(op, a, b)))
      assertTable(
        got,
        cases.map(([a, b]) => BINARY[op](a, b)),
        (i) => `${op}(${cases[i][0]}, ${cases[i][1]})`
      )
    })
  }

  for (const op of Object.keys(BINARY)) {
    test(`${op}: 1,500 pseudo-random pairs`, () => {
      const rng = prng(0xc0ffee ^ OPCODES.find((o) => o.name === op).op)
      const cases = []
      while (cases.length < 1500) {
        const a = cases.length % 3 === 0 ? rng.i32() : rng.varied()
        let b = cases.length % 2 === 0 ? rng.varied() : rng.i32()
        if (op === 'SHL' || op === 'SHR' || op === 'SAR') b = rng.between(-70, 70)
        if (DIVIDES.has(op) && b === 0) continue
        cases.push([a, b])
      }
      const got = evalAll(cases.map(([a, b]) => binarySnippet(op, a, b)))
      assertTable(
        got,
        cases.map(([a, b]) => BINARY[op](a, b)),
        (i) => `${op}(${cases[i][0]}, ${cases[i][1]})`
      )
    })
  }

  test('shifts: every count from -40 to 72 on four bit patterns', () => {
    const cases = []
    for (const op of ['SHL', 'SHR', 'SAR']) {
      for (const a of [1, -1, INT_MIN, 0x5a5a5a5a]) {
        for (let n = -40; n <= 72; n++) cases.push([op, a, n])
      }
    }
    const got = evalAll(cases.map(([op, a, n]) => binarySnippet(op, a, n)))
    assertTable(
      got,
      cases.map(([op, a, n]) => BINARY[op](a, n)),
      (i) => `${cases[i][0]}(${cases[i][1]}, ${cases[i][2]})`
    )
  })

  test('comparison results are exactly 1 or 0 and consume both operands', () => {
    for (const op of ['EQ', 'NE', 'LT', 'LE', 'GT', 'GE']) {
      assert.deepEqual(stackAfter(`PUSH8 9\nPUSH8 5\nPUSH8 5\n${op}`), [9, BINARY[op](5, 5)])
      assert.deepEqual(stackAfter(`PUSH8 9\nPUSH8 -3\nPUSH8 5\n${op}`), [9, BINARY[op](-3, 5)])
    }
  })

  test('the first operand is the one pushed first (a b -- a op b)', () => {
    assert.deepEqual(stackAfter('PUSH8 10\nPUSH8 3\nSUB'), [7])
    assert.deepEqual(stackAfter('PUSH8 17\nPUSH8 5\nDIV'), [3])
    assert.deepEqual(stackAfter('PUSH8 17\nPUSH8 5\nMOD'), [2])
    assert.deepEqual(stackAfter('PUSH8 1\nPUSH8 4\nSHL'), [16])
    assert.deepEqual(stackAfter('PUSH8 -64\nPUSH8 2\nSAR'), [-16])
    assert.deepEqual(stackAfter('PUSH32 0x30000\nPUSH32 0x20000\nDIVF'), [0x18000])
    assert.deepEqual(stackAfter('PUSH8 2\nPUSH8 3\nLT'), [1])
    assert.deepEqual(stackAfter('PUSH8 2\nPUSH8 3\nGT'), [0])
  })

  test('a zero remainder or quotient is plain 0 in the trace log, never "-0"', () => {
    assert.deepEqual(
      traceOf(`
        PUSH8 -5
        PUSH8 5
        MOD
        SYS trace_int
        DROP
        PUSH8 -1
        PUSH8 2
        DIV
        SYS trace_int
        DROP
        PUSH32 -1
        PUSH32 0x20000
        DIVF
        SYS trace_int
        DROP
        PUSH32 ${INT_MIN}
        PUSH8 -1
        MOD
        SYS trace_int
        DROP
        PUSH8 0
        NEG
        SYS trace_int
        DROP`),
      ['0', '0', '0', '0', '0']
    )
  })
})

describe('unary operators', () => {
  test('hand-computed', () => {
    assert.equal(UNARY.NEG(INT_MIN), INT_MIN)
    assert.equal(UNARY.NOT(INT_MIN), INT_MAX)
    assert.deepEqual(stackAfter(`PUSH32 ${INT_MIN}\nNEG`), [INT_MIN])
    assert.deepEqual(stackAfter(`PUSH32 ${INT_MAX}\nNEG`), [-INT_MAX])
    assert.deepEqual(stackAfter('PUSH8 0\nNEG'), [0])
    assert.deepEqual(stackAfter(`PUSH32 ${INT_MIN}\nNOT`), [INT_MAX])
    assert.deepEqual(stackAfter('PUSH8 -1\nNOT'), [0])
    assert.deepEqual(stackAfter('PUSH32 0x0F0F0F0F\nNOT'), [-0x0f0f0f10])
    assert.deepEqual(stackAfter(`PUSH32 ${INT_MIN}\nLNOT`), [0])
    assert.deepEqual(stackAfter('PUSH8 -1\nLNOT'), [0])
    assert.deepEqual(stackAfter('PUSH32 0x10000\nLNOT'), [0])
    assert.deepEqual(stackAfter('PUSH8 0\nLNOT'), [1])
    assert.deepEqual(stackAfter('PUSH8 0\nLNOT\nLNOT'), [0])
  })

  for (const op of Object.keys(UNARY)) {
    test(`${op}: edge values and 500 pseudo-random values`, () => {
      const rng = prng(0xfeed + op.length * 131 + op.charCodeAt(1))
      const cases = [...EDGES]
      for (let i = 0; i < 500; i++) cases.push(i % 2 ? rng.i32() : rng.varied())
      const got = evalAll(cases.map((a) => `PUSH32 ${a}\n${op}`))
      assertTable(
        got,
        cases.map((a) => UNARY[op](a)),
        (i) => `${op}(${cases[i]})`
      )
    })
  }

  test('unary operators leave the rest of the stack alone', () => {
    assert.deepEqual(stackAfter('PUSH8 7\nPUSH8 5\nNEG'), [7, -5])
    assert.deepEqual(stackAfter('PUSH8 7\nPUSH8 5\nNOT'), [7, -6])
    assert.deepEqual(stackAfter('PUSH8 7\nPUSH8 5\nLNOT'), [7, 0])
  })
})

describe('stack instructions', () => {
  test('PUSH8 / PUSH16 / PUSH32 push in order', () => {
    assert.deepEqual(stackAfter('PUSH8 1\nPUSH16 2\nPUSH32 3'), [1, 2, 3])
    assert.deepEqual(stackAfter(`PUSH8 -128\nPUSH16 -32768\nPUSH32 ${INT_MIN}`), [-128, -32768, INT_MIN])
    assert.deepEqual(stackAfter(`PUSH8 127\nPUSH16 32767\nPUSH32 ${INT_MAX}`), [127, 32767, INT_MAX])
  })

  test('DUP ( a -- a a )', () => {
    assert.deepEqual(stackAfter('PUSH8 4\nPUSH8 9\nDUP'), [4, 9, 9])
    assert.deepEqual(stackAfter(`PUSH32 ${INT_MIN}\nDUP`), [INT_MIN, INT_MIN])
  })

  test('DROP ( a -- )', () => {
    assert.deepEqual(stackAfter('PUSH8 4\nPUSH8 9\nDROP'), [4])
    assert.deepEqual(stackAfter('PUSH8 4\nDROP'), [])
  })

  test('SWAP ( a b -- b a )', () => {
    assert.deepEqual(stackAfter('PUSH8 1\nPUSH8 2\nPUSH8 3\nSWAP'), [1, 3, 2])
    assert.deepEqual(stackAfter('PUSH8 2\nPUSH8 3\nSWAP\nSWAP'), [2, 3])
  })

  test('OVER ( a b -- a b a )', () => {
    assert.deepEqual(stackAfter('PUSH8 1\nPUSH8 2\nPUSH8 3\nOVER'), [1, 2, 3, 2])
    assert.deepEqual(stackAfter('PUSH8 2\nPUSH8 3\nOVER\nOVER'), [2, 3, 2, 3])
  })

  test('NOP changes nothing', () => {
    assert.deepEqual(stackAfter('PUSH8 5\nNOP\nNOP\nNOP'), [5])
  })

  test('SP counts the cells in use and cpu.stack is a live Int32Array(4096)', () => {
    const m = run('PUSH8 11\nPUSH8 22\nPUSH8 33\nHALT')
    assert.equal(m.cpu.sp, 3)
    assert.ok(m.cpu.stack instanceof Int32Array)
    assert.equal(m.cpu.stack.length, 4096)
    assert.deepEqual([...m.cpu.stack.subarray(0, 3)], [11, 22, 33])
  })

  test('the data stack holds exactly 4,096 cells', () => {
    // 16 × ENTER 255 = 4,080 cells, then 16 pushes reach 4,096
    const fill = 'ENTER 255\n'.repeat(16) + 'PUSH8 1\n'.repeat(15) + 'PUSH8 77\n'
    const m = run(fill + 'HALT')
    noFault(m)
    assert.equal(m.cpu.sp, 4096)
    assert.equal(m.cpu.stack[4095], 77)
    assert.equal(m.cpu.stack[4079], 0)
    assert.equal(m.cpu.stack[4080], 1)
    // a full stack still works for anything that does not grow it:
    // … 1 1 77 → SWAP → … 1 77 1 → DROP → … 1 77 → ADD → … 78
    assert.deepEqual(
      traceOf(fill + 'SWAP\nDROP\nADD\nSYS trace_int\nDROP\nSYS trace_int\nDROP'),
      ['78', '1']
    )
  })
})

describe('locals: LOAD, STORE, ENTER', () => {
  test('an entry starts with FP = 0, so LOAD n reads stack[n]', () => {
    assert.deepEqual(stackAfter('PUSH8 5\nPUSH8 6\nLOAD 0\nLOAD 1\nLOAD 0'), [5, 6, 5, 6, 5])
  })

  test('ENTER n pushes n zero cells; ENTER 0 pushes nothing', () => {
    assert.deepEqual(stackAfter('ENTER 3'), [0, 0, 0])
    assert.deepEqual(stackAfter('PUSH8 9\nENTER 0'), [9])
    assert.deepEqual(stackAfter('PUSH8 9\nENTER 2\nPUSH8 8'), [9, 0, 0, 8])
    const m = run('ENTER 255\nHALT')
    assert.equal(m.cpu.sp, 255)
  })

  test('ENTER writes zeros even where earlier code left other values', () => {
    const junk = 'PUSH32 0x55555555\n'.repeat(6) + 'DROP\n'.repeat(6)
    assert.deepEqual(stackAfter(junk + 'ENTER 6'), [0, 0, 0, 0, 0, 0])
    assert.deepEqual(
      traceOf(junk + 'ENTER 6\nLOAD 0\nLOAD 5\nADD\nLOAD 3\nADD\nSYS trace_int\nDROP'),
      ['0']
    )
  })

  test('STORE n pops into stack[FP + n]', () => {
    assert.deepEqual(stackAfter('ENTER 3\nPUSH8 9\nSTORE 1'), [0, 9, 0])
    assert.deepEqual(stackAfter('ENTER 3\nPUSH8 9\nSTORE 0\nPUSH8 -4\nSTORE 2'), [9, 0, -4])
    assert.deepEqual(stackAfter(`ENTER 2\nPUSH32 ${INT_MIN}\nSTORE 1\nLOAD 1`), [0, INT_MIN, INT_MIN])
  })

  test('LOAD and STORE reach local 255', () => {
    const m = run('ENTER 255\nENTER 1\nPUSH16 1234\nSTORE 255\nPUSH8 7\nSTORE 254\nLOAD 255\nLOAD 254\nHALT')
    noFault(m)
    assert.equal(m.cpu.sp, 258)
    assert.equal(m.cpu.stack[255], 1234)
    assert.equal(m.cpu.stack[254], 7)
    assert.deepEqual([...m.cpu.stack.subarray(256, 258)], [1234, 7])
  })

  test('a local keeps its value across unrelated stack traffic', () => {
    assert.deepEqual(
      traceOf(`
        ENTER 2
        PUSH8 42
        STORE 1
        PUSH8 1
        PUSH8 2
        ADD
        DROP
        LOAD 1
        SYS trace_int
        DROP`),
      ['42']
    )
  })
})

describe('global memory: LDG8, LDG32, STG8, STG32', () => {
  const data = Uint8Array.from([0x80, 0xff, 0x01, 0x7f, 0xfe, 0xff, 0xff, 0xff])

  test('LDG8 zero-extends', () => {
    assert.deepEqual(stackAfter('LDG8 0x8000\nLDG8 0x8001\nLDG8 0x8002\nLDG8 0x8003', { data }), [
      128, 255, 1, 127,
    ])
  })

  test('LDG32 reads four little-endian bytes as a signed cell', () => {
    assert.deepEqual(stackAfter('LDG32 0x8000\nLDG32 0x8004\nLDG32 0x8001', { data }), [
      0x7f01ff80,
      -2,
      s32(0xfe7f01ffn),
    ])
  })

  test('STG8 stores only the low byte and touches one byte', () => {
    const m = run('PUSH32 0x12345678\nSTG8 0x9001\nPUSH8 -1\nSTG8 0x9003\nPUSH16 256\nSTG8 0x9005\nHALT', {
      data: new Uint8Array(0x1010).fill(0xaa),
    })
    noFault(m)
    assert.deepEqual([...m.ram.subarray(0x9000, 0x9007)], [0xaa, 0x78, 0xaa, 0xff, 0xaa, 0x00, 0xaa])
    assert.equal(m.cpu.sp, 0)
  })

  test('STG32 stores four little-endian bytes', () => {
    const m = run(`PUSH32 0x12345678\nSTG32 0x9001\nPUSH32 ${INT_MIN}\nSTG32 0x9005\nPUSH8 -2\nSTG32 0x9009\nHALT`, {
      data: new Uint8Array(0x1010).fill(0xaa),
    })
    noFault(m)
    assert.deepEqual(
      [...m.ram.subarray(0x9000, 0x900e)],
      [0xaa, 0x78, 0x56, 0x34, 0x12, 0x00, 0x00, 0x00, 0x80, 0xfe, 0xff, 0xff, 0xff, 0xaa]
    )
  })

  test('32-bit access wraps from 0xFFFF to 0x0000', () => {
    const m = run(`
      PUSH32 0x44332211
      STG32 0xFFFE
      LDG32 0xFFFE
      STG32 0x8000
      PUSH32 0x0D0C0B0A
      STG32 0xFFFF
      LDG32 0xFFFF
      STG32 0x8004
      LDG32 0xFFFD
      STG32 0x8008
      HALT`)
    noFault(m)
    assert.equal(rd32(m.ram, 0x8000), 0x44332211)
    assert.equal(rd32(m.ram, 0x8004), 0x0d0c0b0a)
    // after both stores: FFFD=00 FFFE=11 FFFF=0A 0000=0B 0001=0C 0002=0D
    assert.equal(rd32(m.ram, 0x8008), 0x0b0a1100)
    assert.deepEqual([m.ram[0xfffe], m.ram[0xffff], m.ram[0], m.ram[1], m.ram[2]], [0x11, 0x0a, 0x0b, 0x0c, 0x0d])
  })

  test('every region of the address space is plain memory to these instructions', () => {
    const addrs = [0x0000, 0x2fff, 0x3000, 0x4fff, 0x5000, 0x6fff, 0x7000, 0x70ff, 0x71f0, 0x8000, 0xffff]
    const body = addrs.map((a, i) => `PUSH8 ${i + 1}\nSTG8 ${a}`).join('\n')
    const m = run(body + '\nHALT')
    noFault(m)
    addrs.forEach((a, i) => assert.equal(m.ram[a], i + 1, `byte at 0x${a.toString(16)}`))
    const back = stackAfter(body + '\n' + addrs.map((a) => `LDG8 ${a}`).join('\n'))
    assert.deepEqual(back, addrs.map((_, i) => i + 1))
  })
})

describe('indirect memory: LD8, LD32, ST8, ST32', () => {
  test('ST8 ( addr v -- ) stores the low byte; LD8 zero-extends', () => {
    const m = run(`
      PUSH32 0x9000
      PUSH32 0x1234ABCD
      ST8
      PUSH32 0x9000
      LD8
      PUSH32 0x9001
      PUSH8 -128
      ST8
      PUSH32 0x9001
      LD8
      HALT`)
    noFault(m)
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [0xcd, 0x80])
    assert.equal(m.ram[0x9000], 0xcd)
    assert.equal(m.ram[0x9001], 0x80)
    assert.equal(m.ram[0x9002], 0)
  })

  test('ST32 ( addr v -- ) and LD32 are little-endian and signed', () => {
    const m = run(`
      PUSH32 0xA000
      PUSH32 -2023406815
      ST32
      PUSH32 0xA000
      LD32
      PUSH32 0xA002
      LD32
      HALT`)
    noFault(m)
    // -2023406815 is 0x87654321
    assert.deepEqual([...m.ram.subarray(0xa000, 0xa004)], [0x21, 0x43, 0x65, 0x87])
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [-2023406815, 0x8765])
  })

  test('addresses are taken modulo 65,536, including negative ones', () => {
    const m = run(`
      PUSH32 0x19000
      PUSH8 11
      ST8
      PUSH32 -1
      PUSH8 22
      ST8
      PUSH32 0x7FFF9004
      PUSH8 33
      ST8
      PUSH32 ${INT_MIN + 0x9008}
      PUSH8 44
      ST8
      PUSH32 -28664
      LD8
      PUSH32 0x2FFFF
      LD8
      PUSH32 -65536
      LD8
      HALT`)
    noFault(m)
    assert.equal(m.ram[0x9000], 11)
    assert.equal(m.ram[0xffff], 22)
    assert.equal(m.ram[0x9004], 33)
    assert.equal(m.ram[0x9008], 44)
    // -28664 = 0x9008 - 0x10000; 0x2FFFF wraps to 0xFFFF; -65536 wraps to 0
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [44, 22, 0])
  })

  test('ST32 and LD32 wrap across the top of memory', () => {
    const m = run(`
      PUSH32 0xFFFF
      PUSH32 0x04030201
      ST32
      PUSH32 0x1FFFF
      LD32
      PUSH32 -2
      LD32
      HALT`)
    noFault(m)
    assert.deepEqual([m.ram[0xffff], m.ram[0], m.ram[1], m.ram[2]], [1, 2, 3, 4])
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [0x04030201, 0x03020100])
  })

  test('1,000 pseudo-random stores and loads agree with a model of memory', () => {
    const rng = prng(0x5eed)
    const model = new Uint8Array(65536)
    const lines = []
    const loads = []
    for (let i = 0; i < 1000; i++) {
      // stay in program RAM, but let 32-bit accesses spill over the top into 0x0000…
      const addr = rng.below(5) === 0 ? 0xfff0 + rng.below(16) : 0x9000 + rng.below(0x400)
      const alias = addr + rng.pick([0, 0x10000, -0x10000, 0x7fff0000])
      const v = rng.i32()
      if (rng.below(2)) {
        lines.push(`PUSH32 ${alias}\nPUSH32 ${v}\nST32`)
        for (let k = 0; k < 4; k++) model[(addr + k) & 0xffff] = (v >>> (8 * k)) & 0xff
      } else {
        lines.push(`PUSH32 ${alias}\nPUSH32 ${v}\nST8`)
        model[addr] = v & 0xff
      }
      if (i % 4 === 3) {
        const at = rng.below(5) === 0 ? 0xfff0 + rng.below(16) : 0x9000 + rng.below(0x400)
        const wide = rng.below(2) === 1
        loads.push({ at, wide, expected: wide ? rd32(model, at) : model[at] })
        lines.push(`PUSH32 ${at}\n${wide ? 'LD32' : 'LD8'}\nSTG32 ${0x8000 + 4 * (loads.length - 1)}`)
      }
    }
    const m = run(lines.join('\n') + '\nHALT')
    noFault(m)
    assert.equal(m.state, 'halted')
    loads.forEach((l, i) => {
      assert.equal(rd32(m.ram, 0x8000 + 4 * i), l.expected, `load ${i} at 0x${l.at.toString(16)}`)
    })
    for (let a = 0x9000; a < 0x9404; a++) assert.equal(m.ram[a], model[a], `ram[0x${a.toString(16)}]`)
    for (let a = 0xfff0; a < 0x10004; a++) {
      assert.equal(m.ram[a & 0xffff], model[a & 0xffff], `ram[0x${(a & 0xffff).toString(16)}]`)
    }
  })
})

describe('jumps', () => {
  test('JMP goes forward and backward', () => {
    assert.deepEqual(
      traceOf(`
        JMP a
      b:
        PUSH8 2
        SYS trace_int
        DROP
        JMP c
      a:
        PUSH8 1
        SYS trace_int
        DROP
        JMP b
      c:
        PUSH8 3
        SYS trace_int
        DROP`),
      ['1', '2', '3']
    )
  })

  const taken = (op, v) => evalOne(`PUSH32 ${v}\n${op} t\nPUSH8 0\nJMP e\nt:\nPUSH8 1\ne:`)

  test('JZ jumps only on zero', () => {
    assert.equal(taken('JZ', 0), 1)
    for (const v of [1, -1, 2, 256, 0x10000, INT_MIN, INT_MAX]) assert.equal(taken('JZ', v), 0, `JZ on ${v}`)
  })

  test('JNZ jumps on anything but zero', () => {
    assert.equal(taken('JNZ', 0), 0)
    for (const v of [1, -1, 2, 256, 0x10000, INT_MIN, INT_MAX]) assert.equal(taken('JNZ', v), 1, `JNZ on ${v}`)
  })

  test('JZ and JNZ pop their condition whether or not they jump', () => {
    assert.deepEqual(stackAfter('PUSH8 7\nPUSH8 0\nJZ a\na:'), [7])
    assert.deepEqual(stackAfter('PUSH8 7\nPUSH8 1\nJZ a\na:'), [7])
    assert.deepEqual(stackAfter('PUSH8 7\nPUSH8 0\nJNZ a\na:'), [7])
    assert.deepEqual(stackAfter('PUSH8 7\nPUSH8 1\nJNZ a\na:'), [7])
  })

  test('a counted loop runs the expected number of times', () => {
    // sum of 1..1000 with the counter and total kept on the stack as locals
    assert.deepEqual(
      traceOf(`
        ENTER 2
        PUSH16 1000
        STORE 0
      top:
        LOAD 1
        LOAD 0
        ADD
        STORE 1
        LOAD 0
        PUSH8 1
        SUB
        DUP
        STORE 0
        JNZ top
        LOAD 1
        SYS trace_int
        DROP`),
      ['500500']
    )
  })
})

describe('BOUND', () => {
  test('leaves the index on the stack when it is in range', () => {
    assert.deepEqual(stackAfter('PUSH8 3\nPUSH8 0\nBOUND 1'), [3, 0])
    assert.deepEqual(stackAfter('PUSH16 999\nBOUND 1000'), [999])
    assert.deepEqual(stackAfter('PUSH32 65534\nBOUND 65535'), [65534])
    assert.deepEqual(stackAfter('PUSH32 40000\nBOUND 40001'), [40000])
  })
})

describe('cycle counting', () => {
  test('every instruction costs exactly one cycle, operands and syscalls included', () => {
    // one of each instruction that can run in a straight line; the labels are the
    // very next instruction, so every line below executes exactly once
    const program = `
      NOP
      PUSH8 1
      PUSH16 2
      PUSH32 3
      DUP
      DROP
      SWAP
      OVER
      ENTER 2
      LOAD 0
      STORE 5
      LDG8 0x8000
      LDG32 0x8000
      STG8 0x8000
      STG32 0x8004
      PUSH32 0x8000
      LD8
      PUSH32 0x8000
      LD32
      PUSH32 0x8008
      PUSH8 1
      ST8
      PUSH32 0x8008
      PUSH8 1
      ST32
      ADD
      SUB
      PUSH8 3
      MUL
      PUSH8 7
      DIV
      PUSH8 7
      MOD
      NEG
      PUSH32 0x10000
      MULF
      PUSH32 0x10000
      DIVF
      PUSH8 1
      AND
      PUSH8 1
      OR
      PUSH8 1
      XOR
      NOT
      PUSH8 1
      SHL
      PUSH8 1
      SHR
      PUSH8 1
      SAR
      PUSH8 1
      EQ
      PUSH8 1
      NE
      PUSH8 1
      LT
      PUSH8 1
      LE
      PUSH8 1
      GT
      PUSH8 1
      GE
      LNOT
      JMP a
    a:
      JZ b
    b:
      PUSH8 1
      JNZ c
    c:
      PUSH8 0
      BOUND 1
      SYS trace_int
      SYS rndf
      PUSH8 4
      SYS rnd
      PUSH8 0
      PUSH8 0
      PUSH8 0
      SYS memcpy
      HALT`
    const executed = program.split('\n').filter((l) => l.trim() && !l.trim().endsWith(':')).length
    const m = run(program)
    noFault(m)
    assert.equal(m.state, 'halted')
    assert.equal(m.cpu.cycles, executed)
    // and the list really does contain every straight-line opcode
    const used = new Set(program.split('\n').map((l) => l.trim().split(/\s+/)[0]))
    for (const { name } of OPCODES) {
      if (name === 'CALL' || name === 'RET') continue
      assert.ok(used.has(name), `test bug: ${name} is missing from the cycle program`)
    }
  })

  test('CALL and RET cost one cycle each', () => {
    const m = run('CALL f 0\nHALT\nf:\nPUSH8 1\nRET')
    noFault(m)
    assert.equal(m.cpu.cycles, 4)
    assert.equal(m.cpu.sp, 1)
  })

  test('HALT itself is counted', () => {
    assert.equal(run('HALT').cpu.cycles, 1)
    assert.equal(run('NOP\nNOP\nHALT').cpu.cycles, 3)
  })

  test('an entry that returns at once costs its two instructions', () => {
    const m = run(END)
    noFault(m)
    assert.equal(m.cpu.cycles, 2)
  })

  test('cycles accumulate across loop iterations', () => {
    // PUSH8, then 25 × (PUSH8 SUB DUP JNZ), DROP, HALT
    const m = run('PUSH8 25\nl:\nPUSH8 1\nSUB\nDUP\nJNZ l\nDROP\nHALT')
    noFault(m)
    assert.equal(m.cpu.cycles, 1 + 25 * 4 + 2)
  })
})

describe('the opcode table', () => {
  test('has 49 instructions numbered 0x00..0x30 with no gaps', () => {
    assert.equal(OPCODES.length, 0x31)
    OPCODES.forEach((o, i) => assert.equal(o.op, i))
  })

  test('boot() of a tiny program leaves a running machine', () => {
    const { m } = boot(END)
    assert.equal(m.state, 'running')
    assert.equal(m.fault, null)
  })
})
