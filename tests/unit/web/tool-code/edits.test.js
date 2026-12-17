// The editor's text commands. Selections are written into the text with markers so the
// tests read like the editor: `[` and `]` around a selection, `|` for a caret.

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyEdit,
  indentSelection,
  outdentSelection,
  newline,
  typeCloser,
  toggleComment,
  matchBracket,
  findAll,
  replaceAll,
  nextMatch,
  previousMatch,
  visualColumn,
  columnAtVisual,
  visualWidth,
  selectedLines,
  wordBefore,
} from '../../../../web/tools/code/edits.js'
import { CodeDocument } from '../../../../web/tools/code/document.js'

/** 'ab|c' → { text: 'abc', start: 2, end: 2 }; 'a[bc]' → start 1, end 3. */
function parse(marked) {
  const caret = marked.indexOf('|')
  if (caret >= 0) return { text: marked.replace('|', ''), start: caret, end: caret }
  const start = marked.indexOf('[')
  const end = marked.indexOf(']') - 1
  return { text: marked.replace('[', '').replace(']', ''), start, end }
}

/** The text after an edit, with its selection marked the same way. */
function show(text, edit) {
  if (!edit) return null
  const out = applyEdit(text, edit)
  if (edit.selStart === edit.selEnd) return out.slice(0, edit.selStart) + '|' + out.slice(edit.selStart)
  return out.slice(0, edit.selStart) + '[' + out.slice(edit.selStart, edit.selEnd) + ']' + out.slice(edit.selEnd)
}

function run(command, marked, ...rest) {
  const { text, start, end } = parse(marked)
  return show(text, command(text, start, end, ...rest))
}

test('Tab at a caret inserts an indent; inside one line it replaces the selection', () => {
  assert.equal(run(indentSelection, 'fn x() {\n|clear()\n}'), 'fn x() {\n  |clear()\n}')
  assert.equal(run(indentSelection, 'a[bc]d'), 'a  |d')
})

test('Tab over several lines indents each non-blank line and keeps the selection on them', () => {
  assert.equal(run(indentSelection, '[a\n\nb\n]c'), '[  a\n\n  b\n]c')
  assert.equal(run(indentSelection, 'x[a\nb]c'), '  x[a\n  b]c')
})

test('Shift-Tab takes one indent off each line, never more than there is', () => {
  assert.equal(run(outdentSelection, '    a|b'), '  a|b')
  assert.equal(run(outdentSelection, '[  a\n b\nc]'), '[a\nb\nc]')
  assert.equal(run(outdentSelection, '\tx|'), 'x|')
  assert.equal(run(outdentSelection, 'none|'), null)
  // A caret inside the indent that is removed lands at the line start.
  assert.equal(run(outdentSelection, ' | x'), '|x')
})

test('Enter keeps the indent, adds one after an opening bracket, splits {}', () => {
  assert.equal(run(newline, '  x = 1|'), '  x = 1\n  |')
  assert.equal(run(newline, 'fn a() {|'), 'fn a() {\n  |')
  assert.equal(run(newline, '  if x {|}'), '  if x {\n    |\n  }')
  assert.equal(run(newline, 'f(|)'), 'f(\n  |\n)')
  // An opening bracket inside a comment or string is not a block.
  assert.equal(run(newline, '  x // {|'), '  x // {\n  |')
  // A caret inside the indent does not double it.
  assert.equal(run(newline, '  |  x'), '  \n  |x')
  // A selection is replaced.
  assert.equal(run(newline, '  a[bc]d'), '  a\n  |d')
})

test('a closing bracket typed on an empty indented line lines up with its opener', () => {
  assert.equal(run(typeCloser, 'fn a() {\n  x()\n  |', '}'), 'fn a() {\n  x()\n}|')
  assert.equal(run(typeCloser, '  if a {\n    b()\n    |', '}'), '  if a {\n    b()\n  }|')
  // Without an opener it gives up one indent.
  assert.equal(run(typeCloser, '    |', '}'), '  }|')
  // Not on a line that has other text, and not for other characters.
  assert.equal(run(typeCloser, '  x|', '}'), null)
  assert.equal(run(typeCloser, '  |', 'x'), null)
  // A bracket in a comment is not the opener.
  assert.equal(run(typeCloser, 'fn a() {\n  // {\n  |', '}'), 'fn a() {\n  // {\n}|')
})

test('mod+/ comments out lines at their common indent, and back', () => {
  assert.equal(run(toggleComment, '  a|\n  b'), '  // a|\n  b')
  assert.equal(run(toggleComment, '[  a\n\n    b\n]c'), '[  // a\n\n  //   b\n]c')
  assert.equal(run(toggleComment, '[  // a\n\n  //   b]'), '[  a\n\n    b]')
  // Mixed lines: comment them all.
  assert.equal(run(toggleComment, '[// a\nb]'), '[// // a\n// b]')
  // "//x" without a space comes off too.
  assert.equal(run(toggleComment, '//x|'), 'x|')
  assert.equal(run(toggleComment, '  |  '), null)
})

test('matchBracket pairs brackets and skips those in strings and comments', () => {
  const doc = new CodeDocument('fn a() {\n  print("}", 1) // )\n  if x { y() }\n}')
  const open = doc.text.indexOf('{')
  assert.deepEqual(matchBracket(doc, open), { at: open, match: doc.text.length - 1 })
  // The caret just after a bracket finds it too.
  assert.deepEqual(matchBracket(doc, doc.text.length), { at: doc.text.length - 1, match: open })
  const call = doc.text.indexOf('print(') + 5
  assert.deepEqual(matchBracket(doc, call), { at: call, match: doc.text.indexOf(', 1)') + 3 })
  assert.deepEqual(matchBracket(doc, 4), { at: 4, match: 5 }) // "a|()": the '(' after the caret
  assert.equal(matchBracket(doc, 1), null)
  const lone = new CodeDocument('f(()')
  assert.deepEqual(matchBracket(lone, 1), { at: 1, match: -1 })
})

test('findAll: plain, case, whole word, regular expressions and bad patterns', () => {
  const text = 'Spark spark sparks SPARK'
  assert.deepEqual(findAll(text, 'spark').matches, [[0, 5], [6, 11], [12, 17], [19, 24]])
  assert.deepEqual(findAll(text, 'spark', { caseSensitive: true }).matches, [[6, 11], [12, 17]])
  assert.deepEqual(findAll(text, 'spark', { wholeWord: true }).matches, [[0, 5], [6, 11], [19, 24]])
  assert.deepEqual(findAll('a.b axb', 'a.b').matches, [[0, 3]])
  assert.deepEqual(findAll('a1 b22', '[0-9]+', { regex: true }).matches, [[1, 2], [4, 6]])
  const bad = findAll('x', '(', { regex: true })
  assert.deepEqual(bad.matches, [])
  assert.match(bad.error, /regular expression/)
  assert.deepEqual(findAll('abc', '').matches, [])
  assert.deepEqual(findAll('ab', '^|b', { regex: true }).matches, [[1, 2]])
  const capped = findAll('aaaa', 'a', { limit: 2 })
  assert.equal(capped.capped, true)
  assert.equal(capped.matches.length, 2)
})

test('replaceAll, with regex groups', () => {
  assert.deepEqual(replaceAll('x = x + 1', 'x', 'y'), { text: 'y = y + 1', count: 2 })
  assert.deepEqual(replaceAll('f(1) f(22)', 'f\\((\\d+)\\)', 'g($1)', { regex: true }), { text: 'g(1) g(22)', count: 2 })
  assert.deepEqual(replaceAll('abc', 'z', 'y'), { text: 'abc', count: 0 })
  // A literal replacement keeps its dollar signs.
  assert.deepEqual(replaceAll('a', 'a', '$&$&'), { text: '$&$&', count: 1 })
})

test('next and previous match wrap round', () => {
  const m = [[2, 3], [5, 6], [9, 10]]
  assert.equal(nextMatch(m, 0), 0)
  assert.equal(nextMatch(m, 3), 1)
  assert.equal(nextMatch(m, 10), 0)
  assert.equal(previousMatch(m, 5), 0)
  assert.equal(previousMatch(m, 6), 1)
  assert.equal(previousMatch(m, 2), 2)
  assert.equal(previousMatch(m, 0), 2)
  assert.equal(nextMatch([], 0), -1)
  assert.equal(previousMatch([], 0), -1)
})

test('visual columns expand tabs to the next stop', () => {
  assert.equal(visualColumn('\tx', 1), 4)
  assert.equal(visualColumn('ab\tx', 3), 4)
  assert.equal(visualColumn('abcd\tx', 5), 8)
  assert.equal(visualWidth('\t\tx'), 9)
  assert.equal(visualWidth('plain'), 5)
  assert.equal(columnAtVisual('\tx', 4), 1)
  assert.equal(columnAtVisual('\tx', 1), 0)
  assert.equal(columnAtVisual('ab', 9), 2)
})

test('selectedLines leaves out a line the selection only touches at its start', () => {
  assert.deepEqual(selectedLines('ab\ncd\nef', 1, 6), { from: 0, to: 5 })
  assert.deepEqual(selectedLines('ab\ncd\nef', 1, 7), { from: 0, to: 8 })
  assert.deepEqual(selectedLines('ab\ncd', 4, 4), { from: 3, to: 5 })
})

test('wordBefore finds the identifier being typed', () => {
  assert.deepEqual(wordBefore('x = spr', 7), { start: 4, word: 'spr' })
  assert.deepEqual(wordBefore('x = 12a', 7), { start: 7, word: '' })
  assert.deepEqual(wordBefore('f(', 2), { start: 2, word: '' })
})
