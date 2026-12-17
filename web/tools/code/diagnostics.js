// What a build says about the code section, in the form the editor draws: markers by
// line, the problems list, and how big the program came out. No DOM.
//
//   const markers = codeMarkers(workspace.lastBuild)       // [{ line, col, severity, … }]
//   moveMarkers(markers, offsets, change, positionOf)       // follow an edit until the next build
//   buildSizes(result)                                      // { code, codeLimit, data, ram, ramLimit }

/** Bytes of bytecode a ROM may hold (docs/spec/00-overview.md). */
export const CODE_LIMIT = 65536
/** Bytes of program RAM; globals and strings are placed from 0x8000 (docs/spec/01-machine.md). */
export const RAM_LIMIT = 32768
const RAM_BASE = 0x8000

/**
 * @typedef {object} Marker
 * @property {'error' | 'warning'} severity
 * @property {number} line      1-based line in the code section
 * @property {number} col       1-based column
 * @property {number} length    characters to underline (at least 1)
 * @property {string} code      'E_TYPE', 'W_UNUSED', 'E_CART' …
 * @property {string} message
 */

/** A code line named in a cart-stage message ("code line 12 (…)"); 0 when none. */
function codeLineIn(message) {
  const match = /\bcode line (\d+)\b/.exec(message)
  return match ? Number(match[1]) : 0
}

/**
 * The problems of a build that belong to the code section, errors first, each group
 * in source order.
 *
 * @param {any} result  `workspace.build()`'s result, or null
 * @param {(line: number) => string} [lineText]  the text of a code line (1-based), to
 *   underline the whole word a diagnostic points at
 * @returns {Marker[]}
 */
export function codeMarkers(result, lineText) {
  if (!result || typeof result !== 'object') return []
  /** @type {Marker[]} */
  const out = []
  const take = (list, severity) => {
    const group = []
    for (const d of Array.isArray(list) ? list : []) {
      if (!d || typeof d !== 'object') continue
      const message = typeof d.message === 'string' ? d.message : String(d.message ?? 'unknown problem')
      const code = typeof d.code === 'string' ? d.code : ''
      let line
      let col
      if (d.stage === 'compile' || d.stage === undefined) {
        line = Number.isInteger(d.line) && d.line > 0 ? d.line : 1
        col = Number.isInteger(d.col) && d.col > 0 ? d.col : 1
      } else if (d.section === 'code') {
        line = codeLineIn(message) || 1
        col = 1
      } else continue
      group.push({ severity, line, col, length: wordLength(lineText?.(line) ?? '', col - 1), code, message })
    }
    group.sort((a, b) => a.line - b.line || a.col - b.col)
    out.push(...group)
  }
  take(result.errors, 'error')
  take(result.warnings, 'warning')
  return out
}

/** How many characters from `col` (0-based) make up the word, number or symbol found there. */
function wordLength(text, col) {
  if (col >= text.length) return 1
  const word = /^[A-Za-z0-9_]+/.exec(text.slice(col))
  if (word) return word[0].length
  const op = /^(?:<<=|>>=|[<>=!&|+\-*/%^.]{1,2}|.)/.exec(text.slice(col))
  return op ? op[0].length : 1
}

/**
 * Where an offset in the old text lands after a change (CodeDocument.setText's answer):
 * before the change it stays, after it it moves by the change's growth, and inside the
 * replaced text it goes to the start of the change.
 * @param {number} offset
 * @param {{ start: number, endBefore: number, endAfter: number } | null} change
 */
export function mapOffset(offset, change) {
  if (!change || offset < change.start) return offset
  if (offset >= change.endBefore) return offset + change.endAfter - change.endBefore
  return change.start
}

/**
 * Carry markers through an edit, so that they stay with their text while the user
 * types and the next build is on its way.
 *
 * @param {Marker[]} markers
 * @param {number[]} offsets  each marker's offset in the text before the edit
 * @param {{ start: number, endBefore: number, endAfter: number } | null} change
 * @param {(offset: number) => { line: number, col: number }} positionOf  0-based position in the new text
 * @returns {Marker[]}
 */
export function moveMarkers(markers, offsets, change, positionOf) {
  if (!change || markers.length === 0) return markers
  return markers.map((m, i) => {
    const at = mapOffset(offsets[i], change)
    if (at === offsets[i]) return m
    const p = positionOf(at)
    return { ...m, line: p.line + 1, col: p.col + 1 }
  })
}

/**
 * Markers by line (1-based) with the worst severity first, for the gutter.
 * @param {Marker[]} markers
 * @returns {Map<number, Marker[]>}
 */
export function markersByLine(markers) {
  const map = new Map()
  for (const m of markers) {
    const list = map.get(m.line)
    if (list) list.push(m)
    else map.set(m.line, [m])
  }
  for (const list of map.values()) list.sort((a, b) => (a.severity === b.severity ? a.col - b.col : a.severity === 'error' ? -1 : 1))
  return map
}

/**
 * Sizes from a build that succeeded: bytes of bytecode, bytes of the data image
 * (globals and strings) and how far into RAM the globals reach.
 *
 * @param {any} result
 * @returns {{ code: number, codeLimit: number, data: number, ram: number, ramLimit: number } | null}
 *   null when the cart did not build
 */
export function buildSizes(result) {
  const rom = result && result.ok ? result.rom : null
  if (!rom || !rom.code) return null
  const code = rom.code.length
  const data = rom.data ? rom.data.length : 0
  let ram = data
  for (const g of rom.debug?.globals ?? []) {
    const end = g.addr - RAM_BASE + g.size
    if (Number.isFinite(end) && end > ram) ram = end
  }
  return { code, codeLimit: CODE_LIMIT, data, ram: Math.min(ram, RAM_LIMIT), ramLimit: RAM_LIMIT }
}

/** "1,234 B", "12.5 KB". */
export function formatBytes(n) {
  if (n < 10000) return `${n.toLocaleString('en-US')} B`
  return `${(n / 1024).toFixed(1)} KB`
}

/** "1 error", "3 warnings". */
export function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}
