// Syntax colouring for the manual's code blocks: Wick source and cart text.
// No DOM: a highlighter returns spans of text with a kind; the renderer makes elements.
//
// The word lists come from src/spec/isa.js, so a new built-in is coloured as soon as it
// is in the table. The keyword list is docs/spec/04-wick.md §1.

import { SYSCALLS, INTRINSICS, BUILTIN_CONSTS } from '../../../src/spec/isa.js'

/**
 * @typedef {'plain' | 'comment' | 'keyword' | 'type' | 'number' | 'string' | 'builtin'
 *   | 'const' | 'call' | 'op' | 'section' | 'key' | 'pixel'} SpanKind
 * @typedef {{ kind: SpanKind, text: string, color?: number }} Span
 */

export const WICK_KEYWORDS = Object.freeze(['const', 'var', 'struct', 'fn', 'let', 'if', 'else', 'while', 'loop', 'for', 'in', 'step', 'break', 'continue', 'return', 'true', 'false', 'nil', 'ref'])
export const WICK_TYPES = Object.freeze(['int', 'fix', 'bool', 'byte', 'str'])

const KEYWORDS = new Set(WICK_KEYWORDS)
const TYPES = new Set(WICK_TYPES)
const BUILTINS = new Set([...SYSCALLS.map((s) => s.surface ?? s.name), ...INTRINSICS.map((i) => i.name)])
const CONSTS = new Set(Object.keys(BUILTIN_CONSTS))

const TOKEN = new RegExp(
  [
    '(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?(?:\\*\\/|$))', // 1 comment
    '("(?:[^"\\\\\\n]|\\\\.)*"?|\'(?:[^\'\\\\\\n]|\\\\.)\'?)', // 2 string or character
    '(0[xX][0-9a-fA-F_]+|0[bB][01_]+|\\d[\\d_]*(?:\\.\\d+)?)', // 3 number
    '([A-Za-z_][A-Za-z0-9_]*)', // 4 word
    '(->|\\.\\.|<<=|>>=|[-+*/%&|^]=|==|!=|<=|>=|&&|\\|\\||<<|>>|[-+*/%&|^~!<>=])', // 5 operator
  ].join('|'),
  'g'
)

/**
 * Colour Wick source.
 * @param {string} source
 * @returns {Span[]} spans whose texts join back into `source`
 */
export function highlightWick(source) {
  /** @type {Span[]} */
  const spans = []
  let last = 0
  const push = (kind, text) => {
    if (text === '') return
    const top = spans[spans.length - 1]
    if (top && top.kind === kind && kind === 'plain') top.text += text
    else spans.push({ kind, text })
  }
  TOKEN.lastIndex = 0
  let m
  while ((m = TOKEN.exec(source)) !== null) {
    if (m.index > last) push('plain', source.slice(last, m.index))
    last = TOKEN.lastIndex
    if (m[1] !== undefined) push('comment', m[1])
    else if (m[2] !== undefined) push('string', m[2])
    else if (m[3] !== undefined) push('number', m[3])
    else if (m[5] !== undefined) push('op', m[5])
    else {
      const word = m[4]
      const called = /^\s*\(/.test(source.slice(last, last + 8))
      // int(…) and fix(…) are casts when called and types otherwise.
      if (TYPES.has(word)) push(called ? 'builtin' : 'type', word)
      else if (KEYWORDS.has(word)) push('keyword', word)
      else if (CONSTS.has(word)) push('const', word)
      else if (called && BUILTINS.has(word)) push('builtin', word)
      else if (called) push('call', word)
      else if (/^[A-Z][A-Z0-9_]*$/.test(word) && word.length > 1) push('const', word)
      else push('plain', word)
    }
  }
  if (last < source.length) push('plain', source.slice(last))
  return spans
}

const SECTION_LINE = /^== ([a-z]+) ==$/
const HEX_DIGIT = /^[0-9a-fA-F]$/

/**
 * Colour cart text (docs/spec/06-cart.md §1): the header, the section lines, Wick in
 * the code section, and each sprite pixel in its own palette colour.
 * @param {string} source
 * @returns {Span[]} spans whose texts join back into `source`
 */
export function highlightCart(source) {
  /** @type {Span[]} */
  const spans = []
  const lines = source.split('\n')
  let section = 'header'
  /** @type {string[]} */
  let code = []
  const flushCode = () => {
    if (code.length === 0) return
    spans.push(...highlightWick(code.join('\n') + '\n'))
    code = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const nl = i < lines.length - 1 ? '\n' : ''
    const trimmed = line.trim()
    const start = SECTION_LINE.exec(trimmed)
    if (start) {
      flushCode()
      section = start[1]
      spans.push({ kind: 'section', text: line + nl })
      continue
    }
    if (section === 'code') {
      code.push(line)
      continue
    }
    if (trimmed.startsWith(';')) {
      spans.push({ kind: 'comment', text: line + nl })
    } else if (section === 'header') {
      const colon = line.indexOf(':')
      if (i === 0 || colon < 0) spans.push({ kind: i === 0 ? 'keyword' : 'plain', text: line + nl })
      else spans.push({ kind: 'key', text: line.slice(0, colon + 1) }, { kind: 'plain', text: line.slice(colon + 1) + nl })
    } else if (trimmed.startsWith('#') || trimmed.startsWith('@')) {
      spans.push({ kind: 'keyword', text: line + nl })
    } else if (section === 'sprites') {
      for (const ch of line) {
        if (ch === '.') spans.push({ kind: 'pixel', text: ch, color: 0 })
        else if (HEX_DIGIT.test(ch)) spans.push({ kind: 'pixel', text: ch, color: parseInt(ch, 16) })
        else spans.push({ kind: 'plain', text: ch })
      }
      if (nl) spans.push({ kind: 'plain', text: nl })
    } else if (section === 'patterns') {
      const note = /^(\s*)([A-G][-#][1-8])(.*)$/.exec(line)
      if (note) spans.push({ kind: 'plain', text: note[1] }, { kind: 'number', text: note[2] }, { kind: 'plain', text: note[3] + nl })
      else spans.push({ kind: trimmed === '...' ? 'comment' : 'plain', text: line + nl })
    } else if (/^\s*\d+:/.test(line)) {
      const colon = line.indexOf(':')
      spans.push({ kind: 'key', text: line.slice(0, colon + 1) }, { kind: 'plain', text: line.slice(colon + 1) + nl })
    } else {
      spans.push({ kind: 'plain', text: line + nl })
    }
  }
  if (code.length > 0) {
    // The last line of the source carries no newline of its own.
    const tail = highlightWick(code.join('\n'))
    spans.push(...tail)
  }
  return spans
}

/**
 * Colour a code block by its language. Unknown languages come back as one plain span.
 * @param {string} lang  'wick', 'cart', 'lantern' (a piece of cart text) or anything else
 * @param {string} source
 * @returns {Span[]}
 */
export function highlight(lang, source) {
  if (lang === 'wick') return highlightWick(source)
  if (lang === 'cart') return highlightCart(source)
  if (lang === 'lantern') {
    // A piece of a cart that starts at a section line: colour it as that section.
    const spans = highlightCart('lantern cart v1\n' + source)
    spans.shift()
    return spans
  }
  return [{ kind: 'plain', text: source }]
}

/**
 * Split spans into lines, so that a renderer can mark single lines.
 * @param {Span[]} spans
 * @returns {Span[][]}
 */
export function spansByLine(spans) {
  /** @type {Span[][]} */
  const lines = [[]]
  for (const span of spans) {
    const parts = span.text.split('\n')
    parts.forEach((part, index) => {
      if (index > 0) lines.push([])
      if (part !== '') lines[lines.length - 1].push({ ...span, text: part })
    })
  }
  return lines
}
