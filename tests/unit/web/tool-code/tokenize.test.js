// The Code tool's tokeniser: every kind of token, half-typed input, block comments
// across lines, and that it never throws and always covers the text it was given.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tokenizeLine, tokenize, endsInComment, TOKEN_TYPES } from '../../../../web/tools/code/tokenize.js'

/** [text, type] pairs of a line, for readable assertions. */
function kinds(line, inComment = false) {
  return tokenizeLine(line, inComment).tokens.map((t) => [line.slice(t.start, t.end), t.type])
}

test('keywords, types, atoms, declarations and calls', () => {
  assert.deepEqual(kinds('fn spawn(x: fix) -> int {'), [
    ['fn', 'keyword'],
    ['spawn', 'def'],
    ['(', 'bracket'],
    ['x', 'ident'],
    [':', 'punct'],
    ['fix', 'type'],
    [')', 'bracket'],
    ['->', 'op'],
    ['int', 'type'],
    ['{', 'bracket'],
  ])
  assert.deepEqual(kinds('let ok = true && s.alive != nil'), [
    ['let', 'keyword'],
    ['ok', 'def'],
    ['=', 'op'],
    ['true', 'atom'],
    ['&&', 'op'],
    ['s', 'ident'],
    ['.', 'punct'],
    ['alive', 'ident'],
    ['!=', 'op'],
    ['nil', 'atom'],
  ])
  assert.deepEqual(kinds('sprite (n, x, y)  helper(1)'), [
    ['sprite', 'builtin'],
    ['(', 'bracket'],
    ['n', 'ident'],
    [',', 'punct'],
    ['x', 'ident'],
    [',', 'punct'],
    ['y', 'ident'],
    [')', 'bracket'],
    ['helper', 'call'],
    ['(', 'bracket'],
    ['1', 'number'],
    [')', 'bracket'],
  ])
})

test('struct names in type positions and built-in constants', () => {
  assert.deepEqual(kinds('var sparks: Spark[MAX]'), [
    ['var', 'keyword'],
    ['sparks', 'def'],
    [':', 'punct'],
    ['Spark', 'typename'],
    ['[', 'bracket'],
    ['MAX', 'ident'],
    [']', 'bracket'],
  ])
  const t = kinds('if pressed(BTN_A) { x = SCREEN_W }')
  assert.deepEqual(t.find(([text]) => text === 'BTN_A'), ['BTN_A', 'constant'])
  assert.deepEqual(t.find(([text]) => text === 'pressed'), ['pressed', 'builtin'])
})

test('numbers: decimal, hex, binary, fix, underscores, ranges and mistakes', () => {
  assert.deepEqual(kinds('1_000 0xFF 0b1010 1.5 0.25'), [
    ['1_000', 'number'],
    ['0xFF', 'number'],
    ['0b1010', 'number'],
    ['1.5', 'number'],
    ['0.25', 'number'],
  ])
  assert.deepEqual(kinds('0..MAX'), [
    ['0', 'number'],
    ['..', 'op'],
    ['MAX', 'ident'],
  ])
  assert.deepEqual(kinds('12abc 0x 1_'), [
    ['12abc', 'error'],
    ['0x', 'error'],
    ['1_', 'error'],
  ])
})

test('strings and characters, closed and open, with escapes', () => {
  assert.deepEqual(kinds('print("a \\"b\\"", 1)'), [
    ['print', 'builtin'],
    ['(', 'bracket'],
    ['"a \\"b\\""', 'string'],
    [',', 'punct'],
    ['1', 'number'],
    [')', 'bracket'],
  ])
  const open = tokenizeLine('print("unfinished').tokens
  assert.equal(open.at(-1).type, 'string')
  assert.equal(open.at(-1).open, true)
  assert.equal(open.at(-1).end, 'print("unfinished'.length)
  assert.deepEqual(kinds("'A' '\\n'"), [
    ["'A'", 'char'],
    ["'\\n'", 'char'],
  ])
})

test('comments: line, block on one line, and block across lines', () => {
  assert.deepEqual(kinds('x = 1 // note /* not a block'), [
    ['x', 'ident'],
    ['=', 'op'],
    ['1', 'number'],
    ['// note /* not a block', 'comment'],
  ])
  assert.deepEqual(kinds('a /* b */ c'), [
    ['a', 'ident'],
    ['/* b */', 'comment'],
    ['c', 'ident'],
  ])
  const first = tokenizeLine('x = 1 /* starts', false)
  assert.equal(first.inComment, true)
  const middle = tokenizeLine('  still inside', true)
  assert.deepEqual(middle.tokens, [{ start: 0, end: 14, type: 'comment', open: true }])
  assert.equal(middle.inComment, true)
  const last = tokenizeLine('ends */ y', true)
  assert.equal(last.inComment, false)
  assert.deepEqual(last.tokens.map((t) => t.type), ['comment', 'ident'])
  assert.equal(endsInComment('x /* y', false), true)
  assert.equal(endsInComment('*/', true), false)
  assert.equal(endsInComment('plain', false), false)
  assert.equal(endsInComment('plain', true), true)
})

test('operators are read longest first', () => {
  assert.deepEqual(
    kinds('a <<= 1 >>= b << c >= d').filter(([, type]) => type === 'op').map(([text]) => text),
    ['<<=', '>>=', '<<', '>=']
  )
})

test('characters that cannot be Wick are errors, one token per run', () => {
  assert.deepEqual(kinds('x @# y'), [
    ['x', 'ident'],
    ['@#', 'error'],
    ['y', 'ident'],
  ])
  assert.deepEqual(kinds('é'), [['é', 'error']])
})

test('half-typed and hostile input never throws and tokens stay ordered and inside the line', () => {
  const samples = ['', ' ', '"', "'", '/*', '*/', '//', '0x', '1.', '..', '-> ->', 'fn (', '"\\', "'\\'", '\t\tfn\tx', '/* a */ /* b', 'a"b\'c/*d']
  // Plus some random garbage from a fixed seed (no Math.random: same every run).
  let seed = 12345
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
  const alphabet = 'ab_09 \t"\'/*.(){}[]<>=!&|+-x\\é,;:#'
  for (let i = 0; i < 400; i++) {
    let s = ''
    const n = Math.floor(rand() * 30)
    for (let j = 0; j < n; j++) s += alphabet[Math.floor(rand() * alphabet.length)]
    samples.push(s)
  }
  for (const text of samples) {
    for (const inComment of [false, true]) {
      const { tokens } = tokenizeLine(text, inComment)
      let at = 0
      for (const t of tokens) {
        assert.ok(t.start >= at, `tokens overlap in ${JSON.stringify(text)}`)
        assert.ok(t.end > t.start, `empty token in ${JSON.stringify(text)}`)
        assert.ok(t.end <= text.length)
        assert.ok(TOKEN_TYPES.includes(t.type))
        // Only spaces and tabs may lie between tokens.
        assert.match(text.slice(at, t.start), /^[ \t\r]*$/, `text skipped in ${JSON.stringify(text)}`)
        at = t.end
      }
      assert.match(text.slice(at), /^[ \t\r]*$/, `text skipped at the end of ${JSON.stringify(text)}`)
    }
  }
})

test('the whole library game tokenises without errors', () => {
  const cart = fs.readFileSync(new URL('../../../../games/hello-lantern.lantern', import.meta.url), 'utf8')
  const code = cart.slice(cart.indexOf('== code ==') + 11, cart.indexOf('\n== ', cart.indexOf('== code ==') + 11))
  const lines = tokenize(code)
  assert.equal(lines.length, code.split('\n').length)
  const errors = lines.flatMap(({ line, tokens }) => tokens.filter((t) => t.type === 'error').map((t) => `${line + 1}:${t.start + 1}`))
  assert.deepEqual(errors, [])
})
