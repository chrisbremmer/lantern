// The editor's text commands: indentation, auto-indent, comment toggling, bracket
// matching, find and replace. No DOM: every command takes the text and the selection
// and answers with an `Edit`, the one replacement the editor applies.
//
//   const edit = indentSelection(text, start, end)
//   if (edit) apply(edit)   // text.slice(0, edit.from) + edit.insert + text.slice(edit.to)
//
// Offsets are UTF-16 indices into the text (what a <textarea> uses).

import { tokenizeLine } from './tokenize.js'

/** Wick code in the library is indented with two spaces. */
export const INDENT = '  '

/** Columns between tab stops, in the editor and in `visualColumn`. */
export const TAB_SIZE = 4

/**
 * @typedef {object} Edit
 * @property {number} from      first offset replaced
 * @property {number} to        offset just past the replaced text (in the old text)
 * @property {string} insert    the new text for [from, to)
 * @property {number} selStart  the selection afterwards, in the new text
 * @property {number} selEnd
 */

/** Apply an edit to a string (for tests and for callers without a textarea). */
export function applyEdit(text, edit) {
  return text.slice(0, edit.from) + edit.insert + text.slice(edit.to)
}

/** Offset of the start of the line that contains `offset`. */
export function lineStartAt(text, offset) {
  return text.lastIndexOf('\n', offset - 1) + 1
}

/** Offset of the end of the line that contains `offset` (before its line break). */
export function lineEndAt(text, offset) {
  const at = text.indexOf('\n', offset)
  return at < 0 ? text.length : at
}

/** The spaces and tabs at the start of a line. */
export function leadingSpace(line) {
  let i = 0
  while (i < line.length && (line[i] === ' ' || line[i] === '\t')) i++
  return line.slice(0, i)
}

/**
 * The on-screen column of character `col` of a line, with tabs expanded to the next
 * multiple of `tabSize`.
 */
export function visualColumn(line, col, tabSize = TAB_SIZE) {
  let v = 0
  const n = Math.min(col, line.length)
  for (let i = 0; i < n; i++) v = line.charCodeAt(i) === 9 ? v + tabSize - (v % tabSize) : v + 1
  return v + Math.max(0, col - line.length)
}

/** The character index of a line nearest to an on-screen column (the inverse of `visualColumn`). */
export function columnAtVisual(line, visual, tabSize = TAB_SIZE) {
  let v = 0
  for (let i = 0; i < line.length; i++) {
    const w = line.charCodeAt(i) === 9 ? tabSize - (v % tabSize) : 1
    if (visual < v + w / 2) return i
    v += w
  }
  return line.length
}

/** The on-screen width of a line, tabs expanded. */
export function visualWidth(line, tabSize = TAB_SIZE) {
  return line.indexOf('\t') < 0 ? line.length : visualColumn(line, line.length, tabSize)
}

/**
 * The block of whole lines a selection touches: from the start of its first line to
 * the end of its last. A selection that ends at the very start of a line does not take
 * that line (selecting three lines with the mouse ends there).
 */
export function selectedLines(text, start, end) {
  const from = lineStartAt(text, start)
  let last = end
  if (end > start && end > 0 && text[end - 1] === '\n') last = end - 1
  const to = lineEndAt(text, Math.max(last, from))
  return { from, to }
}

/** Does the selection cover more than part of a single line? */
function spansLines(text, start, end) {
  return end > start && text.slice(start, end).includes('\n')
}

/**
 * Where an offset goes when the lines of a block are rewritten one by one. Line `i` of
 * the block had marks inserted (delta > 0) or removed (delta < 0) at column `marks[i]`.
 * A caret left of the mark stays put; one right of it moves with the text, and one
 * inside removed characters lands on the mark.
 *
 * @param {number} from     offset of the block in the old (and new) text
 * @param {string[]} before the block's old lines
 * @param {string[]} after  the block's new lines
 * @param {number[]} marks
 * @param {number[]} deltas
 * @param {number} offset   an offset in the old text
 */
function mapOffset(from, before, after, marks, deltas, offset) {
  let o = from
  let n = from
  for (let i = 0; i < before.length; i++) {
    const end = o + before[i].length
    if (offset <= end) {
      const col = offset - o
      if (offset < o) return offset
      if (col <= marks[i]) return n + col
      return n + Math.max(marks[i], col + deltas[i])
    }
    o = end + 1
    n += after[i].length + 1
  }
  return offset + (n - o)
}

/** An Edit for a block of lines rewritten line by line, with the selection carried along. */
function blockEdit(block, before, after, marks, deltas, start, end) {
  const map = (offset) => mapOffset(block.from, before, after, marks, deltas, offset)
  return { from: block.from, to: block.to, insert: after.join('\n'), selStart: map(start), selEnd: map(end) }
}

/**
 * Tab: indent every selected line when the selection spans lines, otherwise put an
 * indent at the caret (replacing a selection inside one line).
 * @returns {Edit}
 */
export function indentSelection(text, start, end, unit = INDENT) {
  if (!spansLines(text, start, end)) {
    return { from: start, to: end, insert: unit, selStart: start + unit.length, selEnd: start + unit.length }
  }
  const block = selectedLines(text, start, end)
  const lines = text.slice(block.from, block.to).split('\n')
  const deltas = lines.map((line) => (line.trim() === '' ? 0 : unit.length))
  const out = lines.map((line) => (line.trim() === '' ? line : unit + line))
  // A selection that began at the very start of a line keeps the new indent inside it
  // (col 0 ≤ mark 0 stays put); a caret further in moves along with its text.
  return blockEdit(block, lines, out, lines.map(() => 0), deltas, start, end)
}

/**
 * Shift-Tab: take one indent off every selected line (or the caret's line).
 * @returns {Edit | null} null when no line had any indent to remove
 */
export function outdentSelection(text, start, end, unit = INDENT) {
  const block = selectedLines(text, start, end)
  const lines = text.slice(block.from, block.to).split('\n')
  const deltas = []
  const out = lines.map((line) => {
    let cut = 0
    if (line[0] === '\t') cut = 1
    else while (cut < unit.length && line[cut] === ' ') cut++
    deltas.push(-cut)
    return line.slice(cut)
  })
  if (deltas.every((d) => d === 0)) return null
  return blockEdit(block, lines, out, lines.map(() => 0), deltas, start, end)
}

const OPENERS = { '(': ')', '[': ']', '{': '}' }
const CLOSERS = { ')': '(', ']': '[', '}': '{' }

/**
 * Enter: a line break that keeps the indentation of the line, one more level after an
 * opening bracket, and puts a closing bracket that sits right after the caret on a line
 * of its own (`{|}` → `{\n  |\n}`).
 * @returns {Edit}
 */
export function newline(text, start, end, unit = INDENT) {
  const lineStart = lineStartAt(text, start)
  const before = text.slice(lineStart, start)
  const indent = leadingSpace(before.length > 0 ? text.slice(lineStart, lineEndAt(text, lineStart)) : '')
  const base = indent.length > before.length ? before : indent
  const trimmed = before.trimEnd()
  const opens = trimmed.length > 0 && OPENERS[trimmed[trimmed.length - 1]] !== undefined && !inCommentOrString(before, trimmed.length - 1)
  // Spaces right after the caret would land at the start of the new line: drop them.
  let to = end
  while (to < text.length && text[to] === ' ') to++
  const next = text[to]
  if (opens) {
    const inner = base + unit
    if (next !== undefined && CLOSERS[next] === trimmed[trimmed.length - 1]) {
      const insert = `\n${inner}\n${base}`
      return { from: start, to, insert, selStart: start + 1 + inner.length, selEnd: start + 1 + inner.length }
    }
    return { from: start, to, insert: `\n${inner}`, selStart: start + 1 + inner.length, selEnd: start + 1 + inner.length }
  }
  return { from: start, to, insert: `\n${base}`, selStart: start + 1 + base.length, selEnd: start + 1 + base.length }
}

/** Is character `index` of a line inside a comment or a string (as the tokeniser reads it)? */
function inCommentOrString(line, index) {
  for (const token of tokenizeLine(line).tokens) {
    if (index >= token.start && index < token.end) return token.type === 'comment' || token.type === 'string' || token.type === 'char'
  }
  return false
}

/**
 * A closing bracket typed on a line that holds only indentation: the line gives up
 * one level of indent first, so that `}` lines up with the line that opened the block.
 * @returns {Edit | null} null when the bracket should simply be typed
 */
export function typeCloser(text, start, end, ch, unit = INDENT) {
  if (CLOSERS[ch] === undefined || start !== end) return null
  const lineStart = lineStartAt(text, start)
  const before = text.slice(lineStart, start)
  if (before.length === 0 || before.trim() !== '') return null
  const open = findOpener(text, start, CLOSERS[ch])
  let indent
  if (open >= 0) {
    const openLineStart = lineStartAt(text, open)
    indent = leadingSpace(text.slice(openLineStart, lineEndAt(text, openLineStart)))
  } else {
    indent = before.endsWith(unit) ? before.slice(0, before.length - unit.length) : before.endsWith('\t') ? before.slice(0, -1) : before
  }
  if (indent === before) return null
  const insert = indent + ch
  return { from: lineStart, to: start, insert, selStart: lineStart + insert.length, selEnd: lineStart + insert.length }
}

/** The offset of the unmatched `opener` before `offset`, skipping strings and comments; −1 if none. */
function findOpener(text, offset, opener) {
  const closer = OPENERS[opener]
  let depth = 0
  const lines = text.slice(0, offset).split('\n')
  let lineEnd = offset
  for (let l = lines.length - 1; l >= 0; l--) {
    const line = lines[l]
    const lineStart = lineEnd - line.length
    const tokens = tokenizeLine(line).tokens
    for (let t = tokens.length - 1; t >= 0; t--) {
      const token = tokens[t]
      if (token.type !== 'bracket') continue
      const c = line[token.start]
      if (c === closer) depth++
      else if (c === opener) {
        if (depth === 0) return lineStart + token.start
        depth--
      }
    }
    lineEnd = lineStart - 1
  }
  return -1
}

/**
 * mod+/: comment out every selected line with `// ` (at the smallest indent among them),
 * or take the comment marks off when every non-blank line already has one.
 * @returns {Edit | null} null when the selection holds only blank lines
 */
export function toggleComment(text, start, end) {
  const block = selectedLines(text, start, end)
  const lines = text.slice(block.from, block.to).split('\n')
  const filled = lines.filter((line) => line.trim() !== '')
  if (filled.length === 0) return null
  const commented = filled.every((line) => line.trimStart().startsWith('//'))
  const column = Math.min(...filled.map((line) => leadingSpace(line).length))
  const marks = []
  const deltas = []
  const out = lines.map((line) => {
    const indent = leadingSpace(line)
    if (commented) {
      marks.push(indent.length)
      if (!line.startsWith('//', indent.length)) {
        deltas.push(0)
        return line
      }
      const cut = line[indent.length + 2] === ' ' ? 3 : 2
      deltas.push(-cut)
      return indent + line.slice(indent.length + cut)
    }
    marks.push(column)
    if (line.trim() === '') {
      deltas.push(0)
      return line
    }
    deltas.push(3)
    return line.slice(0, column) + '// ' + line.slice(column)
  })
  return blockEdit(block, lines, out, marks, deltas, start, end)
}

/**
 * The bracket next to the caret and its partner: the character after the caret first,
 * then the one before it. Brackets in strings and comments do not count.
 *
 * @param {{ lineCount: number, line(i: number): string, tokens(i: number): import('./tokenize.js').Token[], lineStart(i: number): number, positionOf(o: number): { line: number, col: number } }} doc
 *   a CodeDocument
 * @param {number} offset  the caret
 * @param {number} [limit]  how many lines to look through before giving up (default 3000)
 * @returns {{ at: number, match: number } | null}  `match` is −1 for a bracket without a partner
 */
export function matchBracket(doc, offset, limit = 3000) {
  const { line, col } = doc.positionOf(offset)
  const tokens = doc.tokens(line)
  const text = doc.line(line)
  let found = null
  for (const want of [col, col - 1]) {
    if (want < 0) continue
    const token = tokens.find((t) => t.type === 'bracket' && t.start === want)
    if (token) {
      found = { col: want, ch: text[want] }
      break
    }
  }
  if (!found) return null
  const at = doc.lineStart(line) + found.col
  const forward = OPENERS[found.ch] !== undefined
  const partner = forward ? OPENERS[found.ch] : CLOSERS[found.ch]
  let depth = 0
  let first = true
  for (let l = line, seen = 0; l >= 0 && l < doc.lineCount && seen < limit; l += forward ? 1 : -1, seen++) {
    const lineTokens = doc.tokens(l)
    const lineText = doc.line(l)
    const count = lineTokens.length
    for (let k = 0; k < count; k++) {
      const token = lineTokens[forward ? k : count - 1 - k]
      if (token.type !== 'bracket') continue
      if (first && l === line && (forward ? token.start <= found.col : token.start >= found.col)) continue
      const c = lineText[token.start]
      if (c === found.ch) depth++
      else if (c === partner) {
        if (depth === 0) return { at, match: doc.lineStart(l) + token.start }
        depth--
      }
    }
    first = false
  }
  return { at, match: -1 }
}

/**
 * @typedef {object} FindOptions
 * @property {boolean} [caseSensitive]
 * @property {boolean} [wholeWord]
 * @property {boolean} [regex]   `query` is a regular expression
 * @property {number} [limit]    stop after this many matches (default 20,000)
 */

/**
 * Every place `query` occurs in `text`.
 * @param {string} text
 * @param {string} query
 * @param {FindOptions} [opts]
 * @returns {{ matches: [number, number][], error: string | null, capped: boolean }}
 *   `matches` as [start, end) pairs in order; `error` explains a regular expression that
 *   does not compile; `capped` says the limit was reached
 */
export function findAll(text, query, opts = {}) {
  const limit = opts.limit ?? 20000
  /** @type {[number, number][]} */
  const matches = []
  if (!query) return { matches, error: null, capped: false }
  let source = opts.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (opts.wholeWord) source = `(?<![A-Za-z0-9_])(?:${source})(?![A-Za-z0-9_])`
  let re
  try {
    re = new RegExp(source, opts.caseSensitive ? 'g' : 'gi')
  } catch (error) {
    return { matches, error: `That pattern is not a regular expression this browser understands: ${error.message}`, capped: false }
  }
  let m
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) {
      // An empty match (^, a lookahead) finds nothing to show; step past it.
      re.lastIndex++
      continue
    }
    matches.push([m.index, m.index + m[0].length])
    if (matches.length >= limit) return { matches, error: null, capped: true }
  }
  return { matches, error: null, capped: false }
}

/**
 * The text that replaces one match: with `regex`, `$1`, `$&` and friends refer to the
 * match's groups; otherwise the replacement is taken literally.
 */
export function replacementFor(text, match, query, replacement, opts = {}) {
  if (!opts.regex) return replacement
  const found = text.slice(match[0], match[1])
  try {
    const re = new RegExp(`^(?:${query})$`, opts.caseSensitive ? '' : 'i')
    return found.replace(re, replacement)
  } catch {
    return replacement
  }
}

/**
 * Replace every match at once.
 * @returns {{ text: string, count: number }}
 */
export function replaceAll(text, query, replacement, opts = {}) {
  const { matches } = findAll(text, query, { ...opts, limit: Infinity })
  if (matches.length === 0) return { text, count: 0 }
  let out = ''
  let at = 0
  for (const match of matches) {
    out += text.slice(at, match[0]) + replacementFor(text, match, query, replacement, opts)
    at = match[1]
  }
  return { text: out + text.slice(at), count: matches.length }
}

/** The index of the first match at or after `offset` (wrapping round), or −1. */
export function nextMatch(matches, offset) {
  if (matches.length === 0) return -1
  let low = 0
  let high = matches.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (matches[mid][0] < offset) low = mid + 1
    else high = mid
  }
  return low < matches.length ? low : 0
}

/** The index of the last match that starts before `offset` (wrapping round), or −1. */
export function previousMatch(matches, offset) {
  if (matches.length === 0) return -1
  const i = nextMatch(matches, offset)
  if (matches[i][0] >= offset || i === 0) {
    const before = (i === 0 && matches[0][0] < offset ? matches.length : i) - 1
    return before < 0 ? matches.length - 1 : before
  }
  return i - 1
}

/**
 * The word (identifier) that ends at `offset`, for completion: its start and text.
 * @returns {{ start: number, word: string }}
 */
export function wordBefore(text, offset) {
  let i = offset
  while (i > 0 && /[A-Za-z0-9_]/.test(text[i - 1])) i--
  // A word cannot start with a digit: "12ab" is a number, not a name.
  if (i < offset && /[0-9]/.test(text[i])) return { start: offset, word: '' }
  return { start: i, word: text.slice(i, offset) }
}
