// A tokeniser for Wick source, for colouring and for the editor's own commands
// (bracket matching, comment toggling). No DOM.
//
// It is not the compiler's lexer (src/wick/lexer.js): that one reports errors and
// decodes values, this one works a line at a time on text that is half typed, never
// throws, never gives up, and says where every token starts and ends. The words it
// knows (keywords, built-in functions and constants) come from the compiler's own
// tables, so the colours cannot drift from the language.
//
//   const { tokens, inComment } = tokenizeLine('let x = 0x1F // hi', false)
//   tokens → [{ start: 0, end: 3, type: 'keyword' }, { start: 4, end: 5, type: 'ident' }, …]
//
// `inComment` carries an open /* block comment */ from one line to the next.

import { KEYWORDS } from '../../../src/wick/lexer.js'
import { BUILTIN_FUNCTIONS, INTRINSIC_NAMES, BUILTIN_CONSTANTS } from '../../../src/wick/builtins.js'

/**
 * What a token is; also the suffix of its CSS class (`code-t-keyword`).
 *
 * comment · keyword (const var fn let if …) · type (int fix bool byte str ref) ·
 * atom (true false nil) · number · string · char · builtin (a built-in function being
 * called) · constant (a built-in constant) · def (the name after fn/struct/const/var) ·
 * typename (a struct name where a type is expected) · call (a function being called) ·
 * ident · op · punct (, : ; .) · bracket ( ) [ ] { } · error (a character or number
 * that cannot be Wick)
 *
 * @typedef {'comment' | 'keyword' | 'type' | 'atom' | 'number' | 'string' | 'char' | 'builtin' | 'constant' | 'def' | 'typename' | 'call' | 'ident' | 'op' | 'punct' | 'bracket' | 'error'} TokenType
 *
 * @typedef {object} Token
 * @property {number} start  offset in the line of the first character
 * @property {number} end    offset just past the last character
 * @property {TokenType} type
 * @property {boolean} [open]  a string, character or block comment that is not closed on this line
 */

export const TOKEN_TYPES = Object.freeze([
  'comment', 'keyword', 'type', 'atom', 'number', 'string', 'char', 'builtin', 'constant', 'def', 'typename', 'call', 'ident', 'op', 'punct', 'bracket', 'error',
])

const TYPE_WORDS = new Set(['int', 'fix', 'bool', 'byte', 'str', 'ref'])
const ATOM_WORDS = new Set(['true', 'false', 'nil'])
/** After one of these the next identifier is a name being declared. */
const DECLARES = new Set(['fn', 'struct', 'const', 'var', 'let', 'for'])

/** Longest first, so that `<<=` is one token (the list of 04-wick.md §1). */
const OPERATORS = [
  '<<=', '>>=',
  '<<', '>>', '==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '..', '->',
  '+', '-', '*', '/', '%', '&', '|', '^', '~', '<', '>', '!', '=',
]
const BRACKETS = '()[]{}'
const PUNCTUATION = ',:;.'

// Character classes by char code: faster than regular expressions in the inner loop.
const isDigit = (c) => c >= 48 && c <= 57
const isIdentStart = (c) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 95
const isIdentPart = (c) => isIdentStart(c) || isDigit(c)
const isSpace = (c) => c === 32 || c === 9 || c === 13

/** Is `name` a Wick keyword (reserved everywhere)? */
export function isKeyword(name) {
  return KEYWORDS.has(name)
}

/** Is `name` a built-in function (`clear`, `print`, …) or a cast (`int`, `bits`, …)? */
export function isBuiltinFunction(name) {
  return BUILTIN_FUNCTIONS.has(name) || INTRINSIC_NAMES.has(name)
}

/** Is `name` a built-in constant (`BTN_A`, `SCREEN_W`, …)? */
export function isBuiltinConstant(name) {
  return BUILTIN_CONSTANTS.has(name)
}

/**
 * End of a quoted literal that starts at `i` (the opening quote): the offset just past
 * the closing quote, or −1 when the line ends first. A backslash takes the next
 * character with it.
 */
function quotedEnd(text, i, quote) {
  const n = text.length
  let j = i + 1
  while (j < n) {
    const c = text.charCodeAt(j)
    if (c === 92) {
      j += 2
      continue
    }
    if (c === quote) return j + 1
    j++
  }
  return -1
}

/** A whole number or fix literal as the compiler's lexer accepts it (04-wick.md §1). */
const NUMBER = /^(?:0x[0-9a-fA-F]+(?:_[0-9a-fA-F]+)*|0b[01]+(?:_[01]+)*|[0-9]+(?:_[0-9]+)*(?:\.[0-9]+(?:_[0-9]+)*)?)$/

/**
 * End of the number that starts at `i`, and whether it is well formed.
 * `0..4` is the int 0 followed by `..`; `1.5` is one fix; `12abc`, `0x` and `1_` are
 * errors, and the letters glued to them belong to the same token.
 */
function numberEnd(text, i) {
  const n = text.length
  let j = i
  let decimal = true
  let dotted = false
  while (j < n) {
    const c = text.charCodeAt(j)
    if (isDigit(c) || c === 95) {
      j++
    } else if (isIdentStart(c)) {
      decimal = false
      j++
    } else if (c === 46 && decimal && !dotted && j + 1 < n && isDigit(text.charCodeAt(j + 1))) {
      // A fraction needs a digit after the dot; otherwise the dot is the range operator.
      dotted = true
      j++
    } else break
  }
  return { end: j, ok: NUMBER.test(text.slice(i, j)) }
}

/** The next character that is not a space, from `i`; 0 at the end of the line. */
function nextCode(text, i) {
  const n = text.length
  while (i < n && isSpace(text.charCodeAt(i))) i++
  return i < n ? text.charCodeAt(i) : 0
}

/**
 * Tokenise one line.
 *
 * @param {string} text  the line, without its line break
 * @param {boolean} [inComment]  true when the line starts inside a block comment
 * @returns {{ tokens: Token[], inComment: boolean }}  `inComment`: the next line starts inside a block comment
 */
export function tokenizeLine(text, inComment = false) {
  /** @type {Token[]} */
  const tokens = []
  const n = text.length
  let i = 0
  /** The last word or symbol seen, to tell a declared name from a use. */
  let previous = ''

  if (inComment) {
    const close = text.indexOf('*/')
    if (close < 0) {
      if (n > 0) tokens.push({ start: 0, end: n, type: 'comment', open: true })
      return { tokens, inComment: true }
    }
    tokens.push({ start: 0, end: close + 2, type: 'comment' })
    i = close + 2
  }

  while (i < n) {
    const c = text.charCodeAt(i)
    if (isSpace(c)) {
      i++
      continue
    }

    // Comments
    if (c === 47 && i + 1 < n) {
      const d = text.charCodeAt(i + 1)
      if (d === 47) {
        tokens.push({ start: i, end: n, type: 'comment' })
        return { tokens, inComment: false }
      }
      if (d === 42) {
        const close = text.indexOf('*/', i + 2)
        if (close < 0) {
          tokens.push({ start: i, end: n, type: 'comment', open: true })
          return { tokens, inComment: true }
        }
        tokens.push({ start: i, end: close + 2, type: 'comment' })
        i = close + 2
        continue
      }
    }

    // Words
    if (isIdentStart(c)) {
      let j = i + 1
      while (j < n && isIdentPart(text.charCodeAt(j))) j++
      const word = text.slice(i, j)
      /** @type {TokenType} */
      let type
      const calls = nextCode(text, j) === 40
      if (ATOM_WORDS.has(word)) type = 'atom'
      else if (TYPE_WORDS.has(word)) type = 'type'
      else if (KEYWORDS.has(word)) type = 'keyword'
      else if (DECLARES.has(previous)) type = 'def'
      else if (previous === ':' || previous === '->' || previous === 'ref') type = 'typename'
      else if (calls) type = isBuiltinFunction(word) ? 'builtin' : 'call'
      else if (BUILTIN_CONSTANTS.has(word)) type = 'constant'
      else type = 'ident'
      tokens.push({ start: i, end: j, type })
      previous = word
      i = j
      continue
    }

    // Numbers
    if (isDigit(c)) {
      const { end, ok } = numberEnd(text, i)
      tokens.push({ start: i, end, type: ok ? 'number' : 'error' })
      previous = '0'
      i = end
      continue
    }

    // Strings and characters
    if (c === 34 || c === 39) {
      const end = quotedEnd(text, i, c)
      const type = c === 34 ? 'string' : 'char'
      if (end < 0) tokens.push({ start: i, end: n, type, open: true })
      else tokens.push({ start: i, end, type })
      previous = '"'
      i = end < 0 ? n : end
      continue
    }

    const ch = text[i]
    if (BRACKETS.includes(ch)) {
      tokens.push({ start: i, end: i + 1, type: 'bracket' })
      previous = ch
      i++
      continue
    }

    let matched = ''
    for (const op of OPERATORS) {
      if (text.startsWith(op, i)) {
        matched = op
        break
      }
    }
    if (matched) {
      tokens.push({ start: i, end: i + matched.length, type: 'op' })
      previous = matched
      i += matched.length
      continue
    }

    if (PUNCTUATION.includes(ch)) {
      tokens.push({ start: i, end: i + 1, type: 'punct' })
      previous = ch
      i++
      continue
    }

    // Anything else cannot appear in Wick outside a string or a comment. A run of
    // such characters is one token (and a surrogate pair stays whole).
    let j = i + 1
    while (j < n) {
      const d = text.charCodeAt(j)
      if (d < 127 && d !== 35 && d !== 36 && d !== 63 && d !== 64 && d !== 92 && d !== 96) break
      j++
    }
    tokens.push({ start: i, end: j, type: 'error' })
    previous = '?'
    i = j
  }
  return { tokens, inComment: false }
}

/**
 * Tokenise a whole text. Handy for tests and small jobs; the editor itself keeps a
 * line index (document.js) and only re-reads the lines that changed.
 *
 * @param {string} source
 * @returns {{ line: number, tokens: Token[] }[]}  one entry per line, `line` 0-based
 */
export function tokenize(source) {
  const lines = String(source ?? '').split('\n')
  const out = []
  let inComment = false
  for (let line = 0; line < lines.length; line++) {
    const result = tokenizeLine(lines[line], inComment)
    out.push({ line, tokens: result.tokens })
    inComment = result.inComment
  }
  return out
}

/**
 * Does a block comment that is open at the start of the line (or not) stay open at
 * its end? The same answer as `tokenizeLine(text, inComment).inComment`, without
 * building the tokens.
 *
 * @param {string} text
 * @param {boolean} inComment
 * @returns {boolean}
 */
export function endsInComment(text, inComment) {
  // The common case by far: nothing on the line can open or close a comment.
  if (!inComment && text.indexOf('/*') < 0) return false
  if (inComment && text.indexOf('*/') < 0) return true
  return tokenizeLine(text, inComment).inComment
}
