import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseType, typeText, formatFixValue, parseInteger, Values, ARRAY_GROUP } from '../../../../web/tools/debug/types.js'
import { stopAtLine, programOf } from './support.js'

const CODE = `struct P { x: fix, y: fix, alive: bool, name: str, kids: int[3] }
struct Q { p: P, r: ref P, b: byte[2] }
var ps: P[4]
var q: Q
var score = 0
var f = 1.5
var s = "hi\\nthere"
var flag: bool
var big: int[250]
var none: str
fn update() {
  score = -42
  f = -0.25
  flag = true
  ps[1].x = 3.0
  ps[1].alive = true
  ps[1].name = "Ann"
  ps[1].kids[2] = 7
  q.r = &ps[1]
  q.b[1] = 200
  big[249] = 9
  score += 0
}`

test('type spellings parse and print back', () => {
  for (const t of ['int', 'fix', 'bool', 'byte', 'str', 'ref P', 'P', 'int[3]', 'ref P[2]', 'Spark[16]', 'byte[2]']) {
    assert.equal(typeText(parseType(t)), t)
  }
  assert.deepEqual(parseType('ref P[2]'), { kind: 'array', of: { kind: 'ref', struct: 'P' }, length: 2 })
  assert.equal(parseType('int[0]').kind, 'unknown')
  assert.equal(parseType('int[2][3]').kind, 'unknown', 'no arrays of arrays in Wick')
})

test('fix values read as short decimals', () => {
  assert.equal(formatFixValue(98304), '1.5')
  assert.equal(formatFixValue(65536), '1.0')
  assert.equal(formatFixValue(0), '0.0')
  assert.equal(formatFixValue(-16384), '-0.25')
  assert.equal(formatFixValue(1), '0.00001', 'the smallest fix is not shown as zero')
  assert.equal(formatFixValue(-1), '-0.00001')
  assert.equal(formatFixValue(-2147483648), '-32768.0')
  assert.equal(formatFixValue(2147483647), '32767.99998')
})

test('integers in decimal, hex and binary', () => {
  assert.equal(parseInteger('42'), 42)
  assert.equal(parseInteger('-0x2A'), -42)
  assert.equal(parseInteger('0b101'), 5)
  assert.equal(parseInteger('4 2'), null)
  assert.equal(parseInteger('1.5'), null)
})

test('globals decode by type from a real machine', () => {
  const { program, machine } = stopAtLine(CODE, 22) // after every assignment above it
  const v = program.values
  const ram = machine.ram
  const node = (name) => {
    const at = v.resolve(ram, name)
    assert.ok(at.ok, at.error)
    return v.node(ram, { path: at.path, label: name, type: at.type, addr: at.addr })
  }
  assert.equal(node('score').text, '-42')
  assert.equal(node('f').text, '-0.25')
  assert.equal(node('flag').text, 'true')
  assert.equal(node('s').text, '"hi\\nthere"', 'a str shows its text, escaped')
  assert.equal(node('none').text, 'nil')
  assert.equal(node('q.b[1]').text, '200', 'a byte is a number 0–255')
  assert.equal(node('ps[1].name').text, '"Ann"')
  assert.equal(node('ps[1].kids').text, '[0, 0, 7]')
  assert.equal(node('ps[0]').text, '{ x: 0.0, y: 0.0, alive: false, … }')

  const r = node('q.r')
  assert.equal(r.text, '→ ps[1]', 'a ref names what it points at')
  assert.equal(r.expandable, true)
  const through = v.children(ram, r)
  assert.deepEqual(through.map((c) => [c.label, c.text]).slice(0, 3), [['x', '3.0'], ['y', '0.0'], ['alive', 'true']], 'refs are followed')
  assert.equal(through[0].path, 'q.r.x')
  assert.equal(v.resolve(ram, 'q.r.x').addr, v.resolve(ram, 'ps[1].x').addr, 'paths go through refs too')

  const arr = node('ps')
  assert.equal(arr.expandable, true)
  const kids = v.children(ram, arr)
  assert.deepEqual(kids.map((c) => c.path), ['ps[0]', 'ps[1]', 'ps[2]', 'ps[3]'])
  assert.equal(v.children(ram, kids[1])[4].text, '[0, 0, 7]')

  // A big array comes in groups so no level is longer than ARRAY_GROUP.
  const groups = v.children(ram, node('big'))
  assert.equal(groups.length, 3)
  assert.deepEqual(groups.map((g) => g.label), ['[0 … 99]', '[100 … 199]', '[200 … 249]'])
  const last = v.children(ram, groups[2])
  assert.equal(last.length, 50)
  assert.equal(last[49].path, 'big[249]')
  assert.equal(last[49].text, '9')
  assert.ok(ARRAY_GROUP === 100)
})

test('addresses get Wick names', () => {
  const v = programOf(CODE).values
  const ps = v.byName.get('ps')
  assert.equal(v.symbolize(ps.addr), 'ps')
  assert.equal(v.symbolize(ps.addr, 'P'), 'ps[0]', 'a ref P to the start of ps is ps[0]')
  assert.equal(v.symbolize(ps.addr + 25 + 4), 'ps[1].y')
  assert.equal(v.symbolize(ps.addr + 25 + 13 + 8), 'ps[1].kids[2]')
  assert.equal(v.symbolize(ps.addr + 25 + 1), 'ps[1].x+1')
  assert.equal(v.symbolize(0x7000), null)
})

test('paths that do not name anything explain why', () => {
  const { program, machine } = stopAtLine(CODE, 12)
  const v = program.values
  assert.match(v.resolve(machine.ram, 'nothing').error, /no global called "nothing"/)
  assert.match(v.resolve(machine.ram, 'ps[4]').error, /index must be 0 to 3/)
  assert.match(v.resolve(machine.ram, 'score.x').error, /not a struct/)
  assert.match(v.resolve(machine.ram, 'q.r.x').error, /nil/, 'before q.r is set it is nil')
  assert.match(v.resolve(machine.ram, 'ps[0].z').error, /has no field "z" \(it has x, y, alive, name, kids\)/)
})

test('typed edits parse and write like the machine stores', () => {
  const { program, machine } = stopAtLine(CODE, 22)
  const v = program.values
  const ram = machine.ram
  const at = (name) => v.resolve(ram, name)
  const set = (name, text) => {
    const place = at(name)
    const parsed = v.parse(ram, place.type, text)
    if (!parsed.ok) return parsed.error
    v.write(ram, place.type, place.addr, parsed.raw)
    return v.node(ram, { path: name, label: name, type: place.type, addr: place.addr }).text
  }
  assert.equal(set('score', '0x10'), '16')
  assert.equal(set('score', '-2147483648'), '-2147483648')
  assert.equal(set('score', '4294967295'), '-1', 'unsigned spellings wrap like int literals')
  assert.match(set('score', '1.5'), /whole number/)
  assert.equal(set('f', '2.75'), '2.75')
  assert.match(set('f', '40000'), /-32768 to 32767/)
  assert.equal(set('flag', 'false'), 'false')
  assert.match(set('flag', 'yes'), /true or false/)
  assert.equal(set('q.b[0]', '255'), '255')
  assert.match(set('q.b[0]', '256'), /0 to 255/)
  assert.equal(set('q.r', 'nil'), 'nil')
  assert.equal(set('q.r', '&ps[2]'), '→ ps[2]', 'a ref can be pointed at a global by name')
  assert.match(set('q.r', 'score'), /is int, not a P/)
  assert.equal(set('s', 'nil'), 'nil')

  // The program sees the edit.
  const scoreAddr = at('score').addr
  v.write(ram, at('score').type, scoreAddr, 1234)
  machine.resume()
  machine.tick()
  assert.equal(machine.ram[scoreAddr] | (machine.ram[scoreAddr + 1] << 8), 1234, 'score += 0 keeps the edited value')
})

test('a program without debug info decodes nothing and does not throw', () => {
  const v = new Values(null)
  assert.equal(v.globals.length, 0)
  assert.equal(v.symbolize(0x8000), null)
  assert.equal(v.resolve(new Uint8Array(65536), 'x').ok, false)
})
