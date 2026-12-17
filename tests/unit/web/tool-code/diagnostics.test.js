// Diagnostics from real builds of real carts, markers following edits, sizes, and
// completion from the built-in tables.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { buildCart } from '../../../../src/cart/build.js'
import { codeMarkers, moveMarkers, mapOffset, markersByLine, buildSizes, formatBytes } from '../../../../web/tools/code/diagnostics.js'
import { completions, declaredNames, signatureOf } from '../../../../web/tools/code/complete.js'
import { CodeDocument } from '../../../../web/tools/code/document.js'

const HELLO = fs.readFileSync(new URL('../../../../games/hello-lantern.lantern', import.meta.url), 'utf8')
const cartWith = (code) => `lantern cart v1\ntitle: Test\n\n== code ==\n${code}\n`

test('a clean build has no markers and reports its sizes', () => {
  const result = buildCart(HELLO)
  assert.equal(result.ok, true)
  assert.deepEqual(codeMarkers(result).filter((m) => m.severity === 'error'), [])
  const sizes = buildSizes(result)
  assert.equal(sizes.code, result.rom.code.length)
  assert.ok(sizes.code > 0)
  assert.equal(sizes.codeLimit, 65536)
  assert.ok(sizes.ram >= sizes.data)
  assert.equal(buildSizes({ ok: false, errors: [] }), null)
  assert.equal(buildSizes(null), null)
})

test('compile errors become markers on their code line and column', () => {
  const code = 'fn draw() {\n  clear(0)\n  nosuch(1)\n}'
  const result = buildCart(cartWith(code))
  assert.equal(result.ok, false)
  const lines = code.split('\n')
  const markers = codeMarkers(result, (line) => lines[line - 1])
  assert.ok(markers.length >= 1)
  const m = markers[0]
  assert.equal(m.severity, 'error')
  assert.equal(m.line, 3)
  assert.equal(m.col, 3)
  assert.equal(m.length, 'nosuch'.length)
  assert.match(m.code, /^E_/)
  assert.match(m.message, /nosuch/)
})

test('warnings come after errors; cart problems outside the code are left to other tools', () => {
  const result = {
    ok: false,
    errors: [
      { stage: 'compile', code: 'E_B', message: 'b', line: 9, col: 1 },
      { stage: 'compile', code: 'E_A', message: 'a', line: 2, col: 5 },
      { stage: 'cart', section: 'map', code: 'E_CART', message: 'bad map', line: 40, col: 1 },
      { stage: 'cart', section: 'code', code: 'E_CART', message: 'code line 7 (== x ==) would be read as a section line', line: 30, col: 1 },
    ],
    warnings: [{ stage: 'compile', code: 'W_X', message: 'w', line: 1, col: 1 }],
  }
  const markers = codeMarkers(result)
  assert.deepEqual(markers.map((m) => [m.severity, m.line, m.code]), [
    ['error', 2, 'E_A'],
    ['error', 7, 'E_CART'],
    ['error', 9, 'E_B'],
    ['warning', 1, 'W_X'],
  ])
  const byLine = markersByLine([...markers, { severity: 'warning', line: 2, col: 1, length: 1, code: 'W', message: '' }])
  assert.equal(byLine.get(2)[0].severity, 'error')
  assert.equal(byLine.get(2).length, 2)
})

test('markers follow the text through edits until the next build', () => {
  const doc = new CodeDocument('a\nb\nbad\nc')
  const markers = [{ severity: 'error', line: 3, col: 1, length: 3, code: 'E', message: 'm' }]
  const offsets = markers.map((m) => doc.offsetOf(m.line - 1, m.col - 1))
  // Two lines go in above: the marker moves down by two.
  const change = doc.setText('a\nnew\nnew\nb\nbad\nc')
  const moved = moveMarkers(markers, offsets, change, (o) => doc.positionOf(o))
  assert.equal(moved[0].line, 5)
  assert.equal(moved[0].col, 1)
  // An edit after the marker leaves it alone (and the array too).
  const offsets2 = moved.map((m) => doc.offsetOf(m.line - 1, m.col - 1))
  const later = doc.setText(doc.text + '\nmore')
  assert.equal(moveMarkers(moved, offsets2, later, (o) => doc.positionOf(o))[0].line, 5)
  assert.equal(mapOffset(5, { start: 2, endBefore: 4, endAfter: 3 }), 4)
  assert.equal(mapOffset(3, { start: 2, endBefore: 4, endAfter: 3 }), 2)
  assert.equal(mapOffset(1, { start: 2, endBefore: 4, endAfter: 3 }), 1)
})

test('formatBytes', () => {
  assert.equal(formatBytes(0), '0 B')
  assert.equal(formatBytes(1234), '1,234 B')
  assert.equal(formatBytes(20480), '20.0 KB')
})

test('completion offers built-ins with their signatures, and declared names', () => {
  const spr = completions('spr')
  assert.equal(spr[0].name, 'sprite')
  assert.equal(spr[0].kind, 'builtin')
  assert.match(spr[0].detail, /^sprite\(/)
  const btn = completions('BTN')
  assert.ok(btn.length >= 4 && btn.every((c) => c.kind === 'constant'))
  assert.match(btn[0].detail, /^const BTN_/)
  const mine = completions('spa', { declared: ['spawn', 'sparks'] })
  assert.deepEqual(mine.slice(0, 2).map((c) => c.name), ['spawn', 'sparks'])
  assert.deepEqual(completions(''), [])
  // Nothing to complete when the word is already whole and alone.
  assert.ok(!completions('clear').some((c) => c.name === 'clear'))
  assert.match(signatureOf('clear'), /^clear\(/)
  assert.equal(signatureOf('nosuch'), null)
  assert.match(signatureOf('int'), /^int\(x\)/)
})

test('declaredNames reads the program\'s own names', () => {
  const names = declaredNames(['const MAX = 4', 'struct Spark { x: fix }', 'var sparks: Spark[MAX]', 'fn spawn() {', '  let s = 1', '  /* fn hidden', '  */', '}'])
  assert.deepEqual(names, ['MAX', 'Spark', 'sparks', 'spawn', 's'])
})
