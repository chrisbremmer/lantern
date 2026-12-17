// The built-in reference, generated from the normative tables in src/spec/isa.js.
// No DOM.
//
// What a program can call or name is exactly what SYSCALLS, INTRINSICS and
// BUILTIN_CONSTS say. This module turns those tables into one list of entries (the
// signature, the parameters, the result) and joins each entry to its hand-written text
// in web/manual/builtins.md. An entry the tables have and the text lacks still appears
// in the manual, marked as not yet described, and the unit tests fail until it is
// written: the reference cannot drift from the machine.

import { SYSCALLS, INTRINSICS, BUILTIN_CONSTS } from '../../../src/spec/isa.js'
import { parseMarkup, blockText } from './markup.js'

/**
 * @typedef {{ name: string, kinds: string[], default?: number }} EntryParam
 *
 * @typedef {object} BuiltinEntry
 * @property {string} name        what a program writes: `print`, `int`, `BTN_A`
 * @property {'function' | 'cast' | 'constant'} kind
 * @property {string} anchor      id of the entry in the manual: `fn-print`, `const-btn-a`
 * @property {string} signature   `sprite(n, x, y, flip = 0, w = 1, h = 1)`
 * @property {EntryParam[]} params
 * @property {string} returns     a result kind, '' for none
 * @property {number[]} ids       syscall ids (several for an overloaded name)
 * @property {number} [value]     for a constant
 * @property {string} [hint]      for a cast: the one-line note in the table
 * @property {string | null} group    from the hand-written text; null when undescribed
 * @property {string} summary         one line, from the text; '' when undescribed
 * @property {import('./markup.js').Block[]} description
 * @property {import('./markup.js').Block | null} example   the entry's runnable example
 * @property {import('./markup.js').Block[]} more           what follows the example
 * @property {string[]} missing   'description' and/or 'example' when the text lacks them
 */

/** The parameter kinds of docs/spec/05-syscalls.md §1, in the words the manual uses. */
export const PARAM_KINDS = Object.freeze({
  int: 'int',
  fix: 'int or fix',
  num: 'int or fix',
  coord: 'int or fix (a fix is rounded down)',
  bool: 'bool',
  str: 'str',
  same: 'int or fix',
})

/** The reference groups, in the order the manual shows them. */
export const GROUPS = Object.freeze([
  { id: 'graphics', title: 'Graphics', page: 'ref-graphics' },
  { id: 'input', title: 'Input', page: 'ref-input' },
  { id: 'sound', title: 'Sound', page: 'ref-sound' },
  { id: 'math', title: 'Math', page: 'ref-math' },
  { id: 'memory', title: 'Memory', page: 'ref-memory' },
  { id: 'system', title: 'System', page: 'ref-system' },
  { id: 'casts', title: 'Casts', page: 'ref-casts' },
  { id: 'constants', title: 'Constants', page: 'ref-constants' },
])

/** `tile_set` → `tile-set`, `BTN_A` → `btn-a`: the part of an anchor that names an entry. */
export function entrySlug(name) {
  return name.toLowerCase().replace(/_/g, '-')
}

const formatDefault = (value) => String(value)

/**
 * The entries the tables define, without any text: functions in syscall order (an
 * overloaded name once, where its first overload stands), then casts, then constants.
 * @returns {BuiltinEntry[]}
 */
export function tableEntries() {
  /** @type {Map<string, BuiltinEntry>} */
  const byName = new Map()
  for (const sys of SYSCALLS) {
    const name = sys.surface ?? sys.name
    let entry = byName.get(name)
    if (!entry) {
      entry = blank(name, 'function', 'fn-' + entrySlug(name))
      entry.params = sys.params.map((p) => ({ name: p.name, kinds: [p.kind], ...(p.default === undefined ? {} : { default: p.default }) }))
      entry.returns = sys.returns === 'void' ? '' : sys.returns
      byName.set(name, entry)
    } else {
      // Another overload of the same surface name: its parameters may accept more kinds.
      sys.params.forEach((p, index) => {
        const param = entry.params[index]
        if (param && !param.kinds.includes(p.kind)) param.kinds.push(p.kind)
      })
    }
    entry.ids.push(sys.id)
  }
  for (const entry of byName.values()) {
    const params = entry.params.map((p) => (p.default === undefined ? p.name : `${p.name} = ${formatDefault(p.default)}`))
    entry.signature = `${entry.name}(${params.join(', ')})`
  }
  const casts = INTRINSICS.map((intrinsic) => {
    const entry = blank(intrinsic.name, 'cast', 'fn-' + entrySlug(intrinsic.name))
    entry.signature = `${intrinsic.name}(x)`
    entry.params = [{ name: 'x', kinds: [] }]
    entry.hint = intrinsic.doc
    return entry
  })
  const constants = Object.entries(BUILTIN_CONSTS).map(([name, value]) => {
    const entry = blank(name, 'constant', 'const-' + entrySlug(name))
    entry.signature = `${name} = ${value}`
    entry.value = value
    entry.returns = 'int'
    return entry
  })
  return [...byName.values(), ...casts, ...constants]
}

/** @returns {BuiltinEntry} */
function blank(name, kind, anchor) {
  return { name, kind, anchor, signature: name, params: [], returns: '', ids: [], group: null, summary: '', description: [], example: null, more: [], missing: ['description', 'example'] }
}

/**
 * Parse the hand-written text: a document with one `## name` section per entry. A
 * section starts with `key: value` lines (`group`, `summary`), then the description,
 * then a fenced example marked `try`.
 *
 * @param {string} source the text of web/manual/builtins.md
 * @returns {Map<string, { group: string | null, summary: string, description: import('./markup.js').Block[], example: import('./markup.js').Block | null, more: import('./markup.js').Block[], line: number }>}
 */
export function parseBuiltinDocs(source) {
  const docs = new Map()
  const blocks = parseMarkup(source)
  let current = null
  for (const block of blocks) {
    if (block.type === 'heading' && block.level === 2) {
      current = { group: null, summary: '', description: [], example: null, more: [], line: block.line }
      if (docs.has(block.text)) throw new Error(`builtins.md line ${block.line}: "${block.text}" is described twice`)
      docs.set(block.text, current)
      continue
    }
    if (!current) continue
    if (block.type === 'para' && current.description.length === 0 && current.example === null) {
      // The first paragraph may open with "group: …" and "summary: …".
      const text = blockText(block)
      const meta = /^group:\s*(\S+)\s+summary:\s*(.+)$/.exec(text)
      if (meta && current.group === null) {
        current.group = meta[1]
        current.summary = meta[2].trim()
        continue
      }
    }
    if (block.type === 'code' && block.flags.try && current.example === null) current.example = block
    else if (current.example === null) current.description.push(block)
    else current.more.push(block)
  }
  return docs
}

/**
 * Join the tables to the text.
 * @param {string} docsSource the text of web/manual/builtins.md
 * @returns {{ entries: BuiltinEntry[], byName: Map<string, BuiltinEntry>, unknown: string[] }}
 *   `unknown` lists sections of the text that name nothing in the tables.
 */
export function builtinReference(docsSource) {
  const docs = parseBuiltinDocs(docsSource)
  const entries = tableEntries()
  const byName = new Map(entries.map((entry) => [entry.name, entry]))
  for (const entry of entries) {
    const doc = docs.get(entry.name)
    if (!doc) continue
    entry.group = doc.group
    entry.summary = doc.summary
    entry.description = doc.description
    entry.example = doc.example
    entry.more = doc.more
    entry.missing = []
    if (doc.summary === '' || doc.description.length === 0 || doc.description.every((b) => blockText(b).trim() === '')) entry.missing.push('description')
    if (doc.example === null) entry.missing.push('example')
  }
  const unknown = [...docs.keys()].filter((name) => !byName.has(name))
  return { entries, byName, unknown }
}

/**
 * The kinds a parameter accepts, in words: `coord` → "int or fix (a fix is rounded down)".
 * @param {EntryParam} param
 * @returns {string}
 */
export function describeKinds(param) {
  if (param.kinds.length === 0) return ''
  if (param.kinds.length === 1) return PARAM_KINDS[param.kinds[0]] ?? param.kinds[0]
  return param.kinds.join(', ')
}

/**
 * What a function gives back, in words.
 * @param {BuiltinEntry} entry
 * @returns {string}
 */
export function describeResult(entry) {
  if (entry.kind !== 'function') return ''
  if (entry.returns === '') return 'nothing'
  if (entry.returns === 'same') return 'int if every argument is an int, otherwise fix'
  return entry.returns
}
