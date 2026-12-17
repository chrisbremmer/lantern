// Shared helpers for the black-box cart and ROM tests in this directory.
//
// Everything here is derived from docs/spec/ only (06-cart.md, 03-audio.md §1,
// 01-machine.md §1). Nothing in this directory reads or imports src/cart/ from here:
// each test file imports the functions under test itself and hands them to these
// helpers, so this module stays an independent statement of the format.
import assert from 'node:assert/strict'
import { crc32 as zlibCrc32 } from 'node:zlib'
import {
  MEM, AUDIO, SHEET_STRIDE, SPRITE_SIZE, SPRITE_COUNT, MAP_W, MAP_H,
} from '../../../src/spec/memory.js'

// ---------------------------------------------------------------------------
// Layout (01-machine.md §1, 03-audio.md §1)

/** Size in bytes of each asset array of a cart or ROM object. */
export const SIZE = Object.freeze({
  sprites: MEM.SPRITES_SIZE,
  flags: MEM.FLAGS_SIZE,
  map: MEM.MAP_SIZE,
  audio: MEM.AUDIO_SIZE,
})

/** Offsets of the four sound tables inside the `audio` array. */
export const OFF = Object.freeze({
  instruments: AUDIO.INSTRUMENTS - MEM.AUDIO,
  patterns: AUDIO.PATTERNS - MEM.AUDIO,
  order: AUDIO.ORDER - MEM.AUDIO,
  songs: AUDIO.SONGS - MEM.AUDIO,
})

export const SPRITES_PER_ROW = (SHEET_STRIDE * 2) / SPRITE_SIZE // 16
export { AUDIO, MAP_W, MAP_H, SPRITE_COUNT, SPRITE_SIZE }

export const instrAt = (n) => OFF.instruments + n * AUDIO.INSTRUMENT_SIZE
export const patAt = (n) => OFF.patterns + n * AUDIO.PATTERN_SIZE
export const rowAt = (n, row) => patAt(n) + 2 + row * 2
export const orderAt = (row, channel = 0) => OFF.order + row * AUDIO.CHANNELS + channel
export const songAt = (n) => OFF.songs + n * AUDIO.SONG_SIZE
export const mapAt = (mx, my) => my * MAP_W + mx

/** Index of the sprite-sheet byte that holds sheet pixel (sx, sy). */
export const sheetByte = (sx, sy) => sy * SHEET_STRIDE + (sx >> 1)

/** Sheet pixel of a sprite's top-left corner: [sx, sy]. */
export const spriteOrigin = (n) => [(n % SPRITES_PER_ROW) * SPRITE_SIZE, (n >> 4) * SPRITE_SIZE]

/** Read a sheet pixel: the even x is the low nibble, the odd x the high nibble. */
export function getSheetPixel(sprites, sx, sy) {
  const b = sprites[sheetByte(sx, sy)]
  return sx & 1 ? b >> 4 : b & 15
}

/** Write a sheet pixel (colour 0–15). */
export function setSheetPixel(sprites, sx, sy, colour) {
  const i = sheetByte(sx, sy)
  sprites[i] = sx & 1 ? (sprites[i] & 0x0f) | (colour << 4) : (sprites[i] & 0xf0) | colour
}

/** Paint text rows (hex digits, '.' = 0) into the sheet with their top-left at sprite `n`. */
export function paintSprite(sprites, n, rows) {
  const [ox, oy] = spriteOrigin(n)
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      setSheetPixel(sprites, ox + x, oy + y, row[x] === '.' ? 0 : parseInt(row[x], 16))
    }
  })
}

/** The 12 note names of one octave in the text format, semitone order (06-cart.md §1). */
export const NOTE_NAMES = Object.freeze(
  ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'])

/** Text of a note number 1–96, e.g. 46 → "A-4". */
export const noteText = (note) => NOTE_NAMES[(note - 1) % 12] + (Math.floor((note - 1) / 12) + 1)

// ---------------------------------------------------------------------------
// Cart objects

/** An empty cart object built by hand from 06-cart.md §2 (not with emptyCart()). */
export function blankCart(meta = {}) {
  const audio = new Uint8Array(SIZE.audio)
  audio.fill(AUDIO.NONE, OFF.order, OFF.order + AUDIO.ORDER_ROWS * AUDIO.CHANNELS)
  return {
    meta: { title: '', author: '', desc: '', ...meta },
    code: '',
    sprites: new Uint8Array(SIZE.sprites),
    flags: new Uint8Array(SIZE.flags),
    map: new Uint8Array(SIZE.map),
    audio,
  }
}

/** Write bytes into an array: `writes` maps an offset to a byte or a list of bytes. */
export function poke(array, writes) {
  for (const [key, value] of Object.entries(writes)) {
    const at = Number(key)
    const bytes = typeof value === 'number' ? [value] : value
    bytes.forEach((b, i) => {
      assert.ok(at + i < array.length, `test bug: write at ${at + i} is outside the array`)
      array[at + i] = b
    })
  }
  return array
}

const hex2 = (b) => b.toString(16).padStart(2, '0')

/** Compare two byte arrays and describe the first differences briefly. */
export function assertBytes(actual, expected, label) {
  assert.ok(actual instanceof Uint8Array, `${label} must be a Uint8Array`)
  assert.equal(actual.length, expected.length, `${label}: length`)
  const diffs = []
  for (let i = 0; i < expected.length; i++) {
    if (actual[i] !== expected[i]) {
      if (diffs.length < 8) {
        diffs.push(`[0x${i.toString(16)}] is ${hex2(actual[i])}, expected ${hex2(expected[i])}`)
      } else {
        diffs.push('…')
        break
      }
    }
  }
  assert.equal(diffs.length, 0, `${label} differs: ${diffs.join('; ')}`)
}

/**
 * Check a whole cart object. `want` lists what differs from an empty cart: `meta` and
 * `code` are compared as given; `sprites`, `flags`, `map` and `audio` are either a full
 * Uint8Array or a map of offset → byte(s) written over the empty cart's bytes.
 */
export function expectCart(cart, want = {}) {
  const base = blankCart(want.meta)
  assert.deepEqual({ ...cart.meta }, base.meta, 'meta')
  assert.equal(cart.code, want.code ?? '', 'code')
  for (const name of ['sprites', 'flags', 'map', 'audio']) {
    const w = want[name]
    const expected = w instanceof Uint8Array ? w : poke(base[name], w ?? {})
    assertBytes(cart[name], expected, name)
  }
  assert.deepEqual(Object.keys(cart).sort(), ['audio', 'code', 'flags', 'map', 'meta', 'sprites'],
    'a cart object has exactly the six documented fields')
}

/** Compare two cart objects field by field (concise messages for the byte arrays). */
export function assertSameCart(actual, expected, label = 'cart') {
  assert.deepEqual({ ...actual.meta }, { ...expected.meta }, `${label}: meta`)
  assert.equal(actual.code, expected.code, `${label}: code`)
  for (const name of ['sprites', 'flags', 'map', 'audio']) {
    assertBytes(actual[name], expected[name], `${label}: ${name}`)
  }
}

// ---------------------------------------------------------------------------
// Cart text

/** Join lines into a text file; every line ends in "\n". */
export const doc = (lines) => lines.map((l) => l + '\n').join('')

const DEFAULT_HEAD = Object.freeze(['lantern cart v1', 'title: T', ''])

/**
 * A cart with one section. Returns the text and `line(i)`, the 1-based file line of
 * `body[i]` (`line(body.length)` is the line just after the section).
 */
export function section(name, body, opts = {}) {
  const head = opts.head ?? DEFAULT_HEAD
  const tail = opts.tail ?? []
  const all = [...head, `== ${name} ==`, ...body, ...tail]
  return { text: doc(all), line: (i) => head.length + 2 + i }
}

/** Wrap the parser under test with assertions about the shape of its results. */
export function parser(parseCart) {
  /** Parse text that must be valid; returns the whole result. */
  function parseResult(text) {
    const r = parseCart(text)
    assert.equal(r.ok, true, `expected the cart to parse, got ${JSON.stringify(r.errors)}\n--- cart ---\n${clip(text)}`)
    assert.ok(r.cart && typeof r.cart === 'object', 'a successful parse returns a cart')
    return r
  }
  /** Parse text that must be valid; returns the cart. */
  const parseOk = (text) => parseResult(text).cart
  /** Parse one section inside an otherwise empty cart. */
  const parseSection = (name, body) => parseOk(section(name, body).text)
  /** Parse text that must be rejected; returns the errors after checking their shape. */
  function parseErrors(text) {
    const r = parseCart(text)
    assert.equal(r.ok, false, `expected the cart to be rejected, but it parsed\n--- cart ---\n${clip(text)}`)
    assert.ok(Array.isArray(r.errors) && r.errors.length > 0, 'errors must be a non-empty array')
    for (const e of r.errors) {
      assert.ok(Number.isInteger(e.line) && e.line >= 1, `error line must be a 1-based integer, got ${e.line}`)
      assert.equal(typeof e.message, 'string', 'error message must be a string')
      assert.ok(e.message.trim().length > 0, 'error message must not be empty')
    }
    return r.errors
  }
  /**
   * The first error must be at `where.line`, or anywhere in `where.from … where.to`
   * when the spec does not pin the exact line, and in `where.section` when given.
   */
  function errorAt(text, where) {
    const first = parseErrors(text)[0]
    const shown = `${JSON.stringify(first)}\n--- cart ---\n${clip(text)}`
    if (where.line !== undefined) {
      assert.equal(first.line, where.line, `wrong line in ${shown}`)
    } else {
      assert.ok(first.line >= where.from && first.line <= where.to,
        `line should be within ${where.from}…${where.to} in ${shown}`)
    }
    if (where.section !== undefined) {
      assert.equal(first.section, where.section, `wrong section in ${shown}`)
    }
    return first
  }
  return { parseResult, parseOk, parseSection, parseErrors, errorAt }
}

function clip(text) {
  const lines = text.split('\n')
  const shown = lines.slice(0, 60).map((l, i) => `${String(i + 1).padStart(3)}| ${l.length > 100 ? l.slice(0, 100) + '…' : l}`)
  if (lines.length > 60) shown.push(`   … ${lines.length - 60} more lines`)
  return shown.join('\n')
}

/** The eight section names in canonical order (06-cart.md §1). */
export const SECTION_NAMES = Object.freeze(
  ['code', 'sprites', 'flags', 'map', 'instruments', 'patterns', 'order', 'songs'])

/**
 * Split cart text into its outline so canonical output can be compared exactly on
 * everything the spec pins down, without guessing what it leaves open (a blank line
 * after the header, `title:` versus `title: ` for an empty value, a blank line between
 * sections). Header and asset lines are trimmed and blank ones dropped — the format
 * ignores both — while code lines are kept verbatim apart from trailing blank lines,
 * which the format removes.
 */
export function outline(text) {
  const lines = text.split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  const out = { first: lines[0], header: [], sections: [] }
  let current = null
  for (const line of lines.slice(1)) {
    const m = /^== ([a-z]+) ==$/.exec(line)
    if (m) {
      current = [m[1], []]
      out.sections.push(current)
    } else if (!current) {
      if (line.trim() !== '') out.header.push(line.trim())
    } else if (current[0] === 'code') {
      current[1].push(line)
    } else if (line.trim() !== '') {
      current[1].push(line.trim())
    }
  }
  for (const [name, body] of out.sections) {
    if (name === 'code') while (body.length > 0 && body[body.length - 1] === '') body.pop()
    if (name === 'order') {
      // "conventionally two digits": the width is checked by its own test
      for (let i = 0; i < body.length; i++) {
        body[i] = body[i].split(/\s+/).map((t) => (/^\d+$/.test(t) ? t.padStart(2, '0') : t)).join(' ')
      }
    }
  }
  return out
}

/** The lines of one section of an outline, or null when the section is absent. */
export function sectionLines(text, name) {
  const found = outline(text).sections.filter(([n]) => n === name)
  assert.ok(found.length <= 1, `section ${name} is written more than once`)
  return found.length === 0 ? null : found[0][1]
}

// ---------------------------------------------------------------------------
// Seeded pseudo-random numbers and random valid carts

/** mulberry32: a small seeded generator; returns a function giving floats in [0, 1). */
export function rng(seed) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  next.int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)) // inclusive
  next.chance = (p) => next() < p
  next.pick = (list) => list[Math.floor(next() * list.length)]
  return next
}

const WORDS = ['glow', 'worm', 'Lantern', 'ember', 'v2', '1987', 'café', 'ünïcode', '日本', '✦',
  'a:b', 'x=y', 'eat,', 'mind!', "worm's", '(beta)', '#1', '; not a comment', '==', '-', '100%']

function randomValue(rand) {
  const n = rand.int(0, 5)
  const words = []
  for (let i = 0; i < n; i++) words.push(rand.pick(WORDS))
  return words.join(' ')
}

const CODE_LINES = ['var t = 0', 'fn init() {', '  music(0)', '}', 'fn update() { t += 1 }',
  '', '  if a == b { play(1) }', '// == code ==', '// the lantern', '; looks like a comment',
  '# 1', '\tlet x = 92 + sin(fix(t) / 120) * 8', 'print("== sprites ==", 0, 0, 6)',
  '    ', 'const TITLE = "a: b"', '@ 2 1', '...', 'off', '00 -- -- --']

function randomCode(rand) {
  const n = rand.int(0, 14)
  if (n === 0) return ''
  const lines = []
  for (let i = 0; i < n; i++) lines.push(rand.pick(CODE_LINES))
  // trailing blank lines cannot survive a round trip, so the last line is never blank
  lines.push(rand.pick(CODE_LINES.filter((l) => l.trim() !== '')))
  return lines.join('\n')
}

/**
 * A random *valid* cart object: every byte is one the text format can express.
 * In particular (06-cart.md §2) pattern rows beyond `length` and each song's reserved
 * byte stay 0; an unused pattern (length 0) is all zeros; a row with no event or a
 * note-off carries no instrument or volume; order entries are 0–47 or 0xFF.
 * `density` (0–1) scales how much of each asset is filled.
 */
export function randomCart(rand, density = 0.3) {
  const cart = blankCart()
  cart.meta.title = randomValue(rand)
  cart.meta.author = randomValue(rand)
  cart.meta.desc = randomValue(rand)
  const extras = rand.int(0, 3)
  for (let i = 0; i < extras; i++) {
    cart.meta[rand.pick(['version', 'tags', 'players', 'license', 'x_1', 'url', 'k'])] = randomValue(rand)
  }
  cart.code = randomCode(rand)

  for (let n = 0; n < SPRITE_COUNT; n++) {
    if (!rand.chance(density)) continue
    const [ox, oy] = spriteOrigin(n)
    const fill = rand.pick([0.05, 0.5, 1])
    for (let y = 0; y < SPRITE_SIZE; y++) {
      for (let x = 0; x < SPRITE_SIZE; x++) {
        if (rand.chance(fill)) setSheetPixel(cart.sprites, ox + x, oy + y, rand.int(0, 15))
      }
    }
  }
  for (let n = 0; n < SIZE.flags; n++) if (rand.chance(density)) cart.flags[n] = rand.int(0, 255)

  if (rand.chance(0.9)) {
    const x0 = rand.int(0, MAP_W - 1), y0 = rand.int(0, MAP_H - 1)
    const x1 = rand.int(x0, MAP_W - 1), y1 = rand.int(y0, MAP_H - 1)
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) if (rand.chance(density)) cart.map[mapAt(x, y)] = rand.int(0, 255)
    }
  }

  const a = cart.audio
  for (let n = 0; n < AUDIO.INSTRUMENT_COUNT; n++) {
    if (!rand.chance(density + 0.2)) continue
    const at = instrAt(n)
    a[at] = rand.int(0, 5) // wave
    a[at + 1] = rand.int(0, 255) // attack
    a[at + 2] = rand.int(0, 255) // decay
    a[at + 3] = rand.int(0, 15) // sustain
    a[at + 4] = rand.int(0, 255) // release
    a[at + 5] = rand.int(0, 255) // vibrato
    a[at + 6] = rand.int(0, 255) // vibspeed
    a[at + 7] = rand.pick([0, 1, 0x7f, 0x80, 0xff, rand.int(0, 255)]) // sweep, a signed byte
  }
  for (let n = 0; n < AUDIO.PATTERN_COUNT; n++) {
    if (!rand.chance(density + 0.1)) continue
    const at = patAt(n)
    a[at] = rand.pick([1, 6, 255, rand.int(1, 255)]) // speed
    const length = rand.pick([1, 32, rand.int(1, 32)])
    a[at + 1] = length
    for (let r = 0; r < length; r++) {
      const kind = rand()
      if (kind < 0.35) continue // "..."
      if (kind < 0.45) a[rowAt(n, r)] = AUDIO.NOTE_OFF
      else {
        a[rowAt(n, r)] = rand.int(1, 96)
        a[rowAt(n, r) + 1] = rand.int(0, 255)
      }
    }
  }
  const orderRows = rand.pick([0, 1, 64, rand.int(0, 64)])
  for (let r = 0; r < orderRows; r++) {
    for (let ch = 0; ch < AUDIO.CHANNELS; ch++) {
      a[orderAt(r, ch)] = rand.chance(0.5) ? AUDIO.NONE : rand.int(0, AUDIO.PATTERN_COUNT - 1)
    }
  }
  for (let n = 0; n < AUDIO.SONG_COUNT; n++) {
    if (!rand.chance(density + 0.2)) continue
    const at = songAt(n)
    a[at] = rand.int(0, 63)
    a[at + 1] = rand.int(0, 63)
    a[at + 2] = rand.chance(0.4) ? AUDIO.NONE : rand.int(0, 63)
    // a[at + 3] is reserved and stays 0
  }
  return cart
}

// ---------------------------------------------------------------------------
// ROM files (06-cart.md §4), written and read here straight from the layout table

export const ROM_HEADER_SIZE = 16
export const ROM_TABLE_ENTRY = 9
export const SECTION_ID = Object.freeze({
  code: 1, data: 2, sprites: 3, flags: 4, map: 5, audio: 6, meta: 7, debug: 8, source: 9,
})
/** Largest allowed body per section id (code ROM, PROGRAM region, asset regions). */
export const SECTION_MAX = Object.freeze({
  1: 65536, 2: MEM.PROGRAM_SIZE, 3: SIZE.sprites, 4: SIZE.flags, 5: SIZE.map, 6: SIZE.audio,
})

/** IEEE CRC-32 as an unsigned number, from node:zlib. */
export const crc32 = (bytes) => zlibCrc32(bytes) >>> 0

/**
 * The checksum of a .rom file (06-cart.md §4): the "CRC-32 (IEEE, as in zip/PNG) of
 * bytes 4–11 followed by every byte after this field". Computed here the plain way: the
 * covered bytes are copied into one array and that array is given to node:zlib.
 */
export function romCrc(file) {
  const covered = new Uint8Array(8 + Math.max(file.length - ROM_HEADER_SIZE, 0))
  covered.set(file.subarray(4, 12), 0)
  covered.set(file.subarray(ROM_HEADER_SIZE), 8)
  return crc32(covered)
}

export const utf8 = (text) => new TextEncoder().encode(text)
export const fromUtf8 = (bytes) => new TextDecoder('utf-8', { fatal: true }).decode(bytes)

const putU16 = (b, at, v) => { b[at] = v & 255; b[at + 1] = (v >>> 8) & 255 }
const putU32 = (b, at, v) => { putU16(b, at, v & 0xffff); putU16(b, at + 2, Math.floor(v / 65536) & 0xffff) }
export const getU16 = (b, at) => b[at] | (b[at + 1] << 8)
export const getU32 = (b, at) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0

/**
 * Assemble a .rom file by hand. `sections` is a list of `{ id, body }`; bodies are laid
 * out one after another straight after the table unless an entry overrides `offset`
 * (and `length`, which defaults to the body's length — set it to lie about the size).
 * Other fields let a test break one thing at a time: `magic`, `version`, `count`
 * (section count byte), `crc` (stored value), `size` (total file size, to truncate or
 * pad the file before the CRC is computed).
 */
export function makeRomFile(spec = {}) {
  const sections = spec.sections ?? []
  const entries = { init: 0xffff, update: 0xffff, draw: 0xffff, ...(spec.entries ?? {}) }
  const tableEnd = ROM_HEADER_SIZE + ROM_TABLE_ENTRY * sections.length
  let cursor = tableEnd
  const placed = sections.map((s) => {
    const body = s.body ?? new Uint8Array(0)
    const offset = s.offset ?? cursor
    if (s.offset === undefined) cursor += body.length
    return { id: s.id, body, offset, length: s.length ?? body.length }
  })
  let size = tableEnd
  for (const p of placed) if (p.offset + p.body.length > size && p.offset <= 0x1000000) size = p.offset + p.body.length
  if (spec.size !== undefined) size = spec.size
  const file = new Uint8Array(Math.max(size, 0))
  const put = (at, bytes) => bytes.forEach((b, i) => { if (at + i < file.length) file[at + i] = b })
  const head = new Uint8Array(tableEnd)
  const magic = spec.magic ?? 'LNTN'
  for (let i = 0; i < 4; i++) head[i] = magic.charCodeAt(i)
  head[4] = spec.version ?? 1
  head[5] = spec.count ?? sections.length
  putU16(head, 6, entries.init)
  putU16(head, 8, entries.update)
  putU16(head, 10, entries.draw)
  placed.forEach((p, i) => {
    const at = ROM_HEADER_SIZE + ROM_TABLE_ENTRY * i
    head[at] = p.id
    putU32(head, at + 1, p.offset)
    putU32(head, at + 5, p.length)
  })
  if (spec.filler !== undefined) file.fill(spec.filler)
  put(0, head)
  for (const p of placed) if (p.offset <= 0x1000000) put(p.offset, p.body)
  if (file.length >= ROM_HEADER_SIZE) {
    putU32(file, 12, spec.crc ?? romCrc(file))
  }
  return file
}

/** Recompute and store the CRC of a hand-edited ROM file. */
export function fixCrc(file) {
  putU32(file, 12, romCrc(file))
  return file
}

/**
 * Read a .rom file with nothing but the layout table of 06-cart.md §4, checking the
 * structure as it goes. Returns the header fields and `sections`, a Map id → body.
 */
export function readRomFile(file) {
  assert.ok(file instanceof Uint8Array, 'encodeRom must return a Uint8Array')
  assert.ok(file.length >= ROM_HEADER_SIZE, 'a ROM file has a 16-byte header')
  const count = file[5]
  const tableEnd = ROM_HEADER_SIZE + ROM_TABLE_ENTRY * count
  assert.ok(file.length >= tableEnd, 'the section table must fit in the file')
  const table = []
  const sections = new Map()
  for (let i = 0; i < count; i++) {
    const at = ROM_HEADER_SIZE + ROM_TABLE_ENTRY * i
    const entry = { id: file[at], offset: getU32(file, at + 1), length: getU32(file, at + 5) }
    assert.ok(entry.id >= 1 && entry.id <= 9, `section id ${entry.id} is not one of 1–9`)
    assert.ok(!sections.has(entry.id), `section id ${entry.id} appears twice in the table`)
    assert.ok(entry.offset >= tableEnd, `section ${entry.id} starts inside the header or table`)
    assert.ok(entry.offset + entry.length <= file.length, `section ${entry.id} runs past the end of the file`)
    table.push(entry)
    sections.set(entry.id, file.slice(entry.offset, entry.offset + entry.length))
  }
  const sorted = [...table].sort((p, q) => p.offset - q.offset)
  for (let i = 1; i < sorted.length; i++) {
    assert.ok(sorted[i - 1].offset + sorted[i - 1].length <= sorted[i].offset,
      `sections ${sorted[i - 1].id} and ${sorted[i].id} overlap`)
  }
  return {
    magic: String.fromCharCode(...file.subarray(0, 4)),
    version: file[4],
    count,
    entries: { init: getU16(file, 6), update: getU16(file, 8), draw: getU16(file, 10) },
    crc: getU32(file, 12),
    table,
    sections,
  }
}

/** A small, complete ROM object for encoder tests. */
export function sampleRom(over = {}) {
  return {
    code: Uint8Array.of(0x01, 0x02, 0x03, 0x04, 0x05),
    entries: { init: 0, update: 0xffff, draw: 0x0102 },
    data: Uint8Array.of(9, 8, 7),
    sprites: new Uint8Array(SIZE.sprites),
    flags: new Uint8Array(SIZE.flags),
    map: new Uint8Array(SIZE.map),
    audio: new Uint8Array(SIZE.audio),
    meta: { title: 'T', author: 'A', desc: 'D' },
    ...over,
  }
}

/** Bytes 0…n-1 filled from a seeded generator, with a non-zero last byte. */
export function randomBytes(rand, n) {
  const b = new Uint8Array(n)
  for (let i = 0; i < n; i++) b[i] = rand.int(0, 255)
  if (n > 0 && b[n - 1] === 0) b[n - 1] = 1
  return b
}
