// The Code tool takes Wick's keywords from the compiler's lexer, so highlighting and
// completion cannot fall behind the language again (as they once did with `nil`).

import test from 'node:test'
import assert from 'node:assert/strict'
import { KEYWORDS } from '../../../../src/wick/lexer.js'
import { tokenizeLine, isKeyword } from '../../../../web/tools/code/tokenize.js'
import { completions } from '../../../../web/tools/code/complete.js'

test('nil is a Wick keyword, highlighted as an atom and offered by completion', () => {
  assert.ok(KEYWORDS.has('nil'), 'src/wick/lexer.js lists nil (docs/spec/04-wick.md)')
  assert.ok(isKeyword('nil'))
  const [token] = tokenizeLine('nil').tokens
  assert.equal(token.type, 'atom')
  assert.ok(completions('ni', { limit: 100 }).some((c) => c.name === 'nil'), 'typing "ni" offers nil')
})

test('every keyword of the lexer is highlighted as a keyword, type or atom', () => {
  for (const word of KEYWORDS) {
    const { tokens } = tokenizeLine(word)
    assert.equal(tokens.length, 1, `"${word}" is one token`)
    assert.ok(['keyword', 'type', 'atom'].includes(tokens[0].type), `"${word}" is highlighted as a ${tokens[0].type}`)
  }
})

test('every keyword of the lexer can be completed', () => {
  for (const word of KEYWORDS) {
    const offered = completions(word.slice(0, 1), { limit: 1000 }).map((c) => c.name)
    assert.ok(offered.includes(word), `typing "${word[0]}" offers "${word}"`)
  }
})
