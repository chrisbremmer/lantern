// Turning what the machine knows (a pc, a diagnostic, a ROM) into text for a person:
// source excerpts, fault reports and disassembly listings. Used by the command-line tool.

import { disassemble } from '../asm/assembler.js'
import { NO_ENTRY } from '../spec/isa.js'
import { MEM } from '../spec/memory.js'

const hex4 = (n) => '0x' + (n & 0xffff).toString(16).padStart(4, '0')

/**
 * Find the function and source position of a code address.
 *
 * @param {{ lines?: number[][], functions?: object[] } | undefined} debug `rom.debug`
 * @param {number} pc
 * @returns {{ fn: string | null, line: number, col: number } | null}
 *   `line` is 1-based within the cart's code section (0 if unknown); null when there is
 *   no debug information at all
 */
export function locate(debug, pc) {
  if (!debug) return null
  const functions = debug.functions ?? []
  const fn = functions.find((f) => pc >= f.addr && pc < f.end) ?? null
  // A pc outside every known function (a wild jump, say) has no source position; the
  // nearest earlier statement would be a misleading answer.
  if (!fn && functions.length > 0) return null
  const lines = debug.lines ?? []
  let lo = 0
  let hi = lines.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid][0] <= pc) {
      found = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  // A statement belongs to the function it starts in; do not borrow the last line of
  // the previous function for code that has no line of its own.
  const entry = found >= 0 && (!fn || lines[found][0] >= fn.addr) ? lines[found] : null
  if (!fn && !entry) return null
  return {
    fn: fn ? fn.name : null,
    line: entry ? entry[1] : fn ? fn.line : 0,
    col: entry ? entry[2] : 1,
  }
}

/**
 * A source line with a caret under a column, for printing under a message:
 *
 *        12 | let x = 10 / d
 *           |         ^
 *
 * @param {string} text the whole text the line number refers to
 * @param {number} line 1-based
 * @param {number} [col] 1-based; no caret if omitted or 0
 * @param {number} [shownLine] the number to print, if different from `line`
 * @returns {string} two lines (or one without a caret), no trailing newline; '' if
 *   there is no such line
 */
export function excerpt(text, line, col = 0, shownLine = line) {
  if (typeof text !== 'string' || !(line >= 1)) return ''
  const lines = text.split('\n')
  if (line > lines.length) return ''
  let source = lines[line - 1].replace(/\r+$/, '').replace(/\t/g, ' ')
  const limit = 160
  if (source.length > limit) source = source.slice(0, limit) + ' …'
  const gutter = String(shownLine).padStart(6)
  let out = `${gutter} | ${source}`
  if (col >= 1 && col <= source.length + 1) out += `\n${' '.repeat(gutter.length)} | ${' '.repeat(col - 1)}^`
  return out
}

/**
 * @typedef {object} SourceInfo
 * @property {string} [file] name to print in locations
 * @property {string} [text] the cart text
 * @property {number} [codeStartLine] cart line on which the code section's line 1 sits
 * @property {string} [code] the Wick source alone, used when the cart text is unknown
 */

/** `file:line:col` for a code-section position, using cart line numbers when known. */
function position(where, source) {
  if (!where || !where.line) return ''
  const start = source.codeStartLine
  if (source.text !== undefined && start) {
    return `${source.file ?? 'cart'}:${start + where.line - 1}:${where.col}`
  }
  return `code line ${where.line}:${where.col}`
}

/**
 * Describe a fault for a person: what happened, in which function, on which source
 * line (shown with a caret), and who called it.
 *
 * @param {object} machine a machine in the `fault` state
 * @param {SourceInfo} [source]
 * @param {{ tick?: number }} [extra] tick: 0-based tick on which the fault happened
 * @returns {{ text: string, fn: string | null, line: number, col: number, cartLine: number,
 *   stack: { fn: string | null, line: number, cartLine: number }[] }}
 *   `line` is within the code section, `cartLine` in the cart file (0 when unknown)
 */
export function faultReport(machine, source = {}, extra = {}) {
  const fault = machine.fault
  if (!fault) return { text: '', fn: null, line: 0, col: 0, cartLine: 0, stack: [] }
  const debug = machine.rom?.debug
  const where = locate(debug, fault.pc)
  const cartLineOf = (line) => (line && source.text !== undefined && source.codeStartLine ? source.codeStartLine + line - 1 : 0)

  const out = []
  const when = extra.tick !== undefined && extra.tick >= 0 ? ` on tick ${extra.tick}` : ''
  out.push(`FAULT ${fault.name} (code ${fault.code}) at pc ${hex4(fault.pc)}${when}`)
  out.push(`  ${fault.message}`)
  if (where && where.line) {
    out.push(`  at ${position(where, source)}${where.fn ? `, in fn ${where.fn}` : ''}`)
    const cartLine = cartLineOf(where.line)
    const shown = cartLine
      ? excerpt(source.text, cartLine, where.col)
      : source.code !== undefined
        ? excerpt(source.code, where.line, where.col)
        : ''
    if (shown) out.push(shown)
  } else if (where && where.fn) {
    out.push(`  in fn ${where.fn}`)
  } else if (!debug) {
    out.push('  (no debug information in this ROM, so the source line is unknown; run the .lantern cart to see it)')
  }

  const stack = []
  const frames = typeof machine.callStack === 'function' ? machine.callStack() : []
  for (let i = frames.length - 1; i >= 0; i--) {
    // The return address is just past the CALL; step back into it to find the caller's line.
    const caller = locate(debug, frames[i].pc - 1)
    stack.push({ fn: caller?.fn ?? null, line: caller?.line ?? 0, cartLine: cartLineOf(caller?.line ?? 0) })
    const name = caller?.fn ? `fn ${caller.fn}` : `pc ${hex4(frames[i].pc)}`
    const at = caller && caller.line ? ` at ${position(caller, source)}` : ''
    out.push(`  called from ${name}${at}`)
    if (stack.length === 8 && i > 0) {
      out.push(`  … and ${i} more`)
      break
    }
  }

  return {
    text: out.join('\n'),
    fn: where?.fn ?? null,
    line: where?.line ?? 0,
    col: where?.col ?? 0,
    cartLine: cartLineOf(where?.line ?? 0),
    stack,
  }
}

/**
 * A disassembly listing of a ROM: address, bytes and instruction per line, with
 * function headers, the source line each statement came from and the names of the
 * globals and functions that instructions refer to (when the ROM has debug info).
 *
 * @param {object} rom ROM object
 * @param {{ code?: string, codeStartLine?: number }} [opts] code: the Wick source, to
 *   print beside the listing; codeStartLine: the cart line of the code section's first
 *   line, so that the listing shows cart line numbers (default 1: code-section numbers)
 * @returns {string} ends with a newline
 */
export function formatListing(rom, opts = {}) {
  const debug = rom.debug
  const functions = debug?.functions ?? []
  const globals = debug?.globals ?? []
  const sourceLines = typeof opts.code === 'string' ? opts.code.split('\n') : null
  const lineOffset = (opts.codeStartLine ?? 1) - 1
  const out = []

  const title = rom.meta?.title
  if (title) out.push(`; ${title}`)
  const dataLength = rom.data?.length ?? 0
  out.push(`; code: ${rom.code.length} bytes   data: ${dataLength} bytes at ${hex4(MEM.PROGRAM)}`)
  const entry = (name) => {
    const addr = rom.entries?.[name]
    return `${name} ${addr === undefined || addr === NO_ENTRY ? '(none)' : hex4(addr)}`
  }
  out.push(`; entries: ${entry('init')}  ${entry('update')}  ${entry('draw')}`)

  const functionAt = new Map(functions.map((f) => [f.addr, f]))
  const linesAt = new Map()
  for (const [pc, line] of debug?.lines ?? []) if (!linesAt.has(pc)) linesAt.set(pc, line)
  const globalName = (addr) => {
    const g = globals.find((x) => addr >= x.addr && addr < x.addr + Math.max(1, x.size))
    if (!g) return ''
    return addr === g.addr ? g.name : `${g.name}+${addr - g.addr}`
  }

  let lastLine = 0
  for (const ins of disassemble(rom.code)) {
    const fn = functionAt.get(ins.pc)
    if (fn) {
      const params = fn.params
        ? (fn.locals ?? [])
            .filter((l) => l.slot < fn.params)
            .sort((a, b) => a.slot - b.slot)
            .map((l) => `${l.name}: ${l.type}`)
            .join(', ') || `${fn.params} params`
        : ''
      out.push('')
      out.push(`; fn ${fn.name}(${params})   line ${fn.line + lineOffset}`)
      lastLine = 0
    }
    const line = linesAt.get(ins.pc)
    if (line !== undefined && line !== lastLine) {
      const text = sourceLines && sourceLines[line - 1] !== undefined ? sourceLines[line - 1].trim() : ''
      out.push(`;${String(line + lineOffset).padStart(5)} | ${text}`.trimEnd())
      lastLine = line
    }
    let bytes = ''
    for (let i = 0; i < ins.size; i++) bytes += rom.code[ins.pc + i].toString(16).padStart(2, '0') + ' '
    let note = ''
    if (ins.name === 'CALL') {
      const target = functionAt.get(ins.operands[0])
      if (target) note = target.name
    } else if (ins.name.startsWith('LDG') || ins.name.startsWith('STG')) {
      note = globalName(ins.operands[0])
    } else if (ins.name === 'PUSH32' || ins.name === 'PUSH16') {
      // Addresses of globals and strings are pushed as plain numbers.
      const v = ins.operands[0]
      if (v >= MEM.PROGRAM && v <= 0xffff) note = globalName(v)
    }
    const body = `${ins.pc.toString(16).padStart(4, '0')}  ${bytes.padEnd(16)}${ins.text}`
    out.push(note ? `${body.padEnd(44)} ; ${note}` : body)
  }

  if (globals.length) {
    out.push('')
    out.push('; globals')
    for (const g of globals) {
      out.push(`;   ${hex4(g.addr)}  ${String(g.size).padStart(5)}  ${g.name}: ${g.type}`)
    }
  }
  return out.join('\n') + '\n'
}
