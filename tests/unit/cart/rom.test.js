// encodeRom / decodeRom / crc32 / romChecksum: the binary ROM file (docs/spec/06-cart.md §4).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import { encodeRom, decodeRom, crc32, romChecksum, ROM_SECTIONS } from '../../../src/cart/rom.js'
import { rng } from './_util.js'

const utf8 = (text) => new TextEncoder().encode(text)

/**
 * The checksum of a ROM file, worked out with node:zlib and nothing from rom.js.
 * 06-cart.md §4: "CRC-32 (IEEE, as in zip/PNG) of bytes 4–11 followed by every byte
 * after this field".
 */
function checksumOf(file) {
  return zlib.crc32(Uint8Array.from([...file.subarray(4, 12), ...file.subarray(16)]))
}

/**
 * Build a ROM file by hand from [id, body] pairs, independently of encodeRom.
 * opts: magic, version, entries, crc (to force a wrong one), table (raw [id, offset, length] rows).
 */
function craft(sections, opts = {}) {
  const tableEnd = 16 + 9 * sections.length
  const total = sections.reduce((n, [, body]) => n + body.length, tableEnd) + (opts.padding ?? 0)
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  out.set(utf8(opts.magic ?? 'LNTN'), 0)
  out[4] = opts.version ?? 1
  out[5] = sections.length
  const entries = opts.entries ?? [0xffff, 0xffff, 0xffff]
  entries.forEach((e, i) => view.setUint16(6 + i * 2, e, true))
  let offset = tableEnd
  sections.forEach(([id, body], i) => {
    const row = opts.table?.[i] ?? [id, offset, body.length]
    out[16 + i * 9] = row[0]
    view.setUint32(17 + i * 9, row[1], true)
    view.setUint32(21 + i * 9, row[2], true)
    out.set(body, offset)
    offset += body.length
  })
  view.setUint32(12, opts.crc ?? checksumOf(out), true)
  return out
}

function minimalRom() {
  return { code: new Uint8Array([1, 2, 3]), entries: { init: 0, update: 0xffff, draw: 2 } }
}

test('crc32 matches the IEEE check values', () => {
  assert.equal(crc32(new Uint8Array(0)), 0)
  assert.equal(crc32(utf8('123456789')), 0xcbf43926)
  assert.equal(crc32(utf8('The quick brown fox jumps over the lazy dog')), 0x414fa339)
  assert.equal(crc32(new Uint8Array([0])), 0xd202ef8d)
  assert.equal(crc32(new Uint8Array(32).fill(0xff)), 0xff6cab0b)
})

test('crc32 agrees with zlib on random data and honours start/end', () => {
  const r = rng(99)
  for (let i = 0; i < 50; i++) {
    const bytes = Uint8Array.from({ length: r(3000) }, () => r(256))
    assert.equal(crc32(bytes), zlib.crc32(bytes))
    const start = r(bytes.length + 1)
    const end = start + r(bytes.length - start + 1)
    assert.equal(crc32(bytes, start, end), zlib.crc32(bytes.subarray(start, end)))
  }
  const big = new Uint8Array(200_000).map((_, i) => (i * 7) & 0xff)
  assert.equal(crc32(big), zlib.crc32(big))
})

test('encode: the exact bytes of a small ROM', () => {
  const rom = {
    code: new Uint8Array([0xaa, 0xbb, 0xcc]),
    entries: { init: 0x0001, update: 0x0203, draw: 0xffff },
    data: new Uint8Array([9, 0]),
    flags: new Uint8Array([0, 7, 0, 0]),
  }
  const bytes = encodeRom(rom)
  const expected = [
    0x4c, 0x4e, 0x54, 0x4e, // LNTN
    1, // version
    3, // sections
    0x01, 0x00, 0x03, 0x02, 0xff, 0xff, // entries, little-endian
    0, 0, 0, 0, // CRC, checked below
    1, 43, 0, 0, 0, 3, 0, 0, 0, // code:  offset 16 + 27 = 43, length 3
    2, 46, 0, 0, 0, 2, 0, 0, 0, // data:  offset 46, length 2 (not trimmed)
    4, 48, 0, 0, 0, 2, 0, 0, 0, // flags: offset 48, length 2 (trailing zeros trimmed)
    0xaa, 0xbb, 0xcc,
    9, 0,
    0, 7,
  ]
  assert.equal(bytes.length, expected.length)
  // the checksum is over bytes 4–11 (version … draw entry) and then bytes 16 onwards
  const crc = zlib.crc32(Uint8Array.from([...expected.slice(4, 12), ...expected.slice(16)]))
  expected.splice(12, 4, crc & 0xff, (crc >>> 8) & 0xff, (crc >>> 16) & 0xff, crc >>> 24)
  assert.deepEqual([...bytes], expected)
})

test('romChecksum: bytes 4–11, then everything after the checksum field', () => {
  const r = rng(404)
  for (let i = 0; i < 50; i++) {
    const file = Uint8Array.from({ length: 16 + r(300) }, () => r(256))
    assert.equal(romChecksum(file), checksumOf(file))
    // the magic and the stored checksum are not part of it
    const other = file.slice()
    for (const at of [0, 1, 2, 3, 12, 13, 14, 15]) other[at] ^= 0xff
    assert.equal(romChecksum(other), romChecksum(file))
    // every other byte is
    const at = 4 + r(file.length - 4)
    if (at >= 12 && at < 16) continue
    other.set(file)
    other[at] ^= 1 << r(8)
    assert.notEqual(romChecksum(other), romChecksum(file), `byte ${at}`)
  }
  // a header with nothing after it: the CRC of its bytes 4–11 alone
  const bare = Uint8Array.from([0x4c, 0x4e, 0x54, 0x4e, 1, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0])
  assert.equal(romChecksum(bare), zlib.crc32(Uint8Array.from([1, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff])))
  assert.equal(new DataView(encodeRom({ code: new Uint8Array(0), entries: {} }).buffer).getUint32(12, true), romChecksum(bare))
})

test('encode: sections are written in id order; empty ones are omitted', () => {
  const rom = {
    source: 'src',
    debug: { lines: [] },
    meta: { title: 'T', author: 'A', desc: 'D' },
    audio: new Uint8Array(3584).fill(1),
    map: new Uint8Array(8192), // all zero → omitted
    flags: new Uint8Array(256),
    sprites: new Uint8Array(8192).fill(2, 0, 10),
    data: new Uint8Array(0), // empty → omitted
    entries: { init: 0, update: 1, draw: 2 },
    code: new Uint8Array([1]),
  }
  const bytes = encodeRom(rom)
  const view = new DataView(bytes.buffer)
  const table = Array.from({ length: bytes[5] }, (_, i) => [bytes[16 + i * 9], view.getUint32(17 + i * 9, true), view.getUint32(21 + i * 9, true)])
  assert.deepEqual(table.map(([id]) => id), [1, 3, 6, 7, 8, 9])
  assert.deepEqual(table.map(([, , length]) => length).slice(0, 3), [1, 10, 3584])
  // bodies are contiguous, in table order, right after the table, to the end of the file
  let offset = 16 + 9 * table.length
  for (const [, at, length] of table) {
    assert.equal(at, offset)
    offset += length
  }
  assert.equal(offset, bytes.length)
  assert.equal(view.getUint32(12, true), checksumOf(bytes))
  assert.equal(new TextDecoder().decode(bytes.subarray(table[3][1], table[3][1] + table[3][2])), '{"title":"T","author":"A","desc":"D"}')
  assert.equal(new TextDecoder().decode(bytes.subarray(table[5][1])), 'src')
})

test('encode: only code and entries are required; a missing entry is 0xFFFF', () => {
  const bytes = encodeRom({ code: new Uint8Array([5]), entries: { init: 0 } })
  assert.equal(bytes[5], 1)
  assert.deepEqual([...bytes.slice(6, 12)], [0, 0, 0xff, 0xff, 0xff, 0xff])
  const empty = encodeRom({ code: new Uint8Array(0), entries: {} })
  assert.equal(empty.length, 16)
  assert.equal(empty[5], 0)
  const rom = decodeRom(empty)
  assert.deepEqual(rom.code, new Uint8Array(0))
  assert.deepEqual(rom.entries, { init: 0xffff, update: 0xffff, draw: 0xffff })
})

test('encode: asset sections shorter than their region are accepted', () => {
  const rom = decodeRom(encodeRom({ ...minimalRom(), sprites: new Uint8Array([1, 2, 3]), map: new Uint8Array([0, 0, 9]) }))
  assert.equal(rom.sprites.length, 8192)
  assert.deepEqual([...rom.sprites.slice(0, 4)], [1, 2, 3, 0])
  assert.deepEqual([...rom.map.slice(0, 4)], [0, 0, 9, 0])
})

test('encode: malformed ROM objects are refused with a reason', () => {
  assert.throws(() => encodeRom(null), /encodeRom: expected a ROM object/)
  assert.throws(() => encodeRom('rom'), /expected a ROM object/)
  assert.throws(() => encodeRom({ entries: {} }), /rom\.code must be a Uint8Array of bytecode, found a value of type undefined/)
  assert.throws(() => encodeRom({ code: [1, 2], entries: {} }), /rom\.code must be a Uint8Array of bytecode, found an array/)
  assert.throws(() => encodeRom({ code: new Uint8Array(1) }), /rom\.entries must be \{ init, update, draw \}/)
  assert.throws(() => encodeRom({ code: new Uint8Array(65537), entries: {} }), /rom\.code is 65537 bytes, but at most 65536 fit/)
  assert.throws(() => encodeRom({ ...minimalRom(), data: new Uint8Array(32769) }), /rom\.data is 32769 bytes, but at most 32768 fit/)
  assert.throws(() => encodeRom({ ...minimalRom(), sprites: new Uint8Array(8193) }), /rom\.sprites is 8193 bytes, but at most 8192 fit/)
  assert.throws(() => encodeRom({ ...minimalRom(), flags: new Uint8Array(257) }), /rom\.flags is 257 bytes/)
  assert.throws(() => encodeRom({ ...minimalRom(), map: new Uint8Array(8193) }), /rom\.map is 8193 bytes/)
  assert.throws(() => encodeRom({ ...minimalRom(), audio: new Uint8Array(3585) }), /rom\.audio is 3585 bytes, but at most 3584 fit/)
  assert.throws(() => encodeRom({ ...minimalRom(), audio: new Uint16Array(4) }), /rom\.audio must be a Uint8Array \(or left out\), found a Uint16Array/)
  for (const bad of [-1, 65536, 1.5, '0', NaN]) {
    assert.throws(() => encodeRom({ code: new Uint8Array(1), entries: { init: 0, update: bad } }), /rom\.entries\.update must be a code address 0–65535/)
  }
  assert.throws(() => encodeRom({ ...minimalRom(), meta: 'title' }), /rom\.meta must be an object/)
  assert.throws(() => encodeRom({ ...minimalRom(), meta: { title: 5 } }), /rom\.meta\.title must be a string/)
  assert.throws(() => encodeRom({ ...minimalRom(), debug: [1] }), /rom\.debug must be an object/)
  assert.throws(() => encodeRom({ ...minimalRom(), source: 5 }), /rom\.source must be a string/)
  const loop = {}
  loop.self = loop
  assert.throws(() => encodeRom({ ...minimalRom(), debug: loop }), /rom\.debug cannot be written as JSON/)
  // the limits themselves are fine
  encodeRom({ code: new Uint8Array(65536), entries: {}, data: new Uint8Array(32768) })
})

test('decode: always full-size assets, a data array and meta, as fresh copies', () => {
  const bytes = encodeRom(minimalRom())
  const rom = decodeRom(bytes)
  assert.deepEqual(Object.keys(rom), ['code', 'entries', 'data', 'sprites', 'flags', 'map', 'audio', 'meta'])
  assert.deepEqual(rom.code, new Uint8Array([1, 2, 3]))
  assert.deepEqual(rom.entries, { init: 0, update: 0xffff, draw: 2 })
  assert.deepEqual(rom.data, new Uint8Array(0))
  assert.deepEqual(rom.sprites, new Uint8Array(8192))
  assert.deepEqual(rom.flags, new Uint8Array(256))
  assert.deepEqual(rom.map, new Uint8Array(8192))
  assert.deepEqual(rom.audio, new Uint8Array(3584))
  assert.deepEqual(rom.meta, { title: '', author: '', desc: '' })
  assert.equal('debug' in rom, false)
  assert.equal('source' in rom, false)
  // changing the file afterwards does not change the ROM
  bytes.fill(0)
  assert.deepEqual(rom.code, new Uint8Array([1, 2, 3]))
})

test('decode: meta gets empty strings for missing keys and keeps the others', () => {
  const rom = decodeRom(craft([[7, utf8('{"title":"T","year":"1987"}')]]))
  assert.deepEqual(rom.meta, { title: 'T', author: '', desc: '', year: '1987' })
})

test('round trip: text sections keep every character', () => {
  const source = 'lantern cart v1\ntitle: Été 灯 🏮\n\n== code ==\n// ¯\\_(ツ)_/¯\n﻿x\r\n'
  const debug = { lines: [[0, 1, 1], [5, 2, 3]], functions: [{ name: 'draw', addr: 0, end: 9, line: 1, params: 0, locals: [] }], note: 'ünïcödé' }
  const meta = { title: 'Été 灯 🏮', author: '"quoted"\\', desc: 'line\nbreak' }
  const rom = decodeRom(encodeRom({ ...minimalRom(), meta, debug, source }))
  assert.equal(rom.source, source)
  assert.deepEqual(rom.debug, debug)
  assert.deepEqual(rom.meta, meta)
  // a byte order mark at the very start of the source is kept too
  assert.equal(decodeRom(encodeRom({ ...minimalRom(), source: '\ufeff' + source })).source, '\ufeff' + source)
})

test('round trip: 200 random ROMs come back byte for byte', () => {
  const r = rng(0x7031)
  const bytesOf = (n, zeroTail) => {
    const b = Uint8Array.from({ length: n }, () => r(256))
    if (zeroTail && n > 0) b.fill(0, r(n))
    return b
  }
  for (let i = 0; i < 200; i++) {
    const rom = {
      code: bytesOf(r.chance(0.1) ? 0 : 1 + r(2000), r.chance(0.5)),
      entries: { init: r(0x10000), update: r(0x10000), draw: r.chance(0.3) ? 0xffff : r(0x10000) },
      data: bytesOf(r.chance(0.3) ? 0 : r(500), r.chance(0.5)),
      sprites: new Uint8Array(8192),
      flags: new Uint8Array(256),
      map: new Uint8Array(8192),
      audio: new Uint8Array(3584),
      meta: { title: `rom ${i}`, author: r.chance(0.5) ? 'é' : '', desc: '' },
    }
    for (const name of ['sprites', 'flags', 'map', 'audio']) {
      if (r.chance(0.6)) rom[name].set(bytesOf(r(rom[name].length + 1), r.chance(0.5)))
    }
    if (r.chance(0.5)) rom.debug = { lines: [[r(100), r(100), r(100)]], consts: [] }
    if (r.chance(0.5)) rom.source = `source ${i}\n`.repeat(1 + r(20))
    const bytes = encodeRom(rom)
    assert.deepEqual(decodeRom(bytes), rom, `rom ${i}`)
    // the encoding is canonical: decoding and encoding again gives the same file
    assert.deepEqual(encodeRom(decodeRom(bytes)), bytes, `rom ${i}`)
  }
})

test('decode: accepts an ArrayBuffer, a Node Buffer and a view into a larger buffer', () => {
  const rom = { ...minimalRom(), source: 'hello' }
  const bytes = encodeRom(rom)
  const expected = decodeRom(bytes)
  assert.deepEqual(decodeRom(bytes.buffer.slice(0)), expected)
  const fromBuffer = decodeRom(Buffer.from(bytes))
  assert.deepEqual(fromBuffer, expected)
  assert.equal(Object.getPrototypeOf(fromBuffer.code), Uint8Array.prototype, 'sections are plain Uint8Arrays, not Buffers')
  const padded = new Uint8Array(bytes.length + 20)
  padded.set(bytes, 7)
  assert.deepEqual(decodeRom(padded.subarray(7, 7 + bytes.length)), expected)
  assert.deepEqual(decodeRom(new DataView(padded.buffer, 7, bytes.length)), expected)
})

test('decode: things that are not ROM files', () => {
  assert.throws(() => decodeRom(new Uint8Array(0)), /not a Lantern ROM: the file is 0 bytes, shorter than the 16-byte header/)
  assert.throws(() => decodeRom(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])), /shorter than the 16-byte header/)
  assert.throws(() => decodeRom(new Uint8Array(64)), /must start with the bytes "LNTN", but it starts with 0x00 0x00 0x00 0x00/)
  assert.throws(() => decodeRom(craft([], { magic: 'LNTX' })), /not a Lantern ROM/)
  assert.throws(() => decodeRom(craft([], { magic: 'lntn' })), /not a Lantern ROM/)
  assert.throws(() => decodeRom(utf8('lantern cart v1\ntitle: x\n')), /this is a text cart \(\.lantern\), not a ROM file; build it/)
  assert.throws(() => decodeRom(utf8('﻿lantern cart v1\n')), /this is a text cart/)
  assert.throws(() => decodeRom('LNTN'), /expected the bytes of a \.rom file as a Uint8Array, found a value of type string.*buildCart/)
  assert.throws(() => decodeRom(null), /found null/)
  assert.throws(() => decodeRom([76, 78, 84, 78]), /found an array/)
})

test('decode: an unsupported version', () => {
  assert.throws(() => decodeRom(craft([], { version: 2 })), /unsupported ROM version 2; this build of Lantern reads version 1 only/)
  assert.throws(() => decodeRom(craft([], { version: 0 })), /unsupported ROM version 0/)
})

test('decode: a checksum mismatch', () => {
  const good = craft([[1, new Uint8Array([1, 2, 3])]])
  decodeRom(good)
  assert.throws(() => decodeRom(craft([[1, new Uint8Array([1, 2, 3])]], { crc: 0x12345678 })), /the ROM is corrupt: its checksum does not match \(the header says 0x12345678, the contents give 0x[0-9A-F]{8}\)/)
})

test('decode: any single flipped bit is detected, in the header as well', () => {
  // bytes 0–3 are the magic and 12–15 the checksum itself; 4–11 and everything from 16
  // on are covered by the checksum (06-cart.md §4)
  const rom = { ...minimalRom(), data: new Uint8Array([4, 5, 6]), meta: { title: 'Bits', author: '', desc: '' }, source: 'x' }
  const bytes = encodeRom(rom)
  for (let at = 0; at < bytes.length; at++) {
    for (let bit = 0; bit < 8; bit++) {
      const damaged = bytes.slice()
      damaged[at] ^= 1 << bit
      assert.throws(() => decodeRom(damaged), /decodeRom: /, `byte ${at} bit ${bit}`)
    }
  }
  // and so is a file that lost its tail, or gained one
  for (let cut = 1; cut < bytes.length; cut++) {
    assert.throws(() => decodeRom(bytes.slice(0, bytes.length - cut)), /decodeRom: /, `cut ${cut}`)
  }
  const longer = new Uint8Array(bytes.length + 1)
  longer.set(bytes)
  assert.throws(() => decodeRom(longer), /checksum/)
})

test('the header fields are protected by the checksum (06-cart.md §4)', () => {
  // Until the spec revision the checksum covered "every byte after this field" only:
  // a smaller section count silently dropped sections and a damaged entry address
  // decoded as if nothing had happened (notes/issues/cart.md). Now it is the CRC-32
  // "of bytes 4–11 followed by every byte after this field".
  const bytes = encodeRom({ ...minimalRom(), source: 'x' })
  assert.equal(bytes[5], 2)
  const fewer = bytes.slice()
  fewer[5] = 1 // the section count
  assert.throws(() => decodeRom(fewer), /the ROM is corrupt: its checksum does not match .* the file was damaged or cut short/)
  const moved = bytes.slice()
  moved[6] ^= 0x40 // the init entry
  assert.throws(() => decodeRom(moved), /the ROM is corrupt: its checksum does not match/)
  for (const at of [7, 8, 9, 10, 11]) {
    const damaged = bytes.slice()
    damaged[at] ^= 0x01
    assert.throws(() => decodeRom(damaged), /its checksum does not match/, `byte ${at}`)
  }
  // with the checksum worked out again the changed fields are simply what the file says
  new DataView(moved.buffer).setUint32(12, checksumOf(moved), true)
  assert.equal(decodeRom(moved).entries.init, 0x40)
  new DataView(fewer.buffer).setUint32(12, checksumOf(fewer), true)
  assert.equal('source' in decodeRom(fewer), false)
})

test('decode: a ROM with the checksum of the old rule is refused, and the message says to build it again', () => {
  const bytes = encodeRom({ ...minimalRom(), source: 'x' })
  const old = bytes.slice()
  new DataView(old.buffer).setUint32(12, zlib.crc32(old.subarray(16)), true)
  assert.throws(() => decodeRom(old), /its checksum does not match .* written by an older build of Lantern, whose checksum left out the header; build the cart again/)
  // any other wrong checksum gets the usual explanation
  old[12] ^= 1
  assert.throws(() => decodeRom(old), /the file was damaged or cut short$/)
})

test('decode: a section table that does not fit in the file', () => {
  const bytes = craft([])
  bytes[5] = 3
  assert.throws(() => decodeRom(bytes), /cut short: its header lists 3 section\(s\), whose table ends at byte 43, but the file is only 16 bytes/)
})

test('decode: unknown and duplicate section ids', () => {
  assert.throws(() => decodeRom(craft([[10, new Uint8Array(1)]])), /section table entry 0 has unknown section id 10; version 1 ROMs use ids 1–9/)
  assert.throws(() => decodeRom(craft([[1, new Uint8Array(1)], [0, new Uint8Array(1)]])), /entry 1 has unknown section id 0/)
  assert.throws(() => decodeRom(craft([[1, new Uint8Array(2)], [3, new Uint8Array(2)], [1, new Uint8Array(2)]])), /the "code" section \(id 1\) appears more than once/)
  assert.throws(() => decodeRom(craft([[7, utf8('{}')], [7, utf8('{}')]])), /the "meta" section \(id 7\) appears more than once/)
})

test('decode: sections that overflow the file, sit in the header, or overlap', () => {
  const body = new Uint8Array([1, 2, 3, 4])
  assert.throws(() => decodeRom(craft([[1, body]], { table: [[1, 25, 5]] })), /the "code" section overflows the file: it claims bytes 25–29, but the file is only 29 bytes/)
  assert.throws(() => decodeRom(craft([[1, body]], { table: [[1, 1000, 4]] })), /overflows the file/)
  assert.throws(() => decodeRom(craft([[1, body]], { table: [[1, 25, 0xffffffff]] })), /overflows the file/)
  assert.throws(() => decodeRom(craft([[1, body]], { table: [[1, 0xffffffff, 0xffffffff]] })), /overflows the file/)
  assert.throws(() => decodeRom(craft([[1, body]], { table: [[1, 12, 4]] })), /the "code" section starts at byte 12, inside the header and section table \(which end at byte 25\)/)
  assert.throws(() => decodeRom(craft([[1, body], [2, body]], { table: [[1, 34, 4], [2, 36, 4]] })), /the "code" and "data" sections overlap at byte 36/)
  assert.throws(() => decodeRom(craft([[2, body], [1, body]], { table: [[2, 34, 4], [1, 34, 4]] })), /sections overlap at byte 34/)
  // sections need not be in file order, and unused bytes between them are allowed
  const rom = decodeRom(craft([[2, new Uint8Array([8, 8])], [1, new Uint8Array([9, 9, 9])]], { table: [[2, 37, 2], [1, 34, 3]] }))
  assert.deepEqual(rom.code, new Uint8Array([8, 8, 9]))
  assert.deepEqual(rom.data, new Uint8Array([9, 9]))
  decodeRom(craft([[1, body]], { padding: 5 }))
})

test('decode: sections larger than their region', () => {
  for (const section of ROM_SECTIONS) {
    if (section.max === Infinity) continue
    const ok = decodeRom(craft([[section.id, new Uint8Array(section.max).fill(3)]]))
    assert.equal(ok[section.name].length, section.max)
    assert.ok(ok[section.name].every((b) => b === 3))
    assert.throws(
      () => decodeRom(craft([[section.id, new Uint8Array(section.max + 1)]])),
      new RegExp(`the "${section.name}" section is ${section.max + 1} bytes, but at most ${section.max} fit`)
    )
  }
  assert.deepEqual(ROM_SECTIONS.map((s) => [s.id, s.name, s.max]), [
    [1, 'code', 65536], [2, 'data', 32768], [3, 'sprites', 8192], [4, 'flags', 256], [5, 'map', 8192], [6, 'audio', 3584],
    [7, 'meta', Infinity], [8, 'debug', Infinity], [9, 'source', Infinity],
  ])
})

test('decode: text sections must be UTF-8, and JSON sections JSON objects', () => {
  assert.throws(() => decodeRom(craft([[9, new Uint8Array([0x61, 0xff, 0x62])]])), /the "source" section is not valid UTF-8 text/)
  assert.throws(() => decodeRom(craft([[7, new Uint8Array([0xc3, 0x28])]])), /the "meta" section is not valid UTF-8 text/)
  assert.throws(() => decodeRom(craft([[7, utf8('{"title": ')]])), /the "meta" section is not valid JSON/)
  assert.throws(() => decodeRom(craft([[7, utf8('[1,2]')]])), /the "meta" section must hold a JSON object, but it holds an array/)
  assert.throws(() => decodeRom(craft([[7, utf8('null')]])), /but it holds null/)
  assert.throws(() => decodeRom(craft([[8, utf8('"debug"')]])), /the "debug" section must hold a JSON object, but it holds a string/)
  assert.throws(() => decodeRom(craft([[7, utf8('{"title": 5}')]])), /in the "meta" section, "title" must be a string, but it is a value of type number/)
  assert.deepEqual(decodeRom(craft([[8, utf8('{}')]])).debug, {})
})

test('decode: zero-length sections are tolerated', () => {
  const rom = decodeRom(craft([[1, new Uint8Array(0)], [3, new Uint8Array(0)], [9, new Uint8Array(0)]]))
  assert.equal(rom.code.length, 0)
  assert.equal(rom.sprites.length, 8192)
  assert.equal(rom.source, '')
})

test('decode: a meta key named __proto__ is data, not a prototype', () => {
  const rom = decodeRom(craft([[7, utf8('{"__proto__":{"polluted":true},"title":"t"}')]]))
  assert.equal(Object.getPrototypeOf(rom.meta), Object.prototype)
  assert.equal(rom.meta.polluted, undefined)
  assert.equal({}.polluted, undefined)
  assert.equal(rom.meta.title, 't')
})
