// The text cartridge format: parse and serialise `.lantern` files.
// Format: docs/spec/06-cart.md §1–2. Interface: docs/spec/07-interfaces.md §7.
// Isomorphic (Node + browser): no imports beyond the spec tables.

import { MEM, AUDIO, SHEET_STRIDE, SPRITE_COUNT, SPRITE_SIZE, MAP_W, MAP_H } from '../spec/memory.js'

/**
 * @typedef {object} Cart
 * @property {{ title: string, author: string, desc: string, [key: string]: string }} meta
 * @property {string} code        Wick source
 * @property {Uint8Array} sprites 8192 bytes, the bytes of RAM 0x3000–0x4FFF
 * @property {Uint8Array} flags   256 bytes, RAM 0x7000–0x70FF
 * @property {Uint8Array} map     8192 bytes, RAM 0x5000–0x6FFF
 * @property {Uint8Array} audio   3584 bytes, RAM 0x7200–0x7FFF
 *
 * @typedef {{ line: number, section: string, message: string, col?: number }} CartProblem
 *   `line` is the absolute 1-based line in the cart file; `section` is a section name
 *   or 'header'; `col` (1-based) is present when one character is to blame.
 */

/** Line 1 of every cart. */
export const CART_MAGIC = 'lantern cart v1'

/** Section names, in canonical order. */
export const SECTION_NAMES = Object.freeze([
  'code', 'sprites', 'flags', 'map', 'instruments', 'patterns', 'order', 'songs',
])

const STANDARD_KEYS = ['title', 'author', 'desc']

// Offsets inside the cart's `audio` array (docs/spec/03-audio.md §1).
const INSTRUMENTS_AT = AUDIO.INSTRUMENTS - MEM.AUDIO
const PATTERNS_AT = AUDIO.PATTERNS - MEM.AUDIO
const ORDER_AT = AUDIO.ORDER - MEM.AUDIO
const SONGS_AT = AUDIO.SONGS - MEM.AUDIO
const ORDER_BYTES = AUDIO.ORDER_ROWS * AUDIO.CHANNELS

const SPRITES_PER_ROW = (SHEET_STRIDE * 2) / SPRITE_SIZE // 16
const SPRITE_ROWS = SPRITE_COUNT / SPRITES_PER_ROW // 16

/** Instrument keys in byte order, with the largest value each may hold. */
const INSTRUMENT_KEYS = Object.freeze([
  ['wave', 0, 5],
  ['attack', 0, 255],
  ['decay', 0, 255],
  ['sustain', 0, 15],
  ['release', 0, 255],
  ['vibrato', 0, 255],
  ['vibspeed', 0, 255],
  ['sweep', -128, 127],
])

const NOTE_NAMES = Object.freeze(['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'])
const SEMITONE = Object.freeze({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 })
const NOTE_MAX = 96
const DEFAULT_SPEED = 6

/** More problems than this are not useful to anyone. */
const MAX_PROBLEMS = 100

const SECTION_LINE = /^== ([A-Za-z][A-Za-z0-9_-]*) ==$/
const SECTION_LIKE = /^\s*==\s*([A-Za-z][A-Za-z0-9_-]*)\s*==\s*$/
const HEX_DIGITS = '0123456789abcdef'

/**
 * A cart with nothing in it: empty metadata and code, all-zero assets, and an order
 * list in which every entry is "none" (0xFF).
 * @returns {Cart}
 */
export function emptyCart() {
  const audio = new Uint8Array(MEM.AUDIO_SIZE)
  audio.fill(AUDIO.NONE, ORDER_AT, ORDER_AT + ORDER_BYTES)
  return {
    meta: { title: '', author: '', desc: '' },
    code: '',
    sprites: new Uint8Array(MEM.SPRITES_SIZE),
    flags: new Uint8Array(MEM.FLAGS_SIZE),
    map: new Uint8Array(MEM.MAP_SIZE),
    audio,
  }
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/**
 * Parse the text of a cart.
 *
 * Every problem that can be found in one pass is reported, in file order, with the
 * absolute 1-based line number, the section it is in ('header' before the first
 * section) and a message that says how to fix it.
 *
 * `codeStartLine` is the absolute line of the first line of the code section (1 when
 * the cart has no code section), so a compiler diagnostic on code line `n` is on cart
 * line `codeStartLine + n − 1`.
 *
 * `warnings` (same shape as errors) lists things the format allows but that are
 * probably mistakes, such as a sprite that is defined twice.
 *
 * @param {string} text
 * @returns {{ ok: true, cart: Cart, codeStartLine: number, warnings: CartProblem[] }
 *          | { ok: false, errors: CartProblem[], warnings: CartProblem[] }}
 */
export function parseCart(text) {
  const cart = emptyCart()
  const problems = new Problems()
  const failed = () => ({ ok: false, errors: problems.errors, warnings: problems.warnings })
  let codeStartLine = 1

  if (typeof text !== 'string') {
    problems.error(1, 'header', `the cart must be a string of text, found ${describeType(text)}`)
    return failed()
  }

  // A byte order mark is an artefact of how the file was saved, not part of its text.
  const lines = splitLines(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
  if (!checkFirstLine(lines[0], problems)) return failed()

  // Pass 1: cut the file into the header and the sections.
  /** @type {Map<string, { first: number, lines: string[] }>} */
  const bodies = new Map()
  const headerLines = []
  /** @type {{ first: number, lines: string[] } | null} */
  let body = null // the section being collected; null while skipping an unknown one
  let current = 'header' // 'header', a section name, or '' while skipping

  const enter = (name, lineNo) => {
    body = { first: lineNo + 1, lines: [] }
    if (bodies.has(name)) {
      problems.error(
        lineNo,
        name,
        `section "${name}" appears twice (first on line ${bodies.get(name).first - 1}); ` +
          'each section may appear at most once, so merge the two'
      )
      // Still read it, so that problems inside are reported too.
      bodies.set(`${name}\u0000${lineNo}`, body)
    } else {
      bodies.set(name, body)
    }
    current = name
  }

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]
    const lineNo = i + 1
    const exact = SECTION_LINE.exec(line)
    if (exact) {
      const name = exact[1]
      if (SECTION_NAMES.includes(name)) {
        enter(name, lineNo)
      } else if (SECTION_NAMES.includes(name.toLowerCase())) {
        const meant = name.toLowerCase()
        problems.error(lineNo, meant, `unknown section "${name}"; section names are lower case: write "== ${meant} =="`)
        enter(meant, lineNo)
      } else {
        problems.error(lineNo, name, `unknown section "${name}"; the sections are ${SECTION_NAMES.join(', ')}`)
        body = null
        current = ''
      }
      continue
    }
    // Code is verbatim: only an exact section line ends it. Everywhere else a line that
    // is nearly a section line is a mistake worth naming, not data for the section above.
    const like = current === 'code' ? null : SECTION_LIKE.exec(line)
    if (like) {
      const meant = like[1].toLowerCase()
      const known = SECTION_NAMES.includes(meant)
      const where = known ? meant : current === '' ? like[1] : current
      problems.error(
        lineNo,
        where,
        `this looks like a section line, but a section line must be exactly "== ${known ? meant : 'name'} ==": ` +
          'lower case, one space each side of the name, nothing before or after'
      )
      if (known) {
        enter(meant, lineNo)
      } else {
        body = null
        current = ''
      }
      continue
    }
    if (current === 'header') {
      headerLines.push([line, lineNo])
    } else if (body !== null) {
      if (current !== 'code' && line.trimStart().startsWith('==')) {
        problems.error(lineNo, current, notASectionLine(line))
        continue
      }
      body.lines.push(line)
    }
  }

  // Pass 2: read each part.
  parseHeader(headerLines, cart.meta, problems)
  for (const [key, section] of bodies) {
    const name = key.split('\u0000')[0] // a repeated section is stored under "name\0line"
    if (name === 'code') {
      cart.code = joinCode(section.lines)
      codeStartLine = section.first
      continue
    }
    const content = contentLines(section)
    SECTION_PARSERS[name](content, cart, new SectionProblems(problems, name, content))
  }

  problems.finish()
  if (problems.errors.length > 0) return failed()
  return { ok: true, cart, codeStartLine, warnings: problems.warnings }
}

/** Collects errors and warnings, keeps them in file order and caps their number. */
class Problems {
  constructor() {
    /** @type {CartProblem[]} */
    this.errors = []
    /** @type {CartProblem[]} */
    this.warnings = []
  }

  error(line, section, message, col) {
    this.errors.push(col === undefined ? { line, section, message } : { line, section, message, col })
  }

  warn(line, section, message) {
    this.warnings.push({ line, section, message })
  }

  finish() {
    this.errors = capped(inFileOrder(this.errors), 'problems')
    this.warnings = capped(inFileOrder(this.warnings), 'warnings')
  }
}

/**
 * The view of Problems that one section's parser gets. An error on a line that has a
 * ";" after its data gets a hint: in data sections a comment must be a line of its own,
 * and a trailing one otherwise surfaces as a puzzling complaint about the data.
 */
class SectionProblems {
  /**
   * @param {Problems} problems
   * @param {string} section
   * @param {[string, number, number][]} [content] the section's lines as contentLines gives them
   */
  constructor(problems, section, content = []) {
    this.problems = problems
    this.section = section
    this.trailingComment = new Set(content.filter(([text]) => text.includes(';')).map(([, lineNo]) => lineNo))
  }

  error(line, message, col) {
    if (this.trailingComment.has(line)) {
      message += '. A ";" starts a comment only at the start of a line: move the comment to a line of its own'
    }
    this.problems.error(line, this.section, message, col)
  }

  warn(line, message) {
    this.problems.warn(line, this.section, message)
  }
}

function inFileOrder(list) {
  return list
    .map((p, i) => [p, i])
    .sort((a, b) => a[0].line - b[0].line || a[1] - b[1])
    .map(([p]) => p)
}

function capped(list, noun) {
  if (list.length <= MAX_PROBLEMS) return list
  const shown = list.slice(0, MAX_PROBLEMS)
  const next = list[MAX_PROBLEMS]
  shown.push({
    line: next.line,
    section: next.section,
    message: `${list.length - MAX_PROBLEMS} more ${noun} from here on are not shown; fix the ones above first`,
  })
  return shown
}

function describeType(value) {
  if (value === null) return 'null'
  if (ArrayBuffer.isView(value)) return 'bytes (decode them as UTF-8 first)'
  return Array.isArray(value) ? 'an array' : `a value of type ${typeof value}`
}

/**
 * Lines without their terminators. 06-cart.md §1: "Lines end in `\n` (any `\r`
 * characters directly before it are ignored)." The end of the text ends the last line
 * in the same way, so a file whose last line has no `\n` loses its final `\r`s too.
 * A `\r` anywhere else is text.
 */
function splitLines(text) {
  return text.split('\n').map(withoutLineEndCrs)
}

/** `line` without the `\r` characters at its end. */
function withoutLineEndCrs(line) {
  let end = line.length
  while (end > 0 && line.charCodeAt(end - 1) === 13) end -= 1
  return end === line.length ? line : line.slice(0, end)
}

/** Returns false when the file is so clearly not a cart that reading on would only add noise. */
function checkFirstLine(first, problems) {
  if (first === CART_MAGIC) return true
  const squashed = first.trim().toLowerCase().replace(/\s+/g, ' ')
  if (squashed === CART_MAGIC) {
    problems.error(
      1,
      'header',
      `line 1 must be exactly "${CART_MAGIC}" (lower case, single spaces, nothing before or after), found ${quote(first)}`
    )
    return true
  }
  const version = /^lantern cart v(\d+)$/.exec(squashed)
  if (version) {
    problems.error(1, 'header', `this is a version ${version[1]} cart, but only "${CART_MAGIC}" is supported`)
  } else if (first.trim() === '') {
    problems.error(1, 'header', `line 1 must be exactly "${CART_MAGIC}", but it is empty`)
  } else {
    problems.error(1, 'header', `this is not a Lantern cart: line 1 must be exactly "${CART_MAGIC}", found ${quote(first)}`)
  }
  return false
}

function notASectionLine(line) {
  return `${quote(line.trim())} is not a section line; write exactly "== name ==" where name is one of: ${SECTION_NAMES.join(', ')}`
}

/** A value quoted for a message, shortened if it is long. */
function quote(text) {
  const clean = text.length > 40 ? `${text.slice(0, 37)}…` : text
  return JSON.stringify(clean)
}

function parseHeader(headerLines, meta, problems) {
  /** @type {Map<string, number>} */
  const seen = new Map()
  for (const [line, lineNo] of headerLines) {
    const text = line.trim()
    if (text === '') continue
    if (text.startsWith(';')) {
      problems.error(lineNo, 'header', 'comments are only allowed inside sections, not in the header; remove this line or move it below a "== name ==" line')
      continue
    }
    if (text.startsWith('==')) {
      problems.error(lineNo, 'header', notASectionLine(line))
      continue
    }
    const colon = line.indexOf(':')
    if (colon < 0) {
      problems.error(
        lineNo,
        'header',
        `expected "key: value" (for example "title: My Game"), found ${quote(text)}; code belongs below a "== code ==" line`
      )
      continue
    }
    const key = line.slice(0, colon).trim()
    const value = line.slice(colon + 1).trim()
    if (key === '') {
      problems.error(lineNo, 'header', 'there is no key before the ":"; write "key: value"')
      continue
    }
    if (key === '__proto__') {
      problems.error(lineNo, 'header', '"__proto__" cannot be used as a header key; choose another name')
      continue
    }
    if (seen.has(key)) {
      problems.error(lineNo, 'header', `header key "${key}" appears twice (first on line ${seen.get(key)}); keep one of them`)
      continue
    }
    seen.set(key, lineNo)
    meta[key] = value
  }
}

/** The code section as one string: lines joined with `\n`, trailing blank lines removed. */
function joinCode(lines) {
  let end = lines.length
  while (end > 0 && lines[end - 1].trim() === '') end -= 1
  return lines.slice(0, end).join('\n')
}

/**
 * The lines of a cart object's code as a cart file can hold them. Reading ignores
 * every `\r` directly before a line end (splitLines), so no line of a file ends in
 * one; they are dropped here, which turns `\r\n` text from an editor into plain `\n`.
 */
function codeLines(code) {
  return code.split('\n').map(withoutLineEndCrs)
}

/**
 * The lines of a data section that carry content: trimmed, with blank lines and `;`
 * comments dropped. Each entry is [text, lineNo, indent].
 * @returns {[string, number, number][]}
 */
function contentLines(section) {
  const out = []
  for (let i = 0; i < section.lines.length; i++) {
    const raw = section.lines[i]
    const text = raw.trim()
    if (text === '' || text.startsWith(';')) continue
    out.push([text, section.first + i, raw.length - raw.trimStart().length])
  }
  return out
}

/** A decimal number written with digits only, or NaN. */
function decimal(text) {
  return /^\d+$/.test(text) ? Number(text) : NaN
}

function hexValue(ch) {
  const code = ch.charCodeAt(0)
  if (code >= 48 && code <= 57) return code - 48
  if (code >= 97 && code <= 102) return code - 87
  if (code >= 65 && code <= 70) return code - 55
  return -1
}

// --- sprites ---------------------------------------------------------------

function parseSprites(lines, cart, problems) {
  const definedAt = new Int32Array(SPRITE_COUNT) // line of the block that defined each sprite
  /** @type {{ n: number, w: number, h: number, line: number, rows: number, label: string, ignore: boolean, full: boolean } | null} */
  let block = null
  let strayReported = false

  const finish = () => {
    if (block === null || block.ignore) return
    const need = SPRITE_SIZE * block.h
    if (block.rows < need) {
      problems.error(
        block.line,
        `sprite block "${block.label}" has ${plural(block.rows, 'row')} but needs exactly ${need}; add the missing ${plural(need - block.rows, 'row')} below it`
      )
    }
  }

  for (const [text, lineNo, indent] of lines) {
    if (text.startsWith('#')) {
      finish()
      block = readSpriteHeader(text, lineNo, problems)
      if (!block.ignore) noteSpriteBlock(block, definedAt, problems)
      continue
    }
    if (block === null) {
      if (!strayReported) {
        problems.error(lineNo, 'pixel rows must come after a block header such as "# 1" (one sprite) or "# 16 2x2" (a block of sprites)')
        strayReported = true
      }
      continue
    }
    if (block.ignore) continue
    const need = SPRITE_SIZE * block.h
    if (block.rows === need) {
      if (!block.full) {
        problems.error(
          lineNo,
          `sprite block "${block.label}" (line ${block.line}) already has its ${need} rows; remove this row or start a new block with "# N"`
        )
        block.full = true
      }
      continue
    }
    readSpriteRow(text, lineNo, indent, block, cart.sprites, problems)
    block.rows += 1
  }
  finish()
}

function readSpriteHeader(text, lineNo, problems) {
  const block = { n: 0, w: 1, h: 1, line: lineNo, rows: 0, label: text, ignore: true, full: false }
  const m = /^#\s+(\d+)(?:\s+(\d+)x(\d+))?$/.exec(text)
  if (!m) {
    problems.error(lineNo, `expected "# N" (one sprite) or "# N WxH" (a block W sprites wide and H tall), found ${quote(text)}`)
    return block
  }
  const n = Number(m[1])
  const w = m[2] === undefined ? 1 : Number(m[2])
  const h = m[3] === undefined ? 1 : Number(m[3])
  if (n >= SPRITE_COUNT) {
    problems.error(lineNo, `sprite ${m[1]} does not exist; sprites are numbered 0–${SPRITE_COUNT - 1}`)
    return block
  }
  if (w < 1 || h < 1) {
    problems.error(lineNo, `a sprite block must be at least 1x1, found ${m[2]}x${m[3]}`)
    return block
  }
  const col = n % SPRITES_PER_ROW
  const row = Math.floor(n / SPRITES_PER_ROW)
  if (col + w > SPRITES_PER_ROW) {
    problems.error(
      lineNo,
      `a block ${w} sprites wide starting at sprite ${n} (column ${col} of the sheet) runs past the right edge; ` +
        `at most ${SPRITES_PER_ROW - col} fit there`
    )
    return block
  }
  if (row + h > SPRITE_ROWS) {
    problems.error(
      lineNo,
      `a block ${h} sprites tall starting at sprite ${n} (row ${row} of the sheet) runs past the bottom edge; ` +
        `at most ${SPRITE_ROWS - row} fit there`
    )
    return block
  }
  block.n = n
  block.w = w
  block.h = h
  block.ignore = false
  return block
}

function noteSpriteBlock(block, definedAt, problems) {
  let warned = false
  for (let dy = 0; dy < block.h; dy++) {
    for (let dx = 0; dx < block.w; dx++) {
      const n = block.n + dy * SPRITES_PER_ROW + dx
      if (definedAt[n] !== 0 && !warned) {
        problems.warn(block.line, `sprite ${n} is already defined by the block on line ${definedAt[n]}; this block replaces it`)
        warned = true
      }
      definedAt[n] = block.line
    }
  }
}

function readSpriteRow(text, lineNo, indent, block, sprites, problems) {
  const width = SPRITE_SIZE * block.w
  if (text.length !== width) {
    problems.error(
      lineNo,
      `a row of sprite block "${block.label}" needs exactly ${width} characters, but this one has ${text.length}`
    )
    return
  }
  const values = new Uint8Array(width)
  for (let i = 0; i < width; i++) {
    const ch = text[i]
    const v = ch === '.' ? 0 : hexValue(ch)
    if (v < 0) {
      problems.error(lineNo, `${quote(ch)} is not a pixel; use a hex digit (0-9, a-f) for a colour, or "." for colour 0`, indent + i + 1)
      return
    }
    values[i] = v
  }
  const sx = (block.n % SPRITES_PER_ROW) * SPRITE_SIZE
  const sy = Math.floor(block.n / SPRITES_PER_ROW) * SPRITE_SIZE + block.rows
  for (let i = 0; i < width; i++) setSheetPixel(sprites, sx + i, sy, values[i])
}

/** Two pixels per byte; the even x is the low nibble (docs/spec/01-machine.md §1). */
function setSheetPixel(sprites, sx, sy, colour) {
  const at = sy * SHEET_STRIDE + (sx >> 1)
  sprites[at] = sx & 1 ? (sprites[at] & 0x0f) | (colour << 4) : (sprites[at] & 0xf0) | colour
}

function sheetPixel(sprites, sx, sy) {
  const b = sprites[sy * SHEET_STRIDE + (sx >> 1)]
  return sx & 1 ? b >> 4 : b & 0x0f
}

// --- flags -----------------------------------------------------------------

function parseFlags(lines, cart, problems) {
  const definedAt = new Int32Array(SPRITE_COUNT)
  for (const [text, lineNo] of lines) {
    const m = /^(\S*?)\s*:\s*(.*)$/.exec(text)
    if (!m) {
      problems.error(lineNo, `expected "N: HH" (sprite number, then the flag byte as two hex digits, for example "1: 01"), found ${quote(text)}`)
      continue
    }
    const n = decimal(m[1])
    let ok = true
    if (Number.isNaN(n)) {
      problems.error(lineNo, `expected a sprite number in decimal before the ":", found ${quote(m[1])}`)
      ok = false
    } else if (n >= SPRITE_COUNT) {
      problems.error(lineNo, `sprite ${m[1]} does not exist; sprites are numbered 0–${SPRITE_COUNT - 1}`)
      ok = false
    }
    if (!/^[0-9a-fA-F]{2}$/.test(m[2])) {
      problems.error(lineNo, `the flag byte must be exactly two hex digits (00–ff), found ${quote(m[2])}`)
      ok = false
    }
    if (!ok) continue
    if (definedAt[n] !== 0) {
      problems.warn(lineNo, `the flags of sprite ${n} are already set on line ${definedAt[n]}; this line replaces them`)
    }
    definedAt[n] = lineNo
    cart.flags[n] = parseInt(m[2], 16)
  }
}

// --- map -------------------------------------------------------------------

function parseMap(lines, cart, problems) {
  let x = 0
  let y = 0
  let lost = false // the cursor is unknown or off the map; rows are skipped until the next "@"
  let bottomReported = false

  for (const [text, lineNo, indent] of lines) {
    if (text.startsWith('@')) {
      lost = true
      bottomReported = false
      const m = /^@\s+(\d+)\s+(\d+)$/.exec(text)
      if (!m) {
        problems.error(lineNo, `expected "@ mx my" (the map column and row to move to, in decimal), found ${quote(text)}`)
        continue
      }
      const mx = Number(m[1])
      const my = Number(m[2])
      if (mx >= MAP_W || my >= MAP_H) {
        problems.error(lineNo, `"@ ${m[1]} ${m[2]}" is outside the map; columns are 0–${MAP_W - 1} and rows are 0–${MAP_H - 1}`)
        continue
      }
      x = mx
      y = my
      lost = false
      continue
    }
    if (lost) continue
    if (y >= MAP_H) {
      if (!bottomReported) {
        problems.error(lineNo, `this row would be map row ${y}, below the bottom of the map (rows 0–${MAP_H - 1}); remove it or move the cursor with "@ mx my"`)
        bottomReported = true
      }
      y += 1
      continue
    }
    const cells = readMapRow(text, lineNo, indent, problems)
    if (cells !== null) {
      if (x + cells.length > MAP_W) {
        problems.error(
          lineNo,
          `this row has ${plural(cells.length, 'cell')} starting at column ${x}, which runs past the right edge of the map ` +
            `(columns 0–${MAP_W - 1}); at most ${MAP_W - x} fit`
        )
      } else {
        cart.map.set(cells, y * MAP_W + x)
      }
    }
    y += 1
  }
}

/** The cells of one map row, or null (after reporting) if it is malformed. */
function readMapRow(text, lineNo, indent, problems) {
  const cells = []
  const chunk = /\S+/g
  let m
  while ((m = chunk.exec(text)) !== null) {
    const word = m[0]
    const col = indent + m.index + 1
    if (word.length % 2 !== 0) {
      problems.error(
        lineNo,
        `${quote(word)} has an odd number of characters; every map cell is two hex digits, or ".." for 0`,
        col
      )
      return null
    }
    for (let i = 0; i < word.length; i += 2) {
      const pair = word.slice(i, i + 2)
      if (pair === '..') {
        cells.push(0)
        continue
      }
      const hi = hexValue(pair[0])
      const lo = hexValue(pair[1])
      if (hi < 0 || lo < 0) {
        problems.error(lineNo, `${quote(pair)} is not a map cell; write two hex digits (00–ff), or ".." for 0`, col + i)
        return null
      }
      cells.push(hi * 16 + lo)
    }
  }
  return cells
}

// --- instruments and songs: "N: key=value …" -------------------------------

/**
 * Split "N: key=value …" and check the index. Returns null after reporting when the
 * line does not have that shape.
 * @returns {{ n: number, pairs: [string, string, string][] } | null}  pairs are [key, value, token]
 */
function readKeyedLine(text, lineNo, what, count, example, problems) {
  const m = /^(\S*?)\s*:\s*(.*)$/.exec(text)
  if (!m) {
    problems.error(lineNo, `expected "N: key=value …" (for example "${example}"), found ${quote(text)}`)
    return null
  }
  const n = decimal(m[1])
  if (Number.isNaN(n)) {
    problems.error(lineNo, `expected ${what} number in decimal before the ":", found ${quote(m[1])}`)
    return null
  }
  if (n >= count) {
    problems.error(lineNo, `${what} ${m[1]} does not exist; they are numbered 0–${count - 1}`)
    return null
  }
  const pairs = []
  for (const token of m[2].split(/\s+/)) {
    if (token === '') continue
    const eq = token.indexOf('=')
    if (eq <= 0 || eq === token.length - 1) {
      problems.error(lineNo, `expected "key=value" with no spaces around the "=", found ${quote(token)}`)
      return null
    }
    pairs.push([token.slice(0, eq), token.slice(eq + 1), token])
  }
  return { n, pairs }
}

function parseInstruments(lines, cart, problems) {
  const definedAt = new Int32Array(AUDIO.INSTRUMENT_COUNT)
  const names = INSTRUMENT_KEYS.map(([name]) => name)
  for (const [text, lineNo] of lines) {
    const line = readKeyedLine(text, lineNo, 'instrument', AUDIO.INSTRUMENT_COUNT, '0: wave=2 attack=0 decay=8 sustain=6 release=6', problems)
    if (line === null) continue
    const bytes = new Uint8Array(AUDIO.INSTRUMENT_SIZE)
    const seen = new Set()
    let ok = true
    for (const [key, value] of line.pairs) {
      const index = names.indexOf(key)
      if (index < 0) {
        problems.error(lineNo, `unknown instrument key "${key}"; the keys are ${names.join(', ')}`)
        ok = false
        continue
      }
      if (seen.has(key)) {
        problems.error(lineNo, `"${key}" is given twice on this line; keep one`)
        ok = false
        continue
      }
      seen.add(key)
      const [, min, max] = INSTRUMENT_KEYS[index]
      const number = /^-?\d+$/.test(value) ? Number(value) : NaN
      if (Number.isNaN(number)) {
        problems.error(lineNo, `${key} must be a decimal number from ${min} to ${max}, found ${quote(value)}`)
        ok = false
      } else if (number < min || number > max) {
        problems.error(lineNo, `${key}=${value} is out of range; ${key} must be from ${min} to ${max}`)
        ok = false
      } else {
        bytes[index] = number & 0xff
      }
    }
    if (!ok) continue
    if (definedAt[line.n] !== 0) {
      problems.warn(lineNo, `instrument ${line.n} is already defined on line ${definedAt[line.n]}; this line replaces it`)
    }
    definedAt[line.n] = lineNo
    cart.audio.set(bytes, INSTRUMENTS_AT + line.n * AUDIO.INSTRUMENT_SIZE)
  }
}

function parseSongs(lines, cart, problems) {
  const definedAt = new Int32Array(AUDIO.SONG_COUNT)
  const keys = ['start', 'end', 'loop']
  const lastRow = AUDIO.ORDER_ROWS - 1
  for (const [text, lineNo] of lines) {
    const line = readKeyedLine(text, lineNo, 'song', AUDIO.SONG_COUNT, '0: start=0 end=3 loop=0', problems)
    if (line === null) continue
    const found = { start: -1, end: -1, loop: AUDIO.NONE }
    const seen = new Set()
    let ok = true
    for (const [key, value] of line.pairs) {
      if (!keys.includes(key)) {
        problems.error(lineNo, `unknown song key "${key}"; the keys are start, end and loop`)
        ok = false
        continue
      }
      if (seen.has(key)) {
        problems.error(lineNo, `"${key}" is given twice on this line; keep one`)
        ok = false
        continue
      }
      seen.add(key)
      if (key === 'loop' && value === 'none') continue
      const row = decimal(value)
      if (Number.isNaN(row)) {
        const hint = key === 'loop' ? ` or "none"` : ''
        problems.error(lineNo, `${key} must be an order row from 0 to ${lastRow} in decimal${hint}, found ${quote(value)}`)
        ok = false
      } else if (row > lastRow) {
        problems.error(lineNo, `${key}=${value} is out of range; the order list has rows 0–${lastRow}`)
        ok = false
      } else {
        found[key] = row
      }
    }
    for (const key of ['start', 'end']) {
      if (!seen.has(key)) {
        problems.error(lineNo, `song ${line.n} has no ${key}=; write "${line.n}: start=A end=B loop=C" (loop is optional)`)
        ok = false
      }
    }
    if (!ok) continue
    if (definedAt[line.n] !== 0) {
      problems.warn(lineNo, `song ${line.n} is already defined on line ${definedAt[line.n]}; this line replaces it`)
    }
    definedAt[line.n] = lineNo
    cart.audio.set([found.start, found.end, found.loop, 0], SONGS_AT + line.n * AUDIO.SONG_SIZE)
  }
}

// --- patterns --------------------------------------------------------------

function parsePatterns(lines, cart, problems) {
  const definedAt = new Int32Array(AUDIO.PATTERN_COUNT)
  /** @type {{ n: number, line: number, rows: number, ignore: boolean, full: boolean } | null} */
  let block = null
  let strayReported = false

  const finish = () => {
    if (block === null || block.ignore) return
    if (block.rows === 0) {
      problems.error(block.line, `pattern ${block.n} has no rows; a pattern needs 1–${AUDIO.PATTERN_ROWS} row lines ("...", "off" or a note such as "C-4 0 f")`)
      return
    }
    cart.audio[PATTERNS_AT + block.n * AUDIO.PATTERN_SIZE + 1] = Math.min(block.rows, AUDIO.PATTERN_ROWS)
  }

  for (const [text, lineNo] of lines) {
    if (text.startsWith('#')) {
      finish()
      block = readPatternHeader(text, lineNo, problems)
      if (block.ignore) continue
      if (definedAt[block.n] !== 0) {
        problems.warn(lineNo, `pattern ${block.n} is already defined by the block on line ${definedAt[block.n]}; this block replaces it`)
      }
      definedAt[block.n] = lineNo
      const at = PATTERNS_AT + block.n * AUDIO.PATTERN_SIZE
      cart.audio.fill(0, at, at + AUDIO.PATTERN_SIZE)
      cart.audio[at] = block.speed
      continue
    }
    if (block === null) {
      if (!strayReported) {
        problems.error(lineNo, 'pattern rows must come after a block header such as "# 0" or "# 0 speed=6"')
        strayReported = true
      }
      continue
    }
    if (block.ignore) continue
    if (block.rows === AUDIO.PATTERN_ROWS) {
      if (!block.full) {
        problems.error(lineNo, `pattern ${block.n} (line ${block.line}) already has ${AUDIO.PATTERN_ROWS} rows, the most a pattern can hold; continue in another pattern`)
        block.full = true
      }
      continue
    }
    const event = readPatternRow(text, lineNo, problems)
    if (event !== null) {
      const at = PATTERNS_AT + block.n * AUDIO.PATTERN_SIZE + 2 + block.rows * 2
      cart.audio[at] = event[0]
      cart.audio[at + 1] = event[1]
    }
    block.rows += 1
  }
  finish()
}

function readPatternHeader(text, lineNo, problems) {
  const block = { n: 0, speed: DEFAULT_SPEED, line: lineNo, rows: 0, ignore: true, full: false }
  const m = /^#\s+(\S+)(?:\s+(\S+))?$/.exec(text)
  const n = m ? decimal(m[1]) : NaN
  if (Number.isNaN(n)) {
    problems.error(lineNo, `expected "# N" or "# N speed=S" (pattern number, then ticks per row), found ${quote(text)}`)
    return block
  }
  if (n >= AUDIO.PATTERN_COUNT) {
    problems.error(lineNo, `pattern ${m[1]} does not exist; patterns are numbered 0–${AUDIO.PATTERN_COUNT - 1}`)
    return block
  }
  if (m[2] !== undefined) {
    const s = /^speed=(.*)$/.exec(m[2])
    if (!s) {
      problems.error(lineNo, `expected "speed=S" after the pattern number, found ${quote(m[2])}`)
      return block
    }
    const speed = decimal(s[1])
    if (Number.isNaN(speed) || speed < 1 || speed > 255) {
      problems.error(lineNo, `speed must be a decimal number from 1 to 255 (ticks per row), found ${quote(s[1])}`)
      return block
    }
    block.speed = speed
  }
  block.n = n
  block.ignore = false
  return block
}

/** One pattern row as [note byte, instrument/volume byte], or null after reporting. */
function readPatternRow(text, lineNo, problems) {
  if (text === '...') return [0, 0]
  if (text === 'off') return [AUDIO.NOTE_OFF, 0]
  if (/^[.\s]+$/.test(text)) {
    problems.error(lineNo, `a row with no event is written as exactly "..." (three dots, no spaces), found ${quote(text)}`)
    return null
  }
  if (text.toLowerCase() === 'off') {
    problems.error(lineNo, `a note-off is written in lower case: "off", not ${quote(text)}`)
    return null
  }
  const parts = text.split(/\s+/)
  if (parts.length !== 3) {
    problems.error(
      lineNo,
      `expected "...", "off", or a note as "NOTE I V" (for example "C-4 0 f": note, instrument, volume), found ${quote(text)}`
    )
    return null
  }
  const [noteText, instText, volText] = parts
  const note = noteNumber(noteText)
  let ok = true
  if (typeof note === 'string') {
    problems.error(lineNo, note)
    ok = false
  }
  const inst = instText.length === 1 ? hexValue(instText) : -1
  if (inst < 0) {
    const decimalInstrument = /^1[0-5]$/.test(instText)
      ? `; instrument ${instText} is written "${Number(instText).toString(16)}" here (a–f are 10–15, while the instruments section numbers them in decimal)`
      : ''
    problems.error(lineNo, `the instrument must be one hex digit (0–f), found ${quote(instText)}${decimalInstrument}`)
    ok = false
  }
  const vol = volText.length === 1 ? hexValue(volText) : -1
  if (vol < 0) {
    problems.error(lineNo, `the volume must be one hex digit (0–f), found ${quote(volText)}`)
    ok = false
  }
  return ok ? [note, (inst << 4) | vol] : null
}

/** The note number 1–96 for text such as "C-4" or "F#3", or a message saying what is wrong. */
function noteNumber(text) {
  const m = /^([A-G])([-#])([1-8])$/.exec(text)
  if (!m) {
    if (/^[a-g][-#][1-8]$/.test(text)) return `note letters are upper case: write "${text[0].toUpperCase()}${text.slice(1)}", not "${text}"`
    if (/^[A-Ga-g]b[0-9]$/.test(text)) return `there are no flats; write "${text}" as the sharp of the note below it`
    if (/^[A-G][-#][09]$/.test(text)) return `octave ${text[2]} does not exist; octaves are 1–8 (found ${quote(text)})`
    if (/^[A-G][1-8]$/.test(text)) return `a natural note needs a "-" between the letter and the octave: write "${text[0]}-${text[1]}"`
    return `${quote(text)} is not a note; write a letter A–G, then "-" or "#", then an octave 1–8, for example "C-4" or "F#3"`
  }
  if (m[2] === '#' && (m[1] === 'E' || m[1] === 'B')) {
    if (m[1] === 'E') return `E# does not exist; the note above E is F, so write "F-${m[3]}"`
    if (m[3] === '8') return 'B# does not exist, and B-8 is the highest note there is'
    return `B# does not exist; the note above B is the next octave's C, so write "C-${Number(m[3]) + 1}"`
  }
  return (Number(m[3]) - 1) * 12 + SEMITONE[m[1]] + (m[2] === '#' ? 1 : 0) + 1
}

// --- order -----------------------------------------------------------------

function parseOrder(lines, cart, problems) {
  let row = 0
  let fullReported = false
  for (const [text, lineNo] of lines) {
    if (row >= AUDIO.ORDER_ROWS) {
      if (!fullReported) {
        problems.error(lineNo, `the order list is full: it holds at most ${AUDIO.ORDER_ROWS} rows, and this is row ${row}`)
        fullReported = true
      }
      row += 1
      continue
    }
    const tokens = text.split(/\s+/)
    if (tokens.length !== AUDIO.CHANNELS) {
      problems.error(
        lineNo,
        `an order row needs exactly ${AUDIO.CHANNELS} entries, one per channel (a pattern number or "--"), ` +
          `for example "00 01 -- --"; found ${tokens.length}`
      )
      row += 1
      continue
    }
    const entries = []
    for (const token of tokens) {
      if (token === '--') {
        entries.push(AUDIO.NONE)
        continue
      }
      const n = decimal(token)
      if (Number.isNaN(n)) {
        problems.error(lineNo, `${quote(token)} is not an order entry; write a pattern number in decimal (0–${AUDIO.PATTERN_COUNT - 1}) or "--" for none`)
      } else if (n >= AUDIO.PATTERN_COUNT) {
        problems.error(lineNo, `pattern ${token} does not exist; patterns are numbered 0–${AUDIO.PATTERN_COUNT - 1}`)
      } else {
        entries.push(n)
      }
    }
    if (entries.length === AUDIO.CHANNELS) cart.audio.set(entries, ORDER_AT + row * AUDIO.CHANNELS)
    row += 1
  }
}

const SECTION_PARSERS = {
  sprites: parseSprites,
  flags: parseFlags,
  map: parseMap,
  instruments: parseInstruments,
  patterns: parsePatterns,
  order: parseOrder,
  songs: parseSongs,
}

function plural(n, noun) {
  return `${n} ${noun}${n === 1 ? '' : 's'}`
}

// ---------------------------------------------------------------------------
// Validation and serialisation
// ---------------------------------------------------------------------------

/**
 * Everything that stops a cart object from being written as text and read back
 * unchanged in a way that matters: wrong shapes, header keys the format cannot hold,
 * code that contains a section line, and sound bytes the text format cannot express
 * (06-cart.md §2). An empty list means serializeCart will accept the cart.
 *
 * Harmless differences are not reported; serializeCart normalises them instead (see
 * there).
 *
 * @param {Cart} cart
 * @returns {{ section: string, message: string }[]}
 */
export function validateCart(cart) {
  /** @type {{ section: string, message: string }[]} */
  const out = []
  const bad = (section, message) => {
    if (out.length < MAX_PROBLEMS) out.push({ section, message })
  }
  if (cart === null || typeof cart !== 'object') {
    bad('header', `a cart must be an object { meta, code, sprites, flags, map, audio }, found ${describeType(cart)}`)
    return out
  }

  const meta = cart.meta
  if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) {
    bad('header', `cart.meta must be an object { title, author, desc }, found ${describeType(meta)}`)
  } else {
    for (const key of Object.keys(meta)) {
      const why = headerKeyProblem(key)
      if (why !== null) bad('header', why)
      if (typeof meta[key] !== 'string') bad('header', `cart.meta.${key} must be a string, found ${describeType(meta[key])}`)
    }
  }

  if (typeof cart.code !== 'string') {
    bad('code', `cart.code must be a string, found ${describeType(cart.code)}`)
  } else {
    const lines = cart.code.split('\n')
    for (let i = 0; i < lines.length; i++) {
      // judged as written: the "\r" characters at the end of a line do not reach the file
      if (SECTION_LINE.test(withoutLineEndCrs(lines[i]))) {
        bad('code', `code line ${i + 1} (${quote(lines[i])}) would be read as a section line when the cart is loaded; change or remove it`)
      }
    }
  }

  const sizes = { sprites: MEM.SPRITES_SIZE, flags: MEM.FLAGS_SIZE, map: MEM.MAP_SIZE, audio: MEM.AUDIO_SIZE }
  for (const name of Object.keys(sizes)) {
    const bytes = cart[name]
    if (!isUint8Array(bytes)) {
      bad(name, `cart.${name} must be a Uint8Array of ${sizes[name]} bytes, found ${describeBytes(bytes)}`)
    } else if (bytes.length !== sizes[name]) {
      bad(name, `cart.${name} must be exactly ${sizes[name]} bytes, but it is ${bytes.length}`)
    }
  }
  if (isUint8Array(cart.audio) && cart.audio.length === MEM.AUDIO_SIZE) checkAudio(cart.audio, bad)
  return out
}

function isUint8Array(value) {
  return Object.prototype.toString.call(value) === '[object Uint8Array]'
}

function describeBytes(value) {
  if (ArrayBuffer.isView(value) && !isUint8Array(value)) return `a ${value.constructor?.name ?? 'typed array'}`
  return describeType(value)
}

/** Why `key` cannot be a header key, or null if it can. */
function headerKeyProblem(key) {
  const shown = quote(key)
  if (key === '') return 'a header key cannot be empty'
  if (key !== key.trim()) return `header key ${shown} cannot start or end with a space`
  if (/[:\n]/.test(key)) return `header key ${shown} cannot contain ":" or a line break`
  if (key.startsWith(';') || key.startsWith('==')) return `header key ${shown} cannot start with ";" or "=="`
  if (key === '__proto__') return 'header key "__proto__" cannot be used'
  return null
}

/** Sound bytes that the text format has no way to write (06-cart.md §2). */
function checkAudio(audio, bad) {
  for (let n = 0; n < AUDIO.INSTRUMENT_COUNT; n++) {
    const at = INSTRUMENTS_AT + n * AUDIO.INSTRUMENT_SIZE
    for (let k = 0; k < AUDIO.INSTRUMENT_SIZE; k++) {
      const [name, min, max] = INSTRUMENT_KEYS[k]
      if (min === 0 && audio[at + k] > max) {
        bad('instruments', `instrument ${n} has ${name}=${audio[at + k]}, but ${name} must be 0–${max}`)
      }
    }
  }

  for (let n = 0; n < AUDIO.PATTERN_COUNT; n++) {
    const at = PATTERNS_AT + n * AUDIO.PATTERN_SIZE
    const speed = audio[at]
    const length = audio[at + 1]
    if (length > AUDIO.PATTERN_ROWS) {
      bad('patterns', `pattern ${n} has length ${length}, but a pattern holds at most ${AUDIO.PATTERN_ROWS} rows`)
      continue
    }
    if (length > 0 && speed === 0) bad('patterns', `pattern ${n} has speed 0; speed must be 1–255`)
    if (length === 0 && speed !== 0) bad('patterns', `pattern ${n} has speed ${speed} but no rows (length 0); an empty pattern must be all zero`)
    for (let r = 0; r < AUDIO.PATTERN_ROWS; r++) {
      const note = audio[at + 2 + r * 2]
      const other = audio[at + 3 + r * 2]
      if (r >= length) {
        if (note !== 0 || other !== 0) {
          bad('patterns', `pattern ${n} has data in row ${r}, beyond its length of ${length}; rows past the length must be zero`)
          break
        }
      } else if (note > AUDIO.NOTE_OFF) {
        bad('patterns', `pattern ${n} row ${r} has note byte ${note}; it must be 0 (no event), 1–${NOTE_MAX} (a note) or ${AUDIO.NOTE_OFF} (off)`)
      } else if ((note === 0 || note === AUDIO.NOTE_OFF) && other !== 0) {
        bad('patterns', `pattern ${n} row ${r} is ${note === 0 ? 'empty' : 'a note-off'} but has an instrument or volume; that byte must be zero`)
      }
    }
  }

  for (let i = 0; i < ORDER_BYTES; i++) {
    const p = audio[ORDER_AT + i]
    if (p !== AUDIO.NONE && p >= AUDIO.PATTERN_COUNT) {
      bad('order', `order row ${i >> 2}, channel ${i & 3} is ${p}; it must be a pattern 0–${AUDIO.PATTERN_COUNT - 1} or 255 (none)`)
    }
  }

  for (let n = 0; n < AUDIO.SONG_COUNT; n++) {
    const at = SONGS_AT + n * AUDIO.SONG_SIZE
    const lastRow = AUDIO.ORDER_ROWS - 1
    if (audio[at] > lastRow) bad('songs', `song ${n} has start=${audio[at]}; it must be an order row 0–${lastRow}`)
    if (audio[at + 1] > lastRow) bad('songs', `song ${n} has end=${audio[at + 1]}; it must be an order row 0–${lastRow}`)
    if (audio[at + 2] > lastRow && audio[at + 2] !== AUDIO.NONE) {
      bad('songs', `song ${n} has loop=${audio[at + 2]}; it must be an order row 0–${lastRow} or 255 (none)`)
    }
    if (audio[at + 3] !== 0) bad('songs', `song ${n} has ${audio[at + 3]} in its reserved byte, which must be zero`)
  }
}

/**
 * Write a cart object as text, in the canonical form of docs/spec/06-cart.md §2.
 * For every valid cart object `c`, `parseCart(serializeCart(c)).cart` deep-equals `c`.
 *
 * Everything parseCart returns is written back exactly. Three things that the text
 * format has no way to hold are normalised rather than refused, because editors
 * produce them all the time: `\r` characters at the end of a line of `code` are
 * dropped (reading ignores any number of them before a line end, 06-cart.md §1, so
 * `\r\n` code is written with plain `\n`), trailing blank lines in `code` are removed,
 * and in header values surrounding spaces are dropped and line breaks become single
 * spaces. A missing `title`, `author` or `desc` is written as empty. Writing is stable:
 * serialising the parsed result gives the same text again.
 *
 * Code is otherwise verbatim; a `\r` in the middle of a line is kept.
 *
 * @param {Cart} cart
 * @returns {string}
 * @throws {Error} if the cart cannot be written faithfully; the message lists every
 *   reason (the same list validateCart returns).
 */
export function serializeCart(cart) {
  const problems = validateCart(cart)
  if (problems.length > 0) {
    throw new Error(
      'serializeCart: this cart cannot be written as text:\n' +
        problems.map((p) => `  [${p.section}] ${p.message}`).join('\n')
    )
  }

  const out = [CART_MAGIC]
  const meta = cart.meta
  const keys = [...STANDARD_KEYS, ...Object.keys(meta).filter((k) => !STANDARD_KEYS.includes(k))]
  for (const key of keys) {
    const value = (meta[key] ?? '').replace(/\s*\n\s*/g, ' ').trim()
    out.push(value === '' ? `${key}:` : `${key}: ${value}`)
  }
  out.push('')

  out.push('== code ==')
  const code = joinCode(codeLines(cart.code))
  if (code !== '') out.push(...code.split('\n'))

  section(out, 'sprites', spriteLines(cart.sprites))
  section(out, 'flags', flagLines(cart.flags))
  section(out, 'map', mapLines(cart.map))
  section(out, 'instruments', instrumentLines(cart.audio))
  section(out, 'patterns', patternLines(cart.audio))
  section(out, 'order', orderLines(cart.audio))
  section(out, 'songs', songLines(cart.audio))
  return out.join('\n') + '\n'
}

function section(out, name, lines) {
  if (lines.length === 0) return
  out.push(`== ${name} ==`)
  for (const line of lines) out.push(line)
}

function hex2(v) {
  return HEX_DIGITS[v >> 4] + HEX_DIGITS[v & 15]
}

function spriteLines(sprites) {
  const lines = []
  for (let n = 0; n < SPRITE_COUNT; n++) {
    const sx = (n % SPRITES_PER_ROW) * SPRITE_SIZE
    const sy = Math.floor(n / SPRITES_PER_ROW) * SPRITE_SIZE
    const rows = []
    let any = false
    for (let y = 0; y < SPRITE_SIZE; y++) {
      let row = ''
      for (let x = 0; x < SPRITE_SIZE; x++) {
        const c = sheetPixel(sprites, sx + x, sy + y)
        if (c !== 0) any = true
        row += c === 0 ? '.' : HEX_DIGITS[c]
      }
      rows.push(row)
    }
    if (any) lines.push(`# ${n}`, ...rows)
  }
  return lines
}

function flagLines(flags) {
  const lines = []
  for (let n = 0; n < SPRITE_COUNT; n++) {
    if (flags[n] !== 0) lines.push(`${n}: ${hex2(flags[n])}`)
  }
  return lines
}

function mapLines(map) {
  let x0 = MAP_W
  let x1 = -1
  let y0 = MAP_H
  let y1 = -1
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      if (map[y * MAP_W + x] === 0) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  if (x1 < 0) return []
  const lines = [`@ ${x0} ${y0}`]
  for (let y = y0; y <= y1; y++) {
    let row = ''
    for (let x = x0; x <= x1; x++) {
      const t = map[y * MAP_W + x]
      row += t === 0 ? '..' : hex2(t)
    }
    lines.push(row)
  }
  return lines
}

function instrumentLines(audio) {
  const lines = []
  for (let n = 0; n < AUDIO.INSTRUMENT_COUNT; n++) {
    const at = INSTRUMENTS_AT + n * AUDIO.INSTRUMENT_SIZE
    const parts = []
    let any = false
    for (let k = 0; k < AUDIO.INSTRUMENT_SIZE; k++) {
      const [name, min] = INSTRUMENT_KEYS[k]
      const b = audio[at + k]
      if (b !== 0) any = true
      parts.push(`${name}=${min < 0 ? (b << 24) >> 24 : b}`)
    }
    if (any) lines.push(`${n}: ${parts.join(' ')}`)
  }
  return lines
}

function patternLines(audio) {
  const lines = []
  for (let n = 0; n < AUDIO.PATTERN_COUNT; n++) {
    const at = PATTERNS_AT + n * AUDIO.PATTERN_SIZE
    const length = audio[at + 1]
    if (length === 0) continue
    lines.push(`# ${n} speed=${audio[at]}`)
    for (let r = 0; r < length; r++) {
      const note = audio[at + 2 + r * 2]
      const other = audio[at + 3 + r * 2]
      if (note === 0) lines.push('...')
      else if (note === AUDIO.NOTE_OFF) lines.push('off')
      else lines.push(`${noteName(note)} ${HEX_DIGITS[other >> 4]} ${HEX_DIGITS[other & 15]}`)
    }
  }
  return lines
}

/** "C-4", "F#3", … for a note number 1–96. */
export function noteName(note) {
  const k = note - 1
  return `${NOTE_NAMES[k % 12]}${Math.floor(k / 12) + 1}`
}

function orderLines(audio) {
  let last = -1
  for (let i = 0; i < ORDER_BYTES; i++) {
    if (audio[ORDER_AT + i] !== AUDIO.NONE) last = i >> 2
  }
  const lines = []
  for (let row = 0; row <= last; row++) {
    const tokens = []
    for (let ch = 0; ch < AUDIO.CHANNELS; ch++) {
      const p = audio[ORDER_AT + row * AUDIO.CHANNELS + ch]
      tokens.push(p === AUDIO.NONE ? '--' : String(p).padStart(2, '0'))
    }
    lines.push(tokens.join(' '))
  }
  return lines
}

function songLines(audio) {
  const lines = []
  for (let n = 0; n < AUDIO.SONG_COUNT; n++) {
    const at = SONGS_AT + n * AUDIO.SONG_SIZE
    const [start, end, loop, reserved] = audio.subarray(at, at + AUDIO.SONG_SIZE)
    if (start === 0 && end === 0 && loop === 0 && reserved === 0) continue
    lines.push(`${n}: start=${start} end=${end} loop=${loop === AUDIO.NONE ? 'none' : loop}`)
  }
  return lines
}
