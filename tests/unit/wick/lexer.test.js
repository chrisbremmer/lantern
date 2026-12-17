// Unit tests for the Wick lexer (src/wick/lexer.js): tokens, literals, positions,
// the newline rule of docs/spec/04-wick.md §1, and lexical errors.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lex, KEYWORDS } from '../../../src/wick/lexer.js'

/** Tokens as compact strings: "kw:fn", "id:x", "int:5", "nl", "nl;" … (eof left out). */
function toks(src) {
  const { tokens } = lex(src)
  assert.equal(tokens[tokens.length - 1].t, 'eof', 'the last token is always eof')
  return tokens.slice(0, -1).map((t) => {
    if (t.t === 'nl') return t.v === ';' ? 'nl;' : 'nl'
    return `${t.t}:${t.v}`
  })
}

/** Just the token values, with NL for a significant newline. */
function words(src) {
  return lex(src)
    .tokens.slice(0, -1)
    .map((t) => (t.t === 'nl' ? (t.v === ';' ? ';' : 'NL') : String(t.v)))
    .join(' ')
}

function errorsOf(src) {
  return lex(src).errors.map((e) => `${e.code}@${e.line}:${e.col}`)
}

test('identifiers, keywords and operators', () => {
  assert.deepEqual(toks('fn foo_1(_x: int) -> fix'), [
    'kw:fn', 'id:foo_1', 'op:(', 'id:_x', 'op::', 'kw:int', 'op:)', 'op:->', 'kw:fix',
  ])
  assert.deepEqual(lex('abc').errors, [])
})

test('every keyword is reserved, and near-misses are identifiers', () => {
  const all = 'const var struct fn let if else while loop for in step break continue return true false nil int fix bool byte str ref'.split(' ')
  assert.equal(KEYWORDS.size, all.length)
  for (const k of all) {
    assert.deepEqual(toks(k), [`kw:${k}`])
    assert.deepEqual(toks(k + 'x'), [`id:${k}x`])
    assert.deepEqual(toks(k.toUpperCase()), [`id:${k.toUpperCase()}`], 'keywords are case-sensitive')
  }
})

test('operators use maximal munch', () => {
  const ops = '+ - * / % & | ^ ~ << >> == != < <= > >= && || ! = += -= *= /= %= &= |= ^= <<= >>= ( ) [ ] { } , : . .. ->'.split(' ')
  for (const op of ops) assert.deepEqual(toks(`a ${op} b`).slice(1, 2), [`op:${op}`], op)
  assert.deepEqual(toks('a<<=b>>=c'), ['id:a', 'op:<<=', 'id:b', 'op:>>=', 'id:c'])
  assert.deepEqual(toks('a<=b>=c'), ['id:a', 'op:<=', 'id:b', 'op:>=', 'id:c'])
  assert.deepEqual(toks('a&&b||!c'), ['id:a', 'op:&&', 'id:b', 'op:||', 'op:!', 'id:c'])
  assert.deepEqual(toks('a->b-c>d'), ['id:a', 'op:->', 'id:b', 'op:-', 'id:c', 'op:>', 'id:d'])
  assert.deepEqual(toks('x-=-1'), ['id:x', 'op:-=', 'op:-', 'int:1'])
})

test('integer literals: decimal, hex, binary, underscores, wrapping', () => {
  assert.deepEqual(toks('0 7 123 1_000 0xFF 0xff 0x1_0 0b1010 0b1111_0000'), [
    'int:0', 'int:7', 'int:123', 'int:1000', 'int:255', 'int:255', 'int:16', 'int:10', 'int:240',
  ])
  assert.deepEqual(toks('2147483647 2147483648 4294967295 0xFFFFFFFF 0x80000000'), [
    'int:2147483647', 'int:-2147483648', 'int:-1', 'int:-1', 'int:-2147483648',
  ])
  assert.deepEqual(toks('007'), ['int:7'])
})

test('fix literals carry the raw 16.16 value, rounded to nearest', () => {
  assert.deepEqual(toks('1.5 0.25 0.0 2.0 32767.5 0.1 0.00001 1_0.5'), [
    'fix:98304', 'fix:16384', 'fix:0', 'fix:131072', `fix:${32767.5 * 65536}`, 'fix:6554', 'fix:1', 'fix:688128',
  ])
  // 0.000007 * 65536 = 0.46 rounds down to 0; 0.000008 * 65536 = 0.52 rounds up to 1
  assert.deepEqual(toks('0.000007 0.000008'), ['fix:0', 'fix:1'])
  // just below 32768 rounds to the largest fix rather than wrapping negative
  assert.deepEqual(toks('32767.99999999'), ['fix:2147483647'])
})

test('fix literals are rounded from their decimal digits, not from a double', () => {
  // 04-wick.md §1: "Raw value is `round(value × 65536)`."
  // 0.00000762939453125 is exactly 0.5 / 65536: the tie rounds up, anything below it down,
  // however close (as a double the second literal is indistinguishable from the tie).
  assert.deepEqual(toks('0.00000762939453125'), ['fix:1'])
  assert.deepEqual(toks('0.0000076293945312499999999999'), ['fix:0'])
  assert.deepEqual(toks('0.00000762939453125000000000000000000000000001'), ['fix:1'])
  assert.deepEqual(toks('0.0000076293945312500000000000000000000000000'), ['fix:1'])
  assert.deepEqual(toks('1.00002288818359374999999999999999999999999999'), ['fix:65537'])
  assert.deepEqual(toks('1.00002288818359375'), ['fix:65538'])
  // long tails and leading zeros change nothing
  assert.deepEqual(toks(`0.5${'0'.repeat(500)}`), ['fix:32768'])
  assert.deepEqual(toks(`0.${'3'.repeat(500)}`), ['fix:21845'])
  assert.deepEqual(toks('00032767.5'), [`fix:${32767.5 * 65536}`])
  // "A value of 32768 or more is an `E_CONST` error."
  assert.deepEqual(errorsOf('32767.9999999999999999999999999999999999'), [])
  assert.deepEqual(errorsOf('32768.0'), ['E_CONST@1:1'])
  assert.deepEqual(errorsOf('0032768.0'), ['E_CONST@1:1'])
  assert.deepEqual(errorsOf(`${'9'.repeat(400)}.0`), ['E_CONST@1:1'])
})

test('a dot only makes a fix literal when digits follow it', () => {
  assert.deepEqual(toks('0..5'), ['int:0', 'op:..', 'int:5'])
  assert.deepEqual(toks('1.5..2'), ['fix:98304', 'op:..', 'int:2'])
  assert.deepEqual(toks('a.b'), ['id:a', 'op:.', 'id:b'])
  assert.deepEqual(toks('3.x'), ['int:3', 'op:.', 'id:x'])
  assert.deepEqual(toks('1.5.2'), ['fix:98304', 'op:.', 'int:2'])
})

test('character literals are ints', () => {
  assert.deepEqual(toks(`'A' 'z' ' ' '0' '"'`), ['int:65', 'int:122', 'int:32', 'int:48', 'int:34'])
  assert.deepEqual(toks(String.raw`'\n' '\t' '\\' '\"' '\''`), ['int:10', 'int:9', 'int:92', 'int:34', 'int:39'])
  assert.equal(lex(`'A'`).tokens[0].char, true)
})

test('string literals are decoded', () => {
  const { tokens, errors } = lex(String.raw`"hi" "" "a\"b" "tab\there" "line\nbreak" "back\\slash" "it's" "q\'q"`)
  assert.deepEqual(errors, [])
  assert.deepEqual(
    tokens.slice(0, -1).map((t) => t.v),
    ['hi', '', 'a"b', 'tab\there', 'line\nbreak', 'back\\slash', "it's", "q'q"]
  )
  assert.ok(tokens.slice(0, -1).every((t) => t.t === 'str'))
  // comment markers inside a string are just text
  assert.deepEqual(lex('"a // b /* c"').tokens[0].v, 'a // b /* c')
})

test('comments are skipped', () => {
  assert.deepEqual(toks('a // comment with "quotes" and /* stuff\nb'), ['id:a', 'nl', 'id:b'])
  assert.deepEqual(toks('a /* inline */ b'), ['id:a', 'id:b'])
  assert.deepEqual(toks('a /* not /* nested */ b'), ['id:a', 'id:b'])
  assert.deepEqual(toks('a /**/ b'), ['id:a', 'id:b'])
  assert.deepEqual(toks('// only a comment'), [])
  // characters outside ASCII are tolerated inside comments
  assert.deepEqual(lex('a // caf\u00e9 \u2014 ok\n/* \u00a9 */ b').errors, [])
})

test('positions are 1-based lines and columns', () => {
  const { tokens } = lex('fn a()\n  let x = 12\n\n\tx += "s"')
  const at = (v) => {
    const t = tokens.find((k) => k.v === v)
    return [t.line, t.col]
  }
  assert.deepEqual(at('fn'), [1, 1])
  assert.deepEqual(at('a'), [1, 4])
  assert.deepEqual(at('let'), [2, 3])
  assert.deepEqual(at(12), [2, 11])
  assert.deepEqual(at('+='), [4, 4])
  assert.deepEqual(at('s'), [4, 7])
  const eof = tokens[tokens.length - 1]
  assert.deepEqual([eof.t, eof.line, eof.col], ['eof', 4, 10])
})

test('carriage returns and a leading byte-order mark are whitespace', () => {
  assert.deepEqual(toks('a\r\nb\r\n'), ['id:a', 'nl', 'id:b', 'nl'])
  assert.deepEqual(lex('\uFEFFfn').errors, [])
  assert.deepEqual(toks('\uFEFFfn'), ['kw:fn'])
})

// --- the newline rule ------------------------------------------------------

test('a newline ends a statement; blank lines collapse; ; always separates', () => {
  assert.equal(words('a\nb'), 'a NL b')
  assert.equal(words('a\n\n\n  \n// c\n\nb'), 'a NL b')
  assert.equal(words('a; b'), 'a ; b')
  assert.equal(words('a;\nb'), 'a ; NL b')
  assert.equal(words('a;;b'), 'a ; ; b')
})

test('newlines inside ( ) and [ ] are ignored', () => {
  assert.equal(words('f(\n1,\n2\n)\ng'), 'f ( 1 , 2 ) NL g')
  assert.equal(words('a[\n1\n]\nb'), 'a [ 1 ] NL b')
  assert.equal(words('f(a[\n(\n1\n)\n]\n)\nb'), 'f ( a [ ( 1 ) ] ) NL b')
  // … but a ; is never ignored
  assert.equal(words('f(1;\n2)'), 'f ( 1 ; 2 )')
})

test('newlines inside { } are significant even when the braces sit inside parentheses', () => {
  assert.equal(words('{\na\nb\n}'), '{ a NL b NL }')
  assert.equal(words('( {\na\nb\n}'), '( { a NL b NL }')
})

test('a newline after a binary or assignment operator is ignored', () => {
  const ops = '+ - * / % & | ^ << >> == != < <= > >= && || = += -= *= /= %= &= |= ^= <<= >>='.split(' ')
  for (const op of ops) assert.equal(words(`a ${op}\n\n b`), `a ${op} b`, op)
})

test('a newline after , ( [ { : -> .. else in step is ignored', () => {
  assert.equal(words('a,\nb'), 'a , b')
  assert.equal(words('f(\nb)'), 'f ( b )')
  assert.equal(words('a[\nb]'), 'a [ b ]')
  assert.equal(words('{\nb'), '{ b')
  assert.equal(words('x:\nint'), 'x : int')
  assert.equal(words('f() ->\nint'), 'f ( ) -> int')
  assert.equal(words('0..\n5'), '0 .. 5')
  assert.equal(words('else\n{'), 'else {')
  assert.equal(words('for i in\n0..5 step\n2'), 'for i in 0 .. 5 step 2')
})

test('a newline after other tokens stays significant', () => {
  assert.equal(words('!\nb'), '! NL b')
  assert.equal(words('~\nb'), '~ NL b')
  assert.equal(words('a.\nb'), 'a . NL b')
  assert.equal(words('a\n.b'), 'a NL . b')
  assert.equal(words('a\n+ b'), 'a NL + b')
  assert.equal(words(')\nb'), ') NL b')
  assert.equal(words(']\nb'), '] NL b')
  assert.equal(words('}\nb'), '} NL b')
  assert.equal(words('return\nb'), 'return NL b')
  assert.equal(words('break\ncontinue\n'), 'break NL continue NL')
  assert.equal(words('if\nx'), 'if NL x')
})

test('newlines before else are ignored, through blank lines and comments', () => {
  assert.equal(words('}\nelse {'), '} else {')
  assert.equal(words('}\n\n  // why\n /* and */ \n else {'), '} else {')
  // a ; is not a newline, so it still separates
  assert.equal(words('};\nelse {'), '} ; else {')
  assert.equal(words('}\n;else'), '} NL ; else')
})

test('a block comment that spans lines separates statements like a newline', () => {
  assert.equal(words('a /* one\n two */ b'), 'a NL b')
  assert.equal(words('a /* one line */ b'), 'a b')
  assert.equal(words('f(a /* x\n y */ , b)'), 'f ( a , b )')
})

test('a statement keyword inside open parentheses restores newlines (recovery)', () => {
  // the ( is never closed; without recovery every later newline would be swallowed
  assert.equal(words('f(1\nlet x = 2\ny'), 'f ( 1 NL let x = 2 NL y')
  assert.equal(words('a[1\nreturn\nb'), 'a [ 1 NL return NL b')
})

test('a closing brace forgets brackets left open inside the block', () => {
  assert.equal(words('{ f(1 }\na\nb'), '{ f ( 1 } NL a NL b')
})

// --- errors ----------------------------------------------------------------

test('lexical errors have codes, positions and still produce tokens', () => {
  assert.deepEqual(errorsOf('let x = 1 @ 2'), ['E_SYNTAX@1:11'])
  assert.deepEqual(toks('let x = 1 @ 2'), ['kw:let', 'id:x', 'op:=', 'int:1', 'int:2'])
  assert.deepEqual(errorsOf('a\n  "abc'), ['E_SYNTAX@2:3'])
  assert.deepEqual(errorsOf('a /* open'), ['E_SYNTAX@1:3'])
  assert.deepEqual(errorsOf(`''`), ['E_SYNTAX@1:1'])
  assert.deepEqual(errorsOf(`'ab'`), ['E_SYNTAX@1:1'])
  assert.deepEqual(errorsOf(`'a`), ['E_SYNTAX@1:1'])
  assert.deepEqual(errorsOf(`'`), ['E_SYNTAX@1:1'])
  assert.deepEqual(errorsOf(String.raw`"a\qb"`), ['E_SYNTAX@1:3'])
  assert.deepEqual(errorsOf('"tab\there"'), ['E_SYNTAX@1:5'])
  assert.deepEqual(errorsOf('"caf\u00e9"'), ['E_SYNTAX@1:5'])
  assert.deepEqual(errorsOf('0x'), ['E_SYNTAX@1:1'])
  assert.deepEqual(errorsOf('0b2'), ['E_SYNTAX@1:1'])
  assert.deepEqual(errorsOf('12abc'), ['E_SYNTAX@1:1'])
  assert.deepEqual(errorsOf('1_'), ['E_SYNTAX@1:1'])
  assert.deepEqual(errorsOf('1__0'), ['E_SYNTAX@1:1'])
  assert.deepEqual(errorsOf('0XFF'), ['E_SYNTAX@1:1'])
})

test('out-of-range literals are E_CONST', () => {
  assert.deepEqual(errorsOf('4294967296'), ['E_CONST@1:1'])
  assert.deepEqual(errorsOf('0x100000000'), ['E_CONST@1:1'])
  assert.deepEqual(errorsOf('99999999999999999999999999'), ['E_CONST@1:1'])
  assert.deepEqual(errorsOf('32768.0'), ['E_CONST@1:1'])
  assert.deepEqual(errorsOf('x = 40000.5'), ['E_CONST@1:5'])
  assert.deepEqual(errorsOf('4294967295 32767.99'), [])
})

test('a run of unknown characters is reported once', () => {
  assert.deepEqual(errorsOf('a $$$ b # c'), ['E_SYNTAX@1:3', 'E_SYNTAX@1:9'])
})

test('an unterminated string stops at the end of its line', () => {
  const { tokens, errors } = lex('a = "oops\nb = 2')
  assert.equal(errors.length, 1)
  assert.deepEqual(
    tokens.slice(0, -1).map((t) => t.t),
    ['id', 'op', 'str', 'nl', 'id', 'op', 'int']
  )
})

test('lines with lexical errors are reported in badLines', () => {
  const r = lex('ok\n@\nok\n"open')
  assert.deepEqual([...r.badLines].sort(), [2, 4])
})

test('the lexer accepts anything without throwing', () => {
  for (const src of ['', '\n', '\u0000', "'", '"', '/*', '\\', '0x', '..', '\'\\', '"\\', undefined, null, 42]) {
    const r = lex(src)
    assert.equal(r.tokens[r.tokens.length - 1].t, 'eof')
  }
})
