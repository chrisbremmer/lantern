// What the player's fault screen says: the fault's name, a sentence in plain words,
// the machine's own message, and the source line it happened on. No DOM.
//
// The source position comes from the same `locate` the command-line tool uses, so
// `lantern run` and the player always point at the same line. src/host/report.js is
// listed with the Node-only modules, but it imports nothing from Node; a unit test
// (tests/unit/web/libplay/fault.test.js) fails if that changes.

import { locate } from '../../../src/host/report.js'

/** One plain sentence per fault, for someone who has not read the machine's manual. */
export const FAULT_PLAIN = Object.freeze({
  BAD_OPCODE: 'The program ran into bytes that are not an instruction.',
  STACK_OVERFLOW: 'The program piled more values on its stack than the machine can hold.',
  STACK_UNDERFLOW: 'The program took a value from an empty stack.',
  CALL_OVERFLOW: 'Functions called each other too deeply, most likely one that keeps calling itself.',
  DIV_ZERO: 'The program divided a number by zero.',
  BOUNDS: 'The program used an index outside its array.',
  BAD_PC: 'The program jumped to a place outside its own code.',
  BAD_SYSCALL: 'The program called a built-in function that does not exist.',
  INTERNAL: 'The console itself tripped. This is a bug in Lantern, not in the game.',
})

/** The longest source line shown before it is cut. */
const LINE_LIMIT = 120

/**
 * @typedef {object} FaultView
 * @property {string} name        'DIV_ZERO'
 * @property {string} plain       a sentence in plain words
 * @property {string} message     the machine's message
 * @property {string | null} fn   the function it happened in
 * @property {number} line        line of the cart's code, 1-based; 0 when unknown
 * @property {number} col         column, 1-based; 0 when unknown
 * @property {string | null} text the source line, tabs as spaces, cut if very long
 * @property {number} caret       where to put a caret under `text`: a column from 1, or 0 for none
 * @property {string} where       'in update, code line 7' — '' when nothing is known
 * @property {{ fn: string | null, line: number }[]} stack  callers, innermost first (at most 6)
 */

/**
 * Describe the fault a machine has stopped with.
 *
 * @param {{ fault: { code: number, name: string, pc: number, message: string } | null,
 *           rom?: { debug?: object } | null, callStack?: () => { pc: number }[] }} machine
 * @param {string | null | undefined} code  the cart's Wick source (`cart.code`), for the source line
 * @returns {FaultView | null} null when the machine has no fault
 */
export function describeFault(machine, code) {
  const fault = machine?.fault
  if (!fault) return null
  const debug = machine.rom?.debug
  let where = null
  try {
    where = locate(debug, fault.pc)
  } catch {
    where = null
  }
  const line = where?.line ?? 0
  const col = where?.col ?? 0
  let text = null
  let caret = 0
  if (line > 0 && typeof code === 'string') {
    const lines = code.split('\n')
    if (line <= lines.length) {
      const raw = lines[line - 1].replace(/\r$/, '').replace(/\t/g, ' ')
      // Drop the indentation: the screen is narrow and the caret moves with it.
      const indent = raw.length - raw.trimStart().length
      text = raw.slice(indent)
      caret = col > indent && col - indent <= text.length + 1 ? col - indent : 0
      if (text.length > LINE_LIMIT) {
        text = text.slice(0, LINE_LIMIT) + ' …'
        if (caret > LINE_LIMIT) caret = 0
      }
    }
  }

  const stack = []
  let frames = []
  try {
    frames = typeof machine.callStack === 'function' ? machine.callStack() : []
  } catch {
    frames = []
  }
  for (let i = frames.length - 1; i >= 0 && stack.length < 6; i--) {
    // A return address is just past its CALL; step back into the call to find the caller's line.
    const caller = locate(debug, frames[i].pc - 1)
    if (caller) stack.push({ fn: caller.fn, line: caller.line })
  }

  const parts = []
  if (where?.fn) parts.push(`in ${where.fn}`)
  if (line > 0) parts.push(`code line ${line}`)
  return {
    name: fault.name,
    plain: FAULT_PLAIN[fault.name] ?? 'The program did something the machine cannot do.',
    message: fault.message,
    fn: where?.fn ?? null,
    line,
    col,
    text,
    caret,
    where: parts.join(', '),
    stack,
  }
}

/**
 * The first build errors of a cart, as lines for a person.
 * @param {{ stage?: string, line?: number, cartLine?: number, message: string }[]} errors
 * @param {number} [limit] how many to list; default 3
 * @returns {{ lines: string[], more: number }}
 */
export function buildErrorLines(errors, limit = 3) {
  const list = Array.isArray(errors) ? errors : []
  const lines = list.slice(0, limit).map((error) => {
    const line = error.stage === 'compile' ? error.line : (error.cartLine ?? error.line)
    const where = line > 0 ? `${error.stage === 'compile' ? 'Code line' : 'Line'} ${line}: ` : ''
    return where + error.message
  })
  return { lines, more: Math.max(0, list.length - lines.length) }
}
