// mathlib: the exact number semantics of docs/spec/01-machine.md §4–5.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mulf, divf, fsin, fcos, fatan2, fsqrt, formatFix, xorshift32 } from '../../../src/machine/mathlib.js'

const FIX = (v) => Math.round(v * 65536)
const INT_MIN = -2147483648
const INT_MAX = 2147483647
const EDGES = [0, 1, -1, 2, -2, 65535, 65536, 65537, -65535, -65536, -65537, 32768, -32768, INT_MAX, INT_MIN, INT_MIN + 1, 0x7fff0000, 98304, -98304]

/** Deterministic stream of awkward 32-bit values (mixed magnitudes and signs). */
function* values(count, seed = 0x1234567) {
  let x = seed
  for (let i = 0; i < count; i++) {
    x = xorshift32(x)
    const shift = xorshift32(x ^ 0x9e3779b9) & 31
    yield (x | 0) >> shift
  }
}

const refMulf = (a, b) => Number(BigInt.asIntN(32, (BigInt(a) * BigInt(b)) >> 16n)) // >> floors
const refDivf = (a, b) => Number(BigInt.asIntN(32, (BigInt(a) * 65536n) / BigInt(b))) // / truncates

test('mulf: the spec examples', () => {
  assert.equal(mulf(FIX(1.5), FIX(2.5)), FIX(3.75))
  assert.equal(mulf(FIX(-1.5), FIX(2.5)), FIX(-3.75))
  assert.equal(mulf(-1, 1), -1, 'floor, not truncate')
  assert.equal(mulf(1, -1), -1)
  assert.equal(mulf(-1, -1), 0)
  assert.equal(mulf(FIX(100), FIX(100)), FIX(10000))
  assert.equal(mulf(FIX(1), 12345), 12345)
  assert.equal(mulf(0, INT_MIN), 0)
})

test('mulf: exact floor(a*b/65536) truncated to 32 bits, against 64-bit arithmetic', () => {
  for (const a of EDGES) for (const b of EDGES) assert.equal(mulf(a, b), refMulf(a, b), `mulf(${a}, ${b})`)
  const vs = [...values(4000)]
  for (let i = 0; i + 1 < vs.length; i += 2) {
    assert.equal(mulf(vs[i], vs[i + 1]), refMulf(vs[i], vs[i + 1]), `mulf(${vs[i]}, ${vs[i + 1]})`)
  }
})

test('mulf: the result is always an int32, also when it overflows', () => {
  assert.equal(mulf(INT_MIN, INT_MIN), 0)
  assert.equal(mulf(INT_MAX, INT_MAX), refMulf(INT_MAX, INT_MAX))
  assert.equal(mulf(FIX(200), FIX(200)), refMulf(FIX(200), FIX(200)))
  for (const v of values(200)) assert.equal(mulf(v, INT_MAX) | 0, mulf(v, INT_MAX))
})

test('divf: the spec examples', () => {
  assert.equal(divf(FIX(1), FIX(3)), 21845)
  assert.equal(divf(FIX(-1), FIX(3)), -21845, 'truncates toward zero')
  assert.equal(divf(FIX(1), FIX(-3)), -21845)
  assert.equal(divf(FIX(7), FIX(2)), FIX(3.5))
  assert.equal(divf(12345, FIX(1)), 12345)
})

test('divf: exact trunc(a*65536/b) truncated to 32 bits, against 64-bit arithmetic', () => {
  for (const a of EDGES) for (const b of EDGES) if (b !== 0) assert.equal(divf(a, b), refDivf(a, b), `divf(${a}, ${b})`)
  const vs = [...values(4000, 0xbeef)]
  for (let i = 0; i + 1 < vs.length; i += 2) {
    if (vs[i + 1] === 0) continue
    assert.equal(divf(vs[i], vs[i + 1]), refDivf(vs[i], vs[i + 1]), `divf(${vs[i]}, ${vs[i + 1]})`)
  }
})

test('divf: a zero divisor gives 0 (the CPU faults before calling it)', () => {
  assert.equal(divf(FIX(5), 0), 0)
  assert.equal(divf(0, 0), 0)
  assert.equal(divf(INT_MIN, 0), 0)
})

test('fsin: 4096 steps per turn, exactly round(sin(2*pi*i/4096)*65536)', () => {
  for (let i = 0; i < 4096; i++) {
    assert.equal(fsin(i << 4), Math.round(Math.sin((2 * Math.PI * i) / 4096) * 65536), `step ${i}`)
  }
})

test('fsin: key angles, index truncation and wrap-around', () => {
  assert.equal(fsin(0), 0)
  assert.equal(fsin(FIX(0.25)), 65536)
  assert.equal(fsin(FIX(0.5)), 0)
  assert.equal(fsin(FIX(0.75)), -65536)
  assert.equal(fsin(FIX(1)), 0)
  assert.equal(fsin(15), 0, 'the low 4 bits of the angle are ignored')
  assert.equal(fsin(16), fsin(31))
  assert.equal(fsin(FIX(-0.25)), -65536)
  assert.equal(fsin(-1), fsin(65535), 'negative angles index with an arithmetic shift')
  for (const t of [3, 1000, 20000, 65535]) {
    assert.equal(fsin(t + 65536 * 7), fsin(t))
    assert.equal(fsin(t - 65536 * 3), fsin(t))
  }
  assert.equal(fsin(INT_MAX), fsin(INT_MAX & 0xffff))
  assert.equal(fsin(INT_MIN), 0)
})

test('fsin: the table is exactly symmetric', () => {
  for (let i = 0; i <= 1024; i++) {
    const v = fsin(i << 4)
    assert.equal(fsin((2048 - i) << 4), v)
    assert.equal(fsin(((2048 + i) & 4095) << 4), 0 - v)
    assert.equal(fsin(((4096 - i) & 4095) << 4), 0 - v)
  }
})

test('fcos(t) = fsin(t + 0.25)', () => {
  assert.equal(fcos(0), 65536)
  assert.equal(fcos(FIX(0.25)), 0)
  assert.equal(fcos(FIX(0.5)), -65536)
  assert.equal(fcos(FIX(0.75)), 0)
  for (const t of values(300, 77)) assert.equal(fcos(t), fsin((t + 16384) | 0), `fcos(${t})`)
})

test('fatan2: turns in [0, 1)', () => {
  assert.equal(fatan2(0, 0), 0)
  assert.equal(fatan2(0, FIX(1)), 0)
  assert.equal(fatan2(FIX(1), 0), 16384)
  assert.equal(fatan2(0, FIX(-1)), 32768)
  assert.equal(fatan2(FIX(-1), 0), 49152)
  assert.equal(fatan2(FIX(1), FIX(1)), 8192)
  assert.equal(fatan2(FIX(-1), FIX(1)), 57344)
  assert.equal(fatan2(-1, INT_MAX), 0, 'a tiny negative angle rounds to 0 and wraps to 0, not 65536')
  const vs = [...values(2000, 99)]
  for (let i = 0; i + 1 < vs.length; i += 2) {
    const [dy, dx] = [vs[i], vs[i + 1]]
    if (dy === 0 && dx === 0) continue
    const r = fatan2(dy, dx)
    assert.ok(r >= 0 && r <= 65535, `fatan2(${dy}, ${dx}) = ${r}`)
    assert.equal(r, Math.round((Math.atan2(dy, dx) / (2 * Math.PI)) * 65536) & 0xffff)
  }
})

test('fsqrt: floor(sqrt(raw * 65536)), 0 for raw <= 0', () => {
  assert.equal(fsqrt(FIX(16)), FIX(4))
  assert.equal(fsqrt(FIX(2.25)), FIX(1.5))
  assert.equal(fsqrt(FIX(1)), FIX(1))
  assert.equal(fsqrt(FIX(2)), 92681)
  assert.equal(fsqrt(1), 256)
  assert.equal(fsqrt(0), 0)
  assert.equal(fsqrt(-1), 0)
  assert.equal(fsqrt(FIX(-4)), 0)
  assert.equal(fsqrt(INT_MIN), 0)
  const check = (raw) => {
    const r = BigInt(fsqrt(raw))
    const n = BigInt(raw) * 65536n
    assert.ok(r * r <= n && (r + 1n) * (r + 1n) > n, `fsqrt(${raw}) = ${r}`)
  }
  check(INT_MAX)
  for (const v of values(3000, 4242)) if (v > 0) check(v)
  // perfect squares and their neighbours
  for (let k = 1; k < 2000; k += 7) {
    const raw = k * k
    check(raw)
    check(raw - 1 || 1)
    check(raw + 1)
  }
})

test('formatFix: truncated decimal digits', () => {
  assert.equal(formatFix(FIX(-0.5), 4), '-0.5000')
  assert.equal(formatFix(FIX(1.5), 2), '1.50')
  assert.equal(formatFix(FIX(3.75), 4), '3.7500')
  assert.equal(formatFix(0, 2), '0.00')
  assert.equal(formatFix(0, 4), '0.0000')
  assert.equal(formatFix(65535, 2), '0.99', 'digits are truncated, not rounded')
  assert.equal(formatFix(65535, 4), '0.9999')
  assert.equal(formatFix(1, 4), '0.0000')
  assert.equal(formatFix(-1, 4), '-0.0000', 'the sign follows the raw value')
  assert.equal(formatFix(FIX(-12.25), 2), '-12.25')
  assert.equal(formatFix(INT_MAX, 4), '32767.9999')
  assert.equal(formatFix(INT_MIN, 2), '-32768.00')
  assert.equal(formatFix(FIX(0.05), 2), '0.05', 'the fraction is zero-padded')
  assert.equal(formatFix(FIX(0.1) + FIX(0.2), 4), '0.3000')
  assert.equal(formatFix(FIX(7), 0), '7')
})

test('xorshift32: the sequence from the spec', () => {
  assert.equal(xorshift32(1), 270369)
  assert.equal(xorshift32(270369), 67634689)
  let x = 0x6c616e74
  for (let i = 0; i < 1000; i++) {
    x = xorshift32(x)
    assert.ok(Number.isInteger(x) && x > 0 && x <= 0xffffffff, 'state stays an unsigned non-zero 32-bit value')
  }
  assert.equal(xorshift32(-1), xorshift32(0xffffffff), 'signed and unsigned spellings of a state agree')
  assert.equal(xorshift32(0), 0)
})
