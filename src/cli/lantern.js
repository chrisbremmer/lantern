#!/usr/bin/env node
// The Lantern command-line tool. See docs/spec/07-interfaces.md §9.
//
//   node src/cli/lantern.js <command> [arguments]
//
// Exit codes: 0 success; 1 the cart has errors, the program faulted or a file could
// not be read or written; 2 the command line itself was wrong.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildCart } from '../cart/build.js'
import { parseCart } from '../cart/text.js'
import { encodeRom, decodeRom } from '../cart/rom.js'
import { runCart, toRGBA } from '../host/headless.js'
import { encodePNG } from '../host/png.js'
import { encodeWAV } from '../host/wav.js'
import { parseInputScript, editDistance } from '../host/input.js'
import { renderSheet } from '../host/sheet.js'
import { excerpt, faultReport, formatListing } from '../host/report.js'
import { resolveWatch, readWatch, formatWatch } from '../host/watch.js'
import { starterCart, titleFromName } from '../host/starter.js'
import { profileCart, formatProfile } from '../host/profile.js'
import { parseStripRange, renderStrip } from '../host/strip.js'
import { screenText, formatScreenText, screenDump } from '../host/screen.js'
import { analyseSound, formatSound } from '../host/sound.js'
import { verifyCart, formatVerify, VERIFY_TICKS } from '../host/verify.js'
import { SCREEN_W, SCREEN_H, REG, SAVE_SLOTS } from '../spec/memory.js'

const CYCLES_PER_TICK = 500000
const WAV_RATE = 44100
const MAX_TICKS = 10_000_000
const SAVE_BYTES = SAVE_SLOTS * 4

const MAIN_HELP = `Lantern — a fantasy console. Command-line tool.

Usage: lantern <command> [arguments]        (run as: node src/cli/lantern.js …)

Commands:
  check  <cart>                 build a cart and report errors and warnings
  build  <cart> -o <file.rom>   build a cart into a binary ROM
  run    <cart|rom> [options]   run headless: traces, screenshots, filmstrips, screen text,
                                watched variables, sound, a JSON summary
  profile <cart|rom> [options]  where the cycles go: per tick, per function, per line
  sound  <cart|rom> [options]   the sound data as text: envelopes, patterns, songs, warnings
  verify <cart> [options]       check a game against the library bar (docs/games/brief.md)
  disasm <cart|rom>             list the bytecode beside the source
  sheet  <cart> -o <file.png>   draw the sprite sheet and tile map as a picture
  new    <name>                 write a starter cart, <name>.lantern
  help   [command]              show help for a command

A cart is a .lantern text file; a ROM is a built .rom file.
Exit codes: 0 ok, 1 errors in the cart or a fault while running, 2 bad command line.

Examples:
  lantern new glow-worm
  lantern check glow-worm.lantern
  lantern run glow-worm.lantern --ticks 300 --keys "0:- 30:RIGHT 90:RIGHT+A" --shot 60,300 --out out/shots
  lantern run glow-worm.lantern --demo --strip 120:240:8 --out out/strip
  lantern run glow-worm.lantern --demo --ticks 600 --watch player.x,lives --watch-every 60
  lantern profile glow-worm.lantern --demo --ticks 1200
  lantern verify games/glow-worm.lantern
`

const HELP = {
  check: `Usage: lantern check <cart>

Build the cart without writing anything and print every problem as

  file:line:col: CODE message

followed by the source line. Line numbers are lines of the cart file. Errors have
codes starting with E_, warnings with W_.

Exit code: 0 if the cart builds (warnings allowed), 1 if it has errors.
`,
  build: `Usage: lantern build <cart> -o <file.rom>

Build the cart and write the binary ROM (docs/spec/06-cart.md §4). The ROM contains
the bytecode, the art and sound data, the debug information and the cart's source.

Options:
  -o, --out <file.rom>   where to write the ROM (required)

Exit code: 0 if the ROM was written, 1 if the cart has errors.
`,
  run: `Usage: lantern run <cart|rom> [options]

Run a game without a screen. Prints the program's trace() output, a fault report if
the program stops with a fault (with the source line), and last a one-line JSON
summary. The run is deterministic: the same cart, seed and input give the same result.

Options:
  --ticks N            how many 1/60 s ticks to run (default 60, or enough to reach
                       the last --shot)
  --keys "SCRIPT"      input script, e.g. "0:- 30:RIGHT 90:RIGHT+A 200:-"
  --input FILE         read the input script from a file (lines starting with # are comments)
  --seed N             random seed (decimal or 0x hex)
  --shot A,B,C         save a screenshot after A, B and C ticks have run
  --shot-every N       save a screenshot every N ticks
  --out DIR            folder for screenshots, written as DIR/shot-<tick>.png (default out/shots)
  --scale N            enlarge screenshots N times, 1-16 (default 3)
  --wav FILE           record the sound to a 44.1 kHz mono WAV file
  --save FILE          battery file: save memory (16 slots, 64 bytes) is read from FILE
                       if it exists and written back to it after the run
  --demo               use the cart's own "demo:" header as the input script
  --strip FROM:TO:STEP write a filmstrip: the frames after FROM, FROM+STEP, … TO ticks on
                       one contact sheet, each labelled with its tick, written as
                       DIR/strip-FROM-TO.png (more sheets, -2, -3 …, if they do not fit
                       on one picture about 1600 pixels wide); a tick that presented no
                       new frame is labelled so
  --strip-scale N      size of each frame on the filmstrip, 1-4 (default 2)
  --text A,B           print the text on screen after A and B ticks: what the built-in
                       font drew, with position and colour, e.g. @(60,40) c6: GAME OVER
  --dump A,B           print the screen after A and B ticks as characters: one hex digit
                       per pixel, the most common colour as '.'
  --watch A,B          print these globals at each screenshot and in the summary;
                       fields and elements work too: player.x, sparks[3].life, pool[2]
  --watch-every N      also print the watched globals every N ticks: watch @N: …
  --trace-ticks        prefix each trace line with the tick it was logged on: [12] text
  --quiet              do not print the trace log or warnings (faults and the summary still are)

Input scripts: tokens tick:BUTTONS separated by spaces. BUTTONS is - for none or names
from LEFT RIGHT UP DOWN A B START joined with +; 2.LEFT is pad 2. A token holds from
its tick (0-based) until the next token.

Summary fields: ticks, frames (ticks on which a frame was presented), state
(running | halted | fault), fault, traces (count), cpu (average and peak share of the
per-tick cycle budget, in percent), shots and wav (files written), watch, and with
--save: save (the 16 slots after the run).

Exit code: 0 if the run finished without a fault, 1 on a fault or build error.
`,
  disasm: `Usage: lantern disasm <cart|rom>

Print the bytecode: address, bytes and instruction, one per line, with function
headers, the source line of each statement, and the names of globals and called
functions. A ROM without debug information is listed bare.
`,
  sheet: `Usage: lantern sheet <cart|rom> -o <file.png> [options]

Draw the cart's art as one picture: the 128 x 128 sprite sheet with sprite numbers
along its edges (sprite n = row label + column label), beside it the used part of the
tile map drawn with those sprites, and the default palette. The cart's code does not
have to compile.

Options:
  -o, --out <file.png>   where to write the picture (required)
  --scale N              enlarge the sheet N times, 1-16 (default 4)
  --no-map               leave the tile map out
`,
  new: `Usage: lantern new <name> [options]

Write a starter cart to <name>.lantern: a lantern that walks around a small room, with
a tune and a sound effect. It builds and runs as it is. <name> may include a folder.

Options:
  --title "TEXT"    title (default: made from the name, glow-worm -> Glow Worm)
  --author "TEXT"   author
  --force           overwrite an existing file
`,
  profile: `Usage: lantern profile <cart|rom> [options]

Run the game headless, one instruction at a time, and report where its cycles go:

- cycles per tick: average, peak (and on which tick), the ticks that lagged (presented
  no frame because the 500,000-cycle budget ran out), and a bar of the load per second;
- functions: calls per frame, self cycles (its own instructions and built-in calls) and
  total cycles (with everything it calls), per frame and as a share of the run;
- built-in calls: how often each is called and what it costs (drawing calls are charged
  extra cycles for the pixels they touch, docs/spec/01-machine.md §2);
- the busiest source lines, with their text (line numbers are lines of the cart file).

The run is the same as "lantern run" with the same input and seed would make; the
report says so if it could not reproduce it exactly.

Options:
  --ticks N            ticks to run (default 600)
  --keys "SCRIPT"      input script, as for run
  --input FILE         input script from a file
  --demo               use the cart's own "demo:" header as the input
  --seed N             random seed
  --top N              rows per table (default 12)
  --json               print the numbers as JSON instead of a report

Exit code: 0 if the run finished without a fault, 1 on a fault or build error.
`,
  sound: `Usage: lantern sound <cart|rom> [options]

Print a cart's sound data in a form you can judge without listening:

- each instrument: its wave, the envelope as numbers and as a little graph of the level
  over the first ticks of a note and after its release;
- each pattern: speed, length, how long it lasts, and its rows with note names,
  frequencies, instruments and volumes;
- each song: its order rows with the pattern on each channel, the duration of every row
  and of the whole song;
- warnings: patterns of one order row that last different times (the shorter ones are
  cut or fall silent), sound effects whose instrument has release 0 (their last row is
  cut short), notes outside a comfortable range, clashing intervals sounding together
  (a semitone or a tritone), and instruments that patterns use but that are empty.

Options:
  --song N       only this song (and the patterns it uses)
  --pattern N    only this pattern
  --json         print the analysis as JSON
`,
  verify: `Usage: lantern verify <cart> [options]

Check a game against what docs/games/brief.md asks of a library cart, as
tests/games/library.test.js does:

- it builds with no warnings that matter (W_UNUSED is allowed);
- its header has title, author, desc, genre, poster and demo; poster is a tick number;
  demo is a valid input script that keeps playing for at least 600 ticks;
- a run of 3,600 ticks (or up to the poster, if later) with the demo has no fault and
  presents a frame on at least 99% of ticks;
- the poster frame is not blank (two colours or more, 1% of pixels off the background);
- a second run gives exactly the same frames.

It also prints the average and peak cycle use, and a note when the busiest tick uses
more than 80% of the budget.

Options:
  --ticks N     length of the run (default 3600)

Exit code: 0 if the cart meets the bar, 1 if not.
`,
  help: `Usage: lantern help [command]

Show help for a command, or the list of commands.
`,
}

/** Options each command accepts: name → 'flag' | 'value' | 'list' (repeatable, comma-separated). */
const OPTIONS = {
  check: {},
  build: { out: 'value' },
  run: {
    ticks: 'value',
    keys: 'value',
    input: 'value',
    seed: 'value',
    shot: 'list',
    'shot-every': 'value',
    out: 'value',
    scale: 'value',
    wav: 'value',
    save: 'value',
    watch: 'list',
    'watch-every': 'value',
    'trace-ticks': 'flag',
    quiet: 'flag',
    demo: 'flag',
    strip: 'value',
    'strip-scale': 'value',
    text: 'list',
    dump: 'list',
  },
  profile: { ticks: 'value', keys: 'value', input: 'value', seed: 'value', demo: 'flag', top: 'value', json: 'flag' },
  sound: { song: 'value', pattern: 'value', json: 'flag' },
  verify: { ticks: 'value' },
  disasm: {},
  sheet: { out: 'value', scale: 'value', 'no-map': 'flag' },
  new: { title: 'value', author: 'value', force: 'flag' },
  help: {},
}
const SHORT = { o: 'out', q: 'quiet', h: 'help' }

/** The command line was wrong (exit code 2). */
class UsageError extends Error {}
/** The command could not do its job (exit code 1); the message is already for a person. */
class Failure extends Error {}

/**
 * @typedef {object} Io
 * @property {(text: string) => void} out write to standard output
 * @property {(text: string) => void} err write to standard error
 * @property {string} cwd folder that relative paths are resolved against
 */

/**
 * Run the tool.
 * @param {string[]} argv arguments after `lantern`, e.g. ['run', 'game.lantern', '--ticks', '120']
 * @param {Partial<Io>} [io] where output goes (default: this process)
 * @returns {number} exit code
 */
export function main(argv, io = {}) {
  /** @type {Io} */
  const full = {
    out: io.out ?? ((text) => process.stdout.write(text)),
    err: io.err ?? ((text) => process.stderr.write(text)),
    cwd: io.cwd ?? process.cwd(),
  }
  const [command, ...rest] = argv
  try {
    if (command === undefined || command === '--help' || command === '-h') {
      full.out(MAIN_HELP)
      return command === undefined ? 2 : 0
    }
    if (command === '--version' || command === '-v') {
      full.out(`lantern ${readVersion()}\n`)
      return 0
    }
    if (!Object.hasOwn(COMMANDS, command)) {
      const guess = closest(command, Object.keys(COMMANDS))
      throw new UsageError(
        `unknown command "${command}".` +
          (guess ? ` Did you mean "${guess}"?` : '') +
          ` Commands: ${Object.keys(COMMANDS).join(', ')}. Run "lantern help" for details.`
      )
    }
    const args = parseArgs(command, rest)
    if (args.help) {
      full.out(HELP[command])
      return 0
    }
    return COMMANDS[command](args, full)
  } catch (err) {
    if (err instanceof UsageError) {
      full.err(`lantern: ${err.message}\n`)
      if (command && Object.hasOwn(HELP, command)) full.err(`Run "lantern help ${command}" for usage.\n`)
      return 2
    }
    if (err instanceof Failure) {
      full.err(`lantern: ${err.message}\n`)
      return 1
    }
    throw err
  }
}

const COMMANDS = {
  check: commandCheck,
  build: commandBuild,
  run: commandRun,
  profile: commandProfile,
  sound: commandSound,
  verify: commandVerify,
  disasm: commandDisasm,
  sheet: commandSheet,
  new: commandNew,
  help: commandHelp,
}

// ---------------------------------------------------------------------------
// Arguments

/**
 * @param {string} command
 * @param {string[]} argv
 * @returns {{ positionals: string[], options: Record<string, any>, help: boolean }}
 */
function parseArgs(command, argv) {
  const spec = OPTIONS[command]
  const positionals = []
  /** @type {Record<string, any>} */
  const options = {}
  let help = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') {
      positionals.push(...argv.slice(i + 1))
      break
    }
    if (!arg.startsWith('-') || arg === '-') {
      positionals.push(arg)
      continue
    }
    let name
    let inline
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=')
      name = eq < 0 ? arg.slice(2) : arg.slice(2, eq)
      if (eq >= 0) inline = arg.slice(eq + 1)
    } else {
      name = SHORT[arg.slice(1)] ?? arg.slice(1)
    }
    if (name === 'help') {
      help = true
      continue
    }
    const kind = spec[name]
    if (!kind) {
      const known = Object.keys(spec).map((k) => '--' + k)
      const guess = closest('--' + name, known)
      throw new UsageError(
        `"${command}" has no option "${arg.split('=')[0]}".` +
          (guess ? ` Did you mean ${guess}?` : '') +
          (known.length ? ` Its options are: ${known.join(' ')}.` : ' It takes no options.')
      )
    }
    if (kind === 'flag') {
      if (inline !== undefined) throw new UsageError(`--${name} does not take a value`)
      options[name] = true
      continue
    }
    const value = inline ?? argv[++i]
    if (value === undefined) throw new UsageError(`--${name} needs a value`)
    if (kind === 'list') (options[name] ??= []).push(...value.split(',').map((s) => s.trim()).filter(Boolean))
    else if (name in options) throw new UsageError(`--${name} was given twice`)
    else options[name] = value
  }
  return { positionals, options, help }
}

/** The candidate closest to `word` (at most three edits away), or null. */
function closest(word, candidates) {
  let best = null
  let bestDistance = 4
  for (const c of candidates) {
    const d = editDistance(word.toLowerCase(), c.toLowerCase())
    if (d < bestDistance) {
      best = c
      bestDistance = d
    }
  }
  return best
}

/** Parse a whole number option (decimal, or 0x hex), checking its range. */
function wholeNumber(name, text, min, max) {
  const ok = /^[+-]?\d+$/.test(text) || /^0x[0-9a-f]+$/i.test(text)
  const n = ok ? Number(text) : NaN
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    const range = max === Infinity ? `${min} or more` : `from ${min} to ${max}`
    throw new UsageError(`${name} must be a whole number ${range} (got "${text}")`)
  }
  return n
}

/**
 * Exactly one positional argument, or a usage error that says what is missing.
 * @param {{ positionals: string[] }} args
 * @param {string} what what the argument is, e.g. "a cart file"
 * @param {string} usage the command's usage line, e.g. "lantern check <cart>"
 * @param {string} command
 */
function onePositional(args, what, usage, command) {
  if (args.positionals.length === 0) throw new UsageError(`"${command}" needs ${what}: ${usage}`)
  if (args.positionals.length > 1) {
    throw new UsageError(
      `"${command}" takes one ${what.replace(/^an? /, '')}, but got ${args.positionals.length}: ${args.positionals.join(' ')}`
    )
  }
  return args.positionals[0]
}

function readVersion() {
  try {
    const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../package.json')
    return JSON.parse(fs.readFileSync(file, 'utf8')).version ?? '?'
  } catch {
    return '?'
  }
}

// ---------------------------------------------------------------------------
// Files

function readBytes(file, io) {
  try {
    return fs.readFileSync(path.resolve(io.cwd, file))
  } catch (err) {
    if (err.code === 'ENOENT') throw new Failure(`cannot find "${file}"${suggestFile(file, io)}`)
    if (err.code === 'EISDIR') throw new Failure(`"${file}" is a folder, not a file`)
    throw new Failure(`cannot read "${file}": ${err.message}`)
  }
}

/** If a file was not found, look for the same name with .lantern added. */
function suggestFile(file, io) {
  if (path.extname(file) === '' && fs.existsSync(path.resolve(io.cwd, file + '.lantern'))) {
    return ` (did you mean ${file}.lantern?)`
  }
  return ''
}

function writeBytes(file, bytes, io) {
  const full = path.resolve(io.cwd, file)
  try {
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, bytes)
  } catch (err) {
    throw new Failure(`cannot write "${file}": ${err.message}`)
  }
}

const isRomBytes = (bytes) =>
  bytes.length >= 4 && bytes[0] === 0x4c && bytes[1] === 0x4e && bytes[2] === 0x54 && bytes[3] === 0x4e

/** Decode file bytes as cart text, refusing things that are clearly not text. */
function cartText(file, bytes) {
  if (bytes.includes(0)) {
    throw new Failure(`"${file}" is neither a cart (text starting with "lantern cart v1") nor a ROM (starting with "LNTN")`)
  }
  return new TextDecoder().decode(bytes)
}

/**
 * Print build diagnostics as `file:line:col: CODE message`, each followed by its
 * source line with a caret.
 */
function printDiagnostics(io, file, text, diagnostics) {
  for (const d of diagnostics) {
    const line = d.cartLine ?? d.line ?? 0
    const col = d.col ?? 1
    const where = line > 0 ? `${file}:${line}:${col}` : file
    io.err(`${where}: ${d.code ?? 'E_CART'} ${d.message}\n`)
    const shown = line > 0 ? excerpt(text, line, d.stage === 'cart' && d.col === 1 ? 0 : col) : ''
    if (shown) io.err(shown + '\n')
  }
}

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const indent = (text) => text.split('\n').map((l) => '  ' + l).join('\n')

/**
 * Load a game from a .lantern cart or a .rom file.
 * @returns {{ ok: true, kind: 'cart' | 'rom', rom: object, source: import('../host/report.js').SourceInfo,
 *   warnings: object[], text: string | null } | { ok: false }} ok: false after printing build errors
 */
function loadGame(file, io, opts = {}) {
  const bytes = readBytes(file, io)
  if (isRomBytes(bytes)) {
    let rom
    try {
      rom = decodeRom(new Uint8Array(bytes))
    } catch (err) {
      throw new Failure(`"${file}" is not a usable ROM: ${err.message}`)
    }
    // A ROM carries its cart's source, which lets faults be shown with their line.
    /** @type {import('../host/report.js').SourceInfo} */
    const source = { file }
    let meta = { ...(rom.meta ?? {}) }
    if (typeof rom.source === 'string' && rom.source !== '') {
      const parsed = parseCart(rom.source)
      if (parsed.ok) {
        source.file = `${file} (source)`
        source.text = rom.source
        source.codeStartLine = parsed.codeStartLine
        source.code = parsed.cart.code
        meta = { ...parsed.cart.meta }
      }
    }
    return { ok: true, kind: 'rom', rom, source, warnings: [], text: null, meta }
  }
  const text = cartText(file, bytes)
  const built = buildCart(text)
  if (!opts.quiet || !built.ok) printDiagnostics(io, file, text, built.warnings ?? [])
  if (!built.ok) {
    printDiagnostics(io, file, text, built.errors)
    io.err(`${file}: ${count(built.errors.length, 'error')}; the cart was not built\n`)
    return { ok: false }
  }
  return {
    ok: true,
    kind: 'cart',
    rom: built.rom,
    source: { file, text, codeStartLine: built.codeStartLine, code: built.cart.code },
    warnings: built.warnings ?? [],
    text,
    meta: { ...built.cart.meta },
  }
}

/**
 * The input for run and profile: --keys, --input FILE or --demo (the cart's header).
 * @returns {((tick: number) => [number, number]) | undefined}
 */
function chooseInput(o, io, game) {
  const given = ['keys', 'input', 'demo'].filter((k) => o[k] !== undefined)
  if (given.length > 1) {
    throw new UsageError(`give the input one way only: --keys "…", --input FILE or --demo (got ${given.map((k) => '--' + k).join(' and ')})`)
  }
  let text
  let where
  if (o.input !== undefined) {
    text = new TextDecoder().decode(readBytes(o.input, io))
    where = o.input
  } else if (o.keys !== undefined) {
    text = o.keys
    where = '--keys'
  } else if (o.demo) {
    text = game?.meta?.demo
    where = 'the cart\'s demo: header'
    if (typeof text !== 'string' || text.trim() === '') {
      throw new Failure('--demo: this cart has no "demo:" line in its header (see docs/games/brief.md, "The cart header")')
    }
  } else return undefined
  try {
    return parseInputScript(text)
  } catch (err) {
    throw new UsageError(`${where}: ${err.message}`)
  }
}

// ---------------------------------------------------------------------------
// Commands

function commandHelp(args, io) {
  const topic = args.positionals[0]
  if (topic === undefined) {
    io.out(MAIN_HELP)
    return 0
  }
  if (!Object.hasOwn(HELP, topic)) {
    throw new UsageError(`there is no command "${topic}". Commands: ${Object.keys(COMMANDS).join(', ')}.`)
  }
  io.out(HELP[topic])
  return 0
}

function commandCheck(args, io) {
  const file = onePositional(args, 'a cart file', 'lantern check <cart>', 'check')
  const game = loadGame(file, io)
  if (!game.ok) return 1
  const { rom } = game
  const warnings = game.warnings.length ? `, ${count(game.warnings.length, 'warning')}` : ''
  const what = game.kind === 'rom' ? 'a valid ROM' : 'ok'
  io.out(
    `${file}: ${what}${warnings} — code ${rom.code.length} of 65536 bytes, ` +
      `data ${rom.data?.length ?? 0} of 32768 bytes\n`
  )
  return 0
}

function commandBuild(args, io) {
  const file = onePositional(args, 'a cart file', 'lantern build <cart> -o <file.rom>', 'build')
  const out = args.options.out
  if (out === undefined) {
    const example = path.basename(file).replace(/\.lantern$/i, '') + '.rom'
    throw new UsageError(`"build" needs to know where to write the ROM: lantern build ${file} -o ${example}`)
  }
  const game = loadGame(file, io)
  if (!game.ok) return 1
  if (game.kind === 'rom') throw new Failure(`"${file}" is already a ROM; "build" takes a .lantern cart`)
  let bytes
  try {
    bytes = encodeRom(game.rom)
  } catch (err) {
    throw new Failure(`could not encode the ROM: ${err.message}`)
  }
  writeBytes(out, bytes, io)
  io.out(`wrote ${out} (${bytes.length} bytes: code ${game.rom.code.length}, data ${game.rom.data?.length ?? 0})\n`)
  return 0
}

function commandRun(args, io) {
  const file = onePositional(args, 'a cart or ROM file', 'lantern run <cart|rom>', 'run')
  const o = args.options

  const shots = new Set((o.shot ?? []).map((s) => wholeNumber('--shot', s, 0, MAX_TICKS)))
  const explicitTicks = o.ticks !== undefined
  let ticks = explicitTicks ? wholeNumber('--ticks', o.ticks, 0, MAX_TICKS) : Math.max(60, ...shots)
  if (o['shot-every'] !== undefined) {
    const every = wholeNumber('--shot-every', o['shot-every'], 1, MAX_TICKS)
    for (let t = every; t <= ticks; t += every) shots.add(t)
  }
  const scale = o.scale === undefined ? 3 : wholeNumber('--scale', o.scale, 1, 16)
  const seed = o.seed === undefined ? undefined : wholeNumber('--seed', o.seed, -0x80000000, 0xffffffff)
  const outDir = o.out ?? 'out/shots'

  let stripTicks = []
  let stripRange = null
  if (o.strip !== undefined) {
    try {
      stripRange = parseStripRange(o.strip)
      stripTicks = stripRange.ticks
    } catch (err) {
      throw new UsageError(`--strip: ${err.message}`)
    }
  }
  const stripScale = o['strip-scale'] === undefined ? undefined : wholeNumber('--strip-scale', o['strip-scale'], 1, 4)
  const textTicks = new Set((o.text ?? []).map((t) => wholeNumber('--text', t, 1, MAX_TICKS)))
  const dumpTicks = new Set((o.dump ?? []).map((t) => wholeNumber('--dump', t, 1, MAX_TICKS)))
  const watchEvery = o['watch-every'] === undefined ? 0 : wholeNumber('--watch-every', o['watch-every'], 1, MAX_TICKS)
  if (watchEvery && !o.watch) throw new UsageError('--watch-every needs --watch to say which globals to print')
  // Without --ticks, run long enough to reach everything that was asked for.
  const lastWanted = Math.max(0, ...stripTicks, ...textTicks, ...dumpTicks)
  if (!explicitTicks && lastWanted > ticks) ticks = lastWanted
  const late = [...new Set([...shots, ...stripTicks, ...textTicks, ...dumpTicks])].filter((t) => t > ticks).sort((a, b) => a - b)

  // 07-interfaces §1: "The machine persists nothing itself: the host reads ram
  // 0x7190–0x71CF to save." --save is that host duty for the command line, so that a
  // game's save() / load() can be played across runs.
  let saved
  if (o.save !== undefined && fs.existsSync(path.resolve(io.cwd, o.save))) {
    saved = new Uint8Array(readBytes(o.save, io))
    if (saved.length !== SAVE_BYTES) {
      throw new Failure(
        `"${o.save}" is not a save file: it holds ${count(saved.length, 'byte')}, and save memory is exactly ` +
          `${SAVE_BYTES} (${SAVE_SLOTS} slots of 4 bytes). Delete it or name another file to start with empty save memory.`
      )
    }
  }

  const game = loadGame(file, io, { quiet: o.quiet })
  if (!game.ok) return 1
  const { rom } = game
  const input = chooseInput(o, io, game)

  let watches = []
  if (o.watch) {
    try {
      watches = o.watch.map((expr) => resolveWatch(expr, rom.debug))
    } catch (err) {
      throw new UsageError(`--watch: ${err.message}`)
    }
  }
  const watchLine = (machine) => watches.map((w) => `${w.expr}=${formatWatch(machine.ram, w, rom.debug)}`).join(' ')

  // Screenshots are written as the run goes, so a long run leaves pictures behind even
  // if it is interrupted.
  const shotFiles = []
  const traceTicks = []
  let seenTraces = 0
  let lastCycles = 0
  let peakCycles = 0
  const wantedShots = new Set([...shots].filter((t) => t <= ticks))
  const stripWanted = new Set(stripTicks.filter((t) => t <= ticks))
  /** @type {{ tick: number, front: Uint8Array, palette: Uint8Array, lag: boolean }[]} */
  const stripFrames = []
  if (stripWanted.has(0)) stripFrames.push({ tick: 0, front: new Uint8Array(SCREEN_W * SCREEN_H), palette: undefined, lag: true })
  let lastFrame = 0
  const saveShot = (machine, n) => {
    const target = path.join(outDir, `shot-${n}.png`)
    writeBytes(target, encodePNG(toRGBA(machine.front, machine.frontPalette), SCREEN_W, SCREEN_H, scale), io)
    shotFiles.push(target)
    if (watches.length && !o.quiet) io.out(`watch @${n}: ${watchLine(machine)}\n`)
  }

  if (wantedShots.has(0)) {
    // Shot 0 is the screen before the first tick: nothing has been presented yet.
    const target = path.join(outDir, 'shot-0.png')
    writeBytes(target, encodePNG(toRGBA(new Uint8Array(SCREEN_W * SCREEN_H)), SCREEN_W, SCREEN_H, scale), io)
    shotFiles.push(target)
  }

  let result
  try {
    result = runCart(rom, {
      ticks,
      input,
      seed,
      save: saved,
      sampleRate: o.wav !== undefined ? WAV_RATE : undefined,
      onTick(machine, tick) {
        const used = machine.cpu.cycles - lastCycles
        lastCycles = machine.cpu.cycles
        if (used > peakCycles) peakCycles = used
        const frame = machine.ram[REG.FRAME] | (machine.ram[REG.FRAME + 1] << 8) | (machine.ram[REG.FRAME + 2] << 16)
        const freshFrame = frame !== lastFrame
        lastFrame = frame
        for (; seenTraces < machine.traceLog.length; seenTraces++) {
          traceTicks.push(tick)
          if (!o.quiet) {
            io.out((o['trace-ticks'] ? `[${tick}] ` : '') + machine.traceLog[seenTraces] + '\n')
          }
        }
        const n = tick + 1
        if (wantedShots.has(n)) saveShot(machine, n)
        if (stripWanted.has(n)) stripFrames.push({ tick: n, front: machine.front, palette: machine.frontPalette, lag: !freshFrame })
        if (textTicks.has(n)) io.out(`text @${n}:\n${indent(formatScreenText(screenText(machine.front)))}\n`)
        if (dumpTicks.has(n)) io.out(`dump @${n}: ${screenDump(machine.front)}\n`)
        if (watchEvery && n % watchEvery === 0 && !wantedShots.has(n)) io.out(`watch @${n}: ${watchLine(machine)}\n`)
      },
    })
  } catch (err) {
    if (err instanceof Failure || err instanceof UsageError) throw err
    throw new Failure(`could not run "${file}": ${err.message}`)
  }
  const { machine } = result

  let faultSummary = null
  if (result.fault) {
    const report = faultReport(machine, game.source, { tick: result.faultTick })
    io.err(report.text + '\n')
    faultSummary = {
      code: result.fault.code,
      name: result.fault.name,
      pc: result.fault.pc,
      tick: result.faultTick,
      fn: report.fn,
      line: report.cartLine || report.line || null,
      message: result.fault.message,
    }
  }

  const stripFiles = []
  if (stripFrames.length) {
    const sheets = renderStrip(stripFrames, { scale: stripScale, title: `${rom.meta?.title || file}  ticks ${o.strip}` })
    // Named after the range asked for (as the help says), not the frames drawn: a script
    // can then find the file from its own arguments when STEP does not land on TO.
    const { from, to } = stripRange
    sheets.forEach((sheet, i) => {
      const target = path.join(outDir, `strip-${from}-${to}${i ? '-' + (i + 1) : ''}.png`)
      writeBytes(target, encodePNG(sheet.rgba, sheet.width, sheet.height), io)
      stripFiles.push(target)
    })
  }

  let wavFile
  if (o.wav !== undefined) {
    writeBytes(o.wav, encodeWAV(result.audio, WAV_RATE), io)
    wavFile = o.wav
  }
  if (late.length && !o.quiet) {
    io.err(
      `lantern: no screenshot for tick${late.length === 1 ? '' : 's'} ${late.join(', ')}: ` +
        `the run is only ${ticks} ticks long (raise --ticks)\n`
    )
  }

  const percent = (cycles) => Math.round((cycles / CYCLES_PER_TICK) * 10000) / 100
  /** @type {Record<string, unknown>} */
  const summary = {
    cart: file,
    title: rom.meta?.title ?? '',
    ticks: result.ticks,
    frames: result.presentedFrames,
    state: machine.state,
    fault: faultSummary,
    traces: result.traces.length,
    cpu: {
      avg: result.ticks ? percent(machine.cpu.cycles / result.ticks) : 0,
      peak: percent(peakCycles),
    },
    shots: shotFiles,
  }
  if (stripFiles.length) summary.strip = stripFiles
  if (wavFile !== undefined) summary.wav = wavFile
  if (watches.length) {
    summary.watch = Object.fromEntries(watches.map((w) => [w.expr, readWatch(machine.ram, w, rom.debug)]))
  }
  if (seed !== undefined) summary.seed = seed
  if (o.save !== undefined) {
    const bytes = machine.ram.slice(REG.SAVE, REG.SAVE + SAVE_BYTES)
    writeBytes(o.save, bytes, io)
    summary.save = Array.from({ length: SAVE_SLOTS }, (_, slot) => new DataView(bytes.buffer).getInt32(slot * 4, true))
  }
  io.out(JSON.stringify(summary) + '\n')
  return result.fault ? 1 : 0
}

function commandProfile(args, io) {
  const file = onePositional(args, 'a cart or ROM file', 'lantern profile <cart|rom>', 'profile')
  const o = args.options
  const ticks = o.ticks === undefined ? 600 : wholeNumber('--ticks', o.ticks, 1, MAX_TICKS)
  const seed = o.seed === undefined ? undefined : wholeNumber('--seed', o.seed, -0x80000000, 0xffffffff)
  const top = o.top === undefined ? 12 : wholeNumber('--top', o.top, 1, 1000)
  const game = loadGame(file, io, { quiet: true })
  if (!game.ok) return 1
  const input = chooseInput(o, io, game)
  let p
  try {
    p = profileCart(game.rom, { ticks, input, seed })
  } catch (err) {
    throw new Failure(`could not profile "${file}": ${err.message}`)
  }
  // Report lines of the cart file, as "check" does.
  const offset = (game.source.codeStartLine ?? 1) - 1
  const shifted = {
    ...p,
    functions: p.functions.map((f) => ({ ...f, line: f.line ? f.line + offset : 0 })),
    lines: p.lines.map((l) => ({ ...l, line: l.line ? l.line + offset : 0 })),
  }
  if (o.json) {
    const { cycles, presented, ...rest } = shifted
    io.out(JSON.stringify({ cart: file, ...rest, cycles: Array.from(cycles) }) + '\n')
  } else {
    const text = game.source.text ?? null
    io.out(formatProfile(shifted, { top, code: text ?? undefined, title: file, cartLines: true }))
  }
  if (p.fault) {
    io.err(`lantern: the program stopped with a ${p.fault.name} fault on tick ${p.fault.tick}; run it with "lantern run" for the report\n`)
    return 1
  }
  return 0
}

function commandSound(args, io) {
  const file = onePositional(args, 'a cart or ROM file', 'lantern sound <cart|rom>', 'sound')
  const o = args.options
  const song = o.song === undefined ? undefined : wholeNumber('--song', o.song, 0, 7)
  const pattern = o.pattern === undefined ? undefined : wholeNumber('--pattern', o.pattern, 0, 47)
  // Only the sound data is needed, so a cart whose code does not compile still works.
  const bytes = readBytes(file, io)
  let audio
  if (isRomBytes(bytes)) {
    try {
      audio = decodeRom(new Uint8Array(bytes)).audio
    } catch (err) {
      throw new Failure(`"${file}" is not a usable ROM: ${err.message}`)
    }
  } else {
    const text = cartText(file, bytes)
    const parsed = parseCart(text)
    if (!parsed.ok) {
      printDiagnostics(io, file, text, parsed.errors.map((e) => ({ ...e, stage: 'cart', code: 'E_CART' })))
      return 1
    }
    audio = parsed.cart.audio
  }
  const analysis = analyseSound(audio)
  if (o.json) io.out(JSON.stringify(analysis) + '\n')
  else io.out(formatSound(analysis, { song, pattern }))
  return 0
}

function commandVerify(args, io) {
  const file = onePositional(args, 'a cart file', 'lantern verify <cart>', 'verify')
  const o = args.options
  const ticks = o.ticks === undefined ? VERIFY_TICKS : wholeNumber('--ticks', o.ticks, 1, MAX_TICKS)
  const bytes = readBytes(file, io)
  if (isRomBytes(bytes)) throw new Failure(`"${file}" is a ROM; "verify" takes the .lantern cart`)
  const result = verifyCart(cartText(file, bytes), { ticks })
  io.out(formatVerify(file, result))
  return result.ok ? 0 : 1
}

function commandDisasm(args, io) {
  const file = onePositional(args, 'a cart or ROM file', 'lantern disasm <cart|rom>', 'disasm')
  const game = loadGame(file, io, { quiet: true })
  if (!game.ok) return 1
  io.out(formatListing(game.rom, { code: game.source.code, codeStartLine: game.source.codeStartLine }))
  return 0
}

function commandSheet(args, io) {
  const file = onePositional(args, 'a cart or ROM file', 'lantern sheet <cart> -o <file.png>', 'sheet')
  const out = args.options.out
  if (out === undefined) {
    const example = path.basename(file).replace(/\.(lantern|rom)$/i, '') + '-sheet.png'
    throw new UsageError(`"sheet" needs to know where to write the picture: lantern sheet ${file} -o ${example}`)
  }
  const scale = args.options.scale === undefined ? 4 : wholeNumber('--scale', args.options.scale, 1, 16)

  // Only the art is needed, so a cart whose code does not compile can still be drawn.
  const bytes = readBytes(file, io)
  let art
  if (isRomBytes(bytes)) {
    try {
      art = decodeRom(new Uint8Array(bytes))
    } catch (err) {
      throw new Failure(`"${file}" is not a usable ROM: ${err.message}`)
    }
  } else {
    const text = cartText(file, bytes)
    const parsed = parseCart(text)
    if (!parsed.ok) {
      printDiagnostics(io, file, text, parsed.errors.map((e) => ({ ...e, stage: 'cart', code: 'E_CART' })))
      io.err(`${file}: ${count(parsed.errors.length, 'error')}; no picture was written\n`)
      return 1
    }
    art = parsed.cart
  }

  const image = renderSheet(art, { scale, map: !args.options['no-map'] })
  writeBytes(out, encodePNG(image.rgba, image.width, image.height), io)
  const { usedSprites, flags, map } = image.info
  io.out(`wrote ${out} (${image.width} x ${image.height})\n`)
  io.out(`sprites: ${usedSprites.length} of 256 used${usedSprites.length ? ' — ' + ranges(usedSprites) : ''}\n`)
  if (flags.length) {
    io.out(`flags: ${flags.map((f) => `${f.sprite}:${f.value.toString(16).padStart(2, '0')}`).join(' ')}\n`)
  }
  io.out(
    map
      ? `map: ${map.w} x ${map.h} tiles at (${map.x}, ${map.y}), ${count(map.cells, 'cell')} set, tiles used: ${ranges(map.tiles)}` +
          (args.options['no-map'] ? ' (not drawn)' : image.mapScale !== scale ? ` (drawn x${image.mapScale})` : '') +
          '\n'
      : 'map: empty\n'
  )
  return 0
}

/** [1, 2, 3, 7, 9, 10] → "1-3 7 9-10" */
function ranges(numbers) {
  const parts = []
  for (let i = 0; i < numbers.length; ) {
    let j = i
    while (j + 1 < numbers.length && numbers[j + 1] === numbers[j] + 1) j++
    parts.push(j > i ? `${numbers[i]}-${numbers[j]}` : String(numbers[i]))
    i = j + 1
  }
  return parts.join(' ')
}

function commandNew(args, io) {
  const name = onePositional(args, 'a name', 'lantern new <name>', 'new')
  const file = /\.lantern$/i.test(name) ? name : name + '.lantern'
  const base = path.basename(file).replace(/\.lantern$/i, '')
  if (base === '' || base.startsWith('.')) throw new UsageError(`"${name}" is not a usable cart name; try: lantern new my-game`)
  const full = path.resolve(io.cwd, file)
  if (fs.existsSync(full) && !args.options.force) {
    throw new Failure(`"${file}" already exists; choose another name, or pass --force to overwrite it`)
  }
  const title = args.options.title ?? titleFromName(base)
  const text = starterCart({ title, author: args.options.author ?? '' })
  writeBytes(file, text, io)
  io.out(
    `wrote ${file} — "${title}"\n` +
      `next:\n` +
      `  node src/cli/lantern.js check ${file}\n` +
      `  node src/cli/lantern.js run ${file} --ticks 120 --shot 120 --keys "0:RIGHT 60:DOWN+A"\n` +
      `  node src/cli/lantern.js sheet ${file} -o out/${base}-sheet.png\n`
  )
  return 0
}

// ---------------------------------------------------------------------------

/** True when this file is the script Node was started with (not when it is imported). */
function isMainModule() {
  if (!process.argv[1]) return false
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isMainModule()) {
  // A closed pipe (lantern disasm … | head) is not an error.
  process.stdout.on('error', (err) => {
    if (err.code === 'EPIPE') process.exit(0)
    throw err
  })
  process.exitCode = main(process.argv.slice(2))
}
