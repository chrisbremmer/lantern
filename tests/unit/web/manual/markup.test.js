// The manual's markup parser and its syntax colouring.

import test from 'node:test'
import assert from 'node:assert/strict'
import { parseMarkup, parseInline, parseFenceInfo, inlineText, slugOf, blockText, MarkupError } from '../../../../web/views/manual/markup.js'
import { highlight, highlightWick, highlightCart, spansByLine, WICK_KEYWORDS, WICK_TYPES } from '../../../../web/views/manual/highlight.js'
import { SYSCALLS, BUILTIN_CONSTS } from '../../../../src/spec/isa.js'
import { manual } from './helpers.js'

test('blocks: headings, paragraphs, lists, tables, code, callouts, directives', () => {
  const blocks = parseMarkup(
    ['# Title', '', 'One line', 'and another.', '', '## Part two ##', '- first', '  continued', '- second', '', '1. one', '2. two', '', '| A | B |', '|---|---|', '| `a|b` | c \\| d |', '| only |', '', '```wick try title="Two words" ticks=9', 'fn draw() { }', '', '```', ':::tip', 'Inside.', ':::', '{{step 3}}'].join('\n')
  )
  assert.deepEqual(blocks.map((b) => b.type), ['heading', 'para', 'heading', 'list', 'list', 'table', 'code', 'callout', 'directive'])
  assert.equal(blocks[0].level, 1)
  assert.equal(inlineText(blocks[1].inline), 'One line and another.')
  assert.equal(blocks[2].text, 'Part two')
  assert.deepEqual(blocks[3].items.map(inlineText), ['first continued', 'second'])
  assert.equal(blocks[3].ordered, false)
  assert.equal(blocks[4].ordered, true)
  assert.deepEqual(blocks[5].head.map(inlineText), ['A', 'B'])
  assert.deepEqual(blocks[5].rows[0].map(inlineText), ['a|b', 'c | d'])
  assert.deepEqual(blocks[5].rows[1].map(inlineText), ['only', ''])
  assert.deepEqual(blocks[6], { type: 'code', lang: 'wick', flags: { try: true, title: 'Two words', ticks: '9' }, text: 'fn draw() { }\n', line: 19 })
  assert.equal(blocks[7].kind, 'tip')
  assert.equal(blocks[7].blocks[0].type, 'para')
  assert.deepEqual([blocks[8].name, blocks[8].args], ['step', ['3']])
})

test('line numbers point at the source', () => {
  const blocks = parseMarkup('# T\n\npara\n\n:::note\n\n```text\nx\n```\n:::\n')
  assert.deepEqual(blocks.map((b) => b.line), [1, 3, 5])
  assert.equal(blocks[2].blocks[0].line, 7)
})

test('inline: code, strong, emphasis, links, keys, escapes', () => {
  assert.deepEqual(parseInline('a `b*c` **d** *e* [f `g`](h-i) [[mod+z]] \\*j\\*'), [
    { t: 'text', v: 'a ' },
    { t: 'code', v: 'b*c' },
    { t: 'text', v: ' ' },
    { t: 'strong', c: [{ t: 'text', v: 'd' }] },
    { t: 'text', v: ' ' },
    { t: 'em', c: [{ t: 'text', v: 'e' }] },
    { t: 'text', v: ' ' },
    { t: 'link', href: 'h-i', c: [{ t: 'text', v: 'f ' }, { t: 'code', v: 'g' }] },
    { t: 'text', v: ' ' },
    { t: 'kbd', v: 'mod+z' },
    { t: 'text', v: ' *j*' },
  ])
  assert.equal(inlineText(parseInline('2 * 3 * 4 and a[0] and [not a link]')), '2 * 3 * 4 and a[0] and [not a link]')
  assert.equal(inlineText(parseInline('`sparks[i]` and `&enemies[i]`')), 'sparks[i] and &enemies[i]')
  assert.deepEqual(parseInline('[the `a[i]` form](wick-arrays)')[0].href, 'wick-arrays')
})

test('malformed markup is refused with its line', () => {
  assert.throws(() => parseMarkup('# T\n\n```wick\nnever closed'), (e) => e instanceof MarkupError && e.line === 3)
  assert.throws(() => parseMarkup(':::danger\nx\n:::'), /unknown callout/)
  assert.throws(() => parseMarkup(':::note\nx'), /never closed/)
})

test('fence info, slugs and block text', () => {
  assert.deepEqual(parseFenceInfo(''), { lang: 'text', flags: {} })
  assert.deepEqual(parseFenceInfo('wick error=E_TYPE keys="0:- 5:A"'), { lang: 'wick', flags: { error: 'E_TYPE', keys: '0:- 5:A' } })
  assert.equal(slugOf('The frame loop (60 Hz)'), 'the-frame-loop-60-hz')
  assert.equal(slugOf('!!!'), 'section')
  assert.ok(slugOf('a very long heading that goes on and on and on for ever').length <= 36)
  assert.equal(blockText(parseMarkup('| a | b |\n|---|---|\n| `c` | d |')[0]), 'a b\nc d')
})

test('Wick colouring: every token kind, and nothing lost', () => {
  const source = '// note\nconst MAX = 0x10\nvar name: str = "a \\"b\\""\nfn area(w: int) -> fix { return fix(w) * 1.5 + rnd(BTN_A) + mine(1) }\n/* block */ let c = \'x\''
  const spans = highlightWick(source)
  assert.equal(spans.map((s) => s.text).join(''), source)
  const kind = (text) => spans.find((s) => s.text === text)?.kind
  assert.equal(kind('// note'), 'comment')
  assert.equal(kind('/* block */'), 'comment')
  assert.equal(kind('const'), 'keyword')
  assert.equal(kind('MAX'), 'const')
  assert.equal(kind('0x10'), 'number')
  assert.equal(kind('1.5'), 'number')
  assert.equal(kind('"a \\"b\\""'), 'string')
  assert.equal(kind("'x'"), 'string')
  assert.equal(kind('str'), 'type')
  assert.equal(kind('int'), 'type')
  assert.equal(kind('fix'), 'type', 'the first fix is the result type')
  assert.equal(spans.filter((s) => s.text === 'fix').map((s) => s.kind).join(), 'type,builtin', 'fix( is the cast')
  assert.equal(kind('rnd'), 'builtin')
  assert.equal(kind('BTN_A'), 'const')
  assert.equal(kind('area'), 'call')
  assert.equal(kind('mine'), 'call')
  assert.equal(kind('->'), 'op')
  assert.equal(kind('return'), 'keyword')
})

test('Wick colouring knows the language of the specification', () => {
  // docs/spec/04-wick.md §1
  const spec = 'const var struct fn let if else while loop for in step break continue return true false nil int fix bool byte str ref'.split(' ')
  assert.deepEqual([...WICK_KEYWORDS, ...WICK_TYPES].sort(), spec.sort())
  for (const sys of SYSCALLS) {
    const name = sys.surface ?? sys.name
    assert.equal(highlightWick(`${name}(1)`)[0].kind, 'builtin', `${name} is coloured as a built-in`)
  }
  for (const name of Object.keys(BUILTIN_CONSTS)) assert.equal(highlightWick(name)[0].kind, 'const')
  // A variable named like a built-in is not a call.
  assert.equal(highlightWick('let tile = 3').find((s) => s.text.includes('tile')).kind, 'plain')
})

test('cart colouring: sections, header, code and pixels', () => {
  const cart = 'lantern cart v1\ntitle: T\n\n== code ==\nfn draw() { clear(1) }\n== sprites ==\n; note\n# 1\n.6f.\n== flags ==\n1: 01'
  const spans = highlightCart(cart)
  assert.equal(spans.map((s) => s.text).join(''), cart)
  assert.equal(spans.find((s) => s.text.startsWith('== code'))?.kind, 'section')
  assert.equal(spans.find((s) => s.text === 'title:')?.kind, 'key')
  assert.equal(spans.find((s) => s.text === 'clear')?.kind, 'builtin')
  assert.equal(spans.find((s) => s.text.startsWith('; note'))?.kind, 'comment')
  assert.deepEqual(spans.filter((s) => s.kind === 'pixel').map((s) => s.color), [0, 6, 15, 0])
  const piece = highlight('lantern', '== sprites ==\n# 2\n12')
  assert.equal(piece.map((s) => s.text).join(''), '== sprites ==\n# 2\n12')
  assert.equal(highlight('text', 'x')[0].kind, 'plain')
})

test('colouring never loses or adds a character, on every example of the manual', () => {
  for (const example of manual().examples) {
    const { lang, text } = example.block
    assert.equal(highlight(lang, text).map((s) => s.text).join(''), text, example.label)
    assert.equal(spansByLine(highlight(lang, text)).length, text.split('\n').length, `${example.label}: one row of spans per line`)
  }
})
