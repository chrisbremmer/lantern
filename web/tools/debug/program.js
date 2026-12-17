// One ROM, indexed for the debugger: the whole disassembly, which function and source
// line every pc belongs to, which pcs a source-line breakpoint stops at, and the rows of
// the annotated disassembly view. No DOM.
//
// Debug info (07-interfaces.md §5, notes/issues/wick.md 29–30): `lines` are statement
// starts in ascending pc order and a pc may repeat; the line of a pc is the LAST entry
// at or before it. Locals carry a live range [start, end); parameters come first.

import { disassemble } from '../../../src/asm/assembler.js'
import { parseCart } from '../../../src/cart/text.js'
import { OP, NO_ENTRY } from '../../../src/spec/isa.js'
import { Values, hex4 } from './types.js'

/**
 * @typedef {{ pc: number, size: number, name: string, operands: number[], text: string }} Instr
 * @typedef {{ name: string, addr: number, end: number, line: number, params: number,
 *             locals: { name: string, slot: number, type: string, line: number, start?: number, end?: number }[],
 *             lastLine: number, slots: number }} Fn
 * @typedef {{ kind: 'fn', fn: Fn } | { kind: 'line', line: number, pc: number } | { kind: 'instr', index: number, pc: number }} Row
 */

/** The text of the code section of a ROM's cart (the lines its debug info counts). */
export function sourceOfRom(rom) {
  if (typeof rom?.source !== 'string') return ''
  const parsed = parseCart(rom.source)
  return parsed.ok ? parsed.cart.code : ''
}

export class Program {
  /**
   * @param {any} rom a ROM object (06-cart.md §3) with its `debug` table
   * @param {{ source?: string }} [opts] the code text, if the caller already has it
   */
  constructor(rom, opts = {}) {
    this.rom = rom
    /** @type {Uint8Array} */
    this.code = rom.code
    const debug = rom.debug ?? { lines: [], functions: [], globals: [], structs: [], consts: [] }
    this.debug = debug
    this.values = new Values(debug)
    /** The code section the debug info's line numbers refer to. */
    this.source = opts.source ?? sourceOfRom(rom)
    this.sourceLines = this.source.split('\n')
    this.entries = { init: rom.entries?.init ?? NO_ENTRY, update: rom.entries?.update ?? NO_ENTRY, draw: rom.entries?.draw ?? NO_ENTRY }

    /** @type {Instr[]} */
    this.instrs = disassemble(this.code)
    // Instruction index for every byte of code (the instruction that covers it).
    this.indexAt = new Int32Array(this.code.length + 1).fill(-1)
    this.instrs.forEach((ins, i) => {
      for (let b = 0; b < ins.size; b++) this.indexAt[ins.pc + b] = i
    })

    /** @type {{ pc: number, line: number, col: number }[]} */
    this.lines = (debug.lines ?? []).map(([pc, line, col]) => ({ pc, line, col }))

    /** @type {Fn[]} functions in address order */
    this.functions = (debug.functions ?? [])
      .map((f) => {
        let lastLine = f.line
        for (const l of this.lines) if (l.pc >= f.addr && l.pc < f.end && l.line > lastLine) lastLine = l.line
        const enter = this.code[f.addr] === OP.ENTER ? this.code[f.addr + 1] : 0
        return { ...f, lastLine, slots: f.params + enter }
      })
      .sort((a, b) => a.addr - b.addr)
    this.byName = new Map(this.functions.map((f) => [f.name, f]))

    // Breakpoint places of a line: where execution arrives at the line from another
    // line. A one-line loop (`for i in 0..9 { t += i }`) stops once, not at every
    // statement of every turn; a loop whose test is compiled at the bottom stops at
    // the top and at each test.
    /** @type {Map<number, number[]>} */
    this.lineStarts = new Map()
    let previous = -1
    for (const l of this.lines) {
      if (l.line !== previous) {
        const list = this.lineStarts.get(l.line) ?? []
        if (!list.includes(l.pc)) list.push(l.pc)
        this.lineStarts.set(l.line, list)
      }
      previous = l.line
    }

    /** @type {Row[]} */
    this.rows = this.#buildRows()
    /** Row of each instruction. */
    this.rowOfInstr = new Int32Array(this.instrs.length)
    this.rows.forEach((r, i) => {
      if (r.kind === 'instr') this.rowOfInstr[r.index] = i
    })
  }

  // -------------------------------------------------------------------------
  // Looking things up

  /** @param {number} pc @returns {Fn | null} */
  functionAt(pc) {
    const list = this.functions
    let lo = 0
    let hi = list.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      const f = list[mid]
      if (pc < f.addr) hi = mid - 1
      else if (pc >= f.end) lo = mid + 1
      else return f
    }
    return null
  }

  /**
   * The source position of a pc: the last line entry at or before it, within the same function.
   * @param {number} pc
   * @returns {{ line: number, col: number, pc: number } | null}
   */
  lineAt(pc) {
    const list = this.lines
    let lo = 0
    let hi = list.length - 1
    let found = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (list[mid].pc <= pc) {
        found = mid
        lo = mid + 1
      } else hi = mid - 1
    }
    if (found < 0) return null
    const entry = list[found]
    const fn = this.functionAt(pc)
    if (fn && entry.pc < fn.addr) return null
    return entry
  }

  /** The instruction that starts at pc, or null. @param {number} pc */
  instrAt(pc) {
    const i = pc >= 0 && pc < this.indexAt.length ? this.indexAt[pc] : -1
    return i >= 0 && this.instrs[i].pc === pc ? this.instrs[i] : null
  }

  /** Index of the instruction that covers pc (nearest one when pc is outside the code). */
  indexOfPc(pc) {
    if (this.instrs.length === 0) return -1
    if (pc < 0) return 0
    if (pc >= this.code.length) return this.instrs.length - 1
    return this.indexAt[pc]
  }

  /** @param {number} pc */
  isInstructionStart(pc) {
    return this.instrAt(pc) !== null
  }

  /**
   * Where a breakpoint on a source line stops.
   * @param {number} line 1-based, in the code section
   * @returns {number[]} pcs (empty if the line has no code)
   */
  breakpointPcs(line) {
    return this.lineStarts.get(line) ?? []
  }

  /** @param {number} line */
  lineHasCode(line) {
    return this.lineStarts.has(line)
  }

  /** The function whose source spans this line, or null. @param {number} line */
  functionOfLine(line) {
    return this.functions.find((f) => line >= f.line && line <= f.lastLine) ?? null
  }

  /**
   * The line a breakpoint asked for on `line` should go to: that line if it has code,
   * else the next line with code in the same function (or, outside every function,
   * the next line with code before the next function ends). Null when there is none.
   * @param {number} line
   * @returns {number | null}
   */
  breakableLine(line) {
    if (this.lineHasCode(line)) return line
    const fn = this.functionOfLine(line)
    const last = fn ? fn.lastLine : (this.functions.find((f) => f.line > line)?.lastLine ?? 0)
    for (let l = line + 1; l <= last; l++) if (this.lineHasCode(l)) return l
    return null
  }

  /**
   * Statement starts of a function: where "step line" may stop.
   * @param {Fn} fn
   * @returns {{ pc: number, line: number, col: number }[]}
   */
  statementsOf(fn) {
    return this.lines.filter((l) => l.pc >= fn.addr && l.pc < fn.end)
  }

  /** Entry addresses that exist. @returns {number[]} */
  entryPcs() {
    return [this.entries.init, this.entries.update, this.entries.draw].filter((pc) => pc !== NO_ENTRY && pc < this.code.length)
  }

  /**
   * The locals of a function that hold a value at pc (parameters always do).
   * @param {Fn} fn
   * @param {number} pc
   */
  liveLocals(fn, pc) {
    return fn.locals.filter((l, i) => i < fn.params || ((l.start ?? fn.addr) <= pc && pc < (l.end ?? fn.end)))
  }

  /** "update, line 17" — where a pc is, for people. @param {number} pc */
  describe(pc) {
    const fn = this.functionAt(pc)
    const at = this.lineAt(pc)
    if (!fn) return `${hex4(pc)}`
    return at ? `${fn.name}, line ${at.line}` : fn.name
  }

  // -------------------------------------------------------------------------
  // The disassembly view

  /**
   * A short note for an instruction: the global it reads or writes, the function it
   * calls, the local in a slot, the line a jump goes to, the text a string address
   * points at.
   * @param {Instr} ins
   * @returns {string}
   */
  annotate(ins) {
    const values = this.values
    const op = ins.operands[0]
    switch (ins.name) {
      case 'LDG8':
      case 'LDG32':
      case 'STG8':
      case 'STG32':
        return values.symbolize(op) ?? this.#dataLabel(op) ?? ''
      case 'CALL': {
        const fn = this.functionAt(op)
        return fn ? `${fn.name}()` : ''
      }
      case 'JMP':
      case 'JZ':
      case 'JNZ': {
        const at = this.lineAt(op)
        return at ? `→ line ${at.line}` : ''
      }
      case 'LOAD':
      case 'STORE': {
        const fn = this.functionAt(ins.pc)
        if (!fn) return ''
        const local = this.liveLocals(fn, ins.pc).find((l) => l.slot === op) ?? fn.locals.find((l) => l.slot === op)
        return local ? local.name : `slot ${op}`
      }
      case 'PUSH32': {
        if (op < 0x8000 || op > 0xffff) return ''
        const s = this.#dataLabel(op)
        if (s) return s
        const name = values.symbolize(op)
        return name && !name.includes('+') ? `&${name}` : ''
      }
      case 'BOUND':
        return `0 … ${op - 1}`
      default:
        return ''
    }
  }

  /** A string literal at addr (in the data after the globals), quoted. */
  #dataLabel(addr) {
    const data = this.rom.data
    const start = this.values.globalsEnd
    if (!data || addr < start || addr >= 0x8000 + data.length) return null
    const rel = addr - 0x8000
    if (addr !== start && data[rel - 1] !== 0) return null
    let text = ''
    for (let i = rel; i < data.length && data[i] !== 0 && text.length < 24; i++) text += String.fromCharCode(data[i])
    const cut = rel + text.length < data.length && data[rel + text.length] !== 0
    return JSON.stringify(text + (cut ? '…' : ''))
  }

  #buildRows() {
    /** @type {Row[]} */
    const rows = []
    let li = 0
    let fi = 0
    let lastLine = -1
    const fns = this.functions
    for (let i = 0; i < this.instrs.length; i++) {
      const pc = this.instrs[i].pc
      while (fi < fns.length && fns[fi].addr <= pc) {
        if (fns[fi].addr === pc) {
          rows.push({ kind: 'fn', fn: fns[fi] })
          lastLine = -1
        }
        fi++
      }
      // Source lines that start at this pc (a pc may carry several; show each new one once).
      while (li < this.lines.length && this.lines[li].pc <= pc) {
        const l = this.lines[li]
        if (l.pc === pc && l.line !== lastLine) {
          rows.push({ kind: 'line', line: l.line, pc })
          lastLine = l.line
        }
        li++
      }
      rows.push({ kind: 'instr', index: i, pc })
    }
    return rows
  }
}

/**
 * Plain-language help for a fault: what went wrong and what usually causes it.
 * @param {{ code: number, name: string, pc: number, message: string }} fault
 * @returns {string}
 */
export function explainFault(fault) {
  switch (fault?.name) {
    case 'DIV_ZERO':
      return 'The program divided by zero (with /, % or a fix division). Check the divisor before dividing.'
    case 'BOUNDS':
      return 'An array was indexed outside its size. Arrays count from 0, so the last element of a T[N] is [N - 1].'
    case 'STACK_OVERFLOW':
      return 'The data stack (4,096 cells) is full. This is usually a function that calls itself without end.'
    case 'STACK_UNDERFLOW':
      return 'An instruction needed more values than the data stack held. Compiled Wick never does this; the ROM may be damaged.'
    case 'CALL_OVERFLOW':
      return 'More than 256 calls were nested. Look for a function that keeps calling itself (or two that call each other).'
    case 'BAD_OPCODE':
      return 'The CPU met a byte that is not an instruction. The program jumped somewhere it should not, or the ROM is damaged.'
    case 'BAD_PC':
      return 'The program counter left the code ROM.'
    case 'BAD_SYSCALL':
      return 'A SYS instruction named a built-in function that does not exist.'
    case 'INTERNAL':
      return 'Lantern itself went wrong here; this is not your program\'s fault. Please report it with the cart.'
    default:
      return ''
  }
}
