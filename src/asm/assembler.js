// Lantern assembler and disassembler. Isomorphic (Node + browser).
// Syntax: docs/spec/07-interfaces.md §6.

import { OPCODES, OPERAND_SIZE, SYSCALLS } from '../spec/isa.js'

const BY_NAME = new Map(OPCODES.map((o) => [o.name, o]))
const BY_OP = new Map(OPCODES.map((o) => [o.op, o]))
const SYS_BY_NAME = new Map(SYSCALLS.map((s) => [s.name, s.id]))
const SYS_BY_ID = new Map(SYSCALLS.map((s) => [s.id, s.name]))

const RANGE = {
  i8: [-128, 127],
  u8: [0, 255],
  i16: [-32768, 32767],
  u16: [0, 65535],
  i32: [-2147483648, 4294967295],
}

function parseNumber(tok) {
  if (/^-?\d+$/.test(tok)) return Number(tok)
  if (/^-?0x[0-9a-fA-F]+$/.test(tok)) {
    const neg = tok.startsWith('-')
    const v = parseInt(tok.replace('-', ''), 16)
    return neg ? -v : v
  }
  return null
}

/**
 * Assemble Lantern assembly text into bytecode.
 * @param {string} text
 * @returns {{ code: Uint8Array, labels: Record<string, number> }}
 */
export function assemble(text) {
  const items = [] // { line, kind: 'op'|'bytes', def, args, addr }
  const labels = {}
  let addr = 0
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1
    let src = lines[i]
    const semi = src.indexOf(';')
    if (semi >= 0) src = src.slice(0, semi)
    src = src.trim()
    for (;;) {
      const m = /^([A-Za-z_][A-Za-z0-9_]*):\s*/.exec(src)
      if (!m) break
      if (Object.prototype.hasOwnProperty.call(labels, m[1])) {
        throw new Error(`asm line ${lineNo}: label '${m[1]}' defined twice`)
      }
      labels[m[1]] = addr
      src = src.slice(m[0].length)
    }
    if (!src) continue
    const toks = src.split(/[\s,]+/).filter(Boolean)
    const head = toks[0]
    if (head === '.byte') {
      const bytes = toks.slice(1).map((t) => {
        const v = parseNumber(t)
        if (v === null || v < -128 || v > 255) throw new Error(`asm line ${lineNo}: bad byte '${t}'`)
        return v & 0xff
      })
      items.push({ line: lineNo, kind: 'bytes', bytes, addr })
      addr += bytes.length
      continue
    }
    const def = BY_NAME.get(head.toUpperCase())
    if (!def) throw new Error(`asm line ${lineNo}: unknown instruction '${head}'`)
    const args = toks.slice(1)
    if (args.length !== def.operands.length) {
      throw new Error(
        `asm line ${lineNo}: ${def.name} takes ${def.operands.length} operand(s), found ${args.length}`
      )
    }
    items.push({ line: lineNo, kind: 'op', def, args, addr })
    addr += 1 + def.operands.reduce((n, t) => n + OPERAND_SIZE[t], 0)
  }

  const code = new Uint8Array(addr)
  for (const it of items) {
    let p = it.addr
    if (it.kind === 'bytes') {
      for (const b of it.bytes) code[p++] = b
      continue
    }
    code[p++] = it.def.op
    it.def.operands.forEach((type, k) => {
      const tok = it.args[k]
      let v = parseNumber(tok)
      if (v === null) {
        if (it.def.name === 'SYS' && SYS_BY_NAME.has(tok)) v = SYS_BY_NAME.get(tok)
        else if (Object.prototype.hasOwnProperty.call(labels, tok)) v = labels[tok]
        else throw new Error(`asm line ${it.line}: unknown label or value '${tok}'`)
      }
      const [lo, hi] = RANGE[type]
      if (v < lo || v > hi) {
        throw new Error(`asm line ${it.line}: operand ${v} out of range for ${type}`)
      }
      const size = OPERAND_SIZE[type]
      for (let b = 0; b < size; b++) code[p++] = (v >> (8 * b)) & 0xff
    })
  }
  return { code, labels }
}

/**
 * Disassemble bytecode.
 * @param {Uint8Array} code
 * @param {{ start?: number, end?: number }} [opts]
 * @returns {{ pc: number, size: number, name: string, operands: number[], text: string }[]}
 */
export function disassemble(code, opts = {}) {
  const out = []
  let pc = opts.start ?? 0
  const end = Math.min(opts.end ?? code.length, code.length)
  while (pc < end) {
    const def = BY_OP.get(code[pc])
    if (!def) {
      out.push({ pc, size: 1, name: '.byte', operands: [code[pc]], text: `.byte ${code[pc]}` })
      pc += 1
      continue
    }
    let p = pc + 1
    const operands = []
    let truncated = false
    for (const type of def.operands) {
      const size = OPERAND_SIZE[type]
      if (p + size > code.length) {
        truncated = true
        break
      }
      let v = 0
      for (let b = 0; b < size; b++) v |= code[p + b] << (8 * b)
      if (type === 'i8') v = (v << 24) >> 24
      else if (type === 'i16') v = (v << 16) >> 16
      else if (type === 'u16') v &= 0xffff
      else if (type === 'u8') v &= 0xff
      operands.push(v)
      p += size
    }
    if (truncated) {
      out.push({ pc, size: 1, name: '.byte', operands: [code[pc]], text: `.byte ${code[pc]}` })
      pc += 1
      continue
    }
    let text = def.name
    if (def.name === 'SYS') text += ` ${SYS_BY_ID.get(operands[0]) ?? operands[0]}`
    else if (def.name === 'JMP' || def.name === 'JZ' || def.name === 'JNZ') {
      text += ` 0x${operands[0].toString(16).padStart(4, '0')}`
    } else if (def.name === 'CALL') {
      text += ` 0x${operands[0].toString(16).padStart(4, '0')} ${operands[1]}`
    } else if (def.name.startsWith('LDG') || def.name.startsWith('STG')) {
      text += ` 0x${operands[0].toString(16).padStart(4, '0')}`
    } else if (operands.length) text += ' ' + operands.join(' ')
    out.push({ pc, size: p - pc, name: def.name, operands, text })
    pc = p
  }
  return out
}
