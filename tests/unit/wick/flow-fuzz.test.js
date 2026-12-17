// Differential test of statements and control flow.
//
// Random programs made of nested blocks, if / else if / else, while, loop, for (with
// steps of both signs), break, continue, return, shadowing lets, compound assignments
// to locals, globals and array elements, short-circuit conditions and calls are
// compiled and run on the machine. A small interpreter written here, straight from
// docs/spec/04-wick.md §4–§5, runs the same program; both must produce the same trace.
//
// The expression fuzz in fuzz.test.js covers arithmetic in depth; this file is about
// what it cannot see: jumps, scopes, slot reuse and evaluation order across statements.
//
// WICK_FUZZ_SEED and WICK_FUZZ_SCALE change the seed and the number of programs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compile } from '../../../src/wick/compile.js'
import { Machine } from '../../../src/machine/machine.js'

const env = (name, fallback) => {
  const v = Number(globalThis.process?.env?.[name])
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : fallback
}
const SEED = env('WICK_FUZZ_SEED', 20260117)
const SCALE = env('WICK_FUZZ_SCALE', 1)
const PROGRAMS = 400 * SCALE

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

// --- the reference semantics (04-wick.md §4–§5, 01-machine.md §2) -------------------

const BINARY = {
  '+': (a, b) => (a + b) | 0,
  '-': (a, b) => (a - b) | 0,
  '*': (a, b) => Math.imul(a, b),
  '&': (a, b) => a & b,
  '|': (a, b) => a | b,
  '^': (a, b) => a ^ b,
  '<<': (a, b) => a << (b & 31),
  '>>': (a, b) => a >> (b & 31),
  // the generator makes every divisor odd, so it is never zero
  '/': (a, b) => (a / b) | 0,
  '%': (a, b) => (a % b) | 0,
}
const COMPARE = {
  '==': (a, b) => a === b,
  '!=': (a, b) => a !== b,
  '<': (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '>': (a, b) => a > b,
  '>=': (a, b) => a >= b,
}

const BREAK = { signal: 'break' }
const CONTINUE = { signal: 'continue' }
class Return {
  constructor(value) {
    this.value = value
  }
}
class TooLong extends Error {}

const STEP_BUDGET = 20000
const TRACE_BUDGET = 2000

/** Interpreter state: globals, the scopes of the running function, the trace. */
function newState(fns) {
  return { g: new Int32Array(4), arr: new Int32Array(4), scopes: [], traces: [], steps: 0, fns }
}

function scopeOf(I, name) {
  for (let i = I.scopes.length - 1; i >= 0; i--) if (I.scopes[i].has(name)) return I.scopes[i]
  throw new Error(`reference interpreter: ${name} is not in scope (generator bug)`)
}

function step(I) {
  if (++I.steps > STEP_BUDGET) throw new TooLong()
}

function runStatements(I, stmts) {
  for (const s of stmts) {
    step(I)
    s.run(I)
  }
}

/** A block is a new scope (§4: "a nested block (new scope)"). */
function runBlock(I, stmts) {
  I.scopes.push(new Map())
  try {
    runStatements(I, stmts)
  } finally {
    I.scopes.pop()
  }
}

/** Run a loop body; returns false when the loop must end. */
function runBody(I, stmts) {
  step(I)
  try {
    runBlock(I, stmts)
  } catch (e) {
    if (e === BREAK) return false
    if (e !== CONTINUE) throw e
  }
  return true
}

function callFunction(I, fn, a, b) {
  const saved = I.scopes
  I.scopes = [new Map([['a', a], ['b', b]])] // parameters share the body's outermost scope
  try {
    runStatements(I, fn.body)
  } catch (e) {
    if (e instanceof Return) return e.value
    throw e
  } finally {
    I.scopes = saved
  }
  return 0 // §4: "Falling off the end of a function that has a result returns the zero value."
}

// --- the generator ------------------------------------------------------------------

const INT_NAMES = ['x', 'y', 'z', 'u', 'v']
const BOOL_NAMES = ['p', 'q']
const LITERALS = [0, 1, 2, 3, 5, 7, 12, 100, 255, 65536, 2147483647, -1, -2, -8, -2147483648]
const lit = (n) => (n < 0 ? `(-${-n})` : String(n))
const pad = (depth) => '  '.repeat(depth)

class Generator {
  constructor(rnd) {
    this.rnd = rnd
    this.fns = []
    this.scopes = []
    this.loopDepth = 0
    this.unique = 0
  }

  pick(list) {
    return list[this.rnd(list.length)]
  }

  /** Names visible now whose kind passes `ok`; an inner declaration hides an outer one. */
  visible(ok) {
    const seen = new Set()
    const out = []
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      for (const [name, kind] of this.scopes[i]) {
        if (seen.has(name)) continue
        seen.add(name)
        if (ok(kind)) out.push(name)
      }
    }
    return out
  }

  // expressions: { src, ev(I) }

  int(depth) {
    const rnd = this.rnd
    const k = depth <= 0 ? rnd(4) : rnd(14)
    switch (k) {
      case 0: {
        const n = this.pick(LITERALS)
        return { src: lit(n), ev: () => n }
      }
      case 1:
      case 2: {
        const names = this.visible((kind) => kind !== 'bool')
        if (names.length === 0) return this.int(0)
        const name = this.pick(names)
        return { src: name, ev: (I) => scopeOf(I, name).get(name) }
      }
      case 3: {
        const i = rnd(4)
        return { src: `g${i}`, ev: (I) => I.g[i] }
      }
      case 4: {
        const i = rnd(4)
        return { src: `arr[${i}]`, ev: (I) => I.arr[i] }
      }
      case 5: {
        const index = this.int(depth - 1)
        return { src: `arr[${index.src} & 3]`, ev: (I) => I.arr[index.ev(I) & 3] }
      }
      case 6: {
        const a = this.int(depth - 1)
        return rnd(2) === 0
          ? { src: `(-${a.src})`, ev: (I) => -a.ev(I) | 0 }
          : { src: `(~${a.src})`, ev: (I) => ~a.ev(I) }
      }
      case 7: {
        const c = this.bool(depth - 1)
        return { src: `int(${c.src})`, ev: (I) => (c.ev(I) ? 1 : 0) }
      }
      case 8: {
        if (this.fns.length === 0) return this.int(depth - 1)
        const fn = this.pick(this.fns)
        const a = this.int(depth - 1)
        const b = this.int(depth - 1)
        return {
          src: `${fn.name}(${a.src}, ${b.src})`,
          ev: (I) => {
            const x = a.ev(I) // arguments in order
            return callFunction(I, fn, x, b.ev(I))
          },
        }
      }
      case 9: {
        const op = this.pick(['/', '%'])
        const a = this.int(depth - 1)
        const b = this.int(depth - 1)
        return {
          src: `(${a.src} ${op} (${b.src} | 1))`,
          ev: (I) => {
            const x = a.ev(I)
            return BINARY[op](x, b.ev(I) | 1)
          },
        }
      }
      default: {
        const op = this.pick(['+', '-', '*', '&', '|', '^', '<<', '>>', '+', '-'])
        const a = this.int(depth - 1)
        const b = this.int(depth - 1)
        return {
          src: `(${a.src} ${op} ${b.src})`,
          ev: (I) => {
            const x = a.ev(I) // left operand before right operand
            return BINARY[op](x, b.ev(I))
          },
        }
      }
    }
  }

  bool(depth) {
    const rnd = this.rnd
    const k = depth <= 0 ? rnd(4) : rnd(10)
    switch (k) {
      case 0: {
        const names = this.visible((kind) => kind === 'bool')
        if (names.length > 0) {
          const name = this.pick(names)
          return { src: name, ev: (I) => scopeOf(I, name).get(name) }
        }
        const value = rnd(2) === 0
        return { src: String(value), ev: () => value }
      }
      case 4: {
        const a = this.bool(depth - 1)
        return { src: `!${a.src}`, ev: (I) => !a.ev(I) }
      }
      case 5:
      case 6: {
        const a = this.bool(depth - 1)
        const b = this.bool(depth - 1)
        return rnd(2) === 0
          ? { src: `(${a.src} && ${b.src})`, ev: (I) => a.ev(I) && b.ev(I) }
          : { src: `(${a.src} || ${b.src})`, ev: (I) => a.ev(I) || b.ev(I) }
      }
      case 7: {
        const a = this.bool(depth - 1)
        const b = this.bool(depth - 1)
        const op = this.pick(['==', '!='])
        return {
          src: `(${a.src} ${op} ${b.src})`,
          ev: (I) => {
            const x = a.ev(I)
            return COMPARE[op](x, b.ev(I))
          },
        }
      }
      default: {
        const op = this.pick(['==', '!=', '<', '<=', '>', '>='])
        const a = this.int(depth - 1)
        const b = this.int(depth - 1)
        return {
          src: `(${a.src} ${op} ${b.src})`,
          ev: (I) => {
            const x = a.ev(I)
            return COMPARE[op](x, b.ev(I))
          },
        }
      }
    }
  }

  // statements: { src(depth) → lines, run(I) }

  block(depth, extra = []) {
    this.scopes.push(new Map())
    const stmts = [...extra]
    const n = 1 + this.rnd(4)
    for (let i = 0; i < n; i++) stmts.push(this.statement(depth))
    this.scopes.pop()
    return stmts
  }

  /** `op=` applied to a place given as read/write closures; the old value is read before `value` runs. */
  assignment(depth, src, read, write, prepare = () => undefined) {
    const op = this.pick(['=', '=', '+=', '-=', '*=', '&=', '|=', '^=', '<<=', '>>=', '/=', '%='])
    const value = this.int(2)
    if (op === '=') {
      return {
        src: (d) => [`${pad(d)}${src} = ${value.src}`],
        run: (I) => {
          const where = prepare(I) // a target's address before the assigned value
          write(I, value.ev(I), where)
        },
      }
    }
    const binary = op.slice(0, -1)
    const odd = binary === '/' || binary === '%'
    return {
      src: (d) => [`${pad(d)}${src} ${op} ${odd ? `(${value.src} | 1)` : value.src}`],
      run: (I) => {
        const where = prepare(I) // the target's address is computed once
        const old = read(I, where)
        const v = value.ev(I)
        write(I, BINARY[binary](old, odd ? v | 1 : v), where)
      },
    }
  }

  ifStatement(depth) {
    const arms = [{ cond: this.bool(2), body: this.block(depth - 1) }]
    while (this.rnd(3) === 0 && arms.length < 3) arms.push({ cond: this.bool(2), body: this.block(depth - 1) })
    const otherwise = this.rnd(2) === 0 ? this.block(depth - 1) : null
    return {
      src: (d) => {
        const lines = []
        arms.forEach((arm, i) => {
          const head = i === 0 ? `${pad(d)}if ${arm.cond.src} {` : `${pad(d)}} else if ${arm.cond.src} {`
          lines.push(head, ...arm.body.flatMap((s) => s.src(d + 1)))
        })
        if (otherwise) lines.push(`${pad(d)}} else {`, ...otherwise.flatMap((s) => s.src(d + 1)))
        lines.push(`${pad(d)}}`)
        return lines
      },
      run: (I) => {
        for (const arm of arms) {
          if (arm.cond.ev(I)) return runBlock(I, arm.body)
        }
        if (otherwise) runBlock(I, otherwise)
      },
    }
  }

  /** `{ let wN = 0; while wN < K && cond { wN += 1; … } }` or the same with `loop` and a break. */
  countedLoop(depth) {
    const counter = `w${this.unique++}`
    const limit = 1 + this.rnd(4)
    const useLoop = this.rnd(2) === 0
    const extra = !useLoop && this.rnd(2) === 0 ? this.bool(1) : null
    this.scopes.push(new Map([[counter, 'counter']]))
    this.loopDepth++
    const body = this.block(depth - 1)
    this.loopDepth--
    this.scopes.pop()
    const bump = (I) => {
      const scope = scopeOf(I, counter)
      scope.set(counter, scope.get(counter) + 1)
      return scope.get(counter)
    }
    return {
      src: (d) => {
        const inner = body.flatMap((s) => s.src(d + 2))
        const head = useLoop
          ? [`${pad(d + 1)}loop {`, `${pad(d + 2)}${counter} += 1`, `${pad(d + 2)}if ${counter} > ${limit} { break }`]
          : [
              `${pad(d + 1)}while ${counter} < ${limit}${extra ? ` && ${extra.src}` : ''} {`,
              `${pad(d + 2)}${counter} += 1`,
            ]
        return [`${pad(d)}{`, `${pad(d + 1)}let ${counter} = 0`, ...head, ...inner, `${pad(d + 1)}}`, `${pad(d)}}`]
      },
      run: (I) => {
        I.scopes.push(new Map([[counter, 0]]))
        try {
          for (;;) {
            if (useLoop) {
              if (bump(I) > limit) break
            } else {
              if (!(scopeOf(I, counter).get(counter) < limit)) break
              if (extra && !extra.ev(I)) break
              bump(I)
            }
            if (!runBody(I, body)) break
          }
        } finally {
          I.scopes.pop()
        }
      },
    }
  }

  forLoop(depth) {
    const name = this.pick(['i', 'j', 'k'])
    const stepValue = this.pick([1, 1, 1, 2, 3, -1, -1, -2])
    const bound = () => {
      if (this.rnd(2) === 0) {
        const n = this.rnd(7) - 1
        return { src: lit(n), ev: () => n }
      }
      const e = this.int(1)
      return { src: `(${e.src} & 7)`, ev: (I) => e.ev(I) & 7 }
    }
    const from = bound() // both bounds are checked before the loop variable exists
    const to = bound()
    this.scopes.push(new Map([[name, 'loop']]))
    this.loopDepth++
    // sometimes the body moves the loop variable further along itself
    const push = this.rnd(5) === 0 ? 1 + this.rnd(2) : 0
    const extra = push
      ? [
          {
            src: (d) => [`${pad(d)}${name} ${stepValue > 0 ? '+=' : '-='} ${push}`],
            run: (I) => {
              const scope = scopeOf(I, name)
              scope.set(name, scope.get(name) + (stepValue > 0 ? push : -push))
            },
          },
        ]
      : []
    const body = this.block(depth - 1, extra)
    this.loopDepth--
    this.scopes.pop()
    return {
      src: (d) => [
        `${pad(d)}for ${name} in ${from.src}..${to.src}${stepValue === 1 && this.unique % 2 === 0 ? '' : ` step ${stepValue}`} {`,
        ...body.flatMap((s) => s.src(d + 1)),
        `${pad(d)}}`,
      ],
      run: (I) => {
        // §4: "`a` and then `b` are evaluated once before the loop"
        const a = from.ev(I)
        const b = to.ev(I)
        const scope = new Map([[name, a]])
        I.scopes.push(scope)
        try {
          // "i = a, a+1, … while i < b"; "for k < 0 runs while i > b"; "`continue` goes to the increment"
          while (stepValue > 0 ? scope.get(name) < b : scope.get(name) > b) {
            if (!runBody(I, body)) break
            scope.set(name, (scope.get(name) + stepValue) | 0)
          }
        } finally {
          I.scopes.pop()
        }
      },
    }
  }

  statement(depth) {
    const rnd = this.rnd
    const here = this.scopes[this.scopes.length - 1]
    const simple = (text, run) => ({ src: (d) => [`${pad(d)}${text}`], run })
    for (;;) {
      const k = rnd(depth > 0 ? 24 : 14)
      switch (k) {
        case 0:
        case 1: {
          const name = this.pick(INT_NAMES)
          if (here.has(name)) continue
          if (rnd(6) === 0) {
            here.set(name, 'int')
            return simple(`let ${name}: int`, (I) => I.scopes[I.scopes.length - 1].set(name, 0))
          }
          const value = this.int(2) // checked before the name exists: `let x = x + 1` reads the outer x
          here.set(name, 'int')
          return simple(`let ${name} = ${value.src}`, (I) => {
            const v = value.ev(I)
            I.scopes[I.scopes.length - 1].set(name, v)
          })
        }
        case 2: {
          const name = this.pick(BOOL_NAMES)
          if (here.has(name)) continue
          const value = this.bool(2)
          here.set(name, 'bool')
          return simple(`let ${name} = ${value.src}`, (I) => {
            const v = value.ev(I)
            I.scopes[I.scopes.length - 1].set(name, v)
          })
        }
        case 3:
        case 4: {
          const names = this.visible((kind) => kind === 'int')
          if (names.length === 0) continue
          const name = this.pick(names)
          return this.assignment(
            depth,
            name,
            (I) => scopeOf(I, name).get(name),
            (I, v) => scopeOf(I, name).set(name, v)
          )
        }
        case 5: {
          const i = rnd(4)
          return this.assignment(depth, `g${i}`, (I) => I.g[i], (I, v) => (I.g[i] = v))
        }
        case 6: {
          if (rnd(2) === 0) {
            const i = rnd(4)
            return this.assignment(depth, `arr[${i}]`, (I) => I.arr[i], (I, v) => (I.arr[i] = v))
          }
          const index = this.int(1)
          return this.assignment(
            depth,
            `arr[${index.src} & 3]`,
            (I, at) => I.arr[at],
            (I, v, at) => (I.arr[at] = v),
            (I) => index.ev(I) & 3
          )
        }
        case 7: {
          const names = this.visible((kind) => kind === 'bool')
          if (names.length === 0) continue
          const name = this.pick(names)
          const value = this.bool(2)
          return simple(`${name} = ${value.src}`, (I) => {
            const v = value.ev(I)
            scopeOf(I, name).set(name, v)
          })
        }
        case 8:
        case 9: {
          if (rnd(4) === 0) {
            const value = this.bool(2)
            return simple(`trace(${value.src})`, (I) => trace(I, value.ev(I) ? 1 : 0))
          }
          const value = this.int(2)
          return simple(`trace(${value.src})`, (I) => trace(I, value.ev(I)))
        }
        case 10: {
          if (this.fns.length === 0) continue
          const fn = this.pick(this.fns)
          const a = this.int(1)
          const b = this.int(1)
          return simple(`${fn.name}(${a.src}, ${b.src})`, (I) => {
            const x = a.ev(I)
            callFunction(I, fn, x, b.ev(I))
          })
        }
        case 11: {
          if (this.loopDepth === 0) continue
          const word = rnd(2) === 0 ? 'break' : 'continue'
          const signal = word === 'break' ? BREAK : CONTINUE
          if (rnd(5) === 0) {
            return simple(word, () => {
              throw signal
            })
          }
          const cond = this.bool(2)
          return simple(`if ${cond.src} { ${word} }`, (I) => {
            if (cond.ev(I)) throw signal
          })
        }
        case 12: {
          if (rnd(3) !== 0) continue
          const value = this.int(2)
          return simple(`return ${value.src}`, (I) => {
            throw new Return(value.ev(I))
          })
        }
        case 13: {
          const cond = this.bool(2)
          const value = this.int(2)
          return simple(`if ${cond.src} { return ${value.src} }`, (I) => {
            if (cond.ev(I)) throw new Return(value.ev(I))
          })
        }
        case 14:
        case 15:
        case 16:
        case 17:
          return this.ifStatement(depth)
        case 18:
        case 19:
          return this.countedLoop(depth)
        case 20:
        case 21:
        case 22:
          return this.forLoop(depth)
        default: {
          const body = this.block(depth - 1)
          return {
            src: (d) => [`${pad(d)}{`, ...body.flatMap((s) => s.src(d + 1)), `${pad(d)}}`],
            run: (I) => runBlock(I, body),
          }
        }
      }
    }
  }

  function() {
    const fn = { name: `f${this.fns.length}`, body: [] }
    this.scopes = [new Map([['a', 'int'], ['b', 'int']])]
    this.loopDepth = 0
    const n = 2 + this.rnd(5)
    for (let i = 0; i < n; i++) fn.body.push(this.statement(3))
    if (this.rnd(5) !== 0) {
      const value = this.int(2)
      fn.body.push({
        src: (d) => [`${pad(d)}return ${value.src}`],
        run: (I) => {
          throw new Return(value.ev(I))
        },
      })
    }
    this.scopes = []
    this.fns.push(fn) // later functions may call this one; there is no recursion
    return fn
  }
}

function trace(I, value) {
  if (I.traces.length >= TRACE_BUDGET) throw new TooLong()
  I.traces.push(String(value))
}

const CALLS = [[1, 2], [-7, 100], [0, 0], [65536, -1]]
const DONE = 424242

/** A random program: its source and what it must trace (null if it runs too long to be useful). */
function makeProgram(seed) {
  const gen = new Generator(rng(seed))
  const count = 2 + gen.rnd(3)
  for (let i = 0; i < count; i++) gen.function()
  const last = gen.fns[gen.fns.length - 1]
  const lines = ['var g0 = 0', 'var g1 = 5', 'var g2 = -3', 'var g3 = 1000', 'var arr: int[4] = [1, 2, 3, 4]', '']
  for (const fn of gen.fns) {
    lines.push(`fn ${fn.name}(a: int, b: int) -> int {`, ...fn.body.flatMap((s) => s.src(1)), '}', '')
  }
  lines.push('fn init() {')
  for (const [a, b] of CALLS) lines.push(`  trace(${last.name}(${lit(a)}, ${lit(b)}))`)
  for (let i = 0; i < 4; i++) lines.push(`  trace(g${i})`, `  trace(arr[${i}])`)
  lines.push(`  trace(${DONE})`, '}')

  const I = newState(gen.fns)
  I.g.set([0, 5, -3, 1000])
  I.arr.set([1, 2, 3, 4])
  let expected = null
  try {
    for (const [a, b] of CALLS) trace(I, callFunction(I, last, a, b))
    for (let i = 0; i < 4; i++) {
      trace(I, I.g[i])
      trace(I, I.arr[i])
    }
    trace(I, DONE)
    expected = I.traces
  } catch (e) {
    if (!(e instanceof TooLong)) throw e
  }
  return { src: lines.join('\n'), expected }
}

function runOnMachine(src, opts) {
  const r = compile(src, opts)
  if (!r.ok) {
    assert.fail(`the generated program does not compile:\n${r.errors.map((e) => `${e.line}:${e.col} ${e.code} ${e.message}`).join('\n')}\n--- source ---\n${src}`)
  }
  const m = new Machine()
  m.load({ code: r.code, data: r.data, entries: r.entries })
  for (let t = 0; t < 40 && m.state === 'running' && m.traceLog[m.traceLog.length - 1] !== String(DONE); t++) m.tick(0, 0)
  return m.fault ? [...m.traceLog, `FAULT ${m.fault.name} at pc ${m.fault.pc}`] : [...m.traceLog]
}

test('the reference interpreter follows the spec on hand-worked programs', () => {
  // The interpreter is only useful if it is right, so pin it (and the compiler) to
  // results worked out by hand from 04-wick.md §4.
  const cases = [
    // for: "i = a, a+1, … while i < b"; "for k < 0 runs while i > b"; continue goes to the increment
    ['for i in 0..5 { if i == 1 { continue }\n if i == 4 { break }\n trace(i) }', ['0', '2', '3']],
    ['for i in 5..0 step -2 { trace(i) }', ['5', '3', '1']],
    ['for i in 3..3 { trace(i) }\n for i in 0..7 step 3 { trace(i) }', ['0', '3', '6']],
    // the bounds are evaluated once, the start first
    ['let n = 2\n for i in t(0)..t(n) { n = 9\n trace(i) }', ['0', '2', '0', '1']],
    // the body may move the loop variable
    ['for i in 0..6 { i += 1\n trace(i) }', ['1', '3', '5']],
    // an inner let shadows; `let x = x + 1` reads the outer x; the outer one is untouched
    ['let x = 1\n { let x = x + 1\n trace(x)\n { let x = x * 10\n trace(x) } }\n trace(x)', ['2', '20', '1']],
    // break and continue belong to the innermost loop
    ['for i in 0..3 { let c = 0\n while true { c += 1\n if c > i { break }\n if c == 1 { continue }\n trace(i * 10 + c) } }', ['22']],
    // compound assignment reads the old value before the right side runs
    ['g = 1\n g += bump()\n trace(g)', ['11']],
    // && and || stop as soon as the result is known
    ['if t(0) == 1 && t(1) == 1 { trace(7) }\n if t(2) == 2 || t(3) == 3 { trace(8) }', ['0', '2', '8']],
    // falling off the end of a function with a result gives zero
    ['trace(nothing())', ['0']],
  ]
  const decls = 'var g = 0\nfn t(x: int) -> int { trace(x)\n return x }\nfn bump() -> int { g = 100\n return 10 }\nfn nothing() -> int { }\n'
  for (const [body, expected] of cases) {
    assert.deepEqual(runOnMachine(`${decls}fn init() {\n${body}\n}`), expected, body)
  }
})

test(`random control flow agrees with the reference interpreter: ${PROGRAMS} programs (seed ${SEED})`, () => {
  let checked = 0
  let longest = 0
  for (let n = 0; n < PROGRAMS; n++) {
    const seed = (SEED + Math.imul(n, 2654435761)) >>> 0
    const program = makeProgram(seed)
    if (!program.expected) continue // ran past the step budget: nothing to compare
    checked++
    longest = Math.max(longest, program.expected.length)
    const label = `seed ${seed} (WICK_FUZZ_SEED=${SEED}, program ${n})\n--- source ---\n${program.src}`
    assert.deepEqual(runOnMachine(program.src), program.expected, label)
    // without bounds checks nothing else may change (07-interfaces.md §5: opts.boundsChecks)
    assert.deepEqual(runOnMachine(program.src, { boundsChecks: false }), program.expected, `boundsChecks: false, ${label}`)
  }
  assert.ok(checked >= PROGRAMS / 2, `only ${checked} of ${PROGRAMS} programs were short enough to compare`)
  assert.ok(longest > 20, 'the programs should trace something')
})
