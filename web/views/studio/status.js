// What the preview console says about the cart: the build status line, the list of
// problems, the memory meters and a fault report. Pure functions over the results of
// `workspace.build()` (docs/spec/07-interfaces.md §7) and the machine's fault; no DOM.

import { toolForSection } from './deck.js'
import { NO_ENTRY } from '../../../src/spec/isa.js'

/** Bytes of bytecode a ROM may hold (docs/spec/00-overview.md). */
export const CODE_LIMIT = 65536

/** Bytes of program RAM: the data image (globals, then strings) is copied to 0x8000. */
export const RAM_LIMIT = 32768

const RAM_BASE = 0x8000

/**
 * @typedef {object} RevealTarget  where a click on a problem goes
 * @property {string | null} tool  a tool id, or null for the cart details dialog
 * @property {number} [line]      1-based line of the code section
 * @property {number} [col]       1-based column
 * @property {string} [message]
 * @property {string} [code]      the diagnostic's code ('E_TYPE' …)
 * @property {string} [section]   for cart problems: the section of the cart text
 *
 * @typedef {object} Problem
 * @property {'error' | 'warning'} severity
 * @property {string} where       short place: '12:5', 'map', 'cart line 30', 'header'
 * @property {string} code        'E_UNDEFINED', 'E_CART' …
 * @property {string} message
 * @property {number} line        code line for the compile stage, else the cart line (0 if unknown)
 * @property {number} col
 * @property {'compile' | 'cart'} stage
 * @property {RevealTarget | null} target  null when there is nowhere to go
 *
 * @typedef {object} BuildSummary
 * @property {'none' | 'ok' | 'warn' | 'error'} kind
 * @property {string} text         the status line
 * @property {Problem[]} problems  errors first, then warnings, each in source order
 * @property {number} errors
 * @property {number} warnings
 * @property {number} codeErrors   errors the Code tool can show (the tab's badge)
 * @property {string | null} note  something worth knowing about a cart that builds
 *   (a program without draw() runs, but the screen stays dark)
 */

/** "1 error", "3 errors". */
export function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

/**
 * A code line named in a cart-stage message ("code line 12 (…) would be read as a
 * section line"), so that the problem can still be clicked. 0 when there is none.
 * @param {string} message
 * @returns {number}
 */
function codeLineIn(message) {
  const match = /\bcode line (\d+)\b/.exec(typeof message === 'string' ? message : '')
  return match ? Number(match[1]) : 0
}

/**
 * @param {any} d  a BuildDiagnostic
 * @param {'error' | 'warning'} severity
 * @returns {Problem}
 */
function toProblem(d, severity) {
  const message = typeof d?.message === 'string' ? d.message : String(d?.message ?? 'unknown problem')
  const code = typeof d?.code === 'string' ? d.code : ''
  const line = Number.isInteger(d?.line) && d.line > 0 ? d.line : 0
  const col = Number.isInteger(d?.col) && d.col > 0 ? d.col : 1
  if (d?.stage === 'compile') {
    return {
      severity,
      where: line > 0 ? `${line}:${col}` : 'code',
      code,
      message,
      line,
      col,
      stage: 'compile',
      target: { tool: 'code', line: line || 1, col, message, code },
    }
  }
  const section = typeof d?.section === 'string' ? d.section : ''
  const cartLine = Number.isInteger(d?.cartLine) && d.cartLine > 0 ? d.cartLine : line
  /** @type {RevealTarget | null} */
  let target = null
  if (section === 'code') {
    const codeLine = codeLineIn(message)
    target = { tool: 'code', line: codeLine || 1, col: 1, message, code }
  } else if (section === 'header') {
    target = { tool: null, section, message, code }
  } else if (toolForSection(section)) {
    target = { tool: toolForSection(section), section, message, code }
  }
  const where = section === 'code' && codeLineIn(message) ? `${codeLineIn(message)}:1` : cartLine > 0 ? `cart line ${cartLine}` : section || 'cart'
  return { severity, where, code, message, line: cartLine, col, stage: 'cart', target }
}

/**
 * Turn a build result into what the status line and the problem list show.
 * @param {any} result  what `workspace.build()` returned, or null before the first build
 * @returns {BuildSummary}
 */
export function summarizeBuild(result) {
  if (result === null || result === undefined || typeof result !== 'object') {
    return { kind: 'none', text: 'Not built yet', problems: [], errors: 0, warnings: 0, codeErrors: 0, note: null }
  }
  const errors = (Array.isArray(result.errors) ? result.errors : []).map((d) => toProblem(d, 'error'))
  const warnings = (Array.isArray(result.warnings) ? result.warnings : []).map((d) => toProblem(d, 'warning'))
  const problems = [...errors, ...warnings]
  const codeErrors = errors.filter((p) => p.target?.tool === 'code').length
  if (!result.ok || errors.length > 0) {
    const count = Math.max(1, errors.length)
    const tail = warnings.length > 0 ? `, ${plural(warnings.length, 'warning')}` : ''
    return { kind: 'error', text: `Build failed: ${plural(count, 'error')}${tail}`, problems, errors: count, warnings: warnings.length, codeErrors, note: null }
  }
  // Someone starting from an empty cart gets a dark screen and no reason why without this.
  const note = result.rom?.entries?.draw === NO_ENTRY ? 'There is no draw() function, so nothing is drawn on the screen.' : null
  if (warnings.length > 0) {
    return { kind: 'warn', text: `Built with ${plural(warnings.length, 'warning')}`, problems, errors: 0, warnings: warnings.length, codeErrors: 0, note }
  }
  return { kind: 'ok', text: 'Built: no errors', problems, errors: 0, warnings: 0, codeErrors: 0, note }
}

/**
 * How much of the machine a built cart uses.
 * @param {any} result  a build result
 * @returns {{ code: number, codeLimit: number, ram: number, ramLimit: number } | null}
 *   null when the cart did not build (there is nothing to measure)
 */
export function memoryUsage(result) {
  const rom = result && result.ok ? result.rom : null
  if (!rom || !rom.code) return null
  const code = rom.code.length
  let ram = rom.data ? rom.data.length : 0
  // The data image may leave out a zero tail; the globals table says where RAM use ends.
  for (const g of rom.debug?.globals ?? []) {
    const end = g.addr - RAM_BASE + g.size
    if (Number.isFinite(end) && end > ram) ram = end
  }
  return { code, codeLimit: CODE_LIMIT, ram: Math.min(ram, RAM_LIMIT), ramLimit: RAM_LIMIT }
}

/**
 * A byte count: '225 B', '1.4 KB', '12 KB'. With `compact` the unit is one letter
 * ('1.4 K'), so that every value fits the five characters of a meter's read-out.
 * @param {number} bytes
 * @param {{ compact?: boolean }} [options]
 * @returns {string}
 */
export function formatBytes(bytes, { compact = false } = {}) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1000) return `${Math.round(bytes)} B`
  const kb = bytes / 1024
  return `${kb < 9.95 ? kb.toFixed(1) : Math.round(kb)} ${compact ? 'K' : 'KB'}`
}

/**
 * A share for a meter read-out: '0%', '<1%', '42%', '100%'.
 * @param {number} value
 * @param {number} max
 * @returns {string}
 */
export function formatShare(value, max) {
  if (!(value > 0) || !(max > 0)) return '0%'
  const percent = (value / max) * 100
  if (percent < 1) return '<1%'
  return `${Math.min(100, Math.round(percent))}%`
}

/**
 * The source position of a code address, from the compiler's debug info: the LAST
 * line entry at or before `pc` (07-interfaces.md §5).
 * @param {any} debug
 * @param {number} pc
 * @returns {{ line: number, col: number } | null}
 */
export function lineOfPc(debug, pc) {
  const lines = debug?.lines
  if (!Array.isArray(lines) || !Number.isInteger(pc)) return null
  let lo = 0
  let hi = lines.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid][0] <= pc) {
      found = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  if (found < 0) return null
  return { line: lines[found][1], col: lines[found][2] ?? 1 }
}

/**
 * The function a code address is in.
 * @param {any} debug
 * @param {number} pc
 * @returns {string | null}
 */
export function functionOfPc(debug, pc) {
  for (const fn of debug?.functions ?? []) {
    if (pc >= fn.addr && pc < fn.end) return fn.name
  }
  return null
}

/**
 * What to say about a fault (docs/spec/01-machine.md): its name, the message, and the
 * source line when the ROM has debug info.
 * @param {{ code?: number, name?: string, pc?: number, message?: string } | null} fault
 * @param {any} debug  `rom.debug`, or null
 * @returns {{ title: string, message: string, where: string, target: RevealTarget | null } | null}
 */
export function describeFault(fault, debug) {
  if (!fault) return null
  const name = typeof fault.name === 'string' && fault.name ? fault.name : 'FAULT'
  const message = typeof fault.message === 'string' && fault.message ? fault.message : 'The program stopped.'
  const at = Number.isInteger(fault.pc) ? lineOfPc(debug, fault.pc) : null
  const fn = Number.isInteger(fault.pc) ? functionOfPc(debug, fault.pc) : null
  let where = ''
  if (at) where = `line ${at.line}${fn ? ` in ${fn}()` : ''}`
  else if (Number.isInteger(fault.pc)) where = `at address ${fault.pc.toString(16).toUpperCase().padStart(4, '0')}`
  return {
    title: name,
    message,
    where,
    target: at ? { tool: 'code', line: at.line, col: at.col, message: `${name}: ${message}`, code: name } : null,
  }
}

/**
 * The words for the console's state lamp.
 * @param {string} state  a ConsoleRuntime state
 * @param {string | null} [reason]  why it is paused
 * @returns {string}
 */
export function stateLabel(state, reason = null) {
  switch (state) {
    case 'running':
      return 'Running'
    case 'paused':
      return reason === 'breakpoint' ? 'At a breakpoint' : reason === 'hidden' ? 'Waiting' : 'Paused'
    case 'fault':
      return 'Fault'
    case 'halted':
      return 'Halted'
    default:
      return 'Off'
  }
}

/** One screen row and column, in pixels. */
const SCREEN_W = 192
const SCREEN_H = 128

/**
 * How large the preview screen can be in a pane: a whole number of CSS pixels per
 * console pixel that leaves `padX`/`padY` around the screen for its glow and
 * `reserve` pixels of height for the controls and read-outs.
 *
 * @param {number} paneWidth
 * @param {number} paneHeight
 * @param {{ padX?: number, padY?: number, reserve?: number, max?: number }} [o]
 * @returns {{ scale: number, width: number, height: number }} the stage's size
 */
export function fitPreview(paneWidth, paneHeight, { padX = 24, padY = 24, reserve = 0, max = 6 } = {}) {
  const byWidth = Math.floor((paneWidth - 2 * padX) / SCREEN_W)
  const byHeight = Math.floor((paneHeight - reserve - 2 * padY) / SCREEN_H)
  const scale = Math.max(1, Math.min(max, byWidth, byHeight))
  return { scale, width: scale * SCREEN_W + 2 * padX, height: scale * SCREEN_H + 2 * padY }
}
