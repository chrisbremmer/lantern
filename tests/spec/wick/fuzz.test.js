// Differential fuzzing of Wick expressions against a reference evaluator.
//
// A seeded generator builds random well-typed int, fix and bool expression trees. Each
// tree is evaluated here with the arithmetic that docs/spec/01-machine.md §2 and §5
// define (32-bit wrapping, BigInt for MULF and DIVF — see _util.js), and compiled in
// five ways:
//
//   consts   variables are top-level constants and the expression is a `const`
//   inline   variables are replaced by literals inside a function (folded or not)
//   locals   variables are `let`s
//   params   the expression is the body of a function whose parameters are the variables
//   globals  variables are globals
//
// All five must trace the reference value. Division and remainder by zero are avoided
// while generating (every sub-expression is evaluated eagerly, so no operand of a
// short-circuit operator can hide one either).
//
// Reproduce a failure with WICK_FUZZ_SEED=<seed>; run longer with WICK_FUZZ_SCALE=<n>.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  compile, Machine, rng, iadd, isub, imul, idiv, imod, ineg, ishl, isar, mulf, divf, toFix, fixRaw, fmtFix,
  INT_MIN, INT_MAX,
} from './_util.js'

const envInt = (name, fallback) => {
  const text = process.env[name]
  if (text === undefined || text === '') return fallback
  const n = Number(text)
  assert.ok(Number.isInteger(n), `${name} must be an integer`)
  return n
}
const SEED = envInt('WICK_FUZZ_SEED', 0x1a57e2)
const SCALE = Math.max(1, envInt('WICK_FUZZ_SCALE', 1))

// ---------------------------------------------------------------------------
// Reference semantics

const LEVEL = {
  '||': 1, '&&': 2,
  '==': 3, '!=': 3, '<': 3, '<=': 3, '>': 3, '>=': 3,
  '|': 4, '^': 5, '&': 6, '<<': 7, '>>': 7, '+': 8, '-': 8, '*': 9, '/': 9, '%': 9,
}
const INT_BIN = {
  '+': iadd, '-': isub, '*': imul, '/': idiv, '%': imod,
  '&': (a, b) => a & b, '|': (a, b) => a | b, '^': (a, b) => a ^ b, '<<': ishl, '>>': isar,
}
/** fix arithmetic on raw values: + - and % are the integer instructions, * is MULF, / is DIVF. */
const FIX_BIN = { '+': iadd, '-': isub, '*': mulf, '/': divf, '%': imod }
const CMP = {
  '==': (a, b) => a === b, '!=': (a, b) => a !== b,
  '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b,
}
/** The raw fix value of a numeric node: an int operand is converted with raw = i << 16. */
const asFix = (n) => (n.t === 'fix' ? n.v : toFix(n.v))

class DivideByZero extends Error {}

// Nodes: { t: 'int' | 'fix' | 'bool', v: reference value (raw for fix, 0/1 for bool), level, … }
const lit = (t, text, v) => ({ t, k: 'lit', text, v, level: 11 })
const use = (variable) => ({ t: variable.t, k: 'var', variable, v: variable.v, level: 11 })
const call = (t, name, args, v) => ({ t, k: 'call', name, args, v, level: 11 })
const unary = (op, a) => {
  if (op === '!') return { t: 'bool', k: 'un', op, a, v: a.v ? 0 : 1, level: 10 }
  if (op === '~') return { t: 'int', k: 'un', op, a, v: ~a.v, level: 10 }
  return { t: a.t, k: 'un', op, a, v: ineg(a.v), level: 10 }
}
/** A binary node, typed and evaluated by the rules of 04-wick.md §5. Throws DivideByZero. */
function binary(op, a, b) {
  const level = LEVEL[op]
  if (op === '&&') return { t: 'bool', k: 'bin', op, a, b, v: a.v && b.v ? 1 : 0, level }
  if (op === '||') return { t: 'bool', k: 'bin', op, a, b, v: a.v || b.v ? 1 : 0, level }
  const mixed = a.t === 'fix' || b.t === 'fix'
  if (level === 3) {
    const v = mixed ? CMP[op](asFix(a), asFix(b)) : CMP[op](a.v, b.v)
    return { t: 'bool', k: 'bin', op, a, b, v: v ? 1 : 0, level }
  }
  if (mixed) {
    const x = asFix(a)
    const y = asFix(b)
    if ((op === '/' || op === '%') && y === 0) throw new DivideByZero()
    return { t: 'fix', k: 'bin', op, a, b, v: FIX_BIN[op](x, y), level }
  }
  if ((op === '/' || op === '%') && b.v === 0) throw new DivideByZero()
  return { t: 'int', k: 'bin', op, a, b, v: INT_BIN[op](a.v, b.v), level }
}

test('the reference evaluator agrees with the worked examples of the spec', () => {
  // 01-machine.md §5
  assert.equal(mulf(-1, 1), -1, 'MULF floors')
  assert.equal(mulf(98304, 98304), 147456, '1.5 * 1.5 = 2.25')
  assert.equal(divf(65536, 196608), 21845, '1 / 3 truncates')
  assert.equal(divf(-65536, 196608), -21845, 'DIVF truncates toward zero')
  assert.equal(mulf(-6554, 6554), -656, '-0.1 * 0.1 floors')
  assert.equal(toFix(1), 65536)
  assert.equal(toFix(65536), 0, 'int -> fix wraps')
  assert.equal(-98304 >> 16, -2, 'fix -> int floors')
  assert.equal(fixRaw('0.5'), 32768)
  assert.equal(fixRaw('0.1'), 6554)
  assert.equal(fmtFix(-32768), '-0.5000')
  // 01-machine.md §2
  assert.equal(idiv(-7, 2), -3)
  assert.equal(imod(-7, 2), -1)
  assert.equal(imod(7, -2), 1)
  assert.equal(idiv(INT_MIN, -1), INT_MIN)
  assert.equal(imod(INT_MIN, -1), 0)
  assert.equal(iadd(INT_MAX, 1), INT_MIN)
  assert.equal(imul(65536, 65536), 0)
  assert.equal(ishl(1, 33), 2, 'shift counts use n & 31')
  assert.equal(isar(-8, 1), -4)
  assert.equal(isar(-1, 63), -1)
  // typing
  const three = lit('int', '3', 3)
  const half = lit('fix', '0.5', 32768)
  assert.deepEqual([binary('*', three, half).t, binary('*', three, half).v], ['fix', 98304])
  assert.deepEqual([binary('/', three, lit('int', '2', 2)).t, binary('/', three, lit('int', '2', 2)).v], ['int', 1])
  assert.deepEqual([binary('<', three, half).t, binary('<', three, half).v], ['bool', 0])
  assert.throws(() => binary('/', three, lit('int', '0', 0)), DivideByZero)
  assert.throws(() => binary('%', half, lit('int', '65536', 65536)), DivideByZero, '65536 converts to raw 0')
})

// ---------------------------------------------------------------------------
// Generator

const INTERESTING = [
  0, 1, 2, 3, 7, 8, 15, 16, 31, 32, 33, 63, 64, 100, 127, 128, 255, 256, 1000, 32767, 32768, 65535, 65536, 65537,
  1000000, 0x40000000, 0x55555555, INT_MAX, INT_MAX - 1, INT_MIN, INT_MIN + 1, -1, -2, -3, -16, -255, -65536, -65537,
]
const FIX_TEXTS = [
  '0.0', '0.5', '0.25', '1.0', '1.5', '2.0', '3.75', '0.1', '0.3333', '0.0001', '0.00002', '0.99999', '10.0',
  '100.75', '255.5', '1000.001', '3.14159', '32767.0', '32767.9999', '16384.0', '0.000007', '7.0', '12.125',
]

/** Text of a non-negative-looking integer literal whose 32-bit value is v. */
function intText(r, v) {
  const u = v >>> 0
  const form = r.int(10)
  if (form === 0) return '0x' + u.toString(16)
  if (form === 1) return '0x' + u.toString(16).toUpperCase()
  if (form === 2) return '0b' + u.toString(2)
  if (form === 3 && u >= 1000) return String(u).replace(/\B(?=(\d{3})+$)/g, '_')
  return String(u)
}

class Gen {
  constructor(r, { variables = [], extended = false } = {}) {
    this.r = r
    this.vars = variables
    this.extended = extended
  }

  intValue() {
    const r = this.r
    const roll = r.next()
    if (roll < 0.4) return r.range(0, 12)
    if (roll < 0.75) return r.pick(INTERESTING)
    if (roll < 0.9) return r.range(-1000, 1000)
    return (r.int(0x10000) * 0x10000 + r.int(0x10000)) | 0
  }

  fixText() {
    const r = this.r
    if (r.chance(0.6)) return r.pick(FIX_TEXTS)
    const whole = r.chance(0.8) ? r.range(0, 300) : r.range(0, 32767)
    const digits = r.range(1, 5)
    let frac = ''
    for (let i = 0; i < digits; i++) frac += r.int(10)
    return `${whole}.${frac}`
  }

  leaf(t) {
    const r = this.r
    const pool = this.vars.filter((v) => v.t === t)
    if (pool.length > 0 && r.chance(0.5)) return use(r.pick(pool))
    if (t === 'int') {
      const v = this.intValue()
      return lit('int', intText(r, v), v)
    }
    if (t === 'fix') {
      const text = this.fixText()
      return lit('fix', text, fixRaw(text))
    }
    const v = r.int(2)
    return lit('bool', v ? 'true' : 'false', v)
  }

  /** A binary node; a division that would divide by zero becomes another operator. */
  safe(op, a, b, fallbacks) {
    try {
      return binary(op, a, b)
    } catch (err) {
      if (!(err instanceof DivideByZero)) throw err
      return binary(this.r.pick(fallbacks), a, b)
    }
  }

  int(d) {
    const r = this.r
    if (d <= 0 || r.chance(0.15)) return this.leaf('int')
    const roll = r.next()
    if (roll < 0.6) {
      const op = r.pick(['+', '-', '*', '/', '%', '&', '|', '^', '<<', '>>', '+', '-', '*', '/', '%'])
      const a = this.int(d - 1)
      // shift counts: mostly small, sometimes anything (the machine uses n & 31)
      const count = r.range(0, 40)
      const b = (op === '<<' || op === '>>') && r.chance(0.6) ? lit('int', String(count), count) : this.int(d - 1)
      return this.safe(op, a, b, ['+', '-', '^'])
    }
    if (roll < 0.72) return unary(r.pick(['-', '~']), this.int(d - 1))
    if (roll < 0.82) {
      const a = this.fix(d - 1)
      return call('int', 'int', [a], a.v >> 16)
    }
    if (roll < 0.9) {
      const a = this.bool(d - 1)
      return call('int', 'int', [a], a.v)
    }
    if (roll < 0.93) {
      const a = this.int(d - 1)
      return call('int', 'int', [a], a.v)
    }
    if (this.extended) return this.intBuiltin(d)
    return this.leaf('int')
  }

  fix(d) {
    const r = this.r
    if (d <= 0 || r.chance(0.15)) return this.leaf('fix')
    const roll = r.next()
    if (roll < 0.68) {
      const op = r.pick(['+', '-', '*', '/', '%', '+', '-', '*', '/'])
      const kinds = r.pick(['ff', 'ff', 'ff', 'if', 'fi'])
      const a = kinds[0] === 'f' ? this.fix(d - 1) : this.int(d - 1)
      const b = kinds[1] === 'f' ? this.fix(d - 1) : this.int(d - 1)
      return this.safe(op, a, b, ['+', '-'])
    }
    if (roll < 0.8) return unary('-', this.fix(d - 1))
    if (roll < 0.9) {
      const a = this.int(d - 1)
      return call('fix', 'fix', [a], toFix(a.v))
    }
    if (roll < 0.93) {
      const a = this.fix(d - 1)
      return call('fix', 'fix', [a], a.v)
    }
    if (this.extended) return this.fixBuiltin(d)
    return this.leaf('fix')
  }

  bool(d) {
    const r = this.r
    if (d <= 0 || r.chance(0.1)) return this.leaf('bool')
    const roll = r.next()
    if (roll < 0.6) {
      const op = r.pick(['==', '!=', '<', '<=', '>', '>='])
      const kinds = r.pick(['ii', 'ii', 'ff', 'if', 'fi', 'bb'])
      if (kinds === 'bb') return binary(r.pick(['==', '!=']), this.bool(d - 1), this.bool(d - 1))
      const a = kinds[0] === 'f' ? this.fix(d - 1) : this.int(d - 1)
      const b = kinds[1] === 'f' ? this.fix(d - 1) : this.int(d - 1)
      return binary(op, a, b)
    }
    if (roll < 0.88) return binary(r.pick(['&&', '||']), this.bool(d - 1), this.bool(d - 1))
    return unary('!', this.bool(d - 1))
  }

  expr(t, d) {
    return t === 'int' ? this.int(d) : t === 'fix' ? this.fix(d) : this.bool(d)
  }

  // Built-ins with exact definitions in 01-machine.md §5 (run-time only: they are not
  // allowed in constant expressions).

  /** A numeric argument for a `num` parameter and its raw value after promotion. */
  num(d) {
    const a = this.r.chance(0.7) ? this.fix(d - 1) : this.int(d - 1)
    return [a, asFix(a)]
  }

  intBuiltin(d) {
    const r = this.r
    switch (r.int(8)) {
      case 0: {
        const a = this.int(d - 1)
        return a.v === INT_MIN ? a : call('int', 'abs', [a], Math.abs(a.v))
      }
      case 1: {
        const a = this.int(d - 1)
        const b = this.int(d - 1)
        return r.chance(0.5) ? call('int', 'min', [a, b], Math.min(a.v, b.v)) : call('int', 'max', [a, b], Math.max(a.v, b.v))
      }
      case 2: {
        const [x, lo, hi] = [this.int(d - 1), this.int(d - 1), this.int(d - 1)]
        return call('int', 'clamp', [x, lo, hi], Math.max(lo.v, Math.min(x.v, hi.v)))
      }
      case 3: {
        const a = r.chance(0.5) ? this.int(d - 1) : this.fix(d - 1)
        return call('int', 'sgn', [a], Math.sign(a.v))
      }
      case 4: {
        const [a, raw] = this.num(d)
        return call('int', 'floor', [a], raw >> 16)
      }
      case 5: {
        // ceil(x) = (raw + 65535) >> 16; stay clear of values where the sum would overflow
        const [a, raw] = this.num(d)
        return raw > INT_MAX - 65536 ? call('int', 'floor', [a], raw >> 16) : call('int', 'ceil', [a], (raw + 65535) >> 16)
      }
      case 6: {
        // round(x) = (raw + 32768) >> 16
        const [a, raw] = this.num(d)
        return raw > INT_MAX - 65536 ? call('int', 'floor', [a], raw >> 16) : call('int', 'round', [a], (raw + 32768) >> 16)
      }
      default: {
        const a = this.fix(d - 1)
        return call('int', 'bits', [a], a.v)
      }
    }
  }

  fixBuiltin(d) {
    const r = this.r
    switch (r.int(5)) {
      case 0: {
        const a = this.fix(d - 1)
        return a.v === INT_MIN ? a : call('fix', 'abs', [a], Math.abs(a.v))
      }
      case 1: {
        // same-kind polymorphism: one fix argument makes every argument a fix
        const a = r.chance(0.5) ? this.fix(d - 1) : this.int(d - 1)
        const b = a.t === 'int' || r.chance(0.5) ? this.fix(d - 1) : this.int(d - 1)
        const [x, y] = [asFix(a), asFix(b)]
        return r.chance(0.5) ? call('fix', 'min', [a, b], Math.min(x, y)) : call('fix', 'max', [a, b], Math.max(x, y))
      }
      case 2: {
        const args = [this.fix(d - 1), r.chance(0.5) ? this.int(d - 1) : this.fix(d - 1), r.chance(0.5) ? this.int(d - 1) : this.fix(d - 1)]
        const [x, lo, hi] = args.map(asFix)
        return call('fix', 'clamp', args, Math.max(lo, Math.min(x, hi)))
      }
      case 3: {
        // lerp(a, b, t) = a + MULF(b - a, t)
        const [a, ra] = this.num(d)
        const [b, rb] = this.num(d)
        const [t, rt] = this.num(d)
        return call('fix', 'lerp', [a, b, t], iadd(ra, mulf(isub(rb, ra), rt)))
      }
      default: {
        const a = this.int(d - 1)
        return call('fix', 'from_bits', [a], a.v)
      }
    }
  }
}

/** A pool of variables with fixed values for one generated program. */
function makeVariables(r) {
  const g = new Gen(r)
  const vars = []
  for (let i = 0; i < 6; i++) {
    const v = g.intValue()
    const text = v >= 0 ? intText(r, v) : r.chance(0.7) ? `-${-v}` : intText(r, v)
    vars.push({ t: 'int', name: `i${i}`, v, text, annotate: false })
  }
  for (let i = 0; i < 5; i++) {
    if (r.chance(0.25)) {
      // a fix variable initialised from an int: the implicit conversion
      const n = r.range(-300, 300)
      vars.push({ t: 'fix', name: `f${i}`, v: toFix(n), text: String(n), annotate: true })
    } else {
      const text = g.fixText()
      const neg = r.chance(0.35)
      vars.push({ t: 'fix', name: `f${i}`, v: neg ? ineg(fixRaw(text)) : fixRaw(text), text: (neg ? '-' : '') + text, annotate: false })
    }
  }
  for (let i = 0; i < 2; i++) {
    const v = r.int(2)
    vars.push({ t: 'bool', name: `b${i}`, v, text: v ? 'true' : 'false', annotate: false })
  }
  return vars
}

// ---------------------------------------------------------------------------
// Rendering

/**
 * Source text of a tree: only the parentheses that precedence and associativity
 * require (04-wick.md §5), plus a few redundant ones.
 */
function render(node, naming, r, tight = false) {
  const sub = (child, parentLevel, right) => {
    const text = go(child)
    const needed = child.level < parentLevel || (child.level === parentLevel && (right || parentLevel === 3))
    return needed || r.chance(0.1) ? `(${text})` : text
  }
  const go = (n) => {
    switch (n.k) {
      case 'lit':
        return n.text
      case 'var':
        return naming(n.variable)
      case 'call':
        return `${n.name}(${n.args.map(go).join(tight ? ',' : ', ')})`
      case 'un':
        return n.op + sub(n.a, 10, false)
      default: {
        const sp = tight ? '' : ' '
        return `${sub(n.a, n.level, false)}${sp}${n.op}${sp}${sub(n.b, n.level, true)}`
      }
    }
  }
  return go(node)
}

const typed = (v) => (v.annotate ? `: ${v.t}` : '')
const NAMING = {
  consts: (v) => `K_${v.name}`,
  inline: (v) => (v.annotate ? `fix(${v.text})` : v.text),
  locals: (v) => `l_${v.name}`,
  params: (v) => `p_${v.name}`,
  globals: (v) => `g_${v.name}`,
}

/** Trace statements that show a value of type t exactly, and the lines they must log. */
const show = (t, text) => (t === 'fix' ? [`trace(bits(${text}))`, `trace(${text})`] : [`trace(${text})`])
const shown = (node) => (node.t === 'fix' ? [String(node.v), fmtFix(node.v)] : [String(node.v)])

/** Build one program that evaluates every expression in every requested mode. */
function buildProgram(r, vars, exprs, modes) {
  const top = []
  const fns = []
  const calls = []
  const expected = []
  const labels = []
  const text = (e, mode) => render(e, NAMING[mode], r, r.chance(0.2))
  const emit = (mode, body) => {
    fns.push(`fn show_${mode}() {\n${body.map((s) => '  ' + s).join('\n')}\n}`)
    calls.push(`  show_${mode}()`)
  }
  const expect = (mode, e, i, src) => {
    for (const line of shown(e)) {
      expected.push(line)
      labels.push({ mode, index: i, src })
    }
  }
  for (const mode of modes) {
    const body = []
    if (mode === 'consts') {
      for (const v of vars) top.push(`const K_${v.name}${typed(v)} = ${v.text}`)
      exprs.forEach((e, i) => {
        const src = text(e, mode)
        top.push(`const R${i} = ${src}`)
        body.push(...show(e.t, `R${i}`))
        expect(mode, e, i, src)
      })
    } else if (mode === 'inline') {
      exprs.forEach((e, i) => {
        const src = text(e, mode)
        body.push(...show(e.t, src))
        expect(mode, e, i, src)
      })
    } else if (mode === 'locals') {
      for (const v of vars) body.push(`let l_${v.name}${typed(v)} = ${v.text}`)
      exprs.forEach((e, i) => {
        const src = text(e, mode)
        body.push(`let r${i} = ${src}`, ...show(e.t, `r${i}`))
        expect(mode, e, i, src)
      })
    } else if (mode === 'params') {
      const params = vars.map((v) => `p_${v.name}: ${v.t}`).join(', ')
      const args = vars.map((v) => v.text).join(', ')
      exprs.forEach((e, i) => {
        const src = text(e, mode)
        fns.push(`fn e${i}(${params}) -> ${e.t} {\n  return ${src}\n}`)
        body.push(...show(e.t, `e${i}(${args})`))
        expect(mode, e, i, src)
      })
    } else {
      for (const v of vars) top.push(`var g_${v.name}${typed(v)} = ${v.text}`)
      exprs.forEach((e, i) => {
        const src = text(e, mode)
        body.push(...show(e.t, src))
        expect(mode, e, i, src)
      })
    }
    emit(mode, body)
  }
  fns.push(`fn init() {\n${calls.join('\n')}\n}`)
  return { source: arrange(r, top, fns), expected, labels }
}

/**
 * Lay out a program. 04-wick.md §3: "Inside function bodies … every top-level
 * declaration of the program is visible, wherever it is in the file", while a top-level
 * constant expression needs its constants declared earlier. So the constants and
 * globals keep their order, and the functions (in any order) may go anywhere among
 * them without changing what the program does. One program in four keeps the plain
 * layout: declarations, then functions, then init.
 */
function arrange(r, top, fns) {
  if (r.chance(0.25)) return `${top.join('\n')}\n${fns.join('\n')}\n`
  const shuffled = [...fns]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = r.int(i + 1)
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  const out = []
  let t = 0
  let f = 0
  while (t < top.length || f < shuffled.length) {
    const takeTop = f >= shuffled.length || (t < top.length && r.int(top.length + shuffled.length) < top.length)
    out.push(takeTop ? top[t++] : shuffled[f++])
  }
  return `${out.join('\n')}\n`
}

/** Compile and run a generated program and compare its trace with the reference. */
function check(program, what) {
  const { source, expected, labels } = program
  const where = `${what} (WICK_FUZZ_SEED=${SEED})`
  let r
  try {
    r = compile(source)
  } catch (err) {
    assert.fail(`compile() threw ${err.message} for ${where}\n${source}`)
  }
  if (!r.ok) {
    const e = r.errors[0]
    const line = source.split('\n')[e.line - 1]
    assert.fail(`${where} did not compile: ${e.line}:${e.col} ${e.code} ${e.message}\n  ${line}`)
  }
  const m = new Machine()
  m.load({ code: r.code, data: r.data, entries: r.entries })
  for (let i = 0; i < 8 && m.state === 'running' && m.traceLog.length < expected.length; i++) m.tick(0, 0)
  const wrong = []
  for (let i = 0; i < expected.length && wrong.length < 4; i++) {
    if (m.traceLog[i] !== expected[i]) {
      const l = labels[i]
      wrong.push(`[${l.mode}] ${l.src}\n    expected ${expected[i]}, traced ${m.traceLog[i]}`)
    }
  }
  if (wrong.length > 0 || m.fault !== null || m.traceLog.length !== expected.length) {
    const variables = source.split('\n').filter((l) => l.startsWith('const K_') || l.startsWith('var g_')).join('\n  ')
    assert.fail(
      `${where}: ${m.fault ? `fault ${m.fault.name} after ${m.traceLog.length} traces; ` : ''}` +
        `${m.traceLog.length} of ${expected.length} values traced\n  ${wrong.join('\n  ')}\n  with\n  ${variables}`
    )
  }
  return expected.length
}

const ALL_MODES = ['consts', 'inline', 'locals', 'params', 'globals']
const RUNTIME_MODES = ['inline', 'locals', 'params', 'globals']

/** Run `batches` programs of `perBatch` random expressions each. */
function fuzz(name, salt, { batches, perBatch, depth, types, modes = ALL_MODES, extended = false }) {
  test(`${name}: ${batches * SCALE} programs of ${perBatch} expressions, ${modes.length} ways each`, () => {
    let values = 0
    for (let b = 0; b < batches * SCALE; b++) {
      const r = rng(SEED + salt * 7919 + b)
      const vars = makeVariables(r)
      const g = new Gen(r, { variables: vars, extended })
      const exprs = []
      for (let i = 0; i < perBatch; i++) exprs.push(g.expr(r.pick(types), r.range(depth[0], depth[1])))
      values += check(buildProgram(r, vars, exprs, modes), `${name} program ${b}`)
    }
    assert.ok(values >= batches * perBatch * modes.length)
  })
}

fuzz('integer expressions', 1, { batches: 30, perBatch: 16, depth: [2, 4], types: ['int'] })
fuzz('fixed-point expressions', 2, { batches: 30, perBatch: 16, depth: [2, 4], types: ['fix'] })
fuzz('boolean expressions', 3, { batches: 20, perBatch: 16, depth: [2, 4], types: ['bool'] })
fuzz('mixed expressions', 4, { batches: 20, perBatch: 18, depth: [1, 5], types: ['int', 'fix', 'bool'] })
fuzz('deep expressions', 5, { batches: 12, perBatch: 5, depth: [6, 7], types: ['int', 'fix', 'bool'] })
fuzz('expressions with built-in functions', 6, {
  batches: 25, perBatch: 16, depth: [2, 4], types: ['int', 'fix', 'bool'], modes: RUNTIME_MODES, extended: true,
})

// ---------------------------------------------------------------------------
// Flat operator chains: precedence and associativity with no parentheses at all

/**
 * Parse a flat list [operand, op, operand, op, …] by precedence climbing with the
 * levels of 04-wick.md §5 (all left-associative). Throws DivideByZero.
 */
function climb(items) {
  let pos = 0
  const parse = (minLevel) => {
    let left = items[pos++]
    while (pos < items.length && LEVEL[items[pos]] >= minLevel) {
      const op = items[pos++]
      const right = parse(LEVEL[op] + 1)
      left = binary(op, left, right)
    }
    return left
  }
  return parse(1)
}

function flatChain(r, g, kind) {
  const arith = kind === 'fix' ? ['+', '-', '*', '/', '%'] : ['+', '-', '*', '/', '%', '&', '|', '^', '<<', '>>']
  const operand = () => {
    const leaf = kind === 'fix' && r.chance(0.7) ? g.leaf('fix') : g.leaf('int')
    return r.chance(0.15) ? unary(r.pick(leaf.t === 'int' ? ['-', '~'] : ['-']), leaf) : leaf
  }
  const run = (n) => {
    const items = [operand()]
    for (let i = 1; i < n; i++) items.push(r.pick(arith), operand())
    return items
  }
  if (kind !== 'bool') return run(r.range(3, 9))
  // comparisons of arithmetic chains joined by && and ||
  const items = []
  const terms = r.range(1, 4)
  for (let t = 0; t < terms; t++) {
    if (t > 0) items.push(r.pick(['&&', '||']))
    items.push(...run(r.range(1, 3)), r.pick(['==', '!=', '<', '<=', '>', '>=']), ...run(r.range(1, 3)))
  }
  return items
}

for (const [kind, salt] of [['int', 11], ['fix', 12], ['bool', 13]]) {
  test(`flat ${kind} operator chains without parentheses: ${20 * SCALE} programs`, () => {
    for (let b = 0; b < 20 * SCALE; b++) {
      const r = rng(SEED + salt * 7919 + b)
      const vars = makeVariables(r)
      const g = new Gen(r, { variables: vars })
      const chains = []
      while (chains.length < 14) {
        const items = flatChain(r, g, kind)
        try {
          const tree = climb(items)
          chains.push({ items, tree })
        } catch (err) {
          if (!(err instanceof DivideByZero)) throw err
        }
      }
      // rendered from the flat list, never from the tree: no parentheses anywhere
      const exprs = chains.map(({ items, tree }) => ({
        t: tree.t, v: tree.v, k: 'flat', level: 0, items,
      }))
      const program = buildFlatProgram(r, vars, exprs)
      check(program, `flat ${kind} chains program ${b}`)
    }
  })
}

function buildFlatProgram(r, vars, exprs) {
  const top = []
  const fns = []
  const calls = []
  const expected = []
  const labels = []
  const text = (e, mode) => e.items.map((it) => (typeof it === 'string' ? it : render(it, NAMING[mode], { chance: () => false }))).join(' ')
  for (const mode of ALL_MODES) {
    const body = []
    if (mode === 'consts') for (const v of vars) top.push(`const K_${v.name}${typed(v)} = ${v.text}`)
    if (mode === 'globals') for (const v of vars) top.push(`var g_${v.name}${typed(v)} = ${v.text}`)
    if (mode === 'locals') for (const v of vars) body.push(`let l_${v.name}${typed(v)} = ${v.text}`)
    exprs.forEach((e, i) => {
      const src = text(e, mode)
      if (mode === 'consts') {
        top.push(`const R${i} = ${src}`)
        body.push(...show(e.t, `R${i}`))
      } else if (mode === 'params') {
        fns.push(`fn e${i}(${vars.map((v) => `p_${v.name}: ${v.t}`).join(', ')}) -> ${e.t} {\n  return ${src}\n}`)
        body.push(...show(e.t, `e${i}(${vars.map((v) => v.text).join(', ')})`))
      } else {
        body.push(...show(e.t, src))
      }
      for (const line of shown(e)) {
        expected.push(line)
        labels.push({ mode, index: i, src })
      }
    })
    fns.push(`fn show_${mode}() {\n${body.map((s) => '  ' + s).join('\n')}\n}`)
    calls.push(`  show_${mode}()`)
  }
  return { source: `${top.join('\n')}\n${fns.join('\n')}\nfn init() {\n${calls.join('\n')}\n}\n`, expected, labels }
}

// ---------------------------------------------------------------------------
// Random sequences of assignments to every kind of storage

test(`random assignment sequences on locals, globals, elements, fields and bytes: ${30 * SCALE} programs`, () => {
  const INT_OPS = ['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']
  const FIX_OPS = ['=', '+=', '-=', '*=', '/=', '%=']
  for (let b = 0; b < 30 * SCALE; b++) {
    const r = rng(SEED + 21 * 7919 + b)
    const g = new Gen(r)
    const targets = [
      { text: 'li', kind: 'int', v: 0 }, { text: 'gi', kind: 'int', v: 0 }, { text: 'ga[1]', kind: 'int', v: 0 },
      { text: 'gs.n', kind: 'int', v: 0 }, { text: 'gr.n', kind: 'int', v: 0, alias: 3 },
      { text: 'lf', kind: 'fix', v: 0 }, { text: 'gf', kind: 'fix', v: 0 }, { text: 'gs.f', kind: 'fix', v: 0 }, { text: 'gfa[idx]', kind: 'fix', v: 0 },
      { text: 'gb', kind: 'byte', v: 0 }, { text: 'gs.b', kind: 'byte', v: 0 }, { text: 'gbs[idx]', kind: 'byte', v: 0 },
    ]
    const body = []
    const expected = []
    const labels = []
    for (let i = 0; i < 40; i++) {
      let t = r.pick(targets)
      if (t.alias !== undefined) t = { ...targets[t.alias], text: t.text, store: targets[t.alias] }
      const store = t.store ?? t
      let op = r.pick(t.kind === 'fix' ? FIX_OPS : INT_OPS)
      const rhs = t.kind === 'fix' ? (r.chance(0.7) ? g.fix(r.range(0, 2)) : g.int(r.range(0, 2))) : g.int(r.range(0, 2))
      const y = t.kind === 'fix' ? asFix(rhs) : rhs.v
      if ((op === '/=' || op === '%=') && y === 0) op = '+='
      const table = t.kind === 'fix' ? FIX_BIN : INT_BIN
      let v = op === '=' ? y : table[op.slice(0, -1)](store.v, y)
      if (t.kind === 'byte') v &= 255
      store.v = v
      const stmt = `${t.text} ${op} ${render(rhs, NAMING.inline, r)}`
      body.push(stmt, ...show(t.kind === 'fix' ? 'fix' : 'int', t.text))
      for (const line of t.kind === 'fix' ? [String(v), fmtFix(v)] : [String(v)]) {
        expected.push(line)
        labels.push({ mode: 'assign', index: i, src: stmt })
      }
    }
    const source = `struct S { b: byte, n: int, f: fix }
var pad: byte
var gi: int
var gf: fix
var gb: byte
var ga: int[3]
var gfa: fix[3]
var gs: S
var gbs: byte[3]
fn init() {
  let li = 0
  let lf: fix = 0
  let idx = 2
  let gr = &gs
${body.map((s) => '  ' + s).join('\n')}
  trace(ga[0] + ga[2] + gbs[0] + gbs[1] + pad)
}
`
    expected.push('0')
    labels.push({ mode: 'assign', index: -1, src: 'neighbouring storage stays untouched' })
    check({ source, expected, labels }, `assignment program ${b}`)
  }
})
