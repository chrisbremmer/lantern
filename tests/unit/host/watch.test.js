import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveWatch, readWatch, formatWatch, sizeOf } from '../../../src/host/watch.js'
import { runCart } from '../../../src/host/headless.js'
import { cartWith } from './kit.js'

const CODE = `
struct Spark { x: fix, y: fix, life: int, on: bool, tag: byte }
struct Pair { a: Spark, n: int[3] }
var sparks: Spark[4]
var grid: byte[8]
var score = 7
var speed = 1.5
var name = "hey"
var nothing: str
var cur: ref Spark
var pair: Pair
var alive = true
var debt = -3
var many: int[100]
fn init() {
  sparks[2].life = 9
  sparks[2].x = -2.25
  sparks[2].on = true
  sparks[3].tag = 200
  grid[3] = 200
  cur = &sparks[1]
  pair.a.y = 0.5
  pair.n[1] = 11
  many[99] = 1
}`

const run = runCart(cartWith(CODE), { ticks: 1 })
const { ram } = run.machine
const debug = run.rom.debug
const value = (expr) => readWatch(ram, resolveWatch(expr, debug), debug)
const shown = (expr) => formatWatch(ram, resolveWatch(expr, debug), debug)

test('the test cart ran', () => {
  assert.equal(run.fault, null)
})

test('scalars of every type', () => {
  assert.equal(value('score'), 7)
  assert.equal(value('debt'), -3)
  assert.equal(value('speed'), 1.5)
  assert.equal(value('alive'), true)
  assert.equal(value('name'), 'hey')
  assert.equal(value('nothing'), '')
  assert.equal(value('cur'), 0x8000 + 14, 'a ref is the address of its target')
})

test('array elements and struct fields, nested', () => {
  assert.equal(value('sparks[2].life'), 9)
  assert.equal(value('sparks[2].x'), -2.25)
  assert.equal(value('sparks[2].on'), true)
  assert.equal(value('sparks[0].on'), false)
  assert.equal(value('sparks[3].tag'), 200)
  assert.equal(value('grid[3]'), 200)
  assert.equal(value('pair.a.y'), 0.5)
  assert.equal(value('pair.n[1]'), 11)
  assert.equal(value(' pair . n [ 1 ] '.replace(/ /g, '')), 11)
})

test('whole arrays and structs', () => {
  assert.deepEqual(value('grid'), [0, 0, 0, 200, 0, 0, 0, 0])
  assert.deepEqual(value('sparks[2]'), { x: -2.25, y: 0, life: 9, on: true, tag: 0 })
  assert.deepEqual(value('pair.n'), [0, 11, 0])
  assert.equal(value('sparks').length, 4)
  assert.equal(value('many').length, 64, 'long arrays are cut to their first 64 elements')
})

test('resolveWatch reports address, type and size', () => {
  assert.deepEqual(resolveWatch('sparks[2].life', debug), { expr: 'sparks[2].life', addr: 0x8000 + 2 * 14 + 8, type: 'int', size: 4 })
  assert.deepEqual(resolveWatch('grid', debug), { expr: 'grid', addr: 0x8000 + 56, type: 'byte[8]', size: 8 })
  assert.equal(resolveWatch('pair', debug).size, 26)
  assert.equal(sizeOf('Spark[4]', debug), 56)
  assert.equal(sizeOf('ref Spark', debug), 4)
  assert.equal(sizeOf('bool', debug), 1)
})

test('formatting for people: fix with four digits, strings quoted, refs in hex', () => {
  assert.equal(shown('score'), '7')
  assert.equal(shown('speed'), '1.5000')
  assert.equal(shown('sparks[2].x'), '-2.2500')
  assert.equal(shown('alive'), 'true')
  assert.equal(shown('name'), '"hey"')
  assert.equal(shown('cur'), '0x800e')
  assert.equal(shown('grid'), '[0, 0, 0, 200, 0, 0, 0, 0]')
  assert.equal(shown('sparks[2]'), '{x: -2.2500, y: 0.0000, life: 9, on: true, tag: 0}')
  assert.match(shown('many'), /… 36 more\]$/)
})

test('mistakes are explained', () => {
  const bad = (expr, pattern) => assert.throws(() => resolveWatch(expr, debug), pattern, expr)
  bad('scroe', /no global named "scroe".*The globals are: sparks, grid, score/)
  bad('score[1]', /"score" is a int, not an array/)
  bad('grid[8]', /index 8 is outside "grid", which has 8 elements \(0–7\)/)
  bad('score.x', /"score" is a int, which has no fields/)
  bad('sparks[1].hp', /struct Spark has no field "hp". Its fields are: x, y, life, on, tag/)
  bad('sparks[x]', /did not understand "\[x\]"/)
  bad('3score', /expected a global variable name/)
  bad('', /expected a global variable name/)
  assert.throws(() => resolveWatch('score', undefined), /no debug information/)
  assert.throws(() => resolveWatch('score', { globals: [] }), /This program has no globals/)
})
