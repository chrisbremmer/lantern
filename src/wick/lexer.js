// Wick lexer: source text → tokens, including the newline rule of
// docs/spec/04-wick.md §1. Never throws; problems are returned as diagnostics.

/**
 * @typedef {{ code: string, message: string, line: number, col: number }} Diagnostic
 *
 * @typedef {object} Token
 * @property {'int'|'fix'|'str'|'id'|'kw'|'op'|'nl'|'eof'} t  token class
 * @property {string|number} v  identifier/keyword/operator text, decoded string, or raw number
 * @property {number} line  1-based
 * @property {number} col   1-based
 * @property {boolean} [char]  an `int` token that was written as a character literal
 * @property {string} [text]   source spelling of a number
 */

export const KEYWORDS = new Set([
  'const', 'var', 'struct', 'fn', 'let', 'if', 'else', 'while', 'loop', 'for', 'in',
  'step', 'break', 'continue', 'return', 'true', 'false', 'nil', 'int', 'fix', 'bool',
  'byte', 'str', 'ref',
])

export const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='])

const BINARY_OPS = new Set([
  '+', '-', '*', '/', '%', '&', '|', '^', '<<', '>>', '==', '!=', '<', '<=', '>', '>=', '&&', '||',
])

/** Operators and punctuation, longest first so that maximal munch works. */
const OPERATORS = [
  '<<=', '>>=',
  '<<', '>>', '==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '..', '->',
  '+', '-', '*', '/', '%', '&', '|', '^', '~', '<', '>', '!', '=', '(', ')', '[', ']', '{', '}', ',', ':', '.',
]

/** A newline directly after one of these tokens does not end the statement. */
const CONTINUES_AFTER_OP = new Set([...BINARY_OPS, ...ASSIGN_OPS, ',', '(', '[', '{', ':', '->', '..'])
const CONTINUES_AFTER_KW = new Set(['else', 'in', 'step'])

/** Keywords that can only begin a statement or declaration, never sit inside ( ) or [ ]. */
const STATEMENT_KEYWORDS = new Set([
  'let', 'if', 'while', 'loop', 'for', 'break', 'continue', 'return', 'fn', 'var', 'const', 'struct',
])

const ESCAPES = { n: 10, t: 9, '\\': 92, '"': 34, "'": 39 }

const isDigit = (c) => c >= '0' && c <= '9'
const isHexDigit = (c) => isDigit(c) || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')
const isIdentStart = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_'
const isIdentPart = (c) => isIdentStart(c) || isDigit(c)

/** Show a character in a message: printable ones as themselves, the rest as a code. */
function showChar(c) {
  const code = c.charCodeAt(0)
  if (code >= 33 && code <= 126) return `'${c}'`
  if (code === 32) return 'a space'
  if (code === 9) return 'a tab'
  return `the character with code ${code}`
}

/**
 * Raw value of a fix literal written as "digits.digits" (underscores already removed).
 *
 * 04-wick.md §1: "Raw value is `round(value × 65536)`. A value of 32768 or more is an
 * `E_CONST` error." The rounding is done on the decimal digits themselves, not on a
 * double, so a literal a hair below a rounding tie is not pushed over it; a tie rounds
 * up. A value below 32768 whose raw value would round to 2^31 is the largest fix.
 *
 * @param {string} digits
 * @returns {number} the raw value, or -1 if the literal is 32768 or more
 */
function fixLiteralRaw(digits) {
  const dot = digits.indexOf('.')
  const whole = digits.slice(0, dot).replace(/^0+(?=\d)/, '')
  if (whole.length > 5 || Number(whole) >= 32768) return -1
  // Rounding ties are multiples of 2^-17, which have at most 17 decimal places, so 30
  // places and one more digit standing for "something non-zero follows" decide exactly.
  let frac = digits.slice(dot + 1)
  if (frac.length > 30) frac = frac.slice(0, 30) + (/[1-9]/.test(frac.slice(30)) ? '1' : '0')
  const scale = 10n ** BigInt(frac.length)
  const scaled = BigInt(whole + frac) * 65536n
  const raw = (scaled * 2n + scale) / (scale * 2n)
  return raw > 0x7fffffffn ? 0x7fffffff : Number(raw)
}

/**
 * Split Wick source into tokens.
 *
 * The result always ends with an `eof` token. Newlines that the language ignores are
 * already removed; the ones that remain (and every `;`) are `nl` tokens.
 *
 * @param {string} source
 * @returns {{ tokens: Token[], errors: Diagnostic[], badLines: Set<number> }}
 *   `badLines` holds the lines that have a lexical error, so that later stages can
 *   avoid piling follow-on errors onto them.
 */
export function lex(source) {
  const src = String(source ?? '')
  /** @type {Token[]} */
  const raw = []
  /** @type {Diagnostic[]} */
  const errors = []
  const n = src.length
  let i = 0
  let line = 1
  let lineStart = 0
  /** Open brackets not yet closed: '(' '[' '{'. Newlines are ignored inside ( and [. */
  const brackets = []
  /** Position of a newline swallowed inside ( ) or [ ] since the last token, if any. */
  let swallowedNl = null
  let lastBadChar = -2
  /** Lines on which the lexer reported a problem (the parser stays quiet about those). */
  const badLines = new Set()
  let unclosedComment = false

  const error = (code, message, l, c) => {
    errors.push({ code, message, line: l, col: c })
    badLines.add(l)
  }
  const push = (t, v, l, c, extra) => {
    raw.push({ t, v, line: l, col: c, ...extra })
    swallowedNl = null
  }
  const newline = () => {
    line++
    lineStart = i
  }
  const insideParens = () => {
    const top = brackets[brackets.length - 1]
    return top === '(' || top === '['
  }
  const pushNewline = (l, c) => {
    if (insideParens()) {
      swallowedNl = { line: l, col: c }
      return
    }
    const last = raw[raw.length - 1]
    if (last && last.t === 'nl' && last.v === '\n') return
    raw.push({ t: 'nl', v: '\n', line: l, col: c })
  }

  /** Read one (possibly escaped) character of a string or char literal. Returns its code or -1. */
  const readChar = (what) => {
    const c = src[i]
    const col = i - lineStart + 1
    if (c === '\\') {
      const e = src[i + 1]
      if (e !== undefined && Object.prototype.hasOwnProperty.call(ESCAPES, e)) {
        i += 2
        return ESCAPES[e]
      }
      error(
        'E_SYNTAX',
        e === undefined || e === '\n'
          ? `a backslash at the end of the line; the escapes are \\n \\t \\\\ \\" \\'`
          : `unknown escape '\\${e}' in ${what}; the escapes are \\n \\t \\\\ \\" \\'`,
        line,
        col
      )
      i += e === undefined || e === '\n' ? 1 : 2
      return -1
    }
    const code = c.charCodeAt(0)
    i++
    if (code < 32 || code > 126) {
      error(
        'E_SYNTAX',
        code === 9
          ? `a tab cannot appear in ${what}; write \\t instead`
          : `${showChar(c)} cannot appear in ${what}; only ASCII characters 32 to 126 are allowed`,
        line,
        col
      )
      return -1
    }
    return code
  }

  while (i < n) {
    const c = src[i]
    const col = i - lineStart + 1

    if (c === '\n') {
      i++
      pushNewline(line, col)
      newline()
      continue
    }
    if (c === ' ' || c === '\t' || c === '\r' || (i === 0 && c === '﻿')) {
      i++
      continue
    }

    // comments
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++
      continue
    }
    if (c === '/' && src[i + 1] === '*') {
      const startLine = line
      i += 2
      let closed = false
      let sawNewline = false
      while (i < n) {
        if (src[i] === '*' && src[i + 1] === '/') {
          i += 2
          closed = true
          break
        }
        if (src[i] === '\n') {
          i++
          newline()
          sawNewline = true
        } else i++
      }
      if (!closed) {
        error('E_SYNTAX', 'this block comment is never closed; add */ where it should end', startLine, col)
        unclosedComment = true
      } else if (sawNewline) {
        // A comment that spans lines separates statements like the newline it contains.
        pushNewline(line, i - lineStart)
      }
      continue
    }

    // numbers
    if (isDigit(c)) {
      const start = i
      let kind = 'dec'
      let digits = ''
      const readDigits = (ok) => {
        let out = ''
        while (i < n) {
          if (ok(src[i])) out += src[i++]
          else if (src[i] === '_' && i + 1 < n && ok(src[i + 1]) && out !== '') i++
          else break
        }
        return out
      }
      if (c === '0' && src[i + 1] === 'x') {
        kind = 'hex'
        i += 2
        digits = readDigits(isHexDigit)
      } else if (c === '0' && src[i + 1] === 'b') {
        kind = 'bin'
        i += 2
        digits = readDigits((d) => d === '0' || d === '1')
      } else {
        digits = readDigits(isDigit)
        if (src[i] === '.' && i + 1 < n && isDigit(src[i + 1])) {
          kind = 'fix'
          i++
          digits += '.' + readDigits(isDigit)
        }
      }
      // anything glued to the end of the number is a mistake: 12abc, 0x, 0b102, 1_
      let malformed = digits === ''
      if (i < n && isIdentPart(src[i])) {
        malformed = true
        while (i < n && isIdentPart(src[i])) i++
      }
      const text = src.slice(start, i)
      if (malformed) {
        const hint =
          kind === 'hex'
            ? 'a hex number is 0x followed by digits 0-9 and A-F'
            : kind === 'bin'
              ? 'a binary number is 0b followed by 0s and 1s'
              : 'a number may contain only digits (and _ between digits)'
        error('E_SYNTAX', `'${text}' is not a valid number; ${hint}`, line, col)
        push('int', 0, line, col, { text })
        continue
      }
      if (kind === 'fix') {
        const rawFix = fixLiteralRaw(digits)
        if (rawFix < 0) {
          error(
            'E_CONST',
            `the fix literal ${text} is too large; a fix holds values below 32768`,
            line,
            col
          )
        }
        push('fix', Math.max(rawFix, 0), line, col, { text })
      } else {
        const value = kind === 'dec' ? Number(digits) : parseInt(digits, kind === 'hex' ? 16 : 2)
        let v = 0
        if (!(value <= 0xffffffff)) {
          error(
            'E_CONST',
            `the integer literal ${text} is too large; the largest is 4294967295 (0xFFFFFFFF)`,
            line,
            col
          )
        } else v = value | 0
        push('int', v, line, col, { text })
      }
      continue
    }

    // identifiers and keywords
    if (isIdentStart(c)) {
      const start = i
      while (i < n && isIdentPart(src[i])) i++
      const word = src.slice(start, i)
      if (KEYWORDS.has(word)) {
        if (STATEMENT_KEYWORDS.has(word) && insideParens()) {
          // A statement keyword inside ( ) or [ ] means a bracket was never closed.
          // Forget the open brackets so that newlines count again and the parser can
          // report the missing bracket at the end of the offending line.
          const nl = swallowedNl
          while (insideParens()) brackets.pop()
          if (nl) raw.push({ t: 'nl', v: '\n', line: nl.line, col: nl.col })
        }
        push('kw', word, line, col)
      } else push('id', word, line, col)
      continue
    }

    // string literals
    if (c === '"') {
      i++
      let value = ''
      let closed = false
      while (i < n && src[i] !== '\n') {
        if (src[i] === '"') {
          i++
          closed = true
          break
        }
        const code = readChar('a string')
        if (code >= 0) value += String.fromCharCode(code)
      }
      if (!closed) {
        error(
          'E_SYNTAX',
          'this string is never closed; add a " before the end of the line (strings cannot span lines)',
          line,
          col
        )
        // whatever would have closed the brackets open on this line is inside the
        // runaway string, so let the newline end the statement
        while (insideParens()) brackets.pop()
      }
      push('str', value, line, col)
      continue
    }

    // character literals
    if (c === "'") {
      i++
      let value = 0
      if (i >= n || src[i] === '\n') {
        error('E_SYNTAX', `this character literal is never closed; write it like 'A'`, line, col)
      } else if (src[i] === "'") {
        i++
        error('E_SYNTAX', `empty character literal; put one character between the quotes, like 'A'`, line, col)
      } else {
        const code = readChar('a character literal')
        if (code >= 0) value = code
        if (src[i] === "'") i++
        else {
          // skip to the closing quote on this line, if there is one
          let j = i
          while (j < n && src[j] !== '\n' && src[j] !== "'") j++
          if (src[j] === "'") {
            error(
              'E_SYNTAX',
              `a character literal holds exactly one character; use a string "..." for text`,
              line,
              col
            )
            i = j + 1
          } else {
            error('E_SYNTAX', `this character literal is never closed; write it like 'A'`, line, col)
          }
        }
      }
      push('int', value, line, col, { char: true })
      continue
    }

    if (c === ';') {
      i++
      raw.push({ t: 'nl', v: ';', line, col })
      swallowedNl = null
      continue
    }

    // operators and punctuation
    let op = null
    for (const cand of OPERATORS) {
      if (src.startsWith(cand, i)) {
        op = cand
        break
      }
    }
    if (op !== null) {
      i += op.length
      if (op === '(' || op === '[' || op === '{') brackets.push(op)
      else if (op === ')' || op === ']') {
        const want = op === ')' ? '(' : '['
        if (brackets[brackets.length - 1] === want) brackets.pop()
      } else if (op === '}') {
        // close everything up to the matching {, dropping brackets left open inside it
        while (brackets.length > 0 && brackets.pop() !== '{') {
          /* keep popping */
        }
      }
      push('op', op, line, col)
      continue
    }

    // anything else
    if (lastBadChar !== i - 1) {
      error('E_SYNTAX', `unexpected ${showChar(c)}; Wick does not use this character`, line, col)
    }
    lastBadChar = i
    i++
  }

  raw.push({ t: 'eof', v: '', line, col: n - lineStart + 1 })

  // Apply the two remaining newline rules: no statement end after a token that needs
  // more, and none before `else`.
  /** @type {Token[]} */
  const tokens = []
  for (let k = 0; k < raw.length; k++) {
    const tok = raw[k]
    if (tok.t === 'nl' && tok.v === '\n') {
      const prev = tokens[tokens.length - 1]
      if (prev && prev.t === 'op' && CONTINUES_AFTER_OP.has(prev.v)) continue
      if (prev && prev.t === 'kw' && CONTINUES_AFTER_KW.has(prev.v)) continue
      let j = k + 1
      while (raw[j].t === 'nl' && raw[j].v === '\n') j++
      if (raw[j].t === 'kw' && raw[j].v === 'else') continue
    }
    tokens.push(tok)
  }
  if (unclosedComment) badLines.add(line)
  return { tokens, errors, badLines }
}
