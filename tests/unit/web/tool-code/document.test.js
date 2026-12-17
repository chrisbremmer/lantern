// CodeDocument: the line index, positions, what changed, and token caching.

import test from 'node:test'
import assert from 'node:assert/strict'
import { CodeDocument, diffText, countBreaks } from '../../../../web/tools/code/document.js'

test('lines, starts and positions', () => {
  const doc = new CodeDocument('fn draw() {\n  clear(1)\n}')
  assert.equal(doc.lineCount, 3)
  assert.equal(doc.line(1), '  clear(1)')
  assert.equal(doc.lineStart(1), 12)
  assert.equal(doc.lineEnd(1), 22)
  assert.deepEqual(doc.positionOf(14), { line: 1, col: 2 })
  assert.deepEqual(doc.positionOf(0), { line: 0, col: 0 })
  assert.deepEqual(doc.positionOf(999), { line: 2, col: 1 })
  assert.equal(doc.offsetOf(1, 2), 14)
  assert.equal(doc.offsetOf(9, 0), 23)
  assert.equal(doc.offsetOf(1, 99), 22)
  assert.equal(doc.line(7), '')
})

test('an empty text has one empty line', () => {
  const doc = new CodeDocument('')
  assert.equal(doc.lineCount, 1)
  assert.deepEqual(doc.positionOf(0), { line: 0, col: 0 })
  assert.deepEqual(doc.tokens(0), [])
})

test('setText reports the smallest change and the first line that differs', () => {
  const doc = new CodeDocument('a\nb\nc')
  const change = doc.setText('a\nbX\nc')
  assert.deepEqual(change, { start: 3, endBefore: 3, endAfter: 4, firstLine: 1, linesBefore: 3, linesAfter: 3 })
  assert.equal(doc.setText('a\nbX\nc'), null)
  const lines = doc.setText('a\nbX\nnew\nc')
  assert.equal(lines.linesAfter, 4)
  // "new\n" goes in at the start of the third line.
  assert.equal(lines.firstLine, 2)
})

test('diffText uses the caret to pick among equal answers', () => {
  // Typing an 'l' after "hel" in "hello": without a hint the change is found at the end of the run.
  assert.deepEqual(diffText('hello', 'helllo'), { start: 4, endBefore: 4, endAfter: 5 })
  assert.deepEqual(diffText('hello', 'helllo', 3), { start: 2, endBefore: 2, endAfter: 3 })
  assert.equal(diffText('same', 'same'), null)
  // A deletion slides left too: taking out "\n  " before another "\n  ".
  assert.deepEqual(diffText('a\n  \n  b', 'a\n  b'), { start: 4, endBefore: 7, endAfter: 4 })
  assert.deepEqual(diffText('a\n  \n  b', 'a\n  b', 0), { start: 1, endBefore: 4, endAfter: 1 })
  // A replacement only slides when both sides allow it.
  assert.deepEqual(diffText('xaay', 'xaby', 0), { start: 2, endBefore: 3, endAfter: 3 })
  assert.equal(countBreaks('a\nb\nc'), 2)
  assert.equal(countBreaks('a\nb\nc', 2), 1)
})

test('block comment state is carried across lines and updated by edits', () => {
  const doc = new CodeDocument('x\n/* open\ninside\n*/ y\nz')
  assert.equal(doc.startsInComment(2), true)
  assert.equal(doc.startsInComment(3), true)
  assert.equal(doc.startsInComment(4), false)
  assert.equal(doc.tokens(2)[0].type, 'comment')
  assert.deepEqual(doc.tokens(3).map((t) => t.type), ['comment', 'ident'])
  doc.setText('x\n// open\ninside\n*/ y\nz')
  assert.equal(doc.startsInComment(2), false)
  assert.deepEqual(doc.tokens(2).map((t) => t.type), ['ident'])
})

test('tokenAt finds the token under a column', () => {
  const doc = new CodeDocument('let speed = 2')
  assert.equal(doc.tokenAt(0, 5).type, 'def')
  assert.equal(doc.tokenAt(0, 3), null)
})

test('a 3,000-line program is indexed quickly and an edit re-indexes quickly', () => {
  const lines = []
  for (let i = 0; i < 3000; i++) lines.push(`  let v${i} = sprite(${i} % 256, x + ${i}, y) // line ${i}`)
  const text = lines.join('\n')
  const doc = new CodeDocument(text)
  for (let i = 0; i < 60; i++) doc.tokens(i)
  const t0 = performance.now()
  for (let k = 0; k < 50; k++) {
    const at = 1500 * 50 + k
    doc.setText(doc.text.slice(0, at) + 'x' + doc.text.slice(at), at + 1)
    for (let i = 1480; i < 1520; i++) doc.tokens(i)
  }
  const per = (performance.now() - t0) / 50
  assert.ok(per < 8, `one keystroke took ${per.toFixed(2)} ms to index`)
})
