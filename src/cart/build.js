// The cart builder: cart text (or a cart object) → a ROM object for the machine.
// Interface: docs/spec/07-interfaces.md §7. ROM object: docs/spec/06-cart.md §3.
// Isomorphic (Node + browser).

import { compile } from '../wick/compile.js'
import { parseCart, serializeCart, validateCart } from './text.js'

/**
 * @typedef {import('./text.js').Cart} Cart
 * @typedef {import('./rom.js').Rom} Rom
 *
 * @typedef {object} BuildDiagnostic
 * @property {'cart' | 'compile'} stage  which step found it
 * @property {string} code      the compiler's code ('E_TYPE', …); 'E_CART' or 'W_CART' for the cart stage
 * @property {string} message
 * @property {number} line      stage 'compile': 1-based line within the code section;
 *                              stage 'cart': absolute 1-based line in the cart text (0 if unknown)
 * @property {number} col       1-based column (1 when the cart stage has no column)
 * @property {number} cartLine  absolute 1-based line in the cart text, whatever the stage
 * @property {string} [section] stage 'cart' only: the section name, or 'header'
 */

/**
 * Build a cart into a ROM.
 *
 * A cart object is first written as canonical text (that text becomes `rom.source`,
 * and line numbers refer to it). The code is compiled only once the cart itself is
 * sound, so a failed build reports either cart problems or compile errors, not both.
 *
 * @param {string | Cart} textOrCart  the text of a `.lantern` file, or a cart object
 * @param {{ boundsChecks?: boolean }} [opts]  passed to the compiler
 * @returns {{ ok: true, rom: Rom, cart: Cart, warnings: BuildDiagnostic[], codeStartLine: number }
 *          | { ok: false, errors: BuildDiagnostic[], warnings: BuildDiagnostic[], codeStartLine: number }}
 *   `codeStartLine` is the cart line on which the code section's line 1 sits.
 */
export function buildCart(textOrCart, opts = {}) {
  let source
  if (typeof textOrCart === 'string') {
    source = textOrCart
  } else {
    const problems = ArrayBuffer.isView(textOrCart)
      ? [{ section: 'header', message: 'buildCart takes the text of a cart or a cart object, not bytes; decode them as UTF-8 text first' }]
      : validateCart(textOrCart)
    if (problems.length > 0) {
      const errors = problems.map((p) => cartDiagnostic('E_CART', { line: 0, ...p }))
      return { ok: false, errors, warnings: [], codeStartLine: 1 }
    }
    source = serializeCart(textOrCart)
  }

  const parsed = parseCart(source)
  const warnings = parsed.warnings.map((p) => cartDiagnostic('W_CART', p))
  if (!parsed.ok) {
    const errors = parsed.errors.map((p) => cartDiagnostic('E_CART', p))
    return { ok: false, errors, warnings, codeStartLine: 1 }
  }

  const { cart, codeStartLine } = parsed
  const fromCompiler = (d) => ({ ...d, stage: 'compile', cartLine: codeStartLine + d.line - 1 })
  const compiled = runCompiler(cart.code, opts ?? {})
  if (!compiled.ok) return { ok: false, errors: compiled.errors.map(fromCompiler), warnings, codeStartLine }
  for (const d of compiled.warnings ?? []) warnings.push(fromCompiler(d))

  const { title, author, desc } = cart.meta
  /** @type {Rom} */
  const rom = {
    code: compiled.code,
    entries: { init: compiled.entries.init, update: compiled.entries.update, draw: compiled.entries.draw },
    data: compiled.data,
    sprites: cart.sprites.slice(),
    flags: cart.flags.slice(),
    map: cart.map.slice(),
    audio: cart.audio.slice(),
    meta: { title, author, desc },
    debug: compiled.debug,
    source,
  }
  return { ok: true, rom, cart, warnings, codeStartLine }
}

/** @returns {BuildDiagnostic} */
function cartDiagnostic(code, problem) {
  return {
    stage: 'cart',
    code,
    message: problem.message,
    line: problem.line,
    col: problem.col ?? 1,
    cartLine: problem.line,
    section: problem.section,
  }
}

/** compile() promises not to throw; if it breaks that promise, say so as a diagnostic. */
function runCompiler(code, opts) {
  try {
    const result = compile(code, opts)
    if (result && (result.ok === true || Array.isArray(result.errors))) return result
    return { ok: false, errors: [internalError('the compiler returned no result')] }
  } catch (e) {
    return { ok: false, errors: [internalError(e instanceof Error ? e.message : String(e))] }
  }
}

function internalError(detail) {
  return { code: 'E_INTERNAL', message: `the compiler failed unexpectedly (${detail}); this is a bug in Lantern, not in your cart`, line: 1, col: 1 }
}
