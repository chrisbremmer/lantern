// Read a program's global variables out of machine RAM by name, using the compiler's
// debug info (docs/spec/07-interfaces.md §5). Used by `lantern run --watch`.
//
// A watch expression is a global's name followed by any number of `[index]` and
// `.field` steps: `score`, `player.x`, `sparks[3].life`, `grid[12]`.

import { formatFix } from '../machine/mathlib.js'

const SCALAR_SIZE = { int: 4, fix: 4, bool: 1, byte: 1, str: 4 }
const MAX_STRING = 256
const MAX_ELEMENTS = 64

/**
 * @typedef {object} Watch
 * @property {string} expr the expression as written
 * @property {number} addr RAM address of the value
 * @property {string} type Wick type of the value, e.g. "fix" or "Spark[16]"
 * @property {number} size size of the value in bytes
 */

/**
 * Resolve a watch expression against a ROM's debug info.
 *
 * @param {string} expr e.g. `player.x` or `sparks[3].life`
 * @param {{ globals?: object[], structs?: object[] } | undefined} debug `rom.debug`
 * @returns {Watch}
 * @throws {Error} with a message that says what is wrong and what the choices are
 */
export function resolveWatch(expr, debug) {
  const text = String(expr).trim()
  const globals = debug?.globals
  if (!Array.isArray(globals)) {
    throw new Error(`cannot watch "${text}": this ROM has no debug information (build it from the .lantern cart)`)
  }
  const head = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text)
  if (!head) {
    throw new Error(`cannot watch "${text}": expected a global variable name, like score, player.x or sparks[3].life`)
  }
  const global = globals.find((g) => g.name === head[0])
  if (!global) {
    const names = globals.map((g) => g.name)
    const shown = names.length > 24 ? names.slice(0, 24).join(', ') + ', …' : names.join(', ')
    throw new Error(
      `cannot watch "${text}": there is no global named "${head[0]}". ` +
        (names.length ? `The globals are: ${shown}.` : 'This program has no globals.') +
        ' (Locals and constants cannot be watched.)'
    )
  }

  let addr = global.addr
  let type = global.type
  let rest = text.slice(head[0].length)
  while (rest !== '') {
    const index = /^\[\s*(\d+)\s*\]/.exec(rest)
    const field = /^\.\s*([A-Za-z_][A-Za-z0-9_]*)/.exec(rest)
    if (index) {
      const array = /^(.*)\[(\d+)\]$/.exec(type)
      if (!array) throw new Error(`cannot watch "${text}": ${describe(text, rest)} is a ${type}, not an array`)
      const i = Number(index[1])
      const count = Number(array[2])
      if (i >= count) {
        throw new Error(`cannot watch "${text}": index ${i} is outside ${describe(text, rest)}, which has ${count} elements (0–${count - 1})`)
      }
      type = array[1]
      addr += i * sizeOf(type, debug)
      rest = rest.slice(index[0].length)
    } else if (field) {
      const struct = (debug.structs ?? []).find((s) => s.name === type)
      if (!struct) throw new Error(`cannot watch "${text}": ${describe(text, rest)} is a ${type}, which has no fields`)
      const f = struct.fields.find((x) => x.name === field[1])
      if (!f) {
        throw new Error(
          `cannot watch "${text}": struct ${type} has no field "${field[1]}". Its fields are: ${struct.fields.map((x) => x.name).join(', ')}.`
        )
      }
      addr += f.offset
      type = f.type
      rest = rest.slice(field[0].length)
    } else {
      throw new Error(`cannot watch "${text}": did not understand "${rest}". Use [index] and .field, like sparks[3].life`)
    }
  }
  return { expr: text, addr: addr & 0xffff, type, size: sizeOf(type, debug) }
}

/** The part of a watch expression that has been consumed so far, for messages. */
function describe(text, rest) {
  return `"${text.slice(0, text.length - rest.length)}"`
}

/**
 * Size in bytes of a Wick type, by its source spelling.
 * @param {string} type
 * @param {{ structs?: object[] }} debug
 * @returns {number}
 */
export function sizeOf(type, debug) {
  const array = /^(.*)\[(\d+)\]$/.exec(type)
  if (array) return Number(array[2]) * sizeOf(array[1], debug)
  if (type in SCALAR_SIZE) return SCALAR_SIZE[type]
  if (type.startsWith('ref ')) return 4
  const struct = (debug.structs ?? []).find((s) => s.name === type)
  if (struct) return struct.size
  throw new Error(`unknown type "${type}" in the debug information`)
}

/**
 * Read the current value of a resolved watch.
 *
 * @param {Uint8Array} ram the machine's 64 KB
 * @param {Watch} watch
 * @param {{ structs?: object[] }} debug
 * @returns {unknown} int and byte → number; fix → number (value, not raw); bool →
 *   boolean; str → string; ref → address; array → array (first 64 elements); struct →
 *   object by field name
 */
export function readWatch(ram, watch, debug) {
  return readValue(ram, watch.addr, watch.type, debug)
}

function readValue(ram, addr, type, debug) {
  const a = addr & 0xffff
  const array = /^(.*)\[(\d+)\]$/.exec(type)
  if (array) {
    const elementSize = sizeOf(array[1], debug)
    const count = Math.min(Number(array[2]), MAX_ELEMENTS)
    const out = []
    for (let i = 0; i < count; i++) out.push(readValue(ram, a + i * elementSize, array[1], debug))
    return out
  }
  if (type === 'int') return read32(ram, a)
  if (type === 'fix') return read32(ram, a) / 65536
  if (type === 'bool') return ram[a] !== 0
  if (type === 'byte') return ram[a]
  if (type === 'str') return readString(ram, read32(ram, a) & 0xffff)
  if (type.startsWith('ref ')) return read32(ram, a) & 0xffff
  const struct = (debug.structs ?? []).find((s) => s.name === type)
  if (struct) {
    const out = {}
    for (const f of struct.fields) out[f.name] = readValue(ram, a + f.offset, f.type, debug)
    return out
  }
  throw new Error(`unknown type "${type}" in the debug information`)
}

function read32(ram, addr) {
  return (
    ram[addr & 0xffff] |
    (ram[(addr + 1) & 0xffff] << 8) |
    (ram[(addr + 2) & 0xffff] << 16) |
    (ram[(addr + 3) & 0xffff] << 24)
  )
}

function readString(ram, addr) {
  if (addr === 0) return ''
  let out = ''
  for (let i = 0; i < MAX_STRING; i++) {
    const c = ram[(addr + i) & 0xffff]
    if (c === 0) return out
    out += String.fromCharCode(c)
  }
  return out + '…'
}

/**
 * Format a watched value for a person: fix values with four digits, as `trace` does.
 * @param {Uint8Array} ram
 * @param {Watch} watch
 * @param {{ structs?: object[] }} debug
 * @returns {string}
 */
export function formatWatch(ram, watch, debug) {
  return formatValue(ram, watch.addr, watch.type, debug)
}

function formatValue(ram, addr, type, debug) {
  const a = addr & 0xffff
  const array = /^(.*)\[(\d+)\]$/.exec(type)
  if (array) {
    const elementSize = sizeOf(array[1], debug)
    const total = Number(array[2])
    const parts = []
    for (let i = 0; i < Math.min(total, MAX_ELEMENTS); i++) parts.push(formatValue(ram, a + i * elementSize, array[1], debug))
    if (total > MAX_ELEMENTS) parts.push(`… ${total - MAX_ELEMENTS} more`)
    return `[${parts.join(', ')}]`
  }
  if (type === 'fix') return formatFix(read32(ram, a), 4)
  if (type === 'str') return JSON.stringify(readString(ram, read32(ram, a) & 0xffff))
  if (type.startsWith('ref ')) return '0x' + (read32(ram, a) & 0xffff).toString(16).padStart(4, '0')
  const struct = (debug.structs ?? []).find((s) => s.name === type)
  if (struct) {
    return `{${struct.fields.map((f) => `${f.name}: ${formatValue(ram, a + f.offset, f.type, debug)}`).join(', ')}}`
  }
  return String(readValue(ram, a, type, debug))
}
