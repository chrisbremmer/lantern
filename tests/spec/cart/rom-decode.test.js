// Black-box tests of decodeRom (docs/spec/06-cart.md §3–4). The .rom files are
// assembled here by hand with makeRomFile(), straight from the layout table, so the
// decoder is checked against the spec rather than against the encoder; a last group of
// tests then runs encoder and decoder against each other.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encodeRom, decodeRom } from '../../../src/cart/rom.js'
import {
  makeRomFile, fixCrc, sampleRom, assertBytes, utf8, rng, randomBytes, blankCart, randomCart,
  SECTION_ID as ID, SECTION_MAX, SIZE, crc32, getU32,
} from './_util.js'

const json = (value) => utf8(JSON.stringify(value))
const zeros = (n) => new Uint8Array(n)

/** Check the parts of a decoded ROM; anything not listed must be empty or zero. */
function expectRom(rom, want) {
  assertBytes(rom.code, want.code ?? zeros(0), 'code')
  assert.deepEqual({ ...rom.entries }, want.entries ?? { init: 0xffff, update: 0xffff, draw: 0xffff }, 'entries')
  assertBytes(rom.data, want.data ?? zeros(0), 'data')
  for (const name of ['sprites', 'flags', 'map', 'audio']) {
    const expected = zeros(SIZE[name])
    if (want[name]) expected.set(want[name])
    assertBytes(rom[name], expected, name)
  }
  assert.deepEqual({ ...rom.meta }, want.meta ?? { title: '', author: '', desc: '' }, 'meta')
  if ('debug' in want) assert.deepEqual(rom.debug, want.debug, 'debug')
  else assert.ok(rom.debug == null, 'no debug section, no debug info')
  if ('source' in want) assert.equal(rom.source, want.source, 'source')
  else assert.ok(rom.source == null, 'no source section, no source')
}

/** decodeRom must throw an Error with a message; returns the message. */
function rejects(file, why) {
  let error = null
  try {
    decodeRom(file)
  } catch (e) {
    error = e
  }
  assert.ok(error !== null, `decodeRom should reject ${why}`)
  assert.ok(error instanceof Error, `decodeRom should throw an Error for ${why}`)
  assert.ok(typeof error.message === 'string' && error.message.trim().length > 0, 'the error needs a message')
  return error.message
}

const CODE = Uint8Array.of(0x10, 0x20, 0x30, 0x40)
const minimal = (over = {}) => makeRomFile({
  entries: { init: 0, update: 0xffff, draw: 2 },
  sections: [{ id: ID.code, body: CODE }],
  ...over,
})

// ---------------------------------------------------------------------------
// well-formed files

test('the hand-built minimal file is laid out as the spec says', () => {
  // guards makeRomFile itself: 16-byte header, one 9-byte table entry, the body
  const file = minimal()
  assert.equal(file.length, 16 + 9 + 4)
  assert.deepEqual([...file.subarray(0, 12)], [0x4c, 0x4e, 0x54, 0x4e, 1, 1, 0, 0, 0xff, 0xff, 2, 0])
  assert.deepEqual([...file.subarray(16, 25)], [1, 25, 0, 0, 0, 4, 0, 0, 0])
  assert.deepEqual([...file.subarray(25)], [0x10, 0x20, 0x30, 0x40])
})

test('minimal ROM: a header and a code section', () => {
  const rom = decodeRom(minimal())
  expectRom(rom, { code: CODE, entries: { init: 0, update: 0xffff, draw: 2 } })
  assert.ok(rom.code instanceof Uint8Array && rom.data instanceof Uint8Array)
  assert.equal(rom.data.length, 0)
  assert.equal(rom.sprites.length, 8192)
  assert.equal(rom.flags.length, 256)
  assert.equal(rom.map.length, 8192)
  assert.equal(rom.audio.length, 3584)
})

test('entries are read as unsigned 16-bit little-endian', () => {
  const rom = decodeRom(minimal({ entries: { init: 0x1234, update: 0xabcd, draw: 0xfffe } }))
  assert.deepEqual({ ...rom.entries }, { init: 0x1234, update: 0xabcd, draw: 0xfffe })
})

test('full ROM: all nine sections at their largest asset sizes', () => {
  const rand = rng(4242)
  const want = {
    code: randomBytes(rand, 5000),
    entries: { init: 3, update: 700, draw: 4999 },
    data: randomBytes(rand, 1234),
    sprites: randomBytes(rand, SIZE.sprites),
    flags: randomBytes(rand, SIZE.flags),
    map: randomBytes(rand, SIZE.map),
    audio: randomBytes(rand, SIZE.audio),
    meta: { title: 'Glow Worm', author: 'Lantern Team', desc: 'Eat the fireflies, mind the walls.' },
    debug: { lines: [[0, 1, 1], [7, 2, 3]], functions: [], globals: [], structs: [], consts: [] },
    source: 'lantern cart v1\ntitle: Glow Worm\n\n== code ==\nfn init() { }\n',
  }
  const file = makeRomFile({
    entries: want.entries,
    sections: [
      { id: ID.code, body: want.code },
      { id: ID.data, body: want.data },
      { id: ID.sprites, body: want.sprites },
      { id: ID.flags, body: want.flags },
      { id: ID.map, body: want.map },
      { id: ID.audio, body: want.audio },
      { id: ID.meta, body: json(want.meta) },
      { id: ID.debug, body: json(want.debug) },
      { id: ID.source, body: utf8(want.source) },
    ],
  })
  expectRom(decodeRom(file), want)
})

test('short asset sections are zero-padded to their full size', () => {
  const file = makeRomFile({
    sections: [
      { id: ID.code, body: CODE },
      { id: ID.sprites, body: Uint8Array.of(0x21, 0x43) },
      { id: ID.flags, body: Uint8Array.of(0, 0, 0x80) },
      { id: ID.map, body: Uint8Array.of(7) },
      { id: ID.audio, body: Uint8Array.of(3, 2, 10, 8, 12) },
    ],
  })
  expectRom(decodeRom(file), {
    code: CODE,
    sprites: Uint8Array.of(0x21, 0x43),
    flags: Uint8Array.of(0, 0, 0x80),
    map: Uint8Array.of(7),
    audio: Uint8Array.of(3, 2, 10, 8, 12),
  })
})

test('a missing audio section decodes to zeros (not to an empty cart\'s 0xFF order list)', () => {
  const rom = decodeRom(minimal())
  assert.ok(rom.audio.every((b) => b === 0))
})

test('meta: UTF-8 JSON, with empty strings for missing keys', () => {
  const withMeta = (meta) => decodeRom(makeRomFile({
    sections: [{ id: ID.code, body: CODE }, { id: ID.meta, body: json(meta) }],
  })).meta
  assert.deepEqual({ ...withMeta({ title: 'Only a title' }) }, { title: 'Only a title', author: '', desc: '' })
  assert.deepEqual({ ...withMeta({}) }, { title: '', author: '', desc: '' })
  assert.deepEqual({ ...withMeta({ author: 'A', desc: 'D' }) }, { title: '', author: 'A', desc: 'D' })
  assert.deepEqual({ ...withMeta({ title: 'Glühwürmchen ✦', author: '灯籠', desc: 'é' }) },
    { title: 'Glühwürmchen ✦', author: '灯籠', desc: 'é' })
})

test('source: UTF-8 text, returned exactly', () => {
  const source = 'lantern cart v1\ntitle: Glühwürmchen ✦ 灯籠\n\n== code ==\n// naïve\n'
  const rom = decodeRom(makeRomFile({
    sections: [{ id: ID.code, body: CODE }, { id: ID.source, body: utf8(source) }],
  }))
  assert.equal(rom.source, source)
})

test('sections are found by their table offsets, whatever their order in the file', () => {
  // table in descending id order, bodies in a third order with unused bytes between them
  const meta = json({ title: 'Shuffled', author: 'A', desc: '' })
  const tableEnd = 16 + 9 * 5
  const file = makeRomFile({
    filler: 0xee,
    size: tableEnd + 200,
    sections: [
      { id: ID.meta, body: meta, offset: tableEnd + 150 },
      { id: ID.map, body: Uint8Array.of(1, 2, 3), offset: tableEnd + 10 },
      { id: ID.flags, body: Uint8Array.of(9), offset: tableEnd + 100 },
      { id: ID.data, body: Uint8Array.of(5, 6), offset: tableEnd + 40 },
      { id: ID.code, body: CODE, offset: tableEnd + 60 },
    ],
  })
  expectRom(decodeRom(file), {
    code: CODE,
    data: Uint8Array.of(5, 6),
    flags: Uint8Array.of(9),
    map: Uint8Array.of(1, 2, 3),
    meta: { title: 'Shuffled', author: 'A', desc: '' },
  })
})

test('the largest sections are accepted: 65,536 bytes of code, 32,768 of data, full assets', () => {
  const rand = rng(31)
  const code = randomBytes(rand, 65536)
  const data = randomBytes(rand, 32768)
  const rom = decodeRom(makeRomFile({
    sections: [
      { id: ID.code, body: code },
      { id: ID.data, body: data },
      { id: ID.sprites, body: zeros(SIZE.sprites).fill(1) },
      { id: ID.flags, body: zeros(SIZE.flags).fill(2) },
      { id: ID.map, body: zeros(SIZE.map).fill(3) },
      { id: ID.audio, body: zeros(SIZE.audio).fill(4) },
    ],
  }))
  expectRom(rom, {
    code, data,
    sprites: zeros(SIZE.sprites).fill(1),
    flags: zeros(SIZE.flags).fill(2),
    map: zeros(SIZE.map).fill(3),
    audio: zeros(SIZE.audio).fill(4),
  })
})

test('the file may be a view into a larger buffer', () => {
  const file = minimal()
  const big = new Uint8Array(file.length + 23).fill(0xaa)
  big.set(file, 11)
  expectRom(decodeRom(big.subarray(11, 11 + file.length)), { code: CODE, entries: { init: 0, update: 0xffff, draw: 2 } })
})

test('decoding does not change the file', () => {
  const file = minimal()
  const copy = file.slice()
  decodeRom(file)
  assertBytes(file, copy, 'file after decoding')
})

// ---------------------------------------------------------------------------
// rejected files

test('rejects a bad magic', () => {
  // the CRC does not cover the magic, so these files are otherwise perfectly valid
  for (const magic of ['LNTM', 'XNTN', 'lntn', 'NTNL', '\0\0\0\0', 'PNG\n']) {
    rejects(minimal({ magic }), `magic ${JSON.stringify(magic)}`)
  }
  decodeRom(minimal()) // the same file with the right magic is fine
})

test('rejects an unsupported version', () => {
  for (const version of [0, 2, 3, 255]) rejects(minimal({ version }), `version ${version}`)
})

test('rejects a CRC mismatch', () => {
  const good = minimal()
  const stored = good.slice(12, 16)
  for (let i = 0; i < 4; i++) {
    const file = good.slice()
    file[12 + i] ^= 0x01
    rejects(file, `stored CRC byte ${i} changed`)
  }
  for (const at of [16, 17, 21, 25, good.length - 1]) {
    const file = good.slice()
    file[at] ^= 0x80
    assert.deepEqual([...file.slice(12, 16)], [...stored])
    rejects(file, `byte ${at} changed after the CRC was computed`)
  }
  rejects(minimal({ crc: 0 }), 'a CRC of 0')
  rejects(minimal({ crc: 0xffffffff }), 'a CRC of 0xFFFFFFFF')
})

test('the CRC covers header bytes 4–11: any changed bit there is rejected', () => {
  // 06-cart.md §4: "CRC-32 (IEEE, as in zip/PNG) of bytes 4–11 followed by every byte
  // after this field" — version, section count and the three entries are protected.
  const good = makeRomFile({
    entries: { init: 0, update: 0x0123, draw: 2 },
    sections: [{ id: ID.code, body: CODE }, { id: ID.source, body: utf8('lantern cart v1\n') }],
  })
  decodeRom(good)
  for (let at = 4; at < 12; at++) {
    for (let bit = 0; bit < 8; bit++) {
      const file = good.slice()
      file[at] ^= 1 << bit
      rejects(file, `bit ${bit} of header byte ${at} changed after the CRC was computed`)
    }
  }
})

test('a section count that got smaller no longer drops sections silently', () => {
  const good = makeRomFile({
    sections: [{ id: ID.code, body: CODE }, { id: ID.source, body: utf8('lantern cart v1\n') }],
  })
  assert.equal(decodeRom(good).source, 'lantern cart v1\n')
  const fewer = good.slice()
  fewer[5] = 1 // the table's second row and the source text become bytes nothing points at
  rejects(fewer, 'section count lowered from 2 to 1')
  const none = good.slice()
  none[5] = 0
  rejects(none, 'section count lowered to 0')
})

test('a damaged entry address is rejected; the same file with its CRC redone has the new entry', () => {
  const file = minimal()
  file[6] ^= 0x40 // init: 0 → 0x40
  rejects(file, 'the init entry changed')
  assert.deepEqual({ ...decodeRom(fixCrc(file)).entries }, { init: 0x40, update: 0xffff, draw: 2 })
  file[11] = 0x7f // draw: 2 → 0x7F02
  rejects(file, 'the draw entry changed')
  assert.deepEqual({ ...decodeRom(fixCrc(file)).entries }, { init: 0x40, update: 0xffff, draw: 0x7f02 })
})

test('a CRC of the bytes after the field alone (the rule before the header was covered) is rejected', () => {
  const good = minimal()
  const before = crc32(good.subarray(16))
  assert.notEqual(before, getU32(good, 12))
  rejects(minimal({ crc: before }), 'CRC that leaves out bytes 4–11')
  // nor does the CRC cover the magic or itself: bytes 0–11 then 16… is not it either
  rejects(minimal({ crc: crc32(Uint8Array.from([...good.subarray(0, 12), ...good.subarray(16)])) }), 'CRC that includes the magic')
  rejects(minimal({ crc: crc32(Uint8Array.from([...good.subarray(4, 12), ...good.subarray(12)])) }), 'CRC that includes the CRC field')
})

test('rejects a file with bytes added or removed after the CRC was computed', () => {
  const good = makeRomFile({
    sections: [{ id: ID.code, body: CODE }, { id: ID.source, body: utf8('lantern cart v1\n') }],
  })
  const longer = new Uint8Array(good.length + 1)
  longer.set(good)
  rejects(longer, 'one extra byte at the end')
  rejects(good.slice(0, good.length - 1), 'the last byte missing')
  rejects(good.slice(0, 30), 'half the file missing')
})

test('rejects files too short to hold a header or the section table', () => {
  rejects(new Uint8Array(0), 'an empty file')
  rejects(Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8), '8 arbitrary bytes')
  rejects(utf8('LNTN'), 'only the magic')
  rejects(minimal().slice(0, 15), 'a 15-byte file')
  // a header that announces 3 sections but stops after the first table entry
  rejects(makeRomFile({ count: 3, sections: [{ id: ID.code, body: zeros(0) }] }), 'a truncated section table')
  // a header that announces 255 sections and nothing else
  rejects(makeRomFile({ count: 255 }), 'a header with no table')
})

test('rejects sections that overflow the file', () => {
  // the one-section file is 29 bytes: 16 of header, 9 of table, 4 of code at offset 25
  const overflow = (entry, why, file = {}) =>
    rejects(makeRomFile({ sections: [{ id: ID.code, body: CODE, ...entry }], ...file }), why)
  overflow({ length: 5 }, 'a section one byte longer than the file')
  overflow({ length: 1000 }, 'a section much longer than the file')
  overflow({ offset: 26 }, 'a section that starts one byte too late', { size: 29 })
  overflow({ offset: 29 }, 'a section that starts at the end of the file', { size: 29 })
  overflow({ offset: 5000 }, 'a section that starts far past the end of the file', { size: 29 })
  overflow({ offset: 0xfffffff0, length: 0x20 }, 'an offset and length that only fit modulo 2^32')
  overflow({ offset: 25, length: 0xffffffff }, 'a 4 GB length')
  // the second of two sections is the one that overflows
  rejects(makeRomFile({
    sections: [{ id: ID.code, body: CODE }, { id: ID.map, body: Uint8Array.of(1, 2, 3), length: 4 }],
  }), 'a later section that overflows')
})

for (const [name, id] of Object.entries(ID)) {
  const max = SECTION_MAX[id]
  if (max === undefined) continue
  test(`rejects a ${name} section larger than ${max} bytes, accepts one of exactly that size`, () => {
    const others = id === ID.code ? [] : [{ id: ID.code, body: CODE }]
    const fits = makeRomFile({ sections: [...others, { id, body: zeros(max).fill(1) }] })
    const rom = decodeRom(fits)
    assert.equal(rom[name].length, max)
    assert.ok(rom[name].every((b) => b === 1))
    rejects(makeRomFile({ sections: [...others, { id, body: zeros(max + 1).fill(1) }] }), `${name} of ${max + 1} bytes`)
    rejects(makeRomFile({ sections: [...others, { id, body: zeros(max * 2) }] }), `${name} of ${max * 2} bytes`)
  })
}

test('rejects duplicate section ids', () => {
  const dup = (id, a, b) => rejects(makeRomFile({
    sections: [{ id: ID.code, body: CODE }, { id, body: a }, { id, body: b }],
  }), `two sections with id ${id}`)
  rejects(makeRomFile({ sections: [{ id: ID.code, body: CODE }, { id: ID.code, body: CODE }] }), 'two code sections')
  dup(ID.data, Uint8Array.of(1), Uint8Array.of(2))
  dup(ID.sprites, Uint8Array.of(1), Uint8Array.of(1))
  dup(ID.flags, Uint8Array.of(1), Uint8Array.of(1))
  dup(ID.map, Uint8Array.of(1), Uint8Array.of(1))
  dup(ID.audio, Uint8Array.of(1), Uint8Array.of(1))
  dup(ID.meta, json({ title: 'a' }), json({ title: 'b' }))
  dup(ID.debug, json({}), json({}))
  dup(ID.source, utf8('a'), utf8('b'))
  // the same body listed twice is still a duplicate id
  rejects(makeRomFile({
    sections: [{ id: ID.code, body: CODE }, { id: ID.map, body: Uint8Array.of(1) }, { id: ID.map, body: zeros(0), offset: 16 + 27 + 4, length: 1 }],
  }), 'one body listed under the same id twice')
})

test('rejects meta or debug sections that are not JSON', () => {
  // 07-interfaces.md: decodeRom "throws Error on a bad file"; ids 7 and 8 are UTF-8 JSON
  const withSection = (id, text) => makeRomFile({ sections: [{ id: ID.code, body: CODE }, { id, body: utf8(text) }] })
  rejects(withSection(ID.meta, '{"title": "unfinished'), 'meta that is not JSON')
  rejects(withSection(ID.meta, 'title: Glow Worm'), 'meta that is cart text, not JSON')
  rejects(withSection(ID.debug, '{nope'), 'debug that is not JSON')
})

test('meta that is JSON but not an object is rejected or read as empty, never a crash', () => {
  for (const text of ['null', '[]', '"a title"', '42']) {
    const file = makeRomFile({ sections: [{ id: ID.code, body: CODE }, { id: ID.meta, body: utf8(text) }] })
    let rom = null
    try {
      rom = decodeRom(file)
    } catch (e) {
      assert.ok(e instanceof Error && e.message.length > 0, `meta ${text}: must fail with a real Error`)
      assert.ok(!(e instanceof TypeError), `meta ${text}: a TypeError means the decoder tripped over the value: ${e.message}`)
      continue
    }
    assert.deepEqual({ ...rom.meta }, { title: '', author: '', desc: '' }, `meta ${text}`)
  }
})

test('each kind of bad file gets its own message', () => {
  const messages = [
    rejects(minimal({ magic: 'NOPE' }), 'bad magic'),
    rejects(minimal({ version: 9 }), 'bad version'),
    rejects(minimal({ crc: 12345 }), 'bad CRC'),
    rejects(makeRomFile({ sections: [{ id: ID.code, body: CODE, length: 999 }] }), 'overflow'),
    rejects(makeRomFile({ sections: [{ id: ID.code, body: CODE }, { id: ID.flags, body: zeros(257) }] }), 'oversize'),
    rejects(makeRomFile({ sections: [{ id: ID.code, body: CODE }, { id: ID.code, body: CODE }] }), 'duplicate'),
  ]
  assert.equal(new Set(messages).size, messages.length,
    `a clear error says which check failed; got ${JSON.stringify(messages)}`)
})

test('a file that fails only because of its CRC decodes once the CRC is fixed', () => {
  const file = minimal()
  file[file.length - 1] ^= 0xff
  rejects(file, 'a changed body byte')
  const rom = decodeRom(fixCrc(file))
  assertBytes(rom.code, Uint8Array.of(0x10, 0x20, 0x30, 0x40 ^ 0xff), 'code')
})

// ---------------------------------------------------------------------------
// encoder and decoder together

test('decodeRom(encodeRom(rom)) returns the same ROM', () => {
  const rom = sampleRom({
    debug: { lines: [[0, 1, 1]], functions: [{ name: 'draw', addr: 0, end: 5, line: 1, params: 0, locals: [] }], globals: [], structs: [], consts: [] },
    source: 'lantern cart v1\ntitle: T\nauthor: A\ndesc: D\n\n== code ==\nfn draw() { }\n',
  })
  rom.sprites[4] = 0x66
  rom.flags[1] = 1
  rom.map[130] = 1
  rom.audio.set(blankCart().audio)
  expectRom(decodeRom(encodeRom(rom)), rom)
})

test('decodeRom(encodeRom(rom)) for a ROM with only code and entries', () => {
  const rom = { code: Uint8Array.of(1, 2, 3), entries: { init: 0, update: 0xffff, draw: 0xffff } }
  expectRom(decodeRom(encodeRom(rom)), rom)
})

test('decodeRom(encodeRom(rom)) for random ROMs', () => {
  const rand = rng(606)
  for (let i = 0; i < 25; i++) {
    const cart = randomCart(rand, rand.pick([0, 0.1, 0.6]))
    const rom = {
      code: randomBytes(rand, rand.int(1, 4000)),
      entries: { init: rand.int(0, 0xffff), update: rand.int(0, 0xffff), draw: rand.int(0, 0xffff) },
      data: rand.chance(0.3) ? zeros(0) : randomBytes(rand, rand.int(1, 2000)),
      sprites: cart.sprites,
      flags: cart.flags,
      map: cart.map,
      audio: cart.audio,
      meta: { title: cart.meta.title, author: cart.meta.author, desc: cart.meta.desc },
      source: `lantern cart v1\ntitle: ${cart.meta.title}\n`,
    }
    if (rand.chance(0.5)) rom.debug = { lines: [[0, 1, 1]], consts: [{ name: 'K', type: 'fix', value: -65536 }] }
    expectRom(decodeRom(encodeRom(rom)), rom)
  }
})

test('trailing zeros in data survive a round trip', () => {
  const rom = sampleRom({ data: Uint8Array.of(1, 0, 2, 0, 0, 0) })
  assertBytes(decodeRom(encodeRom(rom)).data, rom.data, 'data')
})

test('an encoded file with one flipped bit anywhere after the header is rejected', () => {
  const file = encodeRom(sampleRom({ source: 'lantern cart v1\n' }))
  const rand = rng(5)
  for (let i = 0; i < 40; i++) {
    const at = rand.int(16, file.length - 1)
    const bad = file.slice()
    bad[at] ^= 1 << rand.int(0, 7)
    rejects(bad, `bit flipped in byte ${at}`)
  }
})
