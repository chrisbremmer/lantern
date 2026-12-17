// Completion for the names Wick knows by itself: built-in functions (with their
// signatures, from SYSCALLS), casts, constants and keywords, plus the names the
// program declares. No DOM.
//
//   completions('spr', { declared: ['speed'] })
//   → [{ name: 'sprite', kind: 'builtin', detail: 'sprite(n, x, y, flip = 0, w = 1, h = 1)' }, …]

import { KEYWORDS } from '../../../src/wick/lexer.js'
import { BUILTIN_FUNCTIONS, BUILTIN_CONSTANTS, signature } from '../../../src/wick/builtins.js'
import { INTRINSICS } from '../../../src/spec/isa.js'
import { tokenizeLine } from './tokenize.js'

/**
 * @typedef {object} Completion
 * @property {string} name
 * @property {'builtin' | 'cast' | 'constant' | 'keyword' | 'declared'} kind
 * @property {string} detail   a signature, a value or a short note
 */

/** @type {Completion[] | null} */
let table = null

/** The fixed part of the list, built on first use (module load stays free). */
function builtinTable() {
  if (table) return table
  /** @type {Completion[]} */
  const list = []
  for (const [name, entry] of BUILTIN_FUNCTIONS) {
    const sigs = entry.variants.map((sys) => {
      const ret = sys.returns && sys.returns !== 'void' ? ` → ${sys.returns}` : ''
      return signature(name, sys) + ret
    })
    list.push({ name, kind: 'builtin', detail: [...new Set(sigs)].join('  |  ') })
  }
  for (const cast of INTRINSICS) list.push({ name: cast.name, kind: 'cast', detail: `${cast.name}(x): ${cast.doc}` })
  for (const [name, value] of BUILTIN_CONSTANTS) list.push({ name, kind: 'constant', detail: `const ${name} = ${value}` })
  for (const word of KEYWORDS) if (!list.some((c) => c.name === word)) list.push({ name: word, kind: 'keyword', detail: 'keyword' })
  table = list
  return list
}

/** The signature line of a built-in function, or null for a name that is not one. */
export function signatureOf(name) {
  const entry = builtinTable().find((c) => c.name === name && (c.kind === 'builtin' || c.kind === 'cast'))
  return entry ? entry.detail : null
}

/**
 * The names a program declares (functions, structs, constants, globals, locals), in
 * order of first appearance, from the tokeniser's `def` tokens.
 * @param {string[]} lines
 * @param {number} [limit]  stop after this many lines
 */
export function declaredNames(lines, limit = 20000) {
  const seen = new Set()
  let inComment = false
  const n = Math.min(lines.length, limit)
  for (let i = 0; i < n; i++) {
    const line = lines[i]
    const { tokens, inComment: next } = tokenizeLine(line, inComment)
    inComment = next
    for (const token of tokens) if (token.type === 'def') seen.add(line.slice(token.start, token.end))
  }
  return [...seen]
}

const ORDER = { declared: 0, builtin: 1, cast: 2, constant: 3, keyword: 4 }

/**
 * Candidates for a word being typed: names that start with `prefix` (case-sensitive
 * matches first), then names that contain it. An exact match of a whole name is left
 * out when it is the only candidate (there is nothing to complete).
 *
 * @param {string} prefix
 * @param {{ declared?: string[], limit?: number }} [opts]
 * @returns {Completion[]}
 */
export function completions(prefix, opts = {}) {
  if (!prefix) return []
  const limit = opts.limit ?? 12
  const builtins = builtinTable()
  const names = new Set(builtins.map((c) => c.name))
  /** @type {Completion[]} */
  const all = [...(opts.declared ?? []).filter((name) => !names.has(name)).map((name) => ({ name, kind: /** @type {const} */ ('declared'), detail: 'declared in this cart' })), ...builtins]
  const lower = prefix.toLowerCase()
  const scored = []
  for (const c of all) {
    if (c.name === prefix) continue
    let score
    if (c.name.startsWith(prefix)) score = 0
    else if (c.name.toLowerCase().startsWith(lower)) score = 1
    else if (prefix.length >= 2 && c.name.toLowerCase().includes(lower)) score = 2
    else continue
    scored.push({ c, score })
  }
  scored.sort((a, b) => a.score - b.score || ORDER[a.c.kind] - ORDER[b.c.kind] || a.c.name.length - b.c.name.length || (a.c.name < b.c.name ? -1 : 1))
  return scored.slice(0, limit).map((s) => s.c)
}
