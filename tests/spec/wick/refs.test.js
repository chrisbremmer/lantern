// Black-box tests for refs (docs/spec/04-wick.md §2, §4, §6): address-of, fields
// through refs, refs in structs and globals, refs as arguments and results, equality.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { traces, run } from '../../helpers.js'
import { FAULTS } from '../../../src/spec/isa.js'
import { expectError, expectErrorOneOf, expectOk, ram32 } from './_util.js'

const BASE = 0x8000

// In is 8 bytes; P is 4 + 8 + 12 + 4 = 28 bytes.
const DECLS = `
struct In { n: int, f: fix }
struct P { v: int, inner: In, xs: int[3], next: ref P }
struct Q { v: int }
var ps: P[4]
var one: P
var q: Q
var cur: ref P
var order: ref P[3]
fn at(i: int) -> ref P { return &ps[i] }
`

test('& takes the address of any struct-typed target', () => {
  assert.deepEqual(
    traces(`
      struct In { n: int }
      struct Mid { pad: byte, ins: In[2], solo: In }
      struct Top { pad: int, mid: Mid, mids: Mid[2] }
      var top: Top
      var tops: Top[2]
      fn init() {
        let a = &top
        let b = &top.mid
        let c = &top.mid.solo
        let d = &top.mid.ins[1]
        let e = &top.mids[1].ins[0]
        let f = &tops[1]
        let g = &tops[1].mids[0].solo
        let h = &a.mid
        let i = &b.ins[1]
        let j = &f.mids[0].solo
        c.n = 1
        d.n = 2
        e.n = 3
        g.n = 4
        trace(top.mid.solo.n)
        trace(top.mid.ins[1].n)
        trace(top.mids[1].ins[0].n)
        trace(tops[1].mids[0].solo.n)
        trace(h == b)
        trace(i == d)
        trace(j == g)
        trace(b.solo.n + a.mid.ins[1].n + f.mids[0].solo.n)
        h.solo.n = 10
        i.n = 20
        j.n = 30
        trace(top.mid.solo.n + top.mid.ins[1].n + tops[1].mids[0].solo.n)
      }
    `),
    ['1', '2', '3', '4', '1', '1', '1', '7', '60']
  )
})

test('a ref is the address of the struct', () => {
  const m = run(`${DECLS}
    fn init() {
      cur = &ps[2]
      order[0] = &one
      order[1] = &ps[0]
      order[2] = &ps[3]
      ps[0].next = &ps[1]
    }
  `)
  assert.equal(m.fault, null)
  const curAddr = BASE + 4 * 28 + 28 + 4
  assert.equal(ram32(m, curAddr), BASE + 2 * 28, 'cur = &ps[2]')
  assert.equal(ram32(m, curAddr + 4), BASE + 4 * 28, 'order[0] = &one')
  assert.equal(ram32(m, curAddr + 8), BASE, 'order[1] = &ps[0]')
  assert.equal(ram32(m, curAddr + 12), BASE + 3 * 28, 'order[2] = &ps[3]')
  assert.equal(ram32(m, BASE + 24), BASE + 28, 'ps[0].next = &ps[1]')
})

test('fields are read and written through refs, at any depth', () => {
  assert.deepEqual(
    traces(`${DECLS}
      fn init() {
        let r = &ps[1]
        r.v = 5
        r.inner.n = 6
        r.inner.f = 1.5
        r.xs[2] = 7
        r.v += 1
        r.inner.f *= 2
        r.xs[2] <<= 1
        trace(ps[1].v)
        trace(ps[1].inner.n)
        trace(ps[1].inner.f)
        trace(ps[1].xs[2])
        ps[1].v = 100
        trace(r.v)
        let k = 1
        r.xs[k] = r.xs[k + 1] + r.v
        trace(r.xs[1])
        let inner = &r.inner
        inner.n = 77
        trace(ps[1].inner.n)
        trace(r.inner.n + inner.n)
      }
    `),
    ['6', '6', '3.0000', '14', '100', '114', '77', '154']
  )
})

test('refs can be reassigned and stored in locals, globals, arrays and fields', () => {
  assert.deepEqual(
    traces(`${DECLS}
      fn init() {
        for i in 0..4 { ps[i].v = i * 10 }
        let r = &ps[0]
        trace(r.v)
        r = &ps[3]
        trace(r.v)
        r = &one
        one.v = 99
        trace(r.v)
        cur = &ps[2]
        trace(cur.v)
        cur.v += 1
        trace(ps[2].v)
        cur = r
        trace(cur.v)
        order[0] = &ps[3]
        order[1] = &ps[1]
        order[2] = cur
        for i in 0..3 { trace(order[i].v) }
        order[1].v = -1
        trace(ps[1].v)
        ps[0].next = &ps[1]
        ps[1].next = &ps[2]
        ps[2].next = &ps[3]
        trace(ps[0].next.next.next.v)
        ps[0].next.next.v = 5
        trace(ps[2].v)
        let walk = &ps[0]
        let sum = 0
        for i in 0..4 {
          sum += walk.v
          walk = walk.next
        }
        trace(sum)
      }
    `),
    ['0', '30', '99', '20', '21', '99', '30', '10', '99', '-1', '30', '5', '34']
  )
})

test('refs as arguments: the callee changes the caller-visible struct', () => {
  assert.deepEqual(
    traces(`${DECLS}
      fn hurt(p: ref P, d: int) {
        p.v -= d
        p.inner.n += 1
      }
      fn swap(a: ref P, b: ref P) {
        let t = a.v
        a.v = b.v
        b.v = t
      }
      fn total(p: ref P) -> int { return p.xs[0] + p.xs[1] + p.xs[2] }
      fn fill_xs(p: ref P, v: int) {
        for i in 0..3 { p.xs[i] = v + i }
      }
      fn retarget(p: ref P) {
        p = &ps[3]
        p.v = 333
      }
      fn chain(p: ref P, n: int) -> int {
        if n == 0 { return p.v }
        return chain(p.next, n - 1)
      }
      fn init() {
        ps[0].v = 50
        ps[1].v = 7
        hurt(&ps[0], 8)
        hurt(&ps[0], 2)
        trace(ps[0].v)
        trace(ps[0].inner.n)
        swap(&ps[0], &ps[1])
        trace(ps[0].v)
        trace(ps[1].v)
        fill_xs(&one, 10)
        trace(total(&one))
        fill_xs(at(2), 1)
        trace(total(at(2)))
        let r = &ps[1]
        retarget(r)
        trace(r.v)
        trace(ps[3].v)
        ps[0].next = &ps[1]
        ps[1].next = &ps[3]
        trace(chain(&ps[0], 2))
        swap(r, r)
        trace(r.v)
      }
    `),
    ['40', '2', '7', '40', '33', '6', '40', '333', '333', '40']
  )
})

test('refs as results', () => {
  assert.deepEqual(
    traces(`${DECLS}
      fn weakest() -> ref P {
        let best = &ps[0]
        for i in 1..4 {
          if ps[i].v < best.v { best = &ps[i] }
        }
        return best
      }
      fn same(p: ref P) -> ref P { return p }
      fn inner_of(p: ref P) -> ref In { return &p.inner }
      fn init() {
        ps[0].v = 9
        ps[1].v = 4
        ps[2].v = 2
        ps[3].v = 6
        trace(weakest().v)
        weakest().v = 100
        trace(ps[2].v)
        trace(weakest().v)
        trace(same(same(at(3))).v)
        at(1).inner.n = 5
        inner_of(at(1)).n += 1
        trace(ps[1].inner.n)
        at(0).xs[1] = 8
        trace(at(0).xs[1] + ps[0].xs[1])
        at(2).next = at(3)
        trace(at(2).next.v)
        trace(at(2).next == at(3))
        let w = weakest()
        trace(w == &ps[1])
      }
    `),
    ['2', '100', '4', '6', '6', '16', '6', '1', '1']
  )
})

test('ref equality compares addresses', () => {
  assert.deepEqual(
    traces(`${DECLS}
      fn init() {
        let a = &ps[1]
        let b = &ps[1]
        let c = &ps[2]
        let n: ref P
        let n2: ref P
        trace(a == b)
        trace(a != b)
        trace(a == c)
        trace(a != c)
        trace(a == at(1))
        trace(&ps[0] == &ps[0])
        trace(&ps[0] == &one)
        trace(n == n2)
        trace(a == n)
        trace(cur == n)
        cur = a
        trace(cur == b)
        trace(ps[0].next == n)
        ps[0].next = c
        trace(ps[0].next == &ps[2])
        trace(order[2] != a)
        ps[1].v = 1
        ps[2].v = 1
        trace(a == c)
        if a == b && a != c { trace(7) }
      }
    `),
    ['1', '0', '0', '1', '1', '1', '0', '1', '0', '1', '1', '1', '1', '1', '0', '7']
  )
})

test('refs to different struct types do not mix', () => {
  const pre = `${DECLS}\nfn takep(p: ref P) { }\nfn init() {\n  let r = &ps[0]\n  let o = &q\n  let inner = &one.inner\n`
  for (const stmt of [
    'r = o',
    'o = r',
    'r = inner',
    'let x: ref P = &q',
    'let x: ref Q = &one',
    'let x: ref In = &one',
    'cur = &q',
    'order[0] = o',
    'one.next = &q',
    'takep(o)',
    'takep(&q)',
    'takep(&one.inner)',
    'let b = r == o',
    'let b = r != inner',
    'let b = &one == &q',
  ]) {
    expectError(`${pre}  ${stmt}\n}`, 'E_TYPE')
  }
  expectError(`${DECLS}\nfn f() -> ref P { return &q }`, 'E_TYPE')
  expectError(`${DECLS}\nfn f() -> ref Q { return at(0) }`, 'E_TYPE')
})

test('there is no pointer arithmetic and no way to build a ref from a number', () => {
  const pre = `${DECLS}\nfn init() {\n  let r = &ps[0]\n  let s = &ps[1]\n`
  for (const stmt of [
    'let x = r + 1',
    'let x = r - s',
    'let x = r * 2',
    'let x = -r',
    'let x = ~r',
    'let x = !r',
    'let x = r < s',
    'let x = r >= s',
    'let x = r[0]',
    'let x = r & 1',
    'r += 1',
    'r = 0',
    'r = 0x8000',
    'let x: int = r',
    'let x = int(r)',
    'let x = r == 0',
    'if r { }',
    'let x = r && true',
    'trace(r)',
  ]) {
    expectError(`${pre}  ${stmt}\n}`, 'E_TYPE')
  }
  expectError(`${pre}  let x = *r\n}`, 'E_SYNTAX')
  expectError(`${pre}  let x = r->v\n}`, 'E_SYNTAX')
})

test('& needs a struct-typed target', () => {
  const pre = `${DECLS}\nvar gi: int\nvar arr: int[3]\nconst K = 1\nfn num() -> int { return 1 }\nfn init() {\n  let i = 1\n  let r = &ps[0]\n`
  for (const e of ['&i', '&gi', '&arr', '&ps', '&arr[0]', '&ps[0].v', '&one.xs', '&one.xs[1]', '&r.v', '&order', '&one.inner.f']) {
    expectErrorOneOf(`${pre}  let x = ${e}\n}`, ['E_TYPE', 'E_LVALUE'])
  }
  for (const e of ['&1', '&K', '&num()', '&(i + 1)', '&"s"', '&true']) {
    expectErrorOneOf(`${pre}  let x = ${e}\n}`, ['E_TYPE', 'E_LVALUE', 'E_SYNTAX'])
  }
  expectError(`${pre}  let x = &nope\n}`, 'E_UNDEFINED')
  expectError(`${pre}  let x = &one.nope\n}`, 'E_UNDEFINED')
  expectOk(`${pre}  let a = &one\n  let b = &ps[i]\n  let c = &one.inner\n  let d = &r.inner\n  let e = &ps[i + 1].inner\n}`)
})

test('& binds to the whole postfix chain and is checked like any index', () => {
  const ok = run(`${DECLS}
    fn init() {
      let i = 3
      let r = &ps[i]
      r.v = 1
      let inner = &ps[i].inner
      inner.n = 2
      trace(ps[3].v + ps[3].inner.n)
    }
  `)
  assert.equal(ok.fault, null)
  assert.deepEqual(ok.traceLog, ['3'])
  for (const idx of ['4', '-1']) {
    const m = run(`${DECLS}\nfn init() {\n  let i = ${idx}\n  let r = &ps[i]\n  trace(1)\n}`)
    assert.equal(m.state, 'fault')
    assert.equal(m.fault.code, FAULTS.BOUNDS)
    assert.deepEqual(m.traceLog, [])
  }
})

test('a null ref is not checked: it reads and writes memory from address 0', () => {
  const m = run(`${DECLS}
    fn init() {
      let n: ref P
      trace(n.v)
      n.v = 0x21
      trace(n.v)
      trace(peek(0))
      cur.inner.n = 0x43
      trace(peek(4))
      let z: ref Q
      trace(z.v)
    }
  `)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['0', '33', '33', '67', '33'])
  assert.equal(m.ram[0], 0x21)
  assert.equal(m.ram[4], 0x43)
})

test('refs survive across calls, frames and entries because globals never move', () => {
  assert.deepEqual(
    traces(
      `${DECLS}
      fn init() {
        cur = &ps[1]
        cur.v = 1
      }
      fn update() {
        cur.v *= 2
        cur.next = cur
      }
      fn draw() { trace(cur.next.next.v) }
    `,
      { ticks: 4 }
    ),
    ['2', '4', '8', '16']
  )
})
