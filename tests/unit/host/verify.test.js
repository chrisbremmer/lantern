import { test } from 'node:test'
import assert from 'node:assert/strict'
import { verifyCart, frameVariety, formatVerify } from '../../../src/host/verify.js'
import { main } from '../../../src/cli/lantern.js'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const header = (extra) => `lantern cart v1
title: T
author: A
desc: D
${extra}
== code ==
`
const GOOD = header('genre: Test\nposter: 30\ndemo: 0:- 10:A 700:-') + `
var x = 0
fn update() { x = (x + 1) % 150 }
fn draw() {
  clear(1)
  fill(x, 40, 20, 20, 6)
  print("HELLO", 10, 10, 5)
}
`

test('a sound cart meets the bar', () => {
  const r = verifyCart(GOOD, { ticks: 120 })
  assert.deepEqual(r.problems, [])
  assert.equal(r.ok, true)
  assert.equal(r.run.presented, 120)
  assert.equal(r.run.deterministic, true)
  assert.ok(r.run.posterColours >= 3)
})

test('missing header keys, a bad demo and a bad poster are reported', () => {
  const r = verifyCart(header('poster: soon\ndemo: 5:A 3:B') + 'fn draw() { clear(1); fill(0, 0, 50, 50, 2) }\n', { ticks: 30 })
  assert.equal(r.ok, false)
  assert.ok(r.problems.some((p) => p.includes('"genre:"')))
  assert.ok(r.problems.some((p) => p.startsWith('"poster: soon"')))
  assert.ok(r.problems.some((p) => p.startsWith('"demo:" is not a valid input script')))
})

test('a blank poster, a fault and lag are each a problem', () => {
  const blank = verifyCart(header('genre: T\nposter: 5\ndemo: 0:- 700:-') + 'fn draw() { clear(3) }\n', { ticks: 20 })
  assert.ok(blank.problems.some((p) => p.includes('poster frame (tick 5) is blank')), blank.problems.join('\n'))

  const fault = verifyCart(
    header('genre: T\nposter: 5\ndemo: 0:- 700:-') + 'var a: int[4]\nfn update() { a[frame()] = 1 }\nfn draw() { clear(1); print("X", 1, 1, 5) }\n',
    { ticks: 20 }
  )
  assert.ok(fault.problems.some((p) => p.includes('BOUNDS fault on tick')), fault.problems.join('\n'))

  const slow = verifyCart(
    header('genre: T\nposter: 5\ndemo: 0:- 700:-') + 'fn draw() { for i in 0..800 { clear(i % 3) }; print("X", 1, 1, 5) }\n',
    { ticks: 10, twice: false }
  )
  assert.ok(slow.problems.some((p) => p.includes('frame was presented on')), slow.problems.join('\n'))
})

test('a short demo and warnings that matter', () => {
  const r = verifyCart(header('genre: T\nposter: 5\ndemo: 0:- 10:A') + 'var b: byte = 300\nfn draw() { clear(1); print(b, 1, 1, 5) }\n', { ticks: 10 })
  assert.ok(r.notes.some((n) => n.includes('ten seconds')))
  assert.ok(r.problems.some((p) => p.includes('W_TRUNCATED')), r.problems.join('\n'))
})

test('frameVariety counts colours and the share off the background', () => {
  const f = new Uint8Array(100)
  f.fill(2, 0, 10)
  assert.deepEqual(frameVariety(f), { colours: 2, share: 0.1 })
})

test('lantern verify prints the report and exits 0 or 1', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lantern-verify-'))
  try {
    writeFileSync(path.join(dir, 'good.lantern'), GOOD)
    writeFileSync(path.join(dir, 'bad.lantern'), header('') + 'fn draw() { clear(1) }\n')
    let out = ''
    const io = { out: (t) => (out += t), err: (t) => (out += t), cwd: dir }
    assert.equal(main(['verify', 'good.lantern', '--ticks', '60'], io), 0)
    assert.match(out, /good\.lantern: meets the library bar/)
    out = ''
    assert.equal(main(['verify', 'bad.lantern', '--ticks', '60'], io), 1)
    assert.match(out, /problem: the header has no "poster:" line/)
    assert.match(formatVerify('x', verifyCart(GOOD, { ticks: 60 })), /two runs identical/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
