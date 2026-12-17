// Black-box tests: rnd, rndf, srand (docs/spec/01-machine.md §4), checked against an
// xorshift32 written in the test helpers.
//
//   x ^= x << 13;  x ^= x >>> 17;  x ^= x << 5      (32 bits, on the RNG register)
//   rnd(n):  advance; n <= 0 ? 0 : x mod n, x unsigned
//   rndf():  advance; raw x >>> 16
//   srand(s): x = s unsigned; 0 becomes 0x6C616E74
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { REG, DEFAULT_SEED } from '../../../src/spec/memory.js'
import { boot, run, noFault, evalAll, assertTable, stackAfter, rdU32, xorshift32, prng, INT_MIN, INT_MAX, END } from './util.js'

const srand = (s) => `PUSH32 ${s}\nSYS srand\nDROP\n`

describe('the reference generator', () => {
  test('from seed 1 the first two states are 270369 and 67634689', () => {
    assert.equal(xorshift32(1), 270369)
    assert.equal(xorshift32(270369), 67634689)
  })

  test('stays unsigned and never reaches zero from a non-zero state', () => {
    let x = 0x80000000
    for (let i = 0; i < 1000; i++) {
      x = xorshift32(x)
      assert.ok(Number.isInteger(x) && x > 0 && x <= 0xffffffff)
    }
  })
})

describe('srand', () => {
  test('stores the seed in the RNG register as an unsigned 32-bit value', () => {
    for (const [seed, expected] of [
      [1, 1],
      [0x12345678, 0x12345678],
      [-1, 0xffffffff],
      [INT_MIN, 0x80000000],
      [INT_MAX, 0x7fffffff],
    ]) {
      const m = run(srand(seed) + 'HALT')
      assert.equal(rdU32(m.ram, REG.RNG), expected, `srand(${seed})`)
    }
  })

  test('a seed of 0 becomes 0x6C616E74', () => {
    const m = run(srand(1) + srand(0) + 'HALT')
    assert.equal(rdU32(m.ram, REG.RNG), 0x6c616e74)
    assert.equal(DEFAULT_SEED, 0x6c616e74)
  })

  test('returns 0 and consumes its argument', () => {
    assert.deepEqual(stackAfter('PUSH8 9\nPUSH8 5\nSYS srand'), [9, 0])
  })
})

describe('rnd', () => {
  test('the documented sequence from seed 1', () => {
    const m = run(`${srand(1)}PUSH8 100\nSYS rnd\nPUSH8 100\nSYS rnd\nHALT`)
    noFault(m)
    assert.deepEqual([...m.cpu.stack.subarray(0, 2)], [270369 % 100, 67634689 % 100])
    assert.equal(rdU32(m.ram, REG.RNG), 67634689)
  })

  test('the register holds the new state after every call', () => {
    const m = run(`
      ${srand(1)}
      LDG32 ${REG.RNG}
      PUSH8 10
      SYS rnd
      DROP
      LDG32 ${REG.RNG}
      PUSH8 10
      SYS rnd
      DROP
      LDG32 ${REG.RNG}
      HALT`)
    noFault(m)
    assert.deepEqual([...m.cpu.stack.subarray(0, 3)], [1, 270369, 67634689])
    assert.deepEqual([...m.ram.subarray(REG.RNG, REG.RNG + 4)], [0x01, 0x06, 0x08, 0x04]) // 67634689 = 0x04080601
  })

  const LIMITS = [1, 2, 3, 6, 10, 100, 128, 192, 255, 256, 1000, 65536, 1000003, 0x40000000, INT_MAX]

  for (const seed of [1, 2, 12345, 0x6c616e74, 0x80000000, 0xffffffff, 0xdeadbeef]) {
    test(`600 values from seed 0x${seed.toString(16)} with assorted limits`, () => {
      const limits = Array.from({ length: 600 }, (_, i) => LIMITS[i % LIMITS.length])
      const got = evalAll(
        limits.map((n) => `PUSH32 ${n}\nSYS rnd`),
        { before: srand(seed) }
      )
      let x = seed
      const expected = limits.map((n) => {
        x = xorshift32(x)
        return x % n
      })
      assertTable(got, expected, (i) => `call ${i}: rnd(${limits[i]})`)
      got.forEach((v, i) => assert.ok(v >= 0 && v < limits[i]))
    })
  }

  test('the state is taken as unsigned: results are never negative', () => {
    // find states whose successor has the top bit set; a signed modulo would go negative
    const rng = prng(0x5167)
    const cases = []
    while (cases.length < 300) {
      const state = rng.u32() || 1
      if (xorshift32(state) >= 0x80000000) cases.push([state, rng.pick([3, 7, 1000, 65537, INT_MAX, 0x7ffffffe])])
    }
    const got = evalAll(cases.map(([state, n]) => `PUSH32 ${state}\nSTG32 ${REG.RNG}\nPUSH32 ${n}\nSYS rnd`))
    assertTable(
      got,
      cases.map(([state, n]) => xorshift32(state) % n),
      (i) => `state 0x${cases[i][0].toString(16)}, rnd(${cases[i][1]})`
    )
  })

  test('rnd(1) is always 0', () => {
    const got = evalAll(Array.from({ length: 200 }, () => 'PUSH8 1\nSYS rnd'))
    assert.ok(got.every((v) => v === 0))
  })

  test('n <= 0 gives 0 but still advances the generator', () => {
    const limits = [0, -1, INT_MIN, -100, 0, 10, 0, 10]
    const got = evalAll(
      limits.map((n) => `PUSH32 ${n}\nSYS rnd`),
      { before: srand(7) }
    )
    let x = 7
    const expected = limits.map((n) => {
      x = xorshift32(x)
      return n <= 0 ? 0 : x % n
    })
    assert.deepEqual(got, expected)

    const m = run(`${srand(7)}PUSH8 0\nSYS rnd\nDROP\nPUSH8 -5\nSYS rnd\nDROP\nHALT`)
    assert.equal(rdU32(m.ram, REG.RNG), xorshift32(xorshift32(7)))
  })

  test('the RNG register is the state: a program can read it and write it', () => {
    const m = run(`
      PUSH32 0x0BADCAFE
      STG32 ${REG.RNG}
      PUSH32 1000000
      SYS rnd
      LDG32 ${REG.RNG}
      HALT`)
    noFault(m)
    const next = xorshift32(0x0badcafe)
    assert.deepEqual([...m.cpu.stack.subarray(0, 2)], [next % 1000000, next | 0])
  })

  test('a state of 0 written straight into the register stays 0 (only srand replaces it)', () => {
    const m = run(`
      PUSH8 0
      STG32 ${REG.RNG}
      PUSH8 100
      SYS rnd
      PUSH8 100
      SYS rnd
      SYS rndf
      HALT`)
    noFault(m)
    assert.deepEqual([...m.cpu.stack.subarray(0, 3)], [0, 0, 0])
    assert.equal(rdU32(m.ram, REG.RNG), 0)
  })
})

describe('rndf', () => {
  test('raw result is the top 16 bits of the new state: 0 <= result < 1.0', () => {
    for (const seed of [1, 0x6c616e74, 0xfeedface]) {
      const got = evalAll(
        Array.from({ length: 800 }, () => 'SYS rndf'),
        { before: srand(seed) }
      )
      let x = seed
      const expected = got.map(() => {
        x = xorshift32(x)
        return Math.floor(x / 65536)
      })
      assertTable(got, expected, (i) => `seed 0x${seed.toString(16)}, call ${i}`)
      assert.ok(got.every((v) => v >= 0 && v < 65536))
    }
  })

  test('takes no arguments and pushes one result', () => {
    assert.deepEqual(stackAfter(`${srand(1)}PUSH8 9\nSYS rndf`), [9, Math.floor(270369 / 65536)])
  })

  test('rnd and rndf draw from the same stream', () => {
    const kinds = Array.from({ length: 400 }, (_, i) => (i * 7 + (i >> 2)) % 3)
    const got = evalAll(
      kinds.map((k) => (k === 0 ? 'SYS rndf' : `PUSH16 ${k === 1 ? 1000 : 6}\nSYS rnd`)),
      { before: srand(99) }
    )
    let x = 99
    const expected = kinds.map((k) => {
      x = xorshift32(x)
      return k === 0 ? Math.floor(x / 65536) : x % (k === 1 ? 1000 : 6)
    })
    assert.deepEqual(got, expected)
  })
})

describe('the generator and the frame loop', () => {
  const ROLL = `update:\nPUSH16 1000\nSYS rnd\nSYS trace_int\nDROP\n${END}`

  test('with no srand the sequence comes from the boot seed', () => {
    for (const seed of [undefined, 5, 0xcafef00d]) {
      const { m } = boot(ROLL, { entries: { update: 'update' }, seed })
      for (let i = 0; i < 20; i++) m.tick(0, 0)
      let x = seed ?? DEFAULT_SEED
      const expected = Array.from({ length: 20 }, () => {
        x = xorshift32(x)
        return String(x % 1000)
      })
      assert.deepEqual(m.traceLog, expected)
    }
  })

  test('nothing but rnd, rndf and srand moves the generator: 100 idle ticks leave it alone', () => {
    const { m } = boot(`update:\n${END}draw:\n${END}`, { entries: { update: 'update', draw: 'draw' }, seed: 31337 })
    for (let i = 0; i < 100; i++) m.tick(i & 0x7f, 0)
    assert.equal(rdU32(m.ram, REG.RNG), 31337)
  })

  test('reset restarts the sequence', () => {
    const { m } = boot(ROLL, { entries: { update: 'update' }, seed: 8 })
    for (let i = 0; i < 5; i++) m.tick(0, 0)
    const first = [...m.traceLog]
    m.reset()
    for (let i = 0; i < 5; i++) m.tick(0, 0)
    assert.deepEqual(m.traceLog, first)
  })
})
