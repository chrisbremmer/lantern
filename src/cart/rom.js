// The binary ROM file (`.rom`): encode a ROM object to bytes and back.
// Layout: docs/spec/06-cart.md §4. Interface: docs/spec/07-interfaces.md §7.
// Isomorphic (Node + browser): typed arrays, TextEncoder and TextDecoder only.

import { MEM } from '../spec/memory.js'
import { NO_ENTRY } from '../spec/isa.js'

/**
 * @typedef {object} Rom  (docs/spec/06-cart.md §3)
 * @property {Uint8Array} code
 * @property {{ init: number, update: number, draw: number }} entries
 * @property {Uint8Array} [data]
 * @property {Uint8Array} [sprites]
 * @property {Uint8Array} [flags]
 * @property {Uint8Array} [map]
 * @property {Uint8Array} [audio]
 * @property {{ title: string, author: string, desc: string }} [meta]
 * @property {object} [debug]
 * @property {string} [source]
 */

export const ROM_MAGIC = 'LNTN'
export const ROM_VERSION = 1

const HEADER_SIZE = 16
const TABLE_ENTRY_SIZE = 9
const CRC_AT = 12
const CRC_COVER_FROM = 4 // the checksum covers bytes 4–11, then everything after itself
const CODE_MAX = 0x10000
const ENTRY_NAMES = ['init', 'update', 'draw']

/**
 * The sections of a ROM file in id order. `max` is the most bytes a section may hold
 * (Infinity for the text sections); `asset` sections are zero-padded to exactly `max`
 * when read and have their trailing zeros trimmed when written.
 */
export const ROM_SECTIONS = Object.freeze([
  { id: 1, name: 'code', kind: 'bytes', max: CODE_MAX, asset: false },
  { id: 2, name: 'data', kind: 'bytes', max: MEM.PROGRAM_SIZE, asset: false },
  { id: 3, name: 'sprites', kind: 'bytes', max: MEM.SPRITES_SIZE, asset: true },
  { id: 4, name: 'flags', kind: 'bytes', max: MEM.FLAGS_SIZE, asset: true },
  { id: 5, name: 'map', kind: 'bytes', max: MEM.MAP_SIZE, asset: true },
  { id: 6, name: 'audio', kind: 'bytes', max: MEM.AUDIO_SIZE, asset: true },
  { id: 7, name: 'meta', kind: 'json', max: Infinity, asset: false },
  { id: 8, name: 'debug', kind: 'json', max: Infinity, asset: false },
  { id: 9, name: 'source', kind: 'text', max: Infinity, asset: false },
])

/** @type {Uint32Array | null} */
let crcTable = null

/**
 * Feed `bytes[start … end)` into a running CRC-32 register (reflected polynomial
 * 0xEDB88320). Start with 0xFFFFFFFF; the checksum is the final register XOR 0xFFFFFFFF.
 */
function crcFeed(register, bytes, start, end) {
  if (crcTable === null) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let crc = register
  for (let i = start; i < end; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return crc
}

/**
 * CRC-32 as used by zip and PNG (IEEE 802.3: reflected polynomial 0xEDB88320, initial
 * value and final XOR 0xFFFFFFFF) of `bytes[start … end)`.
 * @param {Uint8Array} bytes
 * @param {number} [start]
 * @param {number} [end]
 * @returns {number} unsigned 32-bit
 */
export function crc32(bytes, start = 0, end = bytes.length) {
  return (crcFeed(0xffffffff, bytes, start, end) ^ 0xffffffff) >>> 0
}

/**
 * The checksum a `.rom` file stores at offset 12 (06-cart.md §4): the CRC-32 of bytes
 * 4–11 of the header (version, section count and the three entries) followed by every
 * byte after the checksum field (the section table and the bodies). The magic and the
 * checksum field itself are not part of it.
 * @param {Uint8Array} file a whole ROM file, at least 16 bytes
 * @returns {number} unsigned 32-bit
 */
export function romChecksum(file) {
  const header = crcFeed(0xffffffff, file, CRC_COVER_FROM, CRC_AT)
  return (crcFeed(header, file, HEADER_SIZE, file.length) ^ 0xffffffff) >>> 0
}

function isUint8Array(value) {
  return Object.prototype.toString.call(value) === '[object Uint8Array]'
}

function describe(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'an array'
  if (ArrayBuffer.isView(value)) return `a ${value.constructor?.name ?? 'typed array'}`
  return `a value of type ${typeof value}`
}

function hex(n, digits) {
  return `0x${n.toString(16).toUpperCase().padStart(digits, '0')}`
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

/**
 * Encode a ROM object as a `.rom` file.
 *
 * Sections are written in id order. Empty sections are left out, and the trailing
 * zero bytes of `sprites`, `flags`, `map` and `audio` are not stored; decodeRom puts
 * them back, so `decodeRom(encodeRom(rom))` has the same bytes in every section.
 *
 * @param {Rom} rom
 * @returns {Uint8Array}
 * @throws {Error} if the ROM object is malformed (a section too long, a bad entry, …)
 */
export function encodeRom(rom) {
  if (!isPlainObject(rom)) {
    throw new Error(`encodeRom: expected a ROM object { code, entries, … }, found ${describe(rom)}`)
  }
  if (!isUint8Array(rom.code)) {
    throw new Error(`encodeRom: rom.code must be a Uint8Array of bytecode, found ${describe(rom.code)}`)
  }
  if (!isPlainObject(rom.entries)) {
    throw new Error(`encodeRom: rom.entries must be { init, update, draw }, found ${describe(rom.entries)}`)
  }
  const entries = ENTRY_NAMES.map((name) => {
    const v = rom.entries[name] ?? NO_ENTRY
    if (!Number.isInteger(v) || v < 0 || v > 0xffff) {
      throw new Error(`encodeRom: rom.entries.${name} must be a code address 0–65535 (0xFFFF when absent), found ${v}`)
    }
    return v
  })

  /** @type {{ id: number, body: Uint8Array }[]} */
  const parts = []
  for (const section of ROM_SECTIONS) {
    const body = sectionBody(section, rom[section.name])
    if (body.length > 0) parts.push({ id: section.id, body })
  }

  const tableEnd = HEADER_SIZE + TABLE_ENTRY_SIZE * parts.length
  const total = parts.reduce((sum, p) => sum + p.body.length, tableEnd)
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  for (let i = 0; i < 4; i++) out[i] = ROM_MAGIC.charCodeAt(i)
  out[4] = ROM_VERSION
  out[5] = parts.length
  view.setUint16(6, entries[0], true)
  view.setUint16(8, entries[1], true)
  view.setUint16(10, entries[2], true)

  let offset = tableEnd
  parts.forEach((part, i) => {
    const at = HEADER_SIZE + TABLE_ENTRY_SIZE * i
    out[at] = part.id
    view.setUint32(at + 1, offset, true)
    view.setUint32(at + 5, part.body.length, true)
    out.set(part.body, offset)
    offset += part.body.length
  })
  view.setUint32(CRC_AT, romChecksum(out), true)
  return out
}

/** The bytes to store for one section of a ROM object (empty when there is nothing to store). */
function sectionBody(section, value) {
  const name = section.name
  if (value === undefined || value === null) return new Uint8Array(0)

  if (section.kind === 'bytes') {
    if (!isUint8Array(value)) {
      throw new Error(`encodeRom: rom.${name} must be a Uint8Array (or left out), found ${describe(value)}`)
    }
    if (value.length > section.max) {
      throw new Error(`encodeRom: rom.${name} is ${value.length} bytes, but at most ${section.max} fit`)
    }
    let end = value.length
    if (section.asset) while (end > 0 && value[end - 1] === 0) end -= 1
    return value.subarray(0, end)
  }

  if (section.kind === 'text') {
    if (typeof value !== 'string') {
      throw new Error(`encodeRom: rom.${name} must be a string (or left out), found ${describe(value)}`)
    }
    return new TextEncoder().encode(value)
  }

  if (!isPlainObject(value)) {
    throw new Error(`encodeRom: rom.${name} must be an object (or left out), found ${describe(value)}`)
  }
  if (name === 'meta') {
    const key = badMetaKey(value)
    if (key !== null) throw new Error(`encodeRom: rom.meta.${key} must be a string, found ${describe(value[key])}`)
  }
  let json
  try {
    json = JSON.stringify(value)
  } catch (e) {
    throw new Error(`encodeRom: rom.${name} cannot be written as JSON: ${e instanceof Error ? e.message : e}`)
  }
  return new TextEncoder().encode(json)
}

/** The first of title, author, desc that is present but not a string, or null. */
function badMetaKey(meta) {
  for (const key of ['title', 'author', 'desc']) {
    if (meta[key] !== undefined && typeof meta[key] !== 'string') return key
  }
  return null
}

// ---------------------------------------------------------------------------
// Decoding
// ---------------------------------------------------------------------------

/**
 * Decode a `.rom` file into a ROM object ready for `Machine.load`.
 *
 * The result always has `code`, `entries`, `data` (possibly empty), full-size
 * zero-padded `sprites`, `flags`, `map` and `audio`, and `meta` with at least
 * `title`, `author` and `desc` (empty strings when the file has none). `debug` and
 * `source` are present only if the file has them. Every array is a fresh copy.
 *
 * @param {Uint8Array | ArrayBuffer} bytes
 * @returns {Rom}
 * @throws {Error} with a message that says what is wrong: bad magic, unsupported
 *   version, checksum mismatch, a section that is unknown, repeated, overlapping,
 *   outside the file or larger than its region, or text that is not valid UTF-8/JSON.
 */
export function decodeRom(bytes) {
  const file = asBytes(bytes)
  const fail = (message) => {
    throw new Error(`decodeRom: ${message}`)
  }

  if (looksLikeTextCart(file)) {
    fail('this is a text cart (.lantern), not a ROM file; build it with buildCart() or "lantern build" first')
  }
  if (file.length < HEADER_SIZE) {
    fail(`not a Lantern ROM: the file is ${file.length} bytes, shorter than the ${HEADER_SIZE}-byte header`)
  }
  for (let i = 0; i < 4; i++) {
    if (file[i] !== ROM_MAGIC.charCodeAt(i)) {
      const found = [...file.subarray(0, 4)].map((b) => hex(b, 2)).join(' ')
      fail(`not a Lantern ROM: the file must start with the bytes "${ROM_MAGIC}", but it starts with ${found}`)
    }
  }
  if (file[4] !== ROM_VERSION) {
    fail(`unsupported ROM version ${file[4]}; this build of Lantern reads version ${ROM_VERSION} only`)
  }

  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  const count = file[5]
  const tableEnd = HEADER_SIZE + TABLE_ENTRY_SIZE * count
  if (tableEnd > file.length) {
    fail(
      `the ROM is cut short: its header lists ${count} section(s), whose table ends at byte ${tableEnd}, ` +
        `but the file is only ${file.length} bytes`
    )
  }
  const stored = view.getUint32(CRC_AT, true)
  const actual = romChecksum(file)
  if (stored !== actual) {
    // Before the header was covered, the checksum was that of the bytes after it alone.
    const why =
      stored === crc32(file, HEADER_SIZE)
        ? 'the file was written by an older build of Lantern, whose checksum left out the header; build the cart again'
        : 'the file was damaged or cut short'
    fail(
      `the ROM is corrupt: its checksum does not match (the header says ${hex(stored, 8)}, ` +
        `the contents give ${hex(actual, 8)}); ${why}`
    )
  }

  /** @type {Map<string, Uint8Array>} */
  const bodies = new Map()
  /** @type {{ name: string, offset: number, end: number }[]} */
  const spans = []
  for (let i = 0; i < count; i++) {
    const at = HEADER_SIZE + TABLE_ENTRY_SIZE * i
    const id = file[at]
    const offset = view.getUint32(at + 1, true)
    const length = view.getUint32(at + 5, true)
    const section = ROM_SECTIONS.find((s) => s.id === id)
    if (section === undefined) {
      fail(`section table entry ${i} has unknown section id ${id}; version ${ROM_VERSION} ROMs use ids 1–${ROM_SECTIONS.length}`)
    }
    const name = section.name
    if (bodies.has(name)) fail(`the "${name}" section (id ${id}) appears more than once`)
    if (offset < tableEnd) {
      fail(`the "${name}" section starts at byte ${offset}, inside the header and section table (which end at byte ${tableEnd})`)
    }
    if (offset + length > file.length) {
      fail(
        `the "${name}" section overflows the file: it claims bytes ${offset}–${offset + length - 1}, ` +
          `but the file is only ${file.length} bytes`
      )
    }
    if (length > section.max) {
      fail(`the "${name}" section is ${length} bytes, but at most ${section.max} fit`)
    }
    bodies.set(name, file.subarray(offset, offset + length))
    if (length > 0) spans.push({ name, offset, end: offset + length })
  }
  spans.sort((a, b) => a.offset - b.offset)
  for (let i = 1; i < spans.length; i++) {
    if (spans[i].offset < spans[i - 1].end) {
      fail(`the "${spans[i - 1].name}" and "${spans[i].name}" sections overlap at byte ${spans[i].offset}`)
    }
  }

  /** @type {Rom} */
  const rom = {
    code: copyBytes(bodies.get('code'), 0),
    entries: {
      init: view.getUint16(6, true),
      update: view.getUint16(8, true),
      draw: view.getUint16(10, true),
    },
    data: copyBytes(bodies.get('data'), 0),
    sprites: copyBytes(bodies.get('sprites'), MEM.SPRITES_SIZE),
    flags: copyBytes(bodies.get('flags'), MEM.FLAGS_SIZE),
    map: copyBytes(bodies.get('map'), MEM.MAP_SIZE),
    audio: copyBytes(bodies.get('audio'), MEM.AUDIO_SIZE),
    meta: { title: '', author: '', desc: '' },
  }

  if (bodies.has('meta')) {
    const meta = readJson(bodies.get('meta'), 'meta', fail)
    const key = badMetaKey(meta)
    if (key !== null) fail(`in the "meta" section, "${key}" must be a string, but it is ${describe(meta[key])}`)
    for (const key of Object.keys(meta)) {
      Object.defineProperty(rom.meta, key, { value: meta[key], writable: true, enumerable: true, configurable: true })
    }
  }
  if (bodies.has('debug')) rom.debug = readJson(bodies.get('debug'), 'debug', fail)
  if (bodies.has('source')) rom.source = readText(bodies.get('source'), 'source', fail)
  return rom
}

/** The file as a Uint8Array view, whatever byte container it arrived in. */
function asBytes(bytes) {
  if (isUint8Array(bytes)) return bytes
  if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes)
  if (ArrayBuffer.isView(bytes)) return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const hint = typeof bytes === 'string' ? ' (to build a ROM from cart text, use buildCart)' : ''
  throw new Error(`decodeRom: expected the bytes of a .rom file as a Uint8Array, found ${describe(bytes)}${hint}`)
}

function looksLikeTextCart(file) {
  const magic = 'lantern cart'
  let at = file[0] === 0xef && file[1] === 0xbb && file[2] === 0xbf ? 3 : 0
  if (file.length < at + magic.length) return false
  for (let i = 0; i < magic.length; i++, at++) {
    if (file[at] !== magic.charCodeAt(i)) return false
  }
  return true
}

/** A fresh Uint8Array with the section's bytes, zero-padded to at least `size`. */
function copyBytes(body, size) {
  const out = new Uint8Array(Math.max(size, body ? body.length : 0))
  if (body) out.set(body)
  return out
}

function readText(body, name, fail) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body)
  } catch {
    return fail(`the "${name}" section is not valid UTF-8 text`)
  }
}

function readJson(body, name, fail) {
  const text = readText(body, name, fail)
  let value
  try {
    value = JSON.parse(text)
  } catch (e) {
    return fail(`the "${name}" section is not valid JSON (${e instanceof Error ? e.message : e})`)
  }
  if (!isPlainObject(value)) {
    return fail(`the "${name}" section must hold a JSON object, but it holds ${value === null ? 'null' : Array.isArray(value) ? 'an array' : `a ${typeof value}`}`)
  }
  return value
}
