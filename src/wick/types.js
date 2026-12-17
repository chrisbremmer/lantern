// Wick types (docs/spec/04-wick.md §2).
//
// A type is a plain object with a kind `k` and a `size` in bytes of RAM:
//   { k: 'int' | 'fix' | 'bool' | 'byte' | 'str' | 'void' | 'error' }
//   { k: 'ref', struct }                       address of a struct
//   { k: 'struct', name, fields, size }        fields: [{ name, type, offset }]
//   { k: 'array', elem, n }
// 'void' is the "type" of a call to a function with no result. 'error' marks something
// already reported; it is accepted everywhere so one mistake gives one diagnostic.
// 'nil' is what the keyword `nil` has until the checker knows which str or ref type
// is expected in its place; no variable, parameter or result ever has it.

/** @typedef {{ k: string, size: number, [key: string]: any }} Type */

export const INT = Object.freeze({ k: 'int', size: 4 })
export const FIX = Object.freeze({ k: 'fix', size: 4 })
export const BOOL = Object.freeze({ k: 'bool', size: 1 })
export const BYTE = Object.freeze({ k: 'byte', size: 1 })
export const STR = Object.freeze({ k: 'str', size: 4 })
export const VOID = Object.freeze({ k: 'void', size: 0 })
export const ERROR = Object.freeze({ k: 'error', size: 0 })
export const NIL = Object.freeze({ k: 'nil', size: 4 })

/** @returns {Type} a new, still field-less struct type */
export function makeStruct(name) {
  return { k: 'struct', name, fields: [], size: 0, complete: false, ref: null }
}

/** The (unique) `ref S` type of a struct type. */
export function refTo(struct) {
  if (!struct.ref) struct.ref = { k: 'ref', struct, size: 4 }
  return struct.ref
}

/** @returns {Type} */
export function arrayOf(elem, n) {
  return { k: 'array', elem, n, size: elem.size * n }
}

export const isError = (t) => t.k === 'error'
export const isNumeric = (t) => t.k === 'int' || t.k === 'fix'
/** Scalars are the types a local, parameter or result may have: one stack cell. */
export const isScalar = (t) => t.k === 'int' || t.k === 'fix' || t.k === 'bool' || t.k === 'str' || t.k === 'ref'
export const isAggregate = (t) => t.k === 'struct' || t.k === 'array'

/** The type you get when you read a stored value: a byte reads as an int. */
export const valueType = (t) => (t.k === 'byte' ? INT : t)

export function sameType(a, b) {
  if (a === b) return true
  if (a.k !== b.k) return false
  if (a.k === 'ref') return a.struct === b.struct
  if (a.k === 'array') return a.n === b.n && sameType(a.elem, b.elem)
  if (a.k === 'struct') return false
  return true
}

/** Source spelling of a type, e.g. "Spark[16]" or "ref Node". */
export function typeName(t) {
  switch (t.k) {
    case 'ref':
      return `ref ${t.struct.name}`
    case 'struct':
      return t.name
    case 'array':
      return `${typeName(t.elem)}[${t.n}]`
    case 'error':
      return '?'
    default:
      return t.k
  }
}

/** A type with its article, for messages: "an int", "a ref Node", "the array int[4]". */
export function describeType(t) {
  switch (t.k) {
    case 'int':
      return 'an int'
    case 'fix':
      return 'a fix'
    case 'bool':
      return 'a bool'
    case 'byte':
      return 'a byte'
    case 'str':
      return 'a str'
    case 'void':
      return 'nothing'
    case 'nil':
      return 'nil'
    case 'ref':
      return `a ref ${t.struct.name}`
    case 'struct':
      return `a whole ${t.name} struct`
    case 'array':
      return `a whole array (${typeName(t)})`
    default:
      return 'an invalid value'
  }
}
