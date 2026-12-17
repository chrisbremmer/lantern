// The built-in functions and constants of Wick, derived from the normative tables in
// src/spec/isa.js (docs/spec/05-syscalls.md). Nothing here is typed in by hand.

import { SYSCALLS, INTRINSICS, BUILTIN_CONSTS } from '../spec/isa.js'

/**
 * @typedef {object} Builtin
 * @property {string} name      the name programs call (the "surface" name)
 * @property {object[]} variants  one SYSCALLS entry, or several for an overloaded name
 * @property {boolean} overloaded
 */

/** Surface name → built-in function. @type {Map<string, Builtin>} */
export const BUILTIN_FUNCTIONS = new Map()
/** Table names that are not callable (print_int, …) → the surface name to use instead. */
export const HIDDEN_NAMES = new Map()

for (const sys of SYSCALLS) {
  const name = sys.surface ?? sys.name
  let entry = BUILTIN_FUNCTIONS.get(name)
  if (!entry) {
    entry = { name, variants: [], overloaded: false }
    BUILTIN_FUNCTIONS.set(name, entry)
  }
  entry.variants.push(sys)
  if (sys.surface) {
    entry.overloaded = true
    if (sys.name !== sys.surface) HIDDEN_NAMES.set(sys.name, sys.surface)
  }
}

/** Names compiled inline: int, fix, bits, from_bits. */
export const INTRINSIC_NAMES = new Set(INTRINSICS.map((i) => i.name))

/** Built-in constants: name → int value. */
export const BUILTIN_CONSTANTS = new Map(Object.entries(BUILTIN_CONSTS))

/** True if `name` is taken in the function namespace by the console itself. */
export function isBuiltinFunctionName(name) {
  return BUILTIN_FUNCTIONS.has(name) || INTRINSIC_NAMES.has(name)
}

/** How many arguments a syscall needs at least (parameters without a default). */
export function minArgs(sys) {
  let n = 0
  for (const p of sys.params) if (p.default === undefined) n++
  return n
}

/** A syscall as a programmer would write it, e.g. "sprite(n, x, y, flip = 0, w = 1, h = 1)". */
export function signature(name, sys) {
  const params = sys.params.map((p) => (p.default === undefined ? p.name : `${p.name} = ${p.default}`))
  return `${name}(${params.join(', ')})`
}
