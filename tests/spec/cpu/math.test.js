// Black-box tests: the math system calls, called through SYS with raw cells
// (docs/spec/01-machine.md §5, docs/spec/05-syscalls.md).
// Every expected value is computed here from the spec's formulas (BigInt where the
// intermediate does not fit in 32 bits) or written out by hand.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import {
  evalAll,
  assertTable,
  s32,
  refMulf,
  refDivf,
  refSin,
  refCos,
  refAtan2,
  refSqrt,
  isqrt,
  EDGES,
  pairs,
  prng,
  INT_MIN,
  INT_MAX,
} from './util.js'

const ONE = 65536
const B = BigInt

/** Run `SYS name` on each argument list and compare with expected(...args). */
function checkSys(name, argLists, expected, opts = {}) {
  const got = evalAll(
    argLists.map((args) => args.map((a) => `PUSH32 ${a}`).join('\n') + `\nSYS ${name}`),
    opts
  )
  assertTable(
    got,
    argLists.map((args) => expected(...args)),
    (i) => `${name}(${argLists[i].join(', ')})`
  )
}

/** Hand-written cases: [...args, expected]. */
function checkByHand(name, rows) {
  checkSys(
    name,
    rows.map((r) => r.slice(0, -1)),
    (...args) => rows.find((r) => r.length === args.length + 1 && args.every((a, i) => a === r[i])).at(-1)
  )
}

describe('MULF and DIVF against an exact BigInt reference', () => {
  test('the reference: floor for MULF, toward zero for DIVF, then the low 32 bits', () => {
    assert.equal(refMulf(98304, 163840), 245760) // 1.5 × 2.5 = 3.75
    assert.equal(refMulf(-1, 1), -1)
    assert.equal(refMulf(INT_MAX, INT_MAX), -65536)
    assert.equal(refDivf(ONE, 3 * ONE), 21845)
    assert.equal(refDivf(-ONE, 3 * ONE), -21845)
    assert.equal(refDivf(INT_MAX, 1), -65536)
  })

  const binary = (op, cases, ref) => {
    const got = evalAll(cases.map(([a, b]) => `PUSH32 ${a}\nPUSH32 ${b}\n${op}`))
    assertTable(
      got,
      cases.map(([a, b]) => ref(a, b)),
      (i) => `${op}(${cases[i][0]}, ${cases[i][1]})`
    )
  }

  /** 6,000 pairs: uniform, small × small, small × huge, near powers of two, fractions. */
  function manyPairs(seed) {
    const rng = prng(seed)
    const out = []
    const nearPow2 = () => {
      const p = 2 ** rng.between(0, 31)
      const v = p + rng.between(-2, 2)
      return (rng.below(2) ? v : -v) | 0
    }
    for (let i = 0; i < 6000; i++) {
      switch (i % 6) {
        case 0:
          out.push([rng.i32(), rng.i32()])
          break
        case 1:
          out.push([rng.varied(), rng.varied()])
          break
        case 2:
          out.push([rng.i32(), rng.between(-70000, 70000)])
          break
        case 3:
          out.push([nearPow2(), nearPow2()])
          break
        case 4:
          out.push([rng.between(-ONE, ONE), rng.between(-ONE, ONE)])
          break
        default:
          out.push([rng.between(-300, 300) * ONE + rng.between(-3, 3), rng.varied()])
      }
    }
    return out
  }

  test('MULF: 6,000 pseudo-random pairs', () => {
    binary('MULF', manyPairs(0x4d554c46), refMulf)
  })

  test('DIVF: 6,000 pseudo-random pairs', () => {
    binary(
      'DIVF',
      manyPairs(0x44495646).filter(([, b]) => b !== 0),
      refDivf
    )
  })

  test('MULF: fractions where floor and truncation differ', () => {
    const cases = []
    for (let a = -40; a <= 40; a++) for (const b of [1, 2, 3, 0x7fff, 0x8000, 0x8001, 0xffff, ONE, ONE + 1]) cases.push([a, b], [b, a], [-b, a])
    binary('MULF', cases, refMulf)
  })

  test('DIVF: quotients on both sides of zero and exact halves', () => {
    const cases = []
    for (let a = -40; a <= 40; a++) for (const b of [1, 2, 3, 7, ONE - 1, ONE, ONE + 1, 2 * ONE, 3 * ONE, 0x7fffffff]) cases.push([a, b], [a, -b], [a * ONE, b])
    binary('DIVF', cases, refDivf)
  })

  test('MULF by 1.0 and DIVF by 1.0 are the identity', () => {
    const values = [...EDGES]
    binary('MULF', values.map((v) => [v, ONE]), (a) => a)
    binary('MULF', values.map((v) => [ONE, v]), (_, b) => b)
    binary('DIVF', values.map((v) => [v, ONE]), (a) => a)
  })
})

describe('sin and cos', () => {
  test('the reference table has the documented landmarks', () => {
    assert.equal(refSin(0), 0)
    assert.equal(refSin(16384), 65536) // sin(0.25) = 1.0
    assert.equal(refSin(32768), 0)
    assert.equal(refSin(49152), -65536)
    assert.equal(refSin(8192), 46341) // sin(45°) = 0.70710678 → 46340.95
    assert.equal(refCos(0), 65536)
    assert.equal(refCos(16384), 0)
  })

  test('landmarks, by hand', () => {
    checkByHand('sin', [
      [0, 0],
      [16384, 65536],
      [32768, 0],
      [49152, -65536],
      [65536, 0],
      [8192, 46341],
      [24576, 46341],
      [40960, -46341],
      [57344, -46341],
      [-16384, -65536],
      [81920, 65536],
      [5461, 32739], // table index 341 is 29.97°: sin = 0.499557…, × 65536 = 32738.97
    ])
    checkByHand('cos', [
      [0, 65536],
      [16384, 0],
      [32768, -65536],
      [49152, 0],
      [65536, 65536],
      [8192, 46341],
      [24576, -46341],
      [-16384, 0],
      [-32768, -65536],
    ])
  })

  const allPositions = Array.from({ length: 4096 }, (_, i) => [i * 16])

  test('sin at all 4,096 table positions', () => {
    checkSys('sin', allPositions, (raw) => Math.round(Math.sin((2 * Math.PI * (raw / 16)) / 4096) * 65536) | 0, {
      chunk: 4096,
    })
  })

  test('cos at all 4,096 table positions', () => {
    checkSys(
      'cos',
      allPositions,
      (raw) => Math.round(Math.sin((2 * Math.PI * ((raw / 16 + 1024) % 4096)) / 4096) * 65536) | 0,
      { chunk: 4096 }
    )
  })

  test('the low 4 bits of the angle are ignored: (raw >> 4) & 0xFFF', () => {
    const rng = prng(0x51e)
    const cases = []
    for (let k = 0; k < 150; k++) {
      const i = rng.below(4096)
      for (let low = 0; low < 16; low++) cases.push([i * 16 + low])
    }
    checkSys('sin', cases, (raw) => refSin(raw & ~15))
    checkSys('cos', cases, (raw) => refCos(raw & ~15))
  })

  test('angles outside 0..1 wrap, negative ones included', () => {
    const rng = prng(0xa461e)
    const cases = EDGES.map((v) => [v])
    for (let i = 0; i < 3000; i++) cases.push([i % 2 ? rng.i32() : rng.varied()])
    checkSys('sin', cases, refSin)
    checkSys('cos', cases, refCos)
  })

  test('cos(t) = sin(t + 0.25) and whole turns change nothing', () => {
    const rng = prng(0xc05)
    const ts = Array.from({ length: 500 }, () => rng.between(-40 * ONE, 40 * ONE))
    const snippet = (name, t) => `PUSH32 ${t}\nSYS ${name}`
    const cos = evalAll(ts.map((t) => snippet('cos', t)))
    const shifted = evalAll(ts.map((t) => snippet('sin', t + 16384)))
    const plusTurns = evalAll(ts.map((t) => snippet('cos', t + 7 * ONE)))
    assert.deepEqual(cos, shifted)
    assert.deepEqual(cos, plusTurns)
  })

  test('the table is symmetric: sin(t + 0.5) = -sin(t)', () => {
    const table = evalAll(
      allPositions.map(([raw]) => `PUSH32 ${raw}\nSYS sin`),
      { chunk: 4096 }
    )
    for (let i = 0; i < 2048; i++) assert.equal(table[i + 2048], -table[i] || 0, `position ${i}`)
    for (let i = 0; i <= 1024; i++) assert.equal(table[1024 - i], table[1024 + i], `mirror at ${i}`)
    assert.ok(table.every((v) => v >= -65536 && v <= 65536))
  })
})

describe('atan2', () => {
  test('axes, diagonals and the origin, by hand', () => {
    checkByHand('atan2', [
      [0, 0, 0],
      [0, 1, 0],
      [0, ONE, 0],
      [1, 0, 16384],
      [ONE, 0, 16384],
      [0, -1, 32768],
      [-1, 0, 49152],
      [1, 1, 8192],
      [1, -1, 24576],
      [-1, -1, 40960],
      [-1, 1, 57344],
      [INT_MAX, INT_MAX, 8192],
      [INT_MIN, INT_MIN, 40960],
      [INT_MIN, 0, 49152],
      [0, INT_MIN, 32768],
      [INT_MAX, 0, 16384],
      [-1, INT_MAX, 0], // a hair below zero rounds to 0, not to 1.0
      [1, INT_MIN, 32768],
      [-1, INT_MIN, 32768], // a hair past half a turn, going the other way round
      [5 * ONE, 5 * ONE, 8192],
      [-3 * ONE, 3 * ONE, 57344],
    ])
  })

  test('every pair of small integers from -9 to 9', () => {
    const small = Array.from({ length: 19 }, (_, i) => i - 9)
    checkSys('atan2', pairs(small), refAtan2)
  })

  test('every pair of edge values', () => {
    checkSys('atan2', pairs(EDGES), refAtan2)
  })

  test('5,000 pseudo-random pairs; results are always in [0, 1)', () => {
    const rng = prng(0xa7a2)
    const cases = []
    for (let i = 0; i < 5000; i++) {
      cases.push(i % 3 === 0 ? [rng.i32(), rng.i32()] : i % 3 === 1 ? [rng.varied(), rng.varied()] : [rng.between(-200, 200) * ONE, rng.between(-200, 200) * ONE])
    }
    const got = evalAll(cases.map(([dy, dx]) => `PUSH32 ${dy}\nPUSH32 ${dx}\nSYS atan2`))
    assertTable(
      got,
      cases.map(([dy, dx]) => refAtan2(dy, dx)),
      (i) => `atan2(${cases[i][0]}, ${cases[i][1]})`
    )
    assert.ok(got.every((v) => v >= 0 && v <= 0xffff))
  })

  test('dy is the first argument: a point straight down the screen is a quarter turn', () => {
    checkByHand('atan2', [
      [10 * ONE, 0, 16384],
      [0, 10 * ONE, 0],
      [-10 * ONE, 0, 49152],
      [0, -10 * ONE, 32768],
    ])
  })
})

describe('sqrt', () => {
  test('the BigInt integer square root is right', () => {
    assert.equal(isqrt(0n), 0n)
    assert.equal(isqrt(1n), 1n)
    assert.equal(isqrt(15n), 3n)
    assert.equal(isqrt(16n), 4n)
    assert.equal(isqrt(17n), 4n)
    assert.equal(isqrt(2n ** 62n), 2n ** 31n)
    assert.equal(isqrt(2n ** 62n - 1n), 2n ** 31n - 1n)
    for (let n = 0n; n < 3000n; n++) {
      const r = isqrt(n)
      assert.ok(r * r <= n && (r + 1n) * (r + 1n) > n)
    }
  })

  test('by hand', () => {
    checkByHand('sqrt', [
      [0, 0],
      [-1, 0],
      [-ONE, 0],
      [INT_MIN, 0],
      [ONE, ONE], // sqrt(1.0) = 1.0
      [4 * ONE, 2 * ONE],
      [9 * ONE, 3 * ONE],
      [0x4000, 0x8000], // sqrt(0.25) = 0.5
      [1, 256], // floor(sqrt(65536))
      [2, 362], // floor(sqrt(131072)) = floor(362.03)
      [3, 443], // floor(sqrt(196608)) = floor(443.4)
      [2 * ONE, 92681], // sqrt(2) × 65536 = 92681.9
      [100 * ONE, 10 * ONE],
      [INT_MAX, 11863283], // floor(sqrt(2^47 - 65536))
    ])
    assert.equal(refSqrt(INT_MAX), 11863283)
  })

  test('edge values, perfect squares and their neighbours', () => {
    const cases = EDGES.map((v) => [v])
    for (let m = 1; m <= 46340; m += 97) cases.push([m * m - 1], [m * m], [m * m + 1])
    for (let k = 0; k <= 181; k++) cases.push([k * k * ONE - 1], [k * k * ONE], [k * k * ONE + 1])
    checkSys('sqrt', cases, refSqrt)
  })

  test('4,000 pseudo-random values', () => {
    const rng = prng(0x5097)
    const cases = []
    for (let i = 0; i < 4000; i++) cases.push([i % 4 === 0 ? rng.i32() : i % 4 === 1 ? rng.u32() >>> 1 : rng.below(2 ** rng.between(1, 31))])
    checkSys('sqrt', cases, refSqrt)
  })

  test('the result squared never exceeds the argument, and the next integer does', () => {
    const rng = prng(0x5098)
    const xs = Array.from({ length: 1500 }, () => rng.u32() >>> 1)
    const got = evalAll(xs.map((x) => `PUSH32 ${x}\nSYS sqrt`))
    xs.forEach((x, i) => {
      const r = B(got[i])
      const n = B(x) << 16n
      assert.ok(r * r <= n && (r + 1n) * (r + 1n) > n, `sqrt(${x}) gave ${got[i]}`)
    })
  })
})

describe('floor, ceil, round', () => {
  // the spec's formulas with exact (unbounded) arithmetic
  const floor = (raw) => Number(B(raw) >> 16n)
  const ceil = (raw) => Number((B(raw) + 65535n) >> 16n)
  const round = (raw) => Number((B(raw) + 32768n) >> 16n)

  test('by hand', () => {
    checkByHand('floor', [
      [0, 0],
      [98304, 1], // 1.5
      [-98304, -2], // -1.5
      [-1, -1],
      [1, 0],
      [65535, 0],
      [ONE, 1],
      [-ONE, -1],
      [-ONE - 1, -2],
      [INT_MIN, -32768],
      [INT_MAX, 32767],
    ])
    checkByHand('ceil', [
      [0, 0],
      [98304, 2],
      [-98304, -1],
      [1, 1],
      [-1, 0],
      [-65535, 0],
      [-ONE, -1],
      [ONE, 1],
      [ONE + 1, 2],
      [INT_MIN, -32768],
      [INT_MIN + 1, -32767],
      [0x7fff0000, 32767],
    ])
    checkByHand('round', [
      [0, 0],
      [32768, 1], // 0.5 rounds up
      [32767, 0],
      [-32768, 0], // -0.5 rounds up, toward zero
      [-32769, -1],
      [98304, 2], // 1.5
      [98303, 1],
      [163840, 3], // 2.5
      [-163840, -2], // -2.5
      [-98304, -1], // -1.5
      [INT_MIN, -32768],
      [0x7fff7fff, 32767],
    ])
  })

  // Above these inputs raw + 65535 (or + 32768) no longer fits in 32 bits and the spec
  // does not say whether the sum wraps; see notes/issues/spec-cpu.md.
  const CEIL_MAX = INT_MAX - 65535
  const ROUND_MAX = INT_MAX - 32768

  test('floor: edge values and 3,000 pseudo-random values', () => {
    const rng = prng(0xf100)
    const cases = EDGES.map((v) => [v])
    for (let i = 0; i < 3000; i++) cases.push([i % 2 ? rng.i32() : rng.varied()])
    checkSys('floor', cases, floor)
  })

  test('ceil: edge values and 3,000 pseudo-random values', () => {
    const rng = prng(0xce11)
    const cases = EDGES.filter((v) => v <= CEIL_MAX).map((v) => [v])
    cases.push([CEIL_MAX], [CEIL_MAX - 1])
    while (cases.length < 3030) {
      const v = cases.length % 2 ? rng.i32() : rng.varied()
      if (v <= CEIL_MAX) cases.push([v])
    }
    checkSys('ceil', cases, ceil)
  })

  test('round: edge values and 3,000 pseudo-random values', () => {
    const rng = prng(0x20d)
    const cases = EDGES.filter((v) => v <= ROUND_MAX).map((v) => [v])
    cases.push([ROUND_MAX], [ROUND_MAX - 1])
    while (cases.length < 3030) {
      const v = cases.length % 2 ? rng.i32() : rng.varied()
      if (v <= ROUND_MAX) cases.push([v])
    }
    checkSys('round', cases, round)
  })

  test('around every integer from -5 to 5', () => {
    const cases = []
    for (let i = -5; i <= 5; i++) for (const d of [-32769, -32768, -32767, -1, 0, 1, 32767, 32768, 32769]) cases.push([i * ONE + d])
    checkSys('floor', cases, floor)
    checkSys('ceil', cases, ceil)
    checkSys('round', cases, round)
  })
})

describe('abs, min, max, clamp, sgn', () => {
  const min = (a, b) => (a < b ? a : b)
  const max = (a, b) => (a > b ? a : b)
  const clamp = (x, lo, hi) => max(lo, min(x, hi))

  test('by hand', () => {
    checkByHand('abs', [
      [0, 0],
      [5, 5],
      [-5, 5],
      [-98304, 98304],
      [INT_MAX, INT_MAX],
      [-INT_MAX, INT_MAX],
      [INT_MIN, INT_MIN], // -INT_MIN does not fit in a cell; the low 32 bits are INT_MIN
    ])
    checkByHand('min', [
      [1, 2, 1],
      [2, 1, 1],
      [-1, 1, -1],
      [INT_MIN, INT_MAX, INT_MIN],
      [-98304, -65536, -98304],
      [7, 7, 7],
    ])
    checkByHand('max', [
      [1, 2, 2],
      [2, 1, 2],
      [-1, 1, 1],
      [INT_MIN, INT_MAX, INT_MAX],
      [-98304, -65536, -65536],
      [7, 7, 7],
    ])
    checkByHand('clamp', [
      [5, 0, 10, 5],
      [-5, 0, 10, 0],
      [15, 0, 10, 10],
      [0, 0, 10, 0],
      [10, 0, 10, 10],
      [7, 7, 7, 7],
      [5, 10, 0, 10], // lo > hi: max(lo, min(x, hi)) = max(10, 0)
      [20, 10, 0, 10],
      [-20, 10, 0, 10],
      [INT_MIN, INT_MIN, INT_MAX, INT_MIN],
      [INT_MAX, -1, 1, 1],
    ])
    checkByHand('sgn', [
      [0, 0],
      [1, 1],
      [-1, -1],
      [ONE, 1],
      [-ONE, -1],
      [INT_MAX, 1],
      [INT_MIN, -1],
    ])
  })

  test('abs and sgn: edge values and 2,000 pseudo-random values', () => {
    const rng = prng(0xab5)
    const cases = EDGES.map((v) => [v])
    for (let i = 0; i < 2000; i++) cases.push([i % 2 ? rng.i32() : rng.varied()])
    checkSys('abs', cases, (x) => s32(x < 0 ? -B(x) : B(x)))
    checkSys('sgn', cases, (x) => (x < 0 ? -1 : x > 0 ? 1 : 0))
  })

  test('min and max: every pair of edge values and 2,000 pseudo-random pairs', () => {
    const rng = prng(0x313)
    const cases = pairs(EDGES)
    for (let i = 0; i < 2000; i++) cases.push([rng.varied(), i % 2 ? rng.i32() : rng.varied()])
    checkSys('min', cases, min)
    checkSys('max', cases, max)
  })

  test('clamp: every triple from 13 values and 2,000 pseudo-random triples', () => {
    const rng = prng(0xc1a3)
    const few = [INT_MIN, -ONE, -2, -1, 0, 1, 2, 100, ONE, ONE + 1, 0x12345678, INT_MAX - 1, INT_MAX]
    const cases = []
    for (const x of few) for (const lo of few) for (const hi of few) cases.push([x, lo, hi])
    for (let i = 0; i < 2000; i++) cases.push([rng.varied(), rng.varied(), i % 2 ? rng.i32() : rng.varied()])
    checkSys('clamp', cases, clamp)
  })
})

describe('lerp', () => {
  // a + MULF(b - a, t), with b - a and the sum wrapping like SUB and ADD do
  const lerp = (a, b, t) => s32(B(a) + B(refMulf(s32(B(b) - B(a)), t)))

  test('by hand', () => {
    checkByHand('lerp', [
      [0, 10 * ONE, 32768, 5 * ONE], // halfway from 0 to 10
      [10 * ONE, 0, 16384, 491520], // a quarter of the way from 10 down to 0: 7.5
      [3 * ONE, 9 * ONE, 0, 3 * ONE], // t = 0 → a
      [3 * ONE, 9 * ONE, ONE, 9 * ONE], // t = 1 → b
      [0, ONE, 2 * ONE, 2 * ONE], // t beyond 1 extrapolates
      [0, ONE, -32768, -32768], // negative t too
      [0, 1, 32768, 0], // MULF floors: floor(0.5) = 0
      [0, -1, 32768, -1], // … and floor(-0.5) = -1
      [100, 100, 12345, 100],
      [-5 * ONE, 5 * ONE, 32768, 0],
    ])
  })

  test('4,000 pseudo-random triples (b - a in range)', () => {
    const rng = prng(0x1e59)
    const cases = []
    const mid = () => rng.between(-(2 ** 30), 2 ** 30)
    for (let i = 0; i < 4000; i++) {
      const t = i % 4 === 0 ? rng.i32() : i % 4 === 1 ? rng.between(0, ONE) : rng.between(-3 * ONE, 3 * ONE)
      cases.push(i % 2 ? [mid(), mid(), t] : [rng.between(-500, 500) * ONE, rng.between(-500, 500) * ONE + rng.between(0, 65535), t])
    }
    checkSys('lerp', cases, lerp)
  })

  test('b - a wraps to 32 bits before the multiply, like the SUB instruction', () => {
    const rng = prng(0x1e5a)
    const cases = [
      [INT_MIN, INT_MAX, 32768],
      [INT_MAX, INT_MIN, 32768],
      [INT_MIN, INT_MAX, ONE],
      [INT_MAX, INT_MIN, ONE],
      [INT_MIN, 1, 3 * ONE],
    ]
    while (cases.length < 400) {
      const a = rng.i32()
      const b = rng.i32()
      if (Math.abs(b - a) > INT_MAX) cases.push([a, b, rng.between(-2 * ONE, 2 * ONE)])
    }
    checkSys('lerp', cases, lerp)
  })

  test('lerp(a, b, 0) = a and lerp(a, b, 1.0) = b for edge values', () => {
    const cases = pairs(EDGES)
    checkSys('lerp', cases.map(([a, b]) => [a, b, 0]), (a) => a)
    checkSys('lerp', cases.map(([a, b]) => [a, b, ONE]), (_, b) => b)
  })
})
