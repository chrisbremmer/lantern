// Black-box tests for array bounds checks and opts.boundsChecks = false
// (docs/spec/04-wick.md §6, 07-interfaces.md §5, 01-machine.md §2 "Faults").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { run } from '../../helpers.js'
import { FAULTS } from '../../../src/spec/isa.js'
import { disassemble, expectOk, runWith } from './_util.js'

const DECLS = `
struct Row { cells: byte[4], sum: int }
struct Board { rows: Row[3], names: str[2] }
var ints: int[4]
var fixes: fix[3]
var bytes: byte[5]
var flags: bool[2]
var words: str[3]
var rows: Row[3]
var board: Board
var links: ref Row[2]
var one: int[1]
fn row(i: int) -> ref Row { return &rows[i] }
`

/** Every indexed access form, with the size of the array it indexes. */
const ACCESSES = [
  ['read of an int array', 4, (i) => `let v = ints[${i}]`],
  ['write to an int array', 4, (i) => `ints[${i}] = 1`],
  ['compound assignment to an int array', 4, (i) => `ints[${i}] += 1`],
  ['read of a fix array', 3, (i) => `let v = fixes[${i}]`],
  ['write to a fix array', 3, (i) => `fixes[${i}] = 0.5`],
  ['read of a byte array', 5, (i) => `let v = bytes[${i}]`],
  ['write to a byte array', 5, (i) => `bytes[${i}] = 1`],
  ['compound assignment to a byte array', 5, (i) => `bytes[${i}] <<= 1`],
  ['read of a bool array', 2, (i) => `let v = flags[${i}]`],
  ['write to a bool array', 2, (i) => `flags[${i}] = true`],
  ['read of a str array', 3, (i) => `let v = words[${i}]`],
  ['write to a str array', 3, (i) => `words[${i}] = "w"`],
  ['field of a struct array element', 3, (i) => `let v = rows[${i}].sum`],
  ['write to a field of a struct array element', 3, (i) => `rows[${i}].sum = 1`],
  ['address of a struct array element', 3, (i) => `let r = &rows[${i}]`],
  ['outer index of a nested access', 3, (i) => `let v = rows[${i}].cells[0]`],
  ['inner index of a nested access', 4, (i) => `let v = rows[0].cells[${i}]`],
  ['inner index of a nested write', 4, (i) => `rows[2].cells[${i}] = 1`],
  ['array field through a ref', 4, (i) => `let r = &rows[1]\n  let v = r.cells[${i}]`],
  ['write to an array field through a ref', 4, (i) => `let r = &rows[1]\n  r.cells[${i}] += 1`],
  ['array field through a returned ref', 4, (i) => `row(1).cells[${i}] = 1`],
  ['argument of a function returning a ref', 3, (i) => `let v = row(${i}).sum`],
  ['array of structs inside a struct', 3, (i) => `let v = board.rows[${i}].sum`],
  ['array inside an array of structs inside a struct', 4, (i) => `board.rows[1].cells[${i}] = 1`],
  ['str array inside a struct', 2, (i) => `let v = len(board.names[${i}])`],
  ['array of refs', 2, (i) => `links[${i}] = &rows[0]`],
  ['array of size 1', 1, (i) => `one[${i}] = 1`],
  ['index used as an argument', 4, (i) => `poke(0x9000, ints[${i}])`],
  ['index inside an expression', 4, (i) => `let v = 1 + ints[${i}] * 2`],
  ['index inside a condition', 4, (i) => `if ints[${i}] == 0 { }`],
]

for (const [what, size, stmt] of ACCESSES) {
  test(`bounds check: ${what}`, () => {
    for (const [index, ok] of [[0, true], [size - 1, true], [size, false], [-1, false], [size + 100, false], [-2147483648, false], [2147483647, false]]) {
      const m = run(`${DECLS}\nfn init() {\n  let i = ${index}\n  trace("before")\n  ${stmt('i')}\n  trace("after")\n}`)
      if (ok) {
        assert.equal(m.fault, null, `index ${index} of ${size} must be allowed`)
        assert.deepEqual(m.traceLog, ['before', 'after'])
      } else {
        assert.equal(m.state, 'fault', `index ${index} of ${size} must fault`)
        assert.equal(m.fault.code, FAULTS.BOUNDS)
        assert.equal(m.fault.name, 'BOUNDS')
        assert.deepEqual(m.traceLog, ['before'], 'the access must not happen')
      }
    }
  })
}

test('an index is checked against its own array, not the enclosing object', () => {
  // rows[0].cells[4] would land on rows[0].sum, inside rows, and must still fault
  const m = run(`${DECLS}\nfn init() {\n  let j = 4\n  rows[0].cells[j] = 9\n}`)
  assert.equal(m.fault?.code, FAULTS.BOUNDS)
  assert.equal(m.ram[0x8000 + 16 + 12 + 5 + 2 + 12 + 4], 0, 'nothing was written')
})

test('a faulting store does not happen and leaves earlier effects in place', () => {
  const m = run(`${DECLS}
    fn init() {
      for i in 0..10 {
        ints[i] = i + 1
      }
    }
  `)
  assert.equal(m.fault.code, FAULTS.BOUNDS)
  const at = (k) => m.ram[0x8000 + 4 * k]
  assert.deepEqual([at(0), at(1), at(2), at(3)], [1, 2, 3, 4])
  assert.equal(at(4), 0, 'fixes[0], right behind ints, is untouched')
})

test('the fault reports a pc inside the faulting function', () => {
  const src = `${DECLS}\nfn poke_at(i: int) {\n  bytes[i] = 1\n}\nfn init() {\n  poke_at(1)\n  poke_at(5)\n}`
  const r = expectOk(src)
  const m = run(src)
  assert.equal(m.fault.code, FAULTS.BOUNDS)
  const f = r.debug.functions.find((x) => x.name === 'poke_at')
  assert.ok(m.fault.pc >= f.addr && m.fault.pc < f.end, `pc ${m.fault.pc} should be in [${f.addr}, ${f.end})`)
  assert.equal(typeof m.fault.message, 'string')
})

test('an index expression is evaluated exactly once, checked or not', () => {
  const src = `
    var a: int[4] = [10, 20, 30, 40]
    var k = 0
    fn next() -> int {
      k += 1
      return k
    }
    fn init() {
      trace(a[next()])
      a[next()] = 5
      a[next()] += 1
      trace(k)
      trace(a[2])
      trace(a[3])
    }
  `
  for (const boundsChecks of [true, false]) {
    const { m } = runWith(src, { boundsChecks })
    assert.equal(m.fault, null)
    assert.deepEqual(m.traceLog, ['20', '3', '5', '41'])
  }
})

test('large arrays are checked at their real size', () => {
  const src = (i) => `var big: byte[20000]\nfn init() {\n  let i = ${i}\n  big[i] = 7\n  trace(big[i])\n}`
  assert.deepEqual(run(src(19999)).traceLog, ['7'])
  assert.equal(run(src(20000)).fault.code, FAULTS.BOUNDS)
  assert.equal(run(src(65536)).fault.code, FAULTS.BOUNDS)
  assert.equal(run(src(65536 + 5)).fault.code, FAULTS.BOUNDS)
  const wide = (i) => `var wide: int[8000]\nfn init() {\n  let i = ${i}\n  wide[i] = -1\n  trace(wide[i])\n}`
  const ok = run(wide(7999))
  assert.deepEqual(ok.traceLog, ['-1'])
  assert.deepEqual(Array.from(ok.ram.subarray(0x8000 + 7999 * 4, 0x8000 + 8000 * 4)), [255, 255, 255, 255])
  assert.equal(run(wide(8000)).fault.code, FAULTS.BOUNDS)
})

// ---------------------------------------------------------------------------
// opts.boundsChecks

test('bounds checks are on by default and with boundsChecks: true', () => {
  const src = 'var a: int[4]\nfn init() {\n  let i = 4\n  a[i] = 1\n}'
  for (const opts of [undefined, {}, { boundsChecks: true }]) {
    const { m } = runWith(src, opts)
    assert.equal(m.fault?.code, FAULTS.BOUNDS, JSON.stringify(opts))
  }
})

test('boundsChecks: false omits the checks: an out-of-range index reaches whatever lies there', () => {
  const src = `
    var before: int = 111
    var a: int[2] = [1, 2]
    var after: int = 333
    var bytes: byte[2] = [5, 6]
    var tail: byte = 77
    fn init() {
      let i = 2
      trace(a[i])
      let j = -1
      trace(a[j])
      a[i] = 444
      trace(after)
      a[j] += 1
      trace(before)
      let k = 2
      trace(bytes[k])
      bytes[k] = 78
      trace(tail)
    }
  `
  const unchecked = runWith(src, { boundsChecks: false }).m
  assert.equal(unchecked.fault, null)
  assert.deepEqual(unchecked.traceLog, ['333', '111', '444', '112', '77', '78'])
  const checked = runWith(src, { boundsChecks: true }).m
  assert.equal(checked.fault.code, FAULTS.BOUNDS)
  assert.deepEqual(checked.traceLog, [])
})

test('boundsChecks: false emits no BOUND instruction; the default emits them', () => {
  const src = `${DECLS}
    fn init() {
      let i = 1
      ints[i] = bytes[i] + rows[i].cells[i]
      row(i).cells[i + 1] += 1
      let r = &board.rows[i]
      trace(r.cells[i])
    }
  `
  const bound = (r) => disassemble(r.code).filter((ins) => ins.name === 'BOUND')
  const on = expectOk(src)
  const off = expectOk(src, { boundsChecks: false })
  assert.ok(bound(on).length >= 6, 'one check per variable index')
  assert.deepEqual(bound(off), [])
  // BOUND n carries the declared size of the array being indexed
  const sizes = new Set(bound(on).map((ins) => ins.operands[0]))
  for (const n of [4, 5, 3]) assert.ok(sizes.has(n), `a BOUND ${n} is expected`)
  assert.ok(off.code.length < on.code.length)
})

test('programs behave the same with and without checks when every index is in range', () => {
  const src = `${DECLS}
    fn init() {
      for y in 0..3 {
        for x in 0..4 {
          rows[y].cells[x] = y * 4 + x
          rows[y].sum += rows[y].cells[x]
        }
      }
      for i in 0..4 { ints[i] = rows[i % 3].sum * (i + 1) }
      trace(ints[0] + ints[1] + ints[2] + ints[3])
      trace(row(2).cells[3])
    }
  `
  const a = runWith(src, { boundsChecks: true }).m
  const b = runWith(src, { boundsChecks: false }).m
  // sums are 6, 22, 38: 6*1 + 22*2 + 38*3 + 6*4
  assert.deepEqual(a.traceLog, ['188', '11'])
  assert.deepEqual(b.traceLog, a.traceLog)
  assert.deepEqual(Array.from(b.ram.subarray(0x8000, 0x8100)), Array.from(a.ram.subarray(0x8000, 0x8100)))
})
