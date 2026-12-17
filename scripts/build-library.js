#!/usr/bin/env node
// Generate games/index.json, the library index (docs/spec/08-web.md §7), from the
// headers of games/*.lantern.
//
//   node scripts/build-library.js               check every cart, then write games/index.json
//   node scripts/build-library.js --check       check every cart and that the index is up to date; write nothing
//   node scripts/build-library.js --keep-going  write an index of the carts that pass even if some fail
//   node scripts/build-library.js --dir <games directory> --out <index file> --quiet
//
// A cart gets into the index only if it is a valid cart, its code compiles, its header
// has a title, its `poster` is a tick number, its `demo` is a readable input script and
// the game runs to its poster tick without a fault. Anything else is printed as
// `file:line:col: CODE message` and the script exits with status 1, leaving the index
// as it was (unless --keep-going). Exit status 2 means the command line was wrong.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildCart } from '../src/cart/build.js'
import { parseInputScript } from '../src/host/input.js'
import { runCart } from '../src/host/headless.js'
import { entryFromCart, formatIndex, sortEntries } from '../web/lib/library/entry.js'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/**
 * @typedef {import('../web/lib/library/entry.js').LibraryEntry} LibraryEntry
 *
 * @typedef {object} CartReport
 * @property {string} file       file name inside the games directory
 * @property {LibraryEntry | null} entry  null when the cart has errors
 * @property {string[]} errors   lines ready to print, each starting with the file name
 * @property {string[]} warnings
 */

/**
 * Check one cart and make its index entry.
 *
 * @param {string} file  file name, e.g. "glow-worm.lantern"
 * @param {string} text  the cart text
 * @param {{ label?: string }} [opts]  label: how to name the file in messages (default: `file`)
 * @returns {CartReport}
 */
export function checkCart(file, text, opts = {}) {
  const label = opts.label ?? file
  /** @type {string[]} */
  const errors = []
  /** @type {string[]} */
  const warnings = []
  const done = (entry) => ({ file, entry: errors.length > 0 ? null : entry, errors, warnings })

  const built = buildCart(text)
  for (const w of built.warnings ?? []) warnings.push(`${label}:${positionOf(w)}: ${w.code} ${w.message}`)
  if (!built.ok) {
    for (const e of built.errors) errors.push(`${label}:${positionOf(e)}: ${e.code} ${e.message}`)
    return done(null)
  }

  const header = entryFromCart(file, built.cart.meta)
  for (const w of header.warnings) warnings.push(`${label}: ${w}`)
  for (const e of header.errors) errors.push(`${label}: ${e}`)

  const demoProblem = checkDemo(built.cart.meta.demo)
  if (demoProblem !== null) errors.push(`${label}: the demo script in the header is not a valid input script: ${demoProblem}`)
  if (header.entry === null || demoProblem !== null) return done(null)

  // Play it the way the library card will: to the poster tick, on the demo's inputs.
  const run = runCart(built.rom, { ticks: header.entry.poster, input: header.entry.demo })
  if (run.fault) {
    const line = lineOfPc(built.rom.debug, run.fault.pc)
    errors.push(
      `${label}:${line > 0 ? `${built.codeStartLine + line - 1}:1` : '0:1'}: FAULT ${run.fault.name} on tick ${run.faultTick}, ` +
        `before the poster tick ${header.entry.poster}: ${run.fault.message}`
    )
  } else if (run.presentedFrames === 0 && header.entry.poster > 0) {
    warnings.push(`${label}: the game presents no frame in its first ${header.entry.poster} ticks, so its library card will be blank`)
  } else if (isOneColour(run.machine)) {
    warnings.push(`${label}: the frame at the poster tick ${header.entry.poster} is a single flat colour; choose a tick that shows the game`)
  }
  return done(header.entry)
}

/**
 * Check every `*.lantern` file in a directory and build the index.
 *
 * @param {{ dir?: string }} [opts]  dir: the games directory (default: games/ in this repository)
 * @returns {{ dir: string, reports: CartReport[], entries: LibraryEntry[], text: string, ok: boolean }}
 *   `entries` are the carts that passed, sorted by title; `text` is the index file for them
 */
export function buildLibrary(opts = {}) {
  const dir = path.resolve(opts.dir ?? path.join(REPO_ROOT, 'games'))
  const files = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.lantern'))
    .sort()
  const shown = shownPath(dir)
  const reports = files.map((file) => {
    const label = path.join(shown, file)
    let text
    try {
      text = fs.readFileSync(path.join(dir, file), 'utf8')
    } catch (error) {
      return { file, entry: null, errors: [`${label}: cannot read the file (${error instanceof Error ? error.message : error})`], warnings: [] }
    }
    return checkCart(file, text, { label })
  })

  // Two carts with one title would be indistinguishable on the shelf.
  const byTitle = new Map()
  for (const report of reports) {
    if (!report.entry) continue
    const key = report.entry.title.toLowerCase()
    if (byTitle.has(key)) {
      report.warnings.push(`${path.join(shown, report.file)}: has the same title as ${byTitle.get(key)} ("${report.entry.title}")`)
    } else {
      byTitle.set(key, report.file)
    }
  }

  const entries = sortEntries(reports.flatMap((r) => (r.entry ? [r.entry] : [])))
  return { dir, reports, entries, text: formatIndex(entries), ok: reports.every((r) => r.errors.length === 0) }
}

/**
 * What is wrong with a demo input script (07-interfaces.md §8), or null when it is
 * fine or there is none.
 * @param {unknown} demo
 * @returns {string | null}
 */
export function checkDemo(demo) {
  if (typeof demo !== 'string' || demo.trim() === '') return null
  try {
    parseInputScript(demo)
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

/** A path as messages show it: relative to where the command was run when it is inside, absolute otherwise. */
function shownPath(file) {
  const relative = path.relative(process.cwd(), file)
  return relative === '' ? '.' : relative.startsWith('..') || path.isAbsolute(relative) ? file : relative
}

/** "line:col" of a build diagnostic within the cart file. */
function positionOf(diagnostic) {
  return `${diagnostic.cartLine || 0}:${diagnostic.col || 1}`
}

/** The code-section line of the statement that contains `pc`, or 0. */
function lineOfPc(debug, pc) {
  let line = 0
  for (const [at, l] of debug?.lines ?? []) {
    if (at > pc) break
    line = l
  }
  return line
}

function isOneColour(machine) {
  const front = machine.front
  for (let i = 1; i < front.length; i++) if (front[i] !== front[0]) return false
  return true
}

const USAGE = `usage: node scripts/build-library.js [--check] [--keep-going] [--dir <games directory>] [--out <index file>] [--quiet]

  (no options)   check every games/*.lantern, then write games/index.json
  --check        check the carts and that the index is up to date; write nothing
  --keep-going   write an index of the carts that pass even if others fail (still exits 1)
  --dir <dir>    read carts from <dir> instead of games/
  --out <file>   write the index to <file> instead of <dir>/index.json
  --quiet        print only problems`

/**
 * @param {string[]} argv
 * @returns {{ check: boolean, keepGoing: boolean, quiet: boolean, help: boolean, dir?: string, out?: string } | { error: string }}
 */
export function parseArgs(argv) {
  const opts = { check: false, keepGoing: false, quiet: false, help: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--check') opts.check = true
    else if (arg === '--keep-going') opts.keepGoing = true
    else if (arg === '--quiet' || arg === '-q') opts.quiet = true
    else if (arg === '--help' || arg === '-h') opts.help = true
    else if (arg === '--dir' || arg === '--out') {
      const value = argv[++i]
      if (value === undefined || value.startsWith('--')) return { error: `${arg} needs a path after it` }
      opts[arg.slice(2)] = value
    } else {
      return { error: `unknown option "${arg}"` }
    }
  }
  if (opts.check && opts.keepGoing) return { error: '--check writes nothing, so it cannot be combined with --keep-going' }
  return opts
}

/**
 * The command line. Returns the exit status.
 * @param {string[]} argv  arguments after the script name
 * @param {{ out?: (line: string) => void, err?: (line: string) => void }} [io]
 * @returns {number} 0 fine, 1 a cart failed or the index is stale, 2 bad usage
 */
export function main(argv, io = {}) {
  const out = io.out ?? ((line) => console.log(line))
  const err = io.err ?? ((line) => console.error(line))
  const opts = parseArgs(argv)
  if ('error' in opts) {
    err(`build-library: ${opts.error}\n\n${USAGE}`)
    return 2
  }
  if (opts.help) {
    out(USAGE)
    return 0
  }

  let result
  try {
    result = buildLibrary({ dir: opts.dir })
  } catch (error) {
    err(`build-library: cannot read the games directory (${error instanceof Error ? error.message : error})`)
    return 1
  }
  const indexFile = path.resolve(opts.out ?? path.join(result.dir, 'index.json'))
  const shownIndex = shownPath(indexFile)

  for (const report of result.reports) {
    for (const line of report.warnings) err(`warning: ${line}`)
    for (const line of report.errors) err(`error: ${line}`)
  }
  if (!opts.quiet) {
    for (const e of result.entries) {
      const demo = e.demo === '' ? 'no demo' : 'demo'
      out(`  ${e.slug.padEnd(20)} ${e.title} — ${e.genre || 'no genre'}, poster tick ${e.poster}, ${demo}`)
    }
  }

  const failed = result.reports.filter((r) => r.errors.length > 0)
  if (failed.length > 0) {
    err(
      `build-library: ${failed.length} of ${result.reports.length} carts did not pass (${failed.map((r) => r.file).join(', ')}).` +
        (opts.check ? '' : opts.keepGoing ? ' The index lists only the others.' : ` ${shownIndex} was not changed.`)
    )
    if (opts.check || !opts.keepGoing) return 1
  }

  let current = null
  try {
    current = fs.readFileSync(indexFile, 'utf8')
  } catch {
    // no index yet
  }
  if (opts.check) {
    if (current !== result.text) {
      err(`build-library: ${shownIndex} is ${current === null ? 'missing' : 'out of date'}; run "node scripts/build-library.js" to regenerate it`)
      return 1
    }
    if (!opts.quiet) out(`${shownIndex} is up to date (${count(result.entries.length)}).`)
    return 0
  }

  if (current !== result.text) {
    try {
      fs.writeFileSync(indexFile, result.text)
    } catch (error) {
      err(`build-library: cannot write ${shownIndex} (${error instanceof Error ? error.message : error})`)
      return 1
    }
  }
  if (!opts.quiet) out(`${current === result.text ? 'unchanged' : 'wrote'} ${shownIndex} (${count(result.entries.length)}).`)
  return failed.length > 0 ? 1 : 0
}

function count(n) {
  return `${n} ${n === 1 ? 'game' : 'games'}`
}

function isMainModule() {
  if (!process.argv[1]) return false
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isMainModule()) process.exitCode = main(process.argv.slice(2))
