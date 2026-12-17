// Differential tests for the Wick compiler.
//
// 1. Constant folding must agree with the CPU: every random expression is compiled
//    twice, once from literals (the compiler folds it) and once with each literal
//    moved into a global variable (the machine computes it), and the two programs
//    must trace the same text or stop with the same fault.
// 2. The compiled result must agree with a small reference evaluator written here
//    straight from docs/spec/01-machine.md §2 and §5, using BigInt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compile } from '../../../src/wick/compile.js'
import { Machine } from '../../../src/machine/machine.js'

/** Deterministic random numbers (xorshift32). */
function rng(seed) {
  let x = seed >>> 0 || 1
  return (n) => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    x >>>= 0
    return x % n
  }
}

const wrap = (n) => Number(BigInt.asIntN(32, BigInt(n)))
const INT_LITERALS = ['0', '1', '2', '3', '7', '10', '16', '31', '32', '100', '255', '256', '1000', '32767', '32768',
  '65535', '65536', '99999', '2147483647', '2147483648', '4294967295', '0x7FFF0000', '0b101']
const FIX_LITERALS = ['0.0', '0.5', '1.0', '1.5', '2.25', '0.1', '0.0001', '3.75', '10.0', '100.5', '255.99', '1000.001',
  '32767.5', '0.00002', '7.0']

/** round(value × 65536) for a decimal literal, exactly. */
function fixRaw(text) {
  const [ip, fp] = text.split('.')
  const scale = 10n ** BigInt(fp.length)
  const scaled = BigInt(ip + fp) * 65536n
  return Number((scaled * 2n + scale) / (scale * 2n))
}

class DivZero extends Error {}

/**
 * Build a random typed expression. Returns { type, src(leaf), value() } where
 * src renders the source with each literal passed through `leaf`, and value()
 * evaluates it with the reference semantics (throwing DivZero).
 */
function gen(rnd, type, depth) {
  const lit = (text, t, raw) => ({ type: t, src: (leaf) => leaf(text, t), value: () => raw })
  const un = (op, a, f) => ({ type: a.type, src: (leaf) => `(${op}${a.src(leaf)})`, value: () => f(a.value()) })
  const bin = (op, a, b, t, f) => ({
    type: t,
    src: (leaf) => `(${a.src(leaf)} ${op} ${b.src(leaf)})`,
    value: () => {
      const x = a.value() // left before right, as the language evaluates
      return f(x, b.value())
    },
  })
  const call = (name, a, t, f) => ({ type: t, src: (leaf) => `${name}(${a.src(leaf)})`, value: () => f(a.value()) })
  const toFix = (e) => (e.type === 'fix' ? e.value() : wrap(BigInt(e.value()) << 16n))

  if (type === 'int') {
    if (depth <= 0 || rnd(4) === 0) {
      const text = INT_LITERALS[rnd(INT_LITERALS.length)]
      return lit(text, 'int', wrap(BigInt(text)))
    }
    const k = rnd(16)
    const a = () => gen(rnd, 'int', depth - 1)
    switch (k) {
      case 0: return bin('+', a(), a(), 'int', (x, y) => wrap(BigInt(x) + BigInt(y)))
      case 1: return bin('-', a(), a(), 'int', (x, y) => wrap(BigInt(x) - BigInt(y)))
      case 2: return bin('*', a(), a(), 'int', (x, y) => wrap(BigInt(x) * BigInt(y)))
      case 3: return bin('/', a(), a(), 'int', (x, y) => {
        if (y === 0) throw new DivZero()
        return wrap(BigInt(x) / BigInt(y))
      })
      case 4: return bin('%', a(), a(), 'int', (x, y) => {
        if (y === 0) throw new DivZero()
        return wrap(BigInt(x) % BigInt(y))
      })
      case 5: return bin('&', a(), a(), 'int', (x, y) => x & y)
      case 6: return bin('|', a(), a(), 'int', (x, y) => x | y)
      case 7: return bin('^', a(), a(), 'int', (x, y) => x ^ y)
      case 8: return bin('<<', a(), a(), 'int', (x, y) => wrap(BigInt(x) << BigInt(y & 31)))
      case 9: return bin('>>', a(), a(), 'int', (x, y) => wrap(BigInt(x) >> BigInt(y & 31)))
      case 10: return un('-', a(), (x) => wrap(-BigInt(x)))
      case 11: return un('~', a(), (x) => ~x)
      case 12: return call('int', gen(rnd, 'fix', depth - 1), 'int', (x) => x >> 16)
      case 13: return call('int', gen(rnd, 'bool', depth - 1), 'int', (x) => x)
      case 14: return call('int', a(), 'int', (x) => x)
      default: return bin('+', a(), call('int', gen(rnd, 'fix', depth - 1), 'int', (x) => x >> 16), 'int', (x, y) => wrap(BigInt(x) + BigInt(y)))
    }
  }

  if (type === 'fix') {
    if (depth <= 0 || rnd(4) === 0) {
      const text = FIX_LITERALS[rnd(FIX_LITERALS.length)]
      return lit(text, 'fix', fixRaw(text))
    }
    // one side is always a fix; the other may be an int, which is converted
    const mixed = () => {
      const f = gen(rnd, 'fix', depth - 1)
      const other = gen(rnd, rnd(3) === 0 ? 'int' : 'fix', depth - 1)
      return rnd(2) === 0 ? [f, other] : [other, f]
    }
    const op = (sym, f) => {
      const [l, r] = mixed()
      return {
        type: 'fix',
        src: (leaf) => `(${l.src(leaf)} ${sym} ${r.src(leaf)})`,
        value: () => {
          const x = toFix(l)
          return f(x, toFix(r))
        },
      }
    }
    switch (rnd(8)) {
      case 0: return op('+', (x, y) => wrap(BigInt(x) + BigInt(y)))
      case 1: return op('-', (x, y) => wrap(BigInt(x) - BigInt(y)))
      case 2: return op('*', (x, y) => wrap((BigInt(x) * BigInt(y)) >> 16n))
      case 3: return op('/', (x, y) => {
        if (y === 0) throw new DivZero()
        return wrap((BigInt(x) * 65536n) / BigInt(y))
      })
      case 4: return op('%', (x, y) => {
        if (y === 0) throw new DivZero()
        return wrap(BigInt(x) % BigInt(y))
      })
      case 5: return un('-', gen(rnd, 'fix', depth - 1), (x) => wrap(-BigInt(x)))
      case 6: return call('fix', gen(rnd, 'int', depth - 1), 'fix', (x) => wrap(BigInt(x) << 16n))
      default: return call('fix', gen(rnd, 'fix', depth - 1), 'fix', (x) => x)
    }
  }

  // bool
  if (depth <= 0 || rnd(5) === 0) {
    const v = rnd(2)
    return lit(v ? 'true' : 'false', 'bool', v)
  }
  const cmp = (sym, f) => {
    const lt = rnd(2) === 0 ? 'int' : 'fix'
    const rt = rnd(3) === 0 ? (lt === 'int' ? 'fix' : 'int') : lt
    const l = gen(rnd, lt, depth - 1)
    const r = gen(rnd, rt, depth - 1)
    const same = lt === 'int' && rt === 'int'
    return {
      type: 'bool',
      src: (leaf) => `(${l.src(leaf)} ${sym} ${r.src(leaf)})`,
      value: () => {
        const x = same ? l.value() : toFix(l)
        const y = same ? r.value() : toFix(r)
        return f(x, y) ? 1 : 0
      },
    }
  }
  const b = () => gen(rnd, 'bool', depth - 1)
  switch (rnd(11)) {
    case 0: return cmp('==', (x, y) => x === y)
    case 1: return cmp('!=', (x, y) => x !== y)
    case 2: return cmp('<', (x, y) => x < y)
    case 3: return cmp('<=', (x, y) => x <= y)
    case 4: return cmp('>', (x, y) => x > y)
    case 5: return cmp('>=', (x, y) => x >= y)
    case 6: return un('!', b(), (x) => (x ? 0 : 1))
    case 7: {
      const l = b()
      const r = b()
      return { type: 'bool', src: (leaf) => `(${l.src(leaf)} && ${r.src(leaf)})`, value: () => (l.value() ? r.value() : 0) }
    }
    case 8: {
      const l = b()
      const r = b()
      return { type: 'bool', src: (leaf) => `(${l.src(leaf)} || ${r.src(leaf)})`, value: () => (l.value() ? 1 : r.value()) }
    }
    case 9: return bin('==', b(), b(), 'bool', (x, y) => (x === y ? 1 : 0))
    default: return bin('!=', b(), b(), 'bool', (x, y) => (x !== y ? 1 : 0))
  }
}

/** trace() text of a value (01-machine.md §5, 4 digits for a fix). */
function show(type, raw) {
  if (type !== 'fix') return String(raw)
  const neg = raw < 0
  const a = neg ? -raw : raw
  const ip = Math.floor(a / 65536)
  const fp = Math.floor(((a % 65536) * 10000) / 65536)
  return `${neg ? '-' : ''}${ip}.${String(fp).padStart(4, '0')}`
}

function runProgram(src) {
  const r = compile(src)
  if (!r.ok) {
    assert.fail(`expected this to compile:\n${src}\n${r.errors.map((e) => `${e.line}:${e.col} ${e.code} ${e.message}`).join('\n')}`)
  }
  const m = new Machine()
  m.load({ code: r.code, data: r.data, entries: r.entries })
  m.tick(0, 0)
  return m.fault ? `FAULT ${m.fault.name}` : m.traceLog.join(',')
}

function checkExpressions(seed, rounds, depth) {
  const rnd = rng(seed)
  let faults = 0
  for (let i = 0; i < rounds; i++) {
    const type = ['int', 'fix', 'bool'][rnd(3)]
    const e = gen(rnd, type, 1 + rnd(depth))

    // (a) all literals: the compiler folds what it can
    const folded = `fn init() { trace(${e.src((text) => text)}) }`

    // (b) every literal read from a global: the machine does all the work
    const globals = []
    const viaGlobals = e.src((text, t) => {
      if (t === 'bool') {
        globals.push(`var g${globals.length}: bool = ${text}`)
      } else globals.push(`var g${globals.length} = ${text}`)
      return `g${globals.length - 1}`
    })
    const computed = `${globals.join('\n')}\nfn init() { trace(${viaGlobals}) }`

    let expected
    try {
      expected = show(type, e.value())
    } catch (err) {
      if (!(err instanceof DivZero)) throw err
      expected = 'FAULT DIV_ZERO'
      faults++
    }
    const a = runProgram(folded)
    const b = runProgram(computed)
    assert.equal(a, b, `folded and computed results differ for:\n${folded}`)
    assert.equal(a, expected, `wrong result for:\n${folded}`)
  }
  return faults
}

test('constant folding agrees with the CPU and with the reference semantics (shallow)', () => {
  checkExpressions(1, 400, 2)
})

test('constant folding agrees with the CPU and with the reference semantics (deep)', () => {
  const faults = checkExpressions(20261217, 500, 6)
  assert.ok(faults > 0, 'the sample includes divisions by zero')
})

test('a constant declaration has the value the expression has at run time', () => {
  const rnd = rng(77)
  let checked = 0
  for (let i = 0; i < 300; i++) {
    const type = ['int', 'fix', 'bool'][rnd(3)]
    const e = gen(rnd, type, 1 + rnd(4))
    let expected
    try {
      expected = e.value()
    } catch {
      continue // a constant division by zero is E_CONST; covered elsewhere
    }
    const src = `const X = ${e.src((text) => text)}\nfn init() { trace(X) }`
    const r = compile(src)
    if (!r.ok) {
      // the only acceptable refusal is a division by zero in a part that short-circuiting skips at run time … which is not an error either
      assert.fail(`expected a constant:\n${src}\n${r.errors.map((x) => x.message).join('\n')}`)
    }
    const c = r.debug.consts[0]
    assert.equal(c.type, type, src)
    assert.equal(c.value, expected, src)
    assert.equal(runProgram(src), show(type, expected), src)
    checked++
  }
  assert.ok(checked > 150)
})
