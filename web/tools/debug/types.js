// Wick values in RAM and on the stack, decoded for people: the debugger's watch list,
// locals and "refs followed". No DOM: tested under Node against real compiled programs.
//
// Types come from the compiler's debug info as their source spelling (07-interfaces.md
// §5): "int", "fix", "bool", "byte", "str", "ref P", "P", "T[N]" (T any of those but an
// array). Layouts are 04-wick.md §2: int, fix, str and ref are 4 bytes little-endian,
// bool and byte 1 byte; structs are packed fields; arrays N packed elements.

import { formatFix } from '../../../src/machine/mathlib.js'

/**
 * @typedef {{ kind: 'int' | 'fix' | 'bool' | 'byte' | 'str' } |
 *           { kind: 'ref', struct: string } |
 *           { kind: 'struct', struct: string } |
 *           { kind: 'array', of: Type, length: number } |
 *           { kind: 'unknown', text: string }} Type
 *
 * @typedef {object} ValueNode one row of a value tree
 * @property {string} path      how to name it in Wick: "ps[1].x" (also the key for change tracking)
 * @property {string} label     what the row is called: "ps", "[1]", "x"
 * @property {string} typeText  the type as written in Wick
 * @property {Type} type
 * @property {number} addr      where it lives in RAM (-1 for a stack cell)
 * @property {number} size      bytes
 * @property {boolean} scalar   a single value that can be edited
 * @property {number | null} raw  the 32-bit value of a scalar (null for structs and arrays)
 * @property {string} text      the value as a person reads it
 * @property {boolean} expandable  has children
 */

const SCALARS = new Set(['int', 'fix', 'bool', 'byte', 'str'])

/** The most elements of one array shown as one level; bigger arrays come in groups. */
export const ARRAY_GROUP = 100

/** Characters of a string shown before it is cut off. */
export const STR_PREVIEW = 48

/**
 * Parse a type spelling from the debug info.
 * @param {string} text e.g. "ref Spark[16]"
 * @returns {Type}
 */
export function parseType(text) {
  const t = String(text ?? '').trim()
  const array = /^(.*)\[(\d+)\]$/.exec(t)
  if (array) {
    const of = parseType(array[1])
    const length = Number(array[2])
    if (of.kind === 'array' || of.kind === 'unknown' || !(length >= 1)) return { kind: 'unknown', text: t }
    return { kind: 'array', of, length }
  }
  if (SCALARS.has(t)) return { kind: /** @type {any} */ (t) }
  const ref = /^ref\s+([A-Za-z_]\w*)$/.exec(t)
  if (ref) return { kind: 'ref', struct: ref[1] }
  if (/^[A-Za-z_]\w*$/.test(t)) return { kind: 'struct', struct: t }
  return { kind: 'unknown', text: t }
}

/**
 * Write a type back as Wick spells it.
 * @param {Type} type
 * @returns {string}
 */
export function typeText(type) {
  switch (type.kind) {
    case 'array':
      return `${typeText(type.of)}[${type.length}]`
    case 'ref':
      return `ref ${type.struct}`
    case 'struct':
      return type.struct
    case 'unknown':
      return type.text
    default:
      return type.kind
  }
}

/** @param {Type} type */
export function isScalar(type) {
  return SCALARS.has(type.kind) || type.kind === 'ref'
}

/**
 * Decodes and edits Wick values for one program's debug info.
 */
export class Values {
  /**
   * @param {{ globals?: any[], structs?: any[], consts?: any[] } | null | undefined} debug
   */
  constructor(debug) {
    /** @type {Map<string, { name: string, size: number, fields: { name: string, offset: number, size: number, type: Type, typeText: string }[] }>} */
    this.structs = new Map()
    for (const s of debug?.structs ?? []) {
      this.structs.set(s.name, {
        name: s.name,
        size: s.size,
        fields: s.fields.map((f) => ({ name: f.name, offset: f.offset, size: f.size, type: parseType(f.type), typeText: f.type })),
      })
    }
    /** Globals in address order. */
    this.globals = (debug?.globals ?? [])
      .map((g) => ({ name: g.name, addr: g.addr, size: g.size, type: parseType(g.type), typeText: g.type }))
      .sort((a, b) => a.addr - b.addr)
    /** @type {Map<string, any>} */
    this.byName = new Map(this.globals.map((g) => [g.name, g]))
    const last = this.globals[this.globals.length - 1]
    /** First byte after the globals: string literals start here (04-wick.md §3 "Layout"). */
    this.globalsEnd = last ? last.addr + last.size : 0x8000
  }

  /**
   * Size in bytes of a value of this type.
   * @param {Type} type
   * @returns {number}
   */
  sizeOf(type) {
    switch (type.kind) {
      case 'bool':
      case 'byte':
        return 1
      case 'int':
      case 'fix':
      case 'str':
      case 'ref':
        return 4
      case 'struct':
        return this.structs.get(type.struct)?.size ?? 0
      case 'array':
        return this.sizeOf(type.of) * type.length
      default:
        return 0
    }
  }

  // -------------------------------------------------------------------------
  // Reading

  /**
   * The raw value of a scalar in RAM (bool and byte zero-extended, the rest 32-bit signed).
   * @param {Uint8Array} ram
   * @param {Type} type
   * @param {number} addr
   */
  read(ram, type, addr) {
    if (type.kind === 'bool' || type.kind === 'byte') return ram[addr & 0xffff]
    return read32(ram, addr)
  }

  /**
   * Text for a scalar value.
   * @param {Uint8Array} ram  to read strings and name what a ref points at
   * @param {Type} type
   * @param {number} raw
   * @returns {string}
   */
  formatScalar(ram, type, raw) {
    switch (type.kind) {
      case 'int':
      case 'byte':
        return String(raw | 0)
      case 'fix':
        return formatFixValue(raw)
      case 'bool':
        return raw === 0 ? 'false' : raw === 1 ? 'true' : `true (${raw})`
      case 'str':
        return raw === 0 ? 'nil' : quoteString(readString(ram, raw, STR_PREVIEW))
      case 'ref': {
        if (raw === 0) return 'nil'
        const name = this.symbolize(raw & 0xffff, type.struct)
        return name ? `→ ${name}` : `→ ${hex4(raw & 0xffff)}`
      }
      default:
        return hex8(raw)
    }
  }

  /**
   * A node for a value in RAM.
   * @param {Uint8Array} ram
   * @param {{ path: string, label: string, type: Type, typeText?: string, addr: number }} at
   * @returns {ValueNode}
   */
  node(ram, at) {
    const { path, label, type, addr } = at
    const tt = at.typeText ?? typeText(type)
    const size = this.sizeOf(type)
    if (isScalar(type)) {
      const raw = this.read(ram, type, addr)
      return {
        path,
        label,
        typeText: tt,
        type,
        addr,
        size,
        scalar: true,
        raw,
        text: this.formatScalar(ram, type, raw),
        expandable: type.kind === 'ref' && raw !== 0 && this.structs.has(type.struct),
      }
    }
    return { path, label, typeText: tt, type, addr, size, scalar: false, raw: null, text: this.preview(ram, type, addr), expandable: type.kind === 'struct' || type.kind === 'array' }
  }

  /**
   * A node for a scalar held in a stack cell (a local or parameter).
   * @param {Uint8Array} ram
   * @param {{ path: string, label: string, type: Type, typeText?: string }} at
   * @param {number} cell the cell's 32-bit value
   * @returns {ValueNode}
   */
  cellNode(ram, at, cell) {
    const type = at.type
    const raw = type.kind === 'bool' ? cell : cell | 0
    return {
      path: at.path,
      label: at.label,
      typeText: at.typeText ?? typeText(type),
      type,
      addr: -1,
      size: 4,
      scalar: true,
      raw,
      text: isScalar(type) ? this.formatScalar(ram, type, raw) : String(raw),
      expandable: type.kind === 'ref' && raw !== 0 && this.structs.has(type.struct),
    }
  }

  /**
   * The children of a node: struct fields, array elements (in groups of ARRAY_GROUP
   * when there are more), or the struct a non-nil ref points at.
   * @param {Uint8Array} ram
   * @param {ValueNode & { group?: [number, number] }} node
   * @returns {(ValueNode & { group?: [number, number] })[]}
   */
  children(ram, node) {
    const type = node.type
    if (type.kind === 'ref') {
      if (!node.raw) return []
      const target = { kind: 'struct', struct: type.struct }
      return this.children(ram, { ...node, type: target, addr: node.raw & 0xffff, raw: null })
    }
    if (type.kind === 'struct') {
      const s = this.structs.get(type.struct)
      if (!s) return []
      return s.fields.map((f) =>
        this.node(ram, { path: `${node.path}.${f.name}`, label: f.name, type: f.type, typeText: f.typeText, addr: (node.addr + f.offset) & 0xffff })
      )
    }
    if (type.kind === 'array') {
      const step = this.sizeOf(type.of)
      const [from, to] = node.group ?? [0, type.length]
      const count = to - from
      if (count > ARRAY_GROUP) {
        // Groups of ARRAY_GROUP, or of ARRAY_GROUP² … so no level is longer than ARRAY_GROUP.
        let span = ARRAY_GROUP
        while (count / span > ARRAY_GROUP) span *= ARRAY_GROUP
        const out = []
        for (let i = from; i < to; i += span) {
          const end = Math.min(to, i + span)
          out.push({
            path: `${node.path}[${i}..${end}]`,
            label: `[${i} … ${end - 1}]`,
            typeText: node.typeText,
            type,
            addr: node.addr,
            size: (end - i) * step,
            scalar: false,
            raw: null,
            text: `${end - i} elements`,
            expandable: true,
            group: [i, end],
            base: node.base ?? node.path,
          })
        }
        return out
      }
      const base = node.base ?? node.path
      const out = []
      for (let i = from; i < to; i++) {
        out.push(this.node(ram, { path: `${base}[${i}]`, label: `[${i}]`, type: type.of, addr: (node.addr + i * step) & 0xffff }))
      }
      return out
    }
    return []
  }

  /**
   * A one-line summary of a struct or array: `{ x: 1.5, y: 2.0, … }`, `[0, 0, 3, …]`.
   * @param {Uint8Array} ram
   * @param {Type} type
   * @param {number} addr
   * @param {number} [budget] characters
   * @returns {string}
   */
  preview(ram, type, addr, budget = 40) {
    if (type.kind === 'array') {
      if (!isScalar(type.of)) return `${typeText(type.of)} × ${type.length}`
      const step = this.sizeOf(type.of)
      const parts = []
      let used = 2
      for (let i = 0; i < type.length; i++) {
        const text = this.formatScalar(ram, type.of, this.read(ram, type.of, (addr + i * step) & 0xffff))
        if (used + text.length + 2 > budget && i > 0) {
          parts.push('…')
          break
        }
        parts.push(text)
        used += text.length + 2
      }
      return `[${parts.join(', ')}]`
    }
    if (type.kind === 'struct') {
      const s = this.structs.get(type.struct)
      if (!s) return '{ ? }'
      const parts = []
      let used = 4
      for (const f of s.fields) {
        const text = isScalar(f.type)
          ? this.formatScalar(ram, f.type, this.read(ram, f.type, (addr + f.offset) & 0xffff))
          : f.type.kind === 'array' ? `[${f.type.length}]` : '{…}'
        const part = `${f.name}: ${text}`
        if (used + part.length + 2 > budget && parts.length > 0) {
          parts.push('…')
          break
        }
        parts.push(part)
        used += part.length + 2
      }
      return `{ ${parts.join(', ')} }`
    }
    return ''
  }

  // -------------------------------------------------------------------------
  // Names for addresses, addresses for names

  /**
   * The Wick name of the place at an address: "ps[1].x", "score", "names[1]+2".
   * @param {number} addr
   * @param {string} [want]  the struct a ref points at, to name the element rather than the array
   * @returns {string | null} null when no global covers it
   */
  symbolize(addr, want) {
    const g = this.globalAt(addr)
    if (!g) return null
    return this.#descend(g.name, g.type, addr - g.addr, want)
  }

  /** The global whose bytes include addr, or null. */
  globalAt(addr) {
    const list = this.globals
    let lo = 0
    let hi = list.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      const g = list[mid]
      if (addr < g.addr) hi = mid - 1
      else if (addr >= g.addr + g.size) lo = mid + 1
      else return g
    }
    return null
  }

  /**
   * @param {string} path
   * @param {Type} type
   * @param {number} offset
   * @param {string} [want]  a struct name: name the first place of that type that
   *   starts there (a `ref P` to ps[0] is "ps[0]", not "ps"); otherwise the start of an
   *   array or struct is named by the whole
   */
  #descend(path, type, offset, want) {
    if (offset === 0) {
      if (!want || !(type.kind === 'array' || type.kind === 'struct')) return path
      if (type.kind === 'struct' && type.struct === want) return path
    }
    if (type.kind === 'array') {
      const step = this.sizeOf(type.of)
      if (step <= 0) return `${path}+${offset}`
      const i = Math.floor(offset / step)
      return this.#descend(`${path}[${i}]`, type.of, offset - i * step, want)
    }
    if (type.kind === 'struct') {
      const s = this.structs.get(type.struct)
      const f = s?.fields.find((x) => offset >= x.offset && offset < x.offset + x.size)
      if (!f) return offset === 0 ? path : `${path}+${offset}`
      return this.#descend(`${path}.${f.name}`, f.type, offset - f.offset, want)
    }
    return `${path}+${offset}`
  }

  /**
   * Find the place a Wick path names: "score", "ps[2]", "ps[2].x", "q.r.x" (through a ref).
   * @param {Uint8Array} ram  needed to follow refs
   * @param {string} text
   * @returns {{ ok: true, path: string, type: Type, typeText: string, addr: number } | { ok: false, error: string }}
   */
  resolve(ram, text) {
    const src = String(text ?? '').trim()
    const head = /^[A-Za-z_]\w*/.exec(src)
    if (!head) return { ok: false, error: 'Write the name of a global, for example score or ships[2].x.' }
    const g = this.byName.get(head[0])
    if (!g) return { ok: false, error: `There is no global called "${head[0]}" in this program.` }
    let type = g.type
    let addr = g.addr
    let path = g.name
    let rest = src.slice(head[0].length)
    while (rest.length > 0) {
      const index = /^\s*\[\s*(-?\d+)\s*\]/.exec(rest)
      const field = /^\s*\.\s*([A-Za-z_]\w*)/.exec(rest)
      if (index) {
        if (type.kind !== 'array') return { ok: false, error: `${path} is not an array, so it cannot be indexed.` }
        const i = Number(index[1])
        if (i < 0 || i >= type.length) return { ok: false, error: `${path} has ${type.length} elements, so the index must be 0 to ${type.length - 1}.` }
        addr = (addr + i * this.sizeOf(type.of)) & 0xffff
        type = type.of
        path += `[${i}]`
        rest = rest.slice(index[0].length)
      } else if (field) {
        let structName = null
        if (type.kind === 'struct') structName = type.struct
        else if (type.kind === 'ref') {
          const target = read32(ram, addr)
          if (target === 0) return { ok: false, error: `${path} is nil, so it has no fields.` }
          addr = target & 0xffff
          structName = type.struct
        } else return { ok: false, error: `${path} is not a struct, so it has no field "${field[1]}".` }
        const s = this.structs.get(structName)
        const f = s?.fields.find((x) => x.name === field[1])
        if (!f) return { ok: false, error: `${structName} has no field "${field[1]}"${s ? ` (it has ${s.fields.map((x) => x.name).join(', ')})` : ''}.` }
        addr = (addr + f.offset) & 0xffff
        type = f.type
        path += `.${f.name}`
        rest = rest.slice(field[0].length)
      } else {
        return { ok: false, error: `Cannot read "${rest.trim()}" after ${path}: use [index] or .field.` }
      }
    }
    return { ok: true, path, type, typeText: typeText(type), addr }
  }

  // -------------------------------------------------------------------------
  // Editing

  /**
   * Read what a person typed as a value of this scalar type.
   * @param {Uint8Array} ram  to resolve a global's name typed for a ref
   * @param {Type} type
   * @param {string} text
   * @returns {{ ok: true, raw: number } | { ok: false, error: string }}
   */
  parse(ram, type, text) {
    const t = String(text ?? '').trim().replace(/_/g, '')
    switch (type.kind) {
      case 'int': {
        const v = parseInteger(t)
        if (v === null) return { ok: false, error: 'An int is a whole number such as 42, -7 or 0x2A.' }
        if (v < -2147483648 || v > 0xffffffff) return { ok: false, error: 'That does not fit in an int (32 bits).' }
        return { ok: true, raw: v | 0 }
      }
      case 'byte': {
        const v = parseInteger(t)
        if (v === null || v < 0 || v > 255) return { ok: false, error: 'A byte is a whole number from 0 to 255.' }
        return { ok: true, raw: v }
      }
      case 'fix': {
        if (!/^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(t)) return { ok: false, error: 'A fix is a number such as 1.5 or -0.25.' }
        const v = Number(t)
        if (!(v >= -32768 && v < 32768)) return { ok: false, error: 'A fix must be from -32768 to 32767.99998.' }
        return { ok: true, raw: Math.round(v * 65536) | 0 }
      }
      case 'bool': {
        const lower = t.toLowerCase()
        if (lower === 'true' || lower === '1') return { ok: true, raw: 1 }
        if (lower === 'false' || lower === '0') return { ok: true, raw: 0 }
        return { ok: false, error: 'A bool is true or false.' }
      }
      case 'str':
      case 'ref': {
        if (t === 'nil' || t === '0') return { ok: true, raw: 0 }
        const v = parseInteger(t)
        if (v !== null) {
          if (v < 0 || v > 0xffff) return { ok: false, error: 'An address is from 0x0000 to 0xFFFF.' }
          return { ok: true, raw: v }
        }
        if (type.kind === 'ref') {
          const at = this.resolve(ram, t.replace(/^&\s*/, ''))
          if (at.ok) {
            if (at.type.kind !== 'struct' || at.type.struct !== type.struct) return { ok: false, error: `${at.path} is ${at.typeText}, not a ${type.struct}.` }
            return { ok: true, raw: at.addr }
          }
          return { ok: false, error: `Write nil, an address such as 0x8010, or a ${type.struct} such as &name[0]. ${at.error}` }
        }
        return { ok: false, error: 'Write nil or the address of the text, such as 0x8040.' }
      }
      default:
        return { ok: false, error: `Values of type ${typeText(type)} cannot be edited here.` }
    }
  }

  /**
   * Store a scalar in RAM as the machine would (bool and byte: the low 8 bits).
   * @param {Uint8Array} ram
   * @param {Type} type
   * @param {number} addr
   * @param {number} raw
   */
  write(ram, type, addr, raw) {
    if (type.kind === 'bool' || type.kind === 'byte') {
      ram[addr & 0xffff] = raw & 0xff
      return
    }
    for (let i = 0; i < 4; i++) ram[(addr + i) & 0xffff] = (raw >>> (8 * i)) & 0xff
  }
}

// ---------------------------------------------------------------------------
// Small helpers, exported for the other panels

/** @param {Uint8Array} ram @param {number} addr */
export function read32(ram, addr) {
  return (ram[addr & 0xffff] | (ram[(addr + 1) & 0xffff] << 8) | (ram[(addr + 2) & 0xffff] << 16) | (ram[(addr + 3) & 0xffff] << 24)) | 0
}

/**
 * A fix as a short decimal: 1.5, -0.25, 3.0, 0.00002. Exact to five places (the
 * smallest step, 1/65536, is 0.0000152…).
 * @param {number} raw
 * @returns {string}
 */
export function formatFixValue(raw) {
  const text = formatFix(raw | 0, 5)
  const trimmed = text.replace(/0+$/, '')
  if (trimmed.endsWith('.')) {
    // 1/65536 rounds down to 0.00001 at five places; anything that shows as zero but is not, says so.
    if ((raw | 0) !== 0 && /^-?0\.$/.test(trimmed)) return (raw < 0 ? '-' : '') + '0.00001'
    return trimmed + '0'
  }
  return trimmed
}

/**
 * Read a NUL-terminated string (at most `max` characters).
 * @param {Uint8Array} ram
 * @param {number} addr
 * @param {number} max
 * @returns {{ text: string, cut: boolean }}
 */
export function readString(ram, addr, max) {
  let text = ''
  for (let i = 0; i < max; i++) {
    const c = ram[(addr + i) & 0xffff]
    if (c === 0) return { text, cut: false }
    text += String.fromCharCode(c)
  }
  return { text, cut: ram[(addr + max) & 0xffff] !== 0 }
}

/** @param {{ text: string, cut: boolean }} s */
function quoteString(s) {
  let out = '"'
  for (const ch of s.text) {
    const c = ch.charCodeAt(0)
    if (ch === '"') out += '\\"'
    else if (ch === '\\') out += '\\\\'
    else if (ch === '\n') out += '\\n'
    else if (ch === '\t') out += '\\t'
    else if (c < 32 || c > 126) out += `\\x${c.toString(16).padStart(2, '0')}`
    else out += ch
  }
  return out + (s.cut ? '…"' : '"')
}

/**
 * A whole number written in decimal, hex (0x) or binary (0b), with an optional sign.
 * @param {string} t
 * @returns {number | null}
 */
export function parseInteger(t) {
  const m = /^([-+]?)(0x[0-9a-f]+|0b[01]+|\d+)$/i.exec(t)
  if (!m) return null
  const body = m[2].toLowerCase()
  const v = body.startsWith('0x') ? parseInt(body.slice(2), 16) : body.startsWith('0b') ? parseInt(body.slice(2), 2) : parseInt(body, 10)
  return m[1] === '-' ? -v : v
}

/** @param {number} n */
export function hex4(n) {
  return '0x' + (n & 0xffff).toString(16).toUpperCase().padStart(4, '0')
}

/** @param {number} n */
export function hex8(n) {
  return '0x' + (n >>> 0).toString(16).toUpperCase().padStart(8, '0')
}

/** @param {number} n */
export function hex2(n) {
  return (n & 0xff).toString(16).toUpperCase().padStart(2, '0')
}
