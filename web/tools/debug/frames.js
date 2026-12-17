// Stack frames: the call stack and the data stack of a paused machine, named from the
// debug info. No DOM.
//
// 01-machine.md §2 "Calls": CALL pushes (return pc, caller's FP) and sets
// FP = SP − nargs, so the arguments are the callee's first locals; ENTER n reserves the
// rest. A caller's cells therefore run from its FP up to its callee's FP, and the
// innermost frame's from FP to SP. `machine.callStack()` lists the return addresses,
// innermost last; entry k holds the FP of frame k.

import { parseType } from './types.js'

/**
 * @typedef {object} FrameLocal
 * @property {string} name
 * @property {string} type
 * @property {number} slot
 * @property {number} cell   stack index
 * @property {number} value  the cell's value
 * @property {boolean} param
 *
 * @typedef {object} Frame
 * @property {number} depth    0 = the entry (outermost)
 * @property {import('./program.js').Fn | null} fn
 * @property {number} pc       where this frame is: the current pc, or the CALL it is waiting on
 * @property {number | null} line
 * @property {number} base     first stack cell of the frame (its FP)
 * @property {number} top      one past its last cell
 * @property {FrameLocal[]} locals  live locals, in slot order
 */

/**
 * The frames of the call stack, innermost first.
 * @param {import('./program.js').Program} program
 * @param {{ pc: number, sp: number, fp: number, stack: Int32Array }} cpu
 * @param {{ pc: number, fp: number }[]} calls  `machine.callStack()`
 * @returns {Frame[]}
 */
export function stackFrames(program, cpu, calls) {
  const depth = calls.length
  /** @type {Frame[]} */
  const frames = []
  for (let k = depth; k >= 0; k--) {
    const inner = k === depth
    // A caller is waiting inside its CALL instruction, just before the return address.
    const pc = inner ? cpu.pc : Math.max(0, calls[k].pc - 1)
    const base = inner ? cpu.fp : calls[k].fp
    // A caller's cells end where its callee's frame begins.
    const top = inner ? cpu.sp : k + 1 === depth ? cpu.fp : calls[k + 1].fp
    const fn = program.functionAt(pc)
    const at = program.lineAt(pc)
    const locals = []
    if (fn) {
      for (const l of program.liveLocals(fn, pc)) {
        const cell = base + l.slot
        if (cell >= top || cell < 0 || cell >= cpu.stack.length) continue
        locals.push({ name: l.name, type: l.type, slot: l.slot, cell, value: cpu.stack[cell], param: fn.locals.indexOf(l) < fn.params })
      }
      locals.sort((a, b) => a.slot - b.slot)
    }
    frames.push({ depth: k, fn, pc, line: at ? at.line : null, base, top: Math.max(base, top), locals })
  }
  return frames
}

/**
 * One row per cell of the data stack, bottom first, with what each one is.
 * @param {Frame[]} frames  from stackFrames
 * @param {{ sp: number, stack: Int32Array }} cpu
 * @returns {{ cell: number, value: number, depth: number, name: string | null, type: string | null, frameStart: boolean }[]}
 */
export function stackCells(frames, cpu) {
  const byCell = new Map()
  const owner = new Int32Array(Math.max(cpu.sp, 0)).fill(-1)
  for (const f of frames) {
    for (let c = f.base; c < f.top && c < cpu.sp; c++) if (c >= 0) owner[c] = f.depth
    for (const l of f.locals) byCell.set(l.cell, l)
  }
  const starts = new Set(frames.map((f) => f.base))
  const out = []
  for (let c = 0; c < cpu.sp; c++) {
    const l = byCell.get(c)
    out.push({ cell: c, value: cpu.stack[c], depth: owner[c], name: l ? l.name : null, type: l ? l.type : null, frameStart: starts.has(c) })
  }
  return out
}

/** The parsed type of a local, cached. */
const typeCache = new Map()
/** @param {string} text */
export function localType(text) {
  let t = typeCache.get(text)
  if (!t) {
    t = parseType(text)
    typeCache.set(text, t)
  }
  return t
}
