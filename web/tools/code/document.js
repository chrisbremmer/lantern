// The text being edited, as lines: where each line starts, whether it begins inside a
// block comment, and its tokens (made on demand and remembered). No DOM.
//
//   const doc = new CodeDocument('fn draw() {\n  clear(1)\n}')
//   doc.lineCount            → 3
//   doc.positionOf(14)       → { line: 1, col: 2 }      (both 0-based)
//   doc.offsetOf(1, 2)       → 14
//   doc.tokens(1)            → [{ start: 2, end: 7, type: 'builtin' }, …]
//   doc.setText(newText)     → { start, endBefore, endAfter, firstLine, … } what changed
//
// Lines and columns are 0-based here. The compiler's diagnostics and the editor's
// status bar are 1-based; the conversion happens at those edges.

import { tokenizeLine, endsInComment } from './tokenize.js'

/**
 * The smallest replacement that turns `before` into `after`: the text from `start` to
 * `endBefore` in the old text became the text from `start` to `endAfter` in the new.
 * `null` when the two are equal.
 *
 * @param {string} before
 * @param {string} after
 * @param {number} [hint]  an offset near which the change probably ends in `after`
 *   (the caret); only used to pick among equal answers, e.g. which of two 'l's was typed
 * @returns {{ start: number, endBefore: number, endAfter: number } | null}
 */
export function diffText(before, after, hint) {
  if (before === after) return null
  const a = before.length
  const b = after.length
  const limit = Math.min(a, b)
  let start = 0
  while (start < limit && before.charCodeAt(start) === after.charCodeAt(start)) start++
  let tail = 0
  const maxTail = limit - start
  while (tail < maxTail && before.charCodeAt(a - 1 - tail) === after.charCodeAt(b - 1 - tail)) tail++
  let endBefore = a - tail
  let endAfter = b - tail
  // "aab" → "aaab": the new 'a' may be any of them. Slide the change left (both the
  // removed and the inserted text move by one) while it still ends after the hint.
  if (typeof hint === 'number') {
    while (
      endAfter > hint &&
      start > 0 &&
      (endBefore === start || before.charCodeAt(start - 1) === before.charCodeAt(endBefore - 1)) &&
      (endAfter === start || after.charCodeAt(start - 1) === after.charCodeAt(endAfter - 1))
    ) {
      start--
      endBefore--
      endAfter--
    }
  }
  return { start, endBefore, endAfter }
}

/** How many line breaks there are in `text` from `from` up to (not including) `to`. */
export function countBreaks(text, from = 0, to = text.length) {
  let count = 0
  let at = text.indexOf('\n', from)
  while (at >= 0 && at < to) {
    count++
    at = text.indexOf('\n', at + 1)
  }
  return count
}

const TOKEN_CACHE_LIMIT = 6000

export class CodeDocument {
  /** @type {string} */
  text = ''
  /** @type {string[]} the lines, without their line breaks */
  lines = ['']
  /** @type {Int32Array} offset of the first character of each line */
  starts = new Int32Array(1)
  /** @type {Uint8Array} 1 when the line starts inside a block comment */
  states = new Uint8Array(1)
  /** Goes up whenever the text changes. */
  version = 0
  /** @type {Map<string, import('./tokenize.js').Token[]>} tokens by line text, for lines outside comments */
  #plain = new Map()
  /** @type {Map<string, import('./tokenize.js').Token[]>} the same for lines that start inside a block comment */
  #commented = new Map()

  /** @param {string} [text] */
  constructor(text = '') {
    this.setText(text)
  }

  get lineCount() {
    return this.lines.length
  }

  /**
   * Replace the text.
   * @param {string} text
   * @param {number} [hint]  where the caret is afterwards, see `diffText`
   * @returns {{ start: number, endBefore: number, endAfter: number, firstLine: number, linesBefore: number, linesAfter: number } | null}
   *   what changed (`firstLine` is the first line that differs; `linesBefore` and
   *   `linesAfter` are the line counts of the whole text), or null when nothing did
   */
  setText(text, hint) {
    const next = String(text ?? '')
    const before = this.text
    const change = diffText(before, next, hint)
    if (!change && this.version > 0) return null
    const linesBefore = this.lines.length
    this.text = next
    const lines = next.split('\n')
    this.lines = lines
    const count = lines.length
    if (this.starts.length < count || this.starts.length > count * 2 + 64) {
      this.starts = new Int32Array(count + (count >> 2) + 16)
      this.states = new Uint8Array(this.starts.length)
    }
    const starts = this.starts
    const states = this.states
    let offset = 0
    let inComment = false
    for (let i = 0; i < count; i++) {
      starts[i] = offset
      states[i] = inComment ? 1 : 0
      const line = lines[i]
      offset += line.length + 1
      inComment = endsInComment(line, inComment)
    }
    this.version++
    if (!change) return { start: 0, endBefore: 0, endAfter: next.length, firstLine: 0, linesBefore, linesAfter: count }
    return { ...change, firstLine: this.positionOf(change.start).line, linesBefore, linesAfter: count }
  }

  /** The text of a line (0-based), or '' outside the text. */
  line(index) {
    return this.lines[index] ?? ''
  }

  /** Offset of the first character of a line; lines outside the text are clamped. */
  lineStart(index) {
    const count = this.lines.length
    if (index <= 0) return 0
    if (index >= count) return this.text.length
    return this.starts[index]
  }

  /** Offset just past the last character of a line (before its line break). */
  lineEnd(index) {
    const at = Math.max(0, Math.min(this.lines.length - 1, index))
    return this.starts[at] + this.lines[at].length
  }

  /**
   * The line and column of an offset, both 0-based. Offsets outside the text are clamped.
   * @param {number} offset
   * @returns {{ line: number, col: number }}
   */
  positionOf(offset) {
    const at = Math.max(0, Math.min(this.text.length, offset | 0))
    const starts = this.starts
    let low = 0
    let high = this.lines.length - 1
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if (starts[mid] <= at) low = mid
      else high = mid - 1
    }
    return { line: low, col: at - starts[low] }
  }

  /**
   * The offset of a line and column (0-based); both are clamped to the text.
   * @param {number} line
   * @param {number} [col]
   */
  offsetOf(line, col = 0) {
    const at = Math.max(0, Math.min(this.lines.length - 1, line | 0))
    return this.starts[at] + Math.max(0, Math.min(this.lines[at].length, col | 0))
  }

  /** Does this line start inside a block comment? */
  startsInComment(index) {
    return index > 0 && index < this.lines.length && this.states[index] === 1
  }

  /**
   * The tokens of a line (0-based). Do not change the array: it is shared by every
   * line with the same text.
   * @param {number} index
   * @returns {import('./tokenize.js').Token[]}
   */
  tokens(index) {
    if (index < 0 || index >= this.lines.length) return []
    const text = this.lines[index]
    const cache = this.states[index] === 1 ? this.#commented : this.#plain
    let tokens = cache.get(text)
    if (!tokens) {
      if (cache.size >= TOKEN_CACHE_LIMIT) cache.clear()
      tokens = tokenizeLine(text, this.states[index] === 1).tokens
      cache.set(text, tokens)
    }
    return tokens
  }

  /**
   * The token that covers a column of a line, or null in white space.
   * @param {number} line
   * @param {number} col
   */
  tokenAt(line, col) {
    for (const token of this.tokens(line)) {
      if (token.start > col) return null
      if (col < token.end) return token
    }
    return null
  }
}
