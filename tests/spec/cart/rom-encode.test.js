// Black-box tests of encodeRom (docs/spec/06-cart.md §4): the bytes of a .rom file.
// The files are read back here with readRomFile(), which knows nothing but the layout
// table in the spec, and the checksum is compared with node:zlib's crc32 of the bytes
// the spec says it covers (romCrc() in _util.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { crc32 as zlibCrc32 } from 'node:zlib'
import { encodeRom } from '../../../src/cart/rom.js'
import {
  readRomFile, makeRomFile, sampleRom, blankCart, assertBytes, utf8, fromUtf8, getU32,
  SECTION_ID, SIZE, rng, randomBytes, romCrc,
} from './_util.js'

const ids = (file) => [...readRomFile(file).sections.keys()].sort((a, b) => a - b)

test('header: magic, version, section count and entries, byte for byte', () => {
  const rom = sampleRom()
  rom.sprites[0] = 0x21
  rom.sprites[5] = 0x07
  rom.flags[1] = 0x80
  const file = encodeRom(rom)
  assert.ok(file instanceof Uint8Array)

  // sections present: code, data, sprites, flags and meta (map and audio are all zero)
  assert.deepEqual(ids(file), [1, 2, 3, 4, 7])
  assert.deepEqual([...file.subarray(0, 12)], [
    0x4c, 0x4e, 0x54, 0x4e, // "LNTN"
    0x01, // version
    0x05, // five sections
    0x00, 0x00, // init = 0
    0xff, 0xff, // update absent
    0x02, 0x01, // draw = 0x0102, little-endian
  ])

  const r = readRomFile(file)
  assertBytes(r.sections.get(1), Uint8Array.of(1, 2, 3, 4, 5), 'code section')
  assertBytes(r.sections.get(2), Uint8Array.of(9, 8, 7), 'data section')
  assertBytes(r.sections.get(3), Uint8Array.of(0x21, 0, 0, 0, 0, 0x07), 'sprites section')
  assertBytes(r.sections.get(4), Uint8Array.of(0, 0x80), 'flags section')
  assert.deepEqual(JSON.parse(fromUtf8(r.sections.get(7))), { title: 'T', author: 'A', desc: 'D' })
})

test('the section table is 9 bytes per section: id, offset and length, little-endian', () => {
  const rom = sampleRom({ code: new Uint8Array(0x1234).fill(7), data: new Uint8Array(0) })
  const file = encodeRom(rom)
  const r = readRomFile(file)
  const code = r.table.find((e) => e.id === 1)
  assert.equal(code.length, 0x1234)
  // find the entry's raw bytes and check the encoding of the length field directly
  const at = 16 + 9 * r.table.indexOf(code)
  assert.equal(file[at], 1)
  assert.deepEqual([...file.subarray(at + 5, at + 9)], [0x34, 0x12, 0x00, 0x00])
  assert.equal(getU32(file, at + 1), code.offset)
  assert.ok(code.offset >= 16 + 9 * r.count, 'bodies come after the table')
  assert.ok(file.subarray(code.offset, code.offset + 0x1234).every((b) => b === 7))
})

test('the CRC-32 at offset 12 covers bytes 4–11 and every byte after it, and matches node:zlib', () => {
  // 06-cart.md §4: "CRC-32 (IEEE, as in zip/PNG) of bytes 4–11 followed by every byte
  // after this field"
  const roms = [sampleRom(), sampleRom({ code: Uint8Array.of(0xaa), meta: { title: 'Ünïcode ✦', author: '', desc: '' } })]
  const rand = rng(77)
  roms.push(sampleRom({ code: randomBytes(rand, 3000), data: randomBytes(rand, 500), sprites: randomBytes(rand, SIZE.sprites) }))
  for (const rom of roms) {
    const file = encodeRom(rom)
    const stored = getU32(file, 12)
    // spelled out once without the helper: header bytes 4–11, then the rest of the file
    const covered = Uint8Array.from([...file.subarray(4, 12), ...file.subarray(16)])
    assert.equal(covered.length, file.length - 8)
    assert.equal(stored, zlibCrc32(covered) >>> 0)
    assert.equal(stored, romCrc(file))
    assert.deepEqual([...file.subarray(12, 16)],
      [stored & 255, (stored >>> 8) & 255, (stored >>> 16) & 255, stored >>> 24], 'little-endian')
    // neither the magic nor the checksum field itself is part of it
    assert.notEqual(stored, zlibCrc32(file.subarray(16)) >>> 0, 'the header fields must be covered')
    assert.notEqual(stored, zlibCrc32(Uint8Array.from([...file.subarray(0, 12), ...file.subarray(16)])) >>> 0, 'the magic is not covered')
  }
})

test('the CRC of a hand-computed file: version, count, entries, then the table and the body', () => {
  // { code: [0xAA], entries: 0x0001, 0x0203, none } is this 26-byte file:
  //   4C 4E 54 4E | 01 | 01 | 01 00 | 03 02 | FF FF | crc | 01 19 00 00 00 01 00 00 00 | AA
  // so the checksum is the CRC-32 of the 18 bytes
  //   01 01 01 00 03 02 FF FF  01 19 00 00 00 01 00 00 00  AA
  const file = encodeRom({ code: Uint8Array.of(0xaa), entries: { init: 1, update: 0x0203, draw: 0xffff } })
  assert.equal(file.length, 26)
  const covered = Uint8Array.of(1, 1, 1, 0, 3, 2, 0xff, 0xff, 1, 25, 0, 0, 0, 1, 0, 0, 0, 0xaa)
  assert.equal(getU32(file, 12), zlibCrc32(covered) >>> 0)
  assert.equal(getU32(file, 12), bitwiseCrc(covered))
})

/** CRC-32 one bit at a time (polynomial 0xEDB88320, reflected), to cross-check node:zlib. */
function bitwiseCrc(bytes) {
  let crc = 0xffffffff
  for (const b of bytes) {
    crc ^= b
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
  }
  return (crc ^ 0xffffffff) >>> 0
}

test('two ROMs that differ only in an entry have different checksums', () => {
  const a = encodeRom(sampleRom({ entries: { init: 0, update: 0xffff, draw: 0x0102 } }))
  const b = encodeRom(sampleRom({ entries: { init: 0, update: 0xffff, draw: 0x0103 } }))
  assertBytes(a.subarray(16), b.subarray(16), 'everything after the checksum is the same')
  assert.notEqual(getU32(a, 12), getU32(b, 12))
})

test('the CRC is the IEEE one: a known check value', () => {
  // CRC-32("123456789") = 0xCBF43926 — confirms the reference used above
  assert.equal(zlibCrc32(utf8('123456789')) >>> 0, 0xcbf43926)
})

test('entries are unsigned 16-bit little-endian at offsets 6, 8 and 10', () => {
  const file = encodeRom(sampleRom({ entries: { init: 0x1234, update: 0xabcd, draw: 0x00ff } }))
  assert.deepEqual([...file.subarray(6, 12)], [0x34, 0x12, 0xcd, 0xab, 0xff, 0x00])
  const none = encodeRom(sampleRom({ entries: { init: 0xffff, update: 0xffff, draw: 0xffff } }))
  assert.deepEqual([...none.subarray(6, 12)], [0xff, 0xff, 0xff, 0xff, 0xff, 0xff])
  const zero = encodeRom(sampleRom({ entries: { init: 0, update: 1, draw: 0xfffe } }))
  assert.deepEqual([...zero.subarray(6, 12)], [0, 0, 1, 0, 0xfe, 0xff])
})

// ---------------------------------------------------------------------------
// asset sections: trailing zeros are trimmed, empty sections are omitted

const ASSETS = [['sprites', 3], ['flags', 4], ['map', 5], ['audio', 6]]

for (const [name, id] of ASSETS) {
  test(`${name}: trailing zero bytes are trimmed, leading and inner zeros are kept`, () => {
    const size = SIZE[name]
    for (const last of [0, 1, 7, 100, size - 2, size - 1]) {
      const rom = sampleRom()
      rom[name][last] = 0x5a
      if (last >= 4) rom[name][last - 3] = 0x33
      const body = readRomFile(encodeRom(rom)).sections.get(id)
      assert.ok(body, `${name} section should be present (last non-zero byte at ${last})`)
      assertBytes(body, rom[name].slice(0, last + 1), `${name} section, last non-zero byte at ${last}`)
    }
  })

  test(`${name}: an all-zero section is omitted`, () => {
    const file = encodeRom(sampleRom())
    assert.equal(readRomFile(file).sections.has(id), false)
    const others = sampleRom()
    for (const [other] of ASSETS) if (other !== name) others[other].fill(1)
    assert.deepEqual(ids(encodeRom(others)), [1, 2, 3, 4, 5, 6, 7].filter((i) => i !== id))
  })

  test(`${name}: a full section with a non-zero last byte is written whole`, () => {
    const rom = sampleRom()
    rom[name] = randomBytes(rng(id), SIZE[name])
    assertBytes(readRomFile(encodeRom(rom)).sections.get(id), rom[name], `${name} section`)
  })
}

test("an empty cart's audio (order list all 0xFF) is trimmed after the order list", () => {
  const rom = sampleRom({ audio: blankCart().audio })
  const body = readRomFile(encodeRom(rom)).sections.get(SECTION_ID.audio)
  assert.equal(body.length, 0xde0)
  assertBytes(body, blankCart().audio.slice(0, 0xde0), 'audio section')
})

test('code and data are written whole, trailing zeros included', () => {
  // trimming is for the asset sections (ids 3–6) only
  const rom = sampleRom({ code: Uint8Array.of(5, 0, 0), data: Uint8Array.of(1, 2, 0, 0) })
  const r = readRomFile(encodeRom(rom))
  assertBytes(r.sections.get(1), Uint8Array.of(5, 0, 0), 'code section')
  assertBytes(r.sections.get(2), Uint8Array.of(1, 2, 0, 0), 'data section')
})

// ---------------------------------------------------------------------------
// meta, debug and source

test('meta is UTF-8 JSON', () => {
  const meta = { title: 'Glühwürmchen ✦', author: '灯籠 "quoted"', desc: 'line\\slash' }
  const body = readRomFile(encodeRom(sampleRom({ meta }))).sections.get(SECTION_ID.meta)
  assert.deepEqual(JSON.parse(fromUtf8(body)), meta)
})

test('debug is UTF-8 JSON and source is UTF-8 text; both are optional', () => {
  const debug = {
    lines: [[0, 1, 1], [4, 2, 3]],
    functions: [{ name: 'init', addr: 0, end: 9, line: 1, params: 0, locals: [] }],
    globals: [{ name: 'tête', addr: 0x8000, size: 4, type: 'int' }],
    structs: [],
    consts: [{ name: 'N', type: 'int', value: -5 }],
  }
  const source = 'lantern cart v1\ntitle: Glühwürmchen ✦\n\n== code ==\nfn init() { }\n'
  const r = readRomFile(encodeRom(sampleRom({ debug, source })))
  assert.deepEqual([...r.sections.keys()].sort((a, b) => a - b), [1, 2, 7, 8, 9])
  assert.deepEqual(JSON.parse(fromUtf8(r.sections.get(SECTION_ID.debug))), debug)
  assertBytes(r.sections.get(SECTION_ID.source), utf8(source), 'source section')

  const without = readRomFile(encodeRom(sampleRom()))
  assert.equal(without.sections.has(SECTION_ID.debug), false)
  assert.equal(without.sections.has(SECTION_ID.source), false)
})

// ---------------------------------------------------------------------------
// ROM objects with only the required fields

test('a ROM object with only code and entries can be encoded', () => {
  const file = encodeRom({ code: Uint8Array.of(1, 2, 3), entries: { init: 0, update: 0xffff, draw: 0xffff } })
  const r = readRomFile(file)
  assert.equal(r.magic, 'LNTN')
  assert.equal(r.version, 1)
  assert.deepEqual(r.entries, { init: 0, update: 0xffff, draw: 0xffff })
  assertBytes(r.sections.get(1), Uint8Array.of(1, 2, 3), 'code section')
  for (const id of [2, 3, 4, 5, 6, 8, 9]) assert.equal(r.sections.has(id), false, `section ${id} should be absent`)
  assert.equal(r.crc, romCrc(file))
})

test('an empty data image gets no section', () => {
  const r = readRomFile(encodeRom(sampleRom({ data: new Uint8Array(0) })))
  assert.equal(r.sections.has(SECTION_ID.data), false)
  for (const entry of r.table) assert.ok(entry.length > 0, `section ${entry.id} is in the table with length 0`)
})

test('the largest code and data images are written whole', () => {
  const rand = rng(9)
  const rom = sampleRom({ code: randomBytes(rand, 65536), data: randomBytes(rand, 32768) })
  const r = readRomFile(encodeRom(rom))
  assertBytes(r.sections.get(1), rom.code, 'code section')
  assertBytes(r.sections.get(2), rom.data, 'data section')
})

// ---------------------------------------------------------------------------
// general behaviour

test('encoding is deterministic and does not change the ROM object', () => {
  const rom = sampleRom({ debug: { lines: [] }, source: 'lantern cart v1\n' })
  rom.sprites[100] = 3
  rom.map[8000] = 4
  const snapshot = structuredClone(rom)
  const a = encodeRom(rom)
  const b = encodeRom(rom)
  assert.deepEqual(rom, snapshot)
  assertBytes(b, a, 'second encoding')
})

test('layout: sections are stored in ascending id order, back to back, straight after the table', () => {
  // The spec gives every section an explicit offset, so any gap-free ordering would
  // decode; ascending ids with no padding is the plain reading of the layout table.
  const rom = sampleRom({ debug: { lines: [[0, 1, 1]] }, source: 'lantern cart v1\n== code ==\n' })
  rom.sprites[9] = 1
  rom.flags[0] = 2
  rom.map[300] = 3
  rom.audio[20] = 4
  const file = encodeRom(rom)
  const r = readRomFile(file)
  assert.deepEqual(r.table.map((e) => e.id), [1, 2, 3, 4, 5, 6, 7, 8, 9])
  // rebuild the whole file by hand from the section bodies and compare every byte
  const expected = makeRomFile({
    entries: rom.entries,
    sections: r.table.map((e) => ({ id: e.id, body: r.sections.get(e.id) })),
  })
  assertBytes(file, expected, 'whole file')
  assert.equal(file.length, 16 + 9 * 9 + r.table.reduce((sum, e) => sum + e.length, 0))
})

test('random ROM objects encode to well-formed files', () => {
  const rand = rng(20261217)
  for (let i = 0; i < 25; i++) {
    const rom = sampleRom({
      code: randomBytes(rand, rand.int(1, 2000)),
      data: randomBytes(rand, rand.int(0, 300)),
      entries: { init: rand.int(0, 0xffff), update: rand.int(0, 0xffff), draw: rand.int(0, 0xffff) },
    })
    for (const [name] of ASSETS) {
      if (rand.chance(0.6)) rom[name].set(randomBytes(rand, rand.int(1, SIZE[name])))
    }
    const file = encodeRom(rom)
    const r = readRomFile(file)
    assert.equal(r.magic, 'LNTN')
    assert.equal(r.version, 1)
    assert.deepEqual(r.entries, rom.entries)
    assert.equal(r.crc, romCrc(file))
    assertBytes(r.sections.get(1), rom.code, 'code')
    for (const [name, id] of ASSETS) {
      let end = rom[name].length
      while (end > 0 && rom[name][end - 1] === 0) end--
      if (end === 0) assert.equal(r.sections.has(id), false, `${name} should be omitted`)
      else assertBytes(r.sections.get(id), rom[name].slice(0, end), name)
    }
  }
})
