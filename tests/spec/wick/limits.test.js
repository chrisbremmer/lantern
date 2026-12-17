// Black-box tests for the machine limits the compiler must enforce
// (docs/spec/04-wick.md §7: 255 local slots, 65,536 bytes of code, 32,768 bytes of data).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { run } from '../../helpers.js'
import { compile, errorsOf, expectError, expectErrorLine, expectOk } from './_util.js'

const lets = (n, from = 0) => Array.from({ length: n }, (_, i) => `  let v${from + i} = ${from + i}`).join('\n')
const sum = (n, from = 0) => Array.from({ length: n }, (_, i) => `v${from + i}`).join(' + ')

// ---------------------------------------------------------------------------
// Local slots

test('a function may have 255 locals, and all of them work', () => {
  const m = run(`fn init() {\n${lets(255)}\n  trace(${sum(255)})\n  trace(v0)\n  trace(v254)\n}`)
  assert.equal(m.fault, null)
  // 0 + 1 + … + 254
  assert.deepEqual(m.traceLog, ['32385', '0', '254'])
})

test('256 locals in one function is E_LIMIT', () => {
  const src = `var g = 1\nfn init() {\n${lets(256)}\n  trace(v255)\n}`
  const e = expectError(src, 'E_LIMIT')
  assert.ok(e.line >= 2 && e.line <= 260, `the error should point into the function, got line ${e.line}`)
  expectError(`fn helper() -> int {\n${lets(300)}\n  return v0\n}`, 'E_LIMIT')
})

test('parameters count toward the 255 slots', () => {
  const params = (n) => Array.from({ length: n }, (_, i) => `p${i}: int`).join(', ')
  const args = (n) => Array.from({ length: n }, (_, i) => String(i + 1)).join(', ')
  const psum = (n) => Array.from({ length: n }, (_, i) => `p${i}`).join(' + ')

  // 100 parameters + 155 lets = 255
  const fits = `fn big(${params(100)}) -> int {\n${lets(155)}\n  return ${psum(100)} + ${sum(155)}\n}\nfn init() { trace(big(${args(100)})) }`
  // (1 + … + 100) + (0 + … + 154)
  assert.deepEqual(run(fits).traceLog, [String(5050 + 11935)])

  expectError(`fn big(${params(100)}) -> int {\n${lets(156)}\n  return p0 + v155\n}`, 'E_LIMIT')

  // 255 parameters and nothing else
  const wide = `fn wide(${params(255)}) -> int {\n  return ${psum(255)}\n}\nfn init() { trace(wide(${args(255)})) }`
  assert.deepEqual(run(wide).traceLog, [String((255 * 256) / 2)])
  assert.deepEqual(
    run(`fn pick(${params(255)}) -> int {\n  return p0 * 1000000 + p127 * 1000 + p254\n}\nfn init() { trace(pick(${args(255)})) }`).traceLog,
    ['1128255']
  )

  expectError(`fn wide(${params(256)}) -> int {\n  return p0\n}`, 'E_LIMIT')
  expectError(`fn wide(${params(255)}) -> int {\n  let one_more = 1\n  return p0 + one_more\n}`, 'E_LIMIT')
})

test('the limit is per function, not per program', () => {
  const fn = (name) => `fn ${name}() -> int {\n${lets(200)}\n  return ${sum(200)}\n}`
  const m = run(`${fn('a')}\n${fn('b')}\n${fn('c')}\nfn init() { trace(a() + b() + c()) }`)
  assert.deepEqual(m.traceLog, [String(3 * 19900)])
})

test('a function near the limit can still use loops and compound assignments', () => {
  // for-loops and compound assignments may need hidden temporaries; 240 lets leaves room
  const m = run(`
    var a: int[4]
    fn idx() -> int { return 2 }
    fn init() {
    ${lets(240)}
      let total = 0
      for i in 0..v10 { total += i }
      a[idx()] += total
      a[idx()] <<= 1
      trace(a[2] + v239)
    }
  `)
  assert.equal(m.fault, null)
  // (0 + … + 9) = 45, doubled, plus 239
  assert.deepEqual(m.traceLog, ['329'])
})

// ---------------------------------------------------------------------------
// Data size

test('the globals may fill the 32,768 bytes of data exactly', () => {
  const m = run(`
    var all: byte[32768]
    fn init() {
      all[0] = 1
      all[32767] = 9
      trace(all[32767] + all[0])
    }
  `)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['10'])
  assert.equal(m.ram[0x8000], 1)
  assert.equal(m.ram[0xffff], 9)

  const ints = run('var all: int[8192]\nfn init() {\n  all[8191] = -2\n  trace(all[8191])\n}')
  assert.deepEqual(ints.traceLog, ['-2'])
  assert.deepEqual(Array.from(ints.ram.subarray(0xfffc, 0x10000)), [254, 255, 255, 255])

  const r = expectOk('var a: byte[16384]\nvar b: int[4096]\nfn init() { b[4095] = 1 }')
  assert.ok(r.data.length <= 32768)
})

test('one byte more is E_LIMIT, reported at the global that does not fit', () => {
  expectErrorLine('var all: byte[32769]', 'E_LIMIT', 1)
  expectErrorLine('var all: int[8193]', 'E_LIMIT', 1)
  expectErrorLine('var a: byte[32768]\nvar b: byte', 'E_LIMIT', 2)
  expectErrorLine('var a: byte[20000]\nvar b: byte[20000]', 'E_LIMIT', 2)
  expectErrorLine('var a: int[8192]\n\nvar flag: bool', 'E_LIMIT', 3)
  expectErrorLine('struct Big { cells: int[4096] }\nvar one: Big\nvar two: Big\nvar three: byte', 'E_LIMIT', 4)
  expectErrorLine('struct Big { cells: int[4096] }\nvar pair: Big[2]\nvar three: Big', 'E_LIMIT', 3)
  expectError('struct Row { cells: fix[100] }\nvar rows: Row[82]', 'E_LIMIT')
  expectOk('struct Row { cells: fix[100] }\nvar rows: Row[81]')
})

test('string literals share the data area with the globals', () => {
  // 32764 bytes of globals + "abc" and its NUL = 32768
  const m = run('var a: byte[32764]\nfn init() { trace("abc") }')
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['abc'])
  assert.deepEqual(Array.from(m.ram.subarray(0xfffc, 0x10000)), [97, 98, 99, 0])

  expectError('var a: byte[32765]\nfn init() { trace("abc") }', 'E_LIMIT')
  expectError('var a: byte[32768]\nfn init() { trace("x") }', 'E_LIMIT')
  const long = 'x'.repeat(200)
  const many = Array.from({ length: 170 }, (_, i) => `  trace("${String(i).padStart(3, '0')}${long}")`).join('\n')
  // 170 distinct strings of 204 bytes each: 34,680 bytes
  expectError(`fn init() {\n${many}\n}`, 'E_LIMIT')
})

test('absurd array sizes are E_LIMIT, even when the byte count overflows 32 bits', () => {
  for (const decl of [
    'var a: int[1073741824]', // × 4 = 2^32
    'var a: int[536870912]', // × 4 = 2^31
    'var a: int[1073741825]', // × 4 wraps to 4
    'var a: byte[2147483647]',
    'var a: int[2147483647]',
    'var a: fix[1000000000]',
    'struct S { a: int, b: int }\nvar a: S[536870912]', // × 8 = 2^32
    'struct S { cells: int[1024] }\nvar a: S[4194304]', // 4096 × 2^22 = 2^34
    'const N = 32768\nvar a: byte[N * 2]',
    'const N = 181\nvar a: byte[N * N + 8]', // 32,769
    'var a: byte[65536]',
    'var a: byte[0x10000]\nvar b: byte[0x10000]',
  ]) {
    expectError(decl, 'E_LIMIT')
  }
})

test('array sizes below 1 are E_CONST, not E_LIMIT', () => {
  for (const decl of ['var a: int[0]', 'var a: int[-1]', 'var a: byte[-2147483648]', 'const N = 4\nvar a: int[N - 4]', 'struct S { a: int[0] }']) {
    expectError(decl, 'E_CONST')
  }
})

// ---------------------------------------------------------------------------
// Code size

/** A program of `fns` functions of `stmts` statements each; every statement needs well over 8 bytes. */
function bulk(fns, stmts) {
  const out = ['var g = 1']
  for (let f = 0; f < fns; f++) {
    const body = []
    for (let s = 0; s < stmts; s++) {
      const k = f * stmts + s
      body.push(`  g = g * ${1000003 + k * 2} + ${7000001 + k}`)
    }
    out.push(`fn f${f}() {\n${body.join('\n')}\n}`)
  }
  out.push(`fn init() {\n${Array.from({ length: fns }, (_, f) => `  f${f}()`).join('\n')}\n  trace(g)\n}`)
  return out.join('\n')
}

test('a large program that fits compiles and runs', () => {
  const fns = 20
  const stmts = 50
  const src = bulk(fns, stmts)
  const r = expectOk(src)
  assert.ok(r.code.length <= 65536)
  assert.ok(r.code.length > fns * stmts * 8, 'each statement needs two 32-bit constants')
  let g = 1n
  for (let k = 0; k < fns * stmts; k++) g = BigInt.asIntN(32, g * BigInt(1000003 + k * 2) + BigInt(7000001 + k))
  const m = run(src)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, [String(g)])
})

test('more than 65,536 bytes of code is E_LIMIT', () => {
  // 9000 statements, each with two distinct 32-bit constants: at least 72,000 bytes of operands
  const src = bulk(90, 100)
  const errors = errorsOf(src)
  assert.equal(errors[0].code, 'E_LIMIT', `${errors[0].line}:${errors[0].col} ${errors[0].message}`)
  // a single enormous function, too
  expectError(`var g = 1\nfn init() {\n${Array.from({ length: 9000 }, (_, k) => `  g = g * ${1000003 + k * 2} + ${7000001 + k}`).join('\n')}\n}`, 'E_LIMIT')
})

test('compile never returns more than the machine can load', () => {
  for (const [fns, stmts] of [[10, 100], [40, 100], [60, 100], [70, 100], [80, 100], [120, 100]]) {
    const r = compile(bulk(fns, stmts))
    if (r.ok) {
      assert.ok(r.code.length <= 65536, `${fns * stmts} statements gave ${r.code.length} bytes of code`)
      assert.ok(r.data.length <= 32768)
    } else {
      assert.equal(r.errors[0].code, 'E_LIMIT')
      assert.ok(fns * stmts >= 2000, 'a 1000-statement program must fit')
    }
  }
})
