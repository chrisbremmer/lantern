// The Wick compiler: source text → Lantern bytecode, data image and debug info.
// Interface: docs/spec/07-interfaces.md §5. Language: docs/spec/04-wick.md.
//
// Pipeline: lexer.js → parser.js → checker.js → codegen.js. Isomorphic (Node + browser).

import { lex } from './lexer.js'
import { parse } from './parser.js'
import { check } from './checker.js'
import { generate } from './codegen.js'

/**
 * @typedef {{ code: string, message: string, line: number, col: number }} Diagnostic
 *
 * @typedef {object} CompileSuccess
 * @property {true} ok
 * @property {Uint8Array} code     bytecode for the code ROM
 * @property {Uint8Array} data     image copied to 0x8000 at boot: globals, then strings
 * @property {{ init: number, update: number, draw: number }} entries  0xFFFF when absent
 * @property {object} debug        line table, functions, globals, structs, consts
 * @property {Diagnostic[]} warnings
 *
 * @typedef {{ ok: false, errors: Diagnostic[] }} CompileFailure
 */

/** More diagnostics than this are not useful to anyone. */
const MAX_DIAGNOSTICS = 100

/** Source order, without exact duplicates. */
function tidy(diagnostics) {
  const sorted = diagnostics
    .map((d, i) => [d, i])
    .sort((a, b) => a[0].line - b[0].line || a[0].col - b[0].col || a[1] - b[1])
    .map(([d]) => d)
  const out = []
  for (const d of sorted) {
    const prev = out[out.length - 1]
    if (prev && prev.line === d.line && prev.col === d.col && prev.code === d.code) continue
    out.push(d)
    if (out.length === MAX_DIAGNOSTICS) break
  }
  return out
}

function compileSource(source, opts) {
  const lexed = lex(source)
  const parsed = parse(lexed.tokens, lexed.badLines)
  const program = check(parsed.ast)
  const errors = [...lexed.errors, ...parsed.errors, ...program.errors]
  if (errors.length > 0) return { ok: false, errors: tidy(errors) }

  const out = generate(program, opts)
  if (out.errors.length > 0) return { ok: false, errors: tidy(out.errors) }
  return {
    ok: true,
    code: out.code,
    data: out.data,
    entries: out.entries,
    debug: out.debug,
    warnings: tidy(program.warnings),
  }
}

/**
 * Compile a Wick program.
 *
 * Never throws: every problem with the source comes back as a diagnostic with a
 * code (docs/spec/04-wick.md §8), a message and a 1-based line and column, in
 * source order.
 *
 * @param {string} source
 * @param {{ boundsChecks?: boolean }} [opts] boundsChecks (default true): emit a BOUND
 *   check before every array index
 * @returns {CompileSuccess | CompileFailure}
 */
export function compile(source, opts = {}) {
  try {
    return compileSource(typeof source === 'string' ? source : String(source ?? ''), opts ?? {})
  } catch (e) {
    const tooDeep = e instanceof RangeError
    return {
      ok: false,
      errors: [
        {
          code: tooDeep ? 'E_LIMIT' : 'E_INTERNAL',
          message: tooDeep
            ? 'the program is too deeply nested or has an expression that is too long for the compiler; split it into smaller pieces'
            : `the compiler itself failed (${e && e.message ? e.message : e}); this is a bug in the compiler, not in your program`,
          line: 1,
          col: 1,
        },
      ],
    }
  }
}
