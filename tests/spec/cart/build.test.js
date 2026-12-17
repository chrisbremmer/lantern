// Black-box tests of buildCart (docs/spec/07-interfaces.md §7, 06-cart.md §3):
//   buildCart(textOrCart, opts) → { ok: true, rom, cart, warnings } | { ok: false, errors }
// where errors are compiler diagnostics with stage 'compile' (lines 1-based within the
// code section) or cart errors with stage 'cart' (lines counted in the whole file).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildCart } from '../../../src/cart/build.js'
import { parseCart, serializeCart } from '../../../src/cart/text.js'
import { encodeRom, decodeRom } from '../../../src/cart/rom.js'
import { Machine } from '../../../src/machine/machine.js'
import { MEM } from '../../../src/spec/memory.js'
import { NO_ENTRY } from '../../../src/spec/isa.js'
import { parser, doc, blankCart, assertBytes, assertSameCart, paintSprite, poke, SIZE } from './_util.js'

const { parseOk, parseResult } = parser(parseCart)

const CODE = [
  'var t = 0',
  '',
  'fn init() {',
  '  t = 7',
  '}',
  '',
  'fn update() {',
  '  t += 1',
  '}',
  '',
  'fn draw() {',
  '  clear(3)',
  '  sprite(1, 92, 56)',
  '}',
]

const SPRITE = ['..6666..', '.6....6.', '.677776.', '67766776', '67766776', '.677776.', '.6....6.', '..6666..']

/** A complete cart; `code` replaces the program, `codeLast` moves the code section to the end. */
function cartLines({ code = CODE, codeLast = false } = {}) {
  const head = ['lantern cart v1', 'title: Build Me', 'author: Tester', 'desc: A cart for the build tests.', '']
  const codeSection = ['== code ==', ...code]
  const assets = [
    '== sprites ==', '# 1', ...SPRITE,
    '== flags ==', '1: 01',
    '== map ==', '@ 2 1', '0101..01',
    '== instruments ==', '0: wave=3 attack=2 decay=10 sustain=8 release=12',
    '== patterns ==', '# 0 speed=12', 'C-3 0 a', '...', 'off',
    '== order ==', '00 -- -- --',
    '== songs ==', '0: start=0 end=0 loop=0',
  ]
  return codeLast ? [...head, ...assets, ...codeSection] : [...head, ...codeSection, ...assets]
}
const TEXT = doc(cartLines())

function built(input, opts) {
  const b = opts === undefined ? buildCart(input) : buildCart(input, opts)
  assert.equal(b.ok, true, `expected the cart to build, got ${JSON.stringify(b.errors)}`)
  return b
}

function failed(input) {
  const b = buildCart(input)
  assert.equal(b.ok, false, 'expected the build to fail')
  assert.ok(Array.isArray(b.errors) && b.errors.length > 0, 'errors must be a non-empty array')
  assert.ok(b.rom == null, 'a failed build has no rom')
  for (const e of b.errors) {
    assert.ok(e.stage === 'cart' || e.stage === 'compile', `every error has a stage, got ${JSON.stringify(e)}`)
    assert.ok(Number.isInteger(e.line) && e.line >= 1, `every error has a 1-based line, got ${JSON.stringify(e)}`)
    assert.ok(typeof e.message === 'string' && e.message.length > 0, 'every error has a message')
  }
  return b.errors
}

// ---------------------------------------------------------------------------
// success

test('success from text: { ok, rom, cart, warnings }', () => {
  const b = built(TEXT)
  assert.ok(Array.isArray(b.warnings), 'warnings is an array')
  assert.ok(b.cart && typeof b.cart === 'object')
  assert.ok(b.rom && typeof b.rom === 'object')
  assert.equal(b.errors, undefined)
})

test('the rom has code, entries and a data image from the compiler', () => {
  const { rom } = built(TEXT)
  assert.ok(rom.code instanceof Uint8Array && rom.code.length > 0)
  assert.ok(rom.data instanceof Uint8Array)
  assert.deepEqual(Object.keys(rom.entries).sort(), ['draw', 'init', 'update'])
  for (const name of ['init', 'update', 'draw']) {
    assert.ok(Number.isInteger(rom.entries[name]), `${name} entry is a number`)
    assert.notEqual(rom.entries[name], NO_ENTRY, `${name} is defined in the cart`)
    assert.ok(rom.entries[name] < rom.code.length, `${name} entry is a code address`)
  }
  assert.equal(new Set(Object.values(rom.entries)).size, 3, 'three functions, three addresses')
})

test('entries of functions the cart does not define are 0xFFFF', () => {
  const only = (code) => built(doc(cartLines({ code }))).rom.entries
  const draw = only(['fn draw() {', '  clear(1)', '}'])
  assert.equal(draw.init, 0xffff)
  assert.equal(draw.update, 0xffff)
  assert.notEqual(draw.draw, 0xffff)
  const init = only(['fn init() {', '  clear(1)', '}'])
  assert.notEqual(init.init, 0xffff)
  assert.equal(init.update, 0xffff)
  assert.equal(init.draw, 0xffff)
})

test("the rom's asset sections are the cart's bytes", () => {
  const b = built(TEXT)
  const cart = parseOk(TEXT)
  for (const name of ['sprites', 'flags', 'map', 'audio']) {
    assert.equal(b.rom[name].length, SIZE[name])
    assertBytes(b.rom[name], cart[name], `rom.${name}`)
  }
  // spot checks against the text, independent of parseCart
  assert.deepEqual([...b.rom.sprites.slice(4, 8)], [0x00, 0x66, 0x66, 0x00])
  assert.equal(b.rom.flags[1], 1)
  assert.deepEqual([...b.rom.map.slice(128 + 2, 128 + 6)], [1, 1, 0, 1])
  assert.deepEqual([...b.rom.audio.slice(0, 5)], [3, 2, 10, 8, 12])
  assert.deepEqual([...b.rom.audio.slice(0x80, 0x80 + 8)], [12, 3, 25, 0x0a, 0, 0, 97, 0])
})

test('rom.meta is { title, author, desc }', () => {
  const { rom } = built(TEXT)
  assert.deepEqual({ ...rom.meta }, { title: 'Build Me', author: 'Tester', desc: 'A cart for the build tests.' })
})

test('rom.meta has empty strings when the header leaves the keys out; extra keys do not break it', () => {
  const bare = built('lantern cart v1\n== code ==\nfn draw() {\n  clear(1)\n}\n')
  assert.deepEqual({ ...bare.rom.meta }, { title: '', author: '', desc: '' })
  const extra = built('lantern cart v1\ntitle: X\nversion: 2\nplayers: 1\n== code ==\nfn draw() {\n  clear(1)\n}\n')
  assert.equal(extra.rom.meta.title, 'X')
  assert.equal(extra.rom.meta.author, '')
  assert.equal(extra.rom.meta.desc, '')
  assert.equal(extra.cart.meta.version, '2')
})

test('the returned cart is the parsed cart', () => {
  assertSameCart(built(TEXT).cart, parseOk(TEXT))
  assert.equal(built(TEXT).cart.code, CODE.join('\n'))
})

test('rom.source is cart text that parses back to the same cart', () => {
  const b = built(TEXT)
  assert.equal(typeof b.rom.source, 'string')
  assertSameCart(parseOk(b.rom.source), b.cart)
})

test('rom.source is the text that was given', () => {
  assert.equal(built(TEXT).rom.source, TEXT)
})

test("rom.debug is the compiler's debug info", () => {
  const { debug } = built(TEXT).rom
  assert.ok(debug && typeof debug === 'object')
  assert.ok(Array.isArray(debug.lines) && debug.lines.length > 0)
  const names = debug.functions.map((f) => f.name)
  for (const name of ['init', 'update', 'draw']) assert.ok(names.includes(name), `debug.functions lists ${name}`)
  assert.ok(debug.globals.some((g) => g.name === 't'), 'debug.globals lists the global t')
  // lines are code-section lines: `fn draw() {` is line 11 of the code, wherever the code sits in the file
  assert.equal(debug.functions.find((f) => f.name === 'draw').line, 11)
  const moved = built(doc(cartLines({ codeLast: true }))).rom.debug
  assert.equal(moved.functions.find((f) => f.name === 'draw').line, 11)
})

test('the options argument is optional', () => {
  const a = built(TEXT)
  const b = built(TEXT, {})
  assertBytes(b.rom.code, a.rom.code, 'code built with {} options')
  assert.deepEqual({ ...b.rom.entries }, { ...a.rom.entries })
})

// ---------------------------------------------------------------------------
// a cart object instead of text

test('accepts a cart object and builds the same ROM as its text', () => {
  const cart = parseOk(TEXT)
  const fromObject = built(cart)
  const fromText = built(TEXT)
  assertBytes(fromObject.rom.code, fromText.rom.code, 'code')
  assertBytes(fromObject.rom.data, fromText.rom.data, 'data')
  assert.deepEqual({ ...fromObject.rom.entries }, { ...fromText.rom.entries })
  for (const name of ['sprites', 'flags', 'map', 'audio']) {
    assertBytes(fromObject.rom[name], fromText.rom[name], name)
  }
  assert.deepEqual({ ...fromObject.rom.meta }, { ...fromText.rom.meta })
  assert.ok(Array.isArray(fromObject.warnings))
  assertSameCart(fromObject.cart, cart)
})

test('accepts a hand-built cart object', () => {
  const cart = blankCart({ title: 'By Hand', author: 'Me', desc: 'No text involved.', players: '1' })
  cart.code = 'fn draw() {\n  clear(2)\n  sprite(5, 10, 10)\n}'
  paintSprite(cart.sprites, 5, SPRITE)
  poke(cart.flags, { 5: 0x81 })
  poke(cart.map, { 300: 5 })
  const snapshot = structuredClone(cart)
  const b = built(cart)
  assert.deepEqual(cart, snapshot, 'buildCart must not change the cart it is given')
  assert.deepEqual({ ...b.rom.meta }, { title: 'By Hand', author: 'Me', desc: 'No text involved.' })
  assertBytes(b.rom.sprites, cart.sprites, 'sprites')
  assertBytes(b.rom.flags, cart.flags, 'flags')
  assertBytes(b.rom.map, cart.map, 'map')
  assertBytes(b.rom.audio, cart.audio, 'audio')
  assert.deepEqual({ ...b.rom.entries, draw: 0 }, { init: 0xffff, update: 0xffff, draw: 0 })
  assert.notEqual(b.rom.entries.draw, 0xffff)
  assertSameCart(b.cart, cart)
  // its source is the cart as text
  assert.equal(typeof b.rom.source, 'string')
  assertSameCart(parseOk(b.rom.source), cart)
})

test('an empty cart builds: no code means no entries', () => {
  const b = built(blankCart())
  assert.deepEqual({ ...b.rom.entries }, { init: 0xffff, update: 0xffff, draw: 0xffff })
  assert.deepEqual({ ...b.rom.meta }, { title: '', author: '', desc: '' })
  const fromText = built('lantern cart v1\n')
  assert.deepEqual({ ...fromText.rom.entries }, { init: 0xffff, update: 0xffff, draw: 0xffff })
})

// ---------------------------------------------------------------------------
// failure: stage 'cart'

test("a cart that does not parse fails with stage 'cart' and the file line", () => {
  const lines = cartLines()
  const at = lines.indexOf('.677776.')
  lines[at] = '.67x776.'
  const errors = failed(doc(lines))
  assert.equal(errors[0].stage, 'cart')
  assert.equal(errors[0].line, at + 1)
  assert.equal(errors[0].section, 'sprites')
  // the same error parseCart reports
  const direct = parseCart(doc(lines))
  assert.equal(direct.ok, false)
  assert.equal(errors[0].line, direct.errors[0].line)
  assert.equal(errors[0].message, direct.errors[0].message)
})

test("a bad first line fails with stage 'cart' at line 1", () => {
  const errors = failed('not a cart\n')
  assert.equal(errors[0].stage, 'cart')
  assert.equal(errors[0].line, 1)
  assert.equal(failed('')[0].stage, 'cart')
})

test("cart errors in each asset section keep their section and stage", () => {
  const bad = {
    flags: ['1: 01', '1: zz'],
    map: ['@ 2 1', '01zz'],
    instruments: ['0: wave=3 attack=2 decay=10 sustain=8 release=12', '0: wave=9'],
    patterns: ['C-3 0 a', 'E#3 0 a'],
    order: ['00 -- -- --', '99 -- -- --'],
    songs: ['0: start=0 end=0 loop=0', '9: start=0 end=0'],
  }
  for (const [name, [good, wrong]] of Object.entries(bad)) {
    const lines = cartLines()
    const at = lines.indexOf(good)
    assert.notEqual(at, -1, `test bug: "${good}" is not in the cart`)
    lines[at] = wrong
    const errors = failed(doc(lines))
    assert.equal(errors[0].stage, 'cart', name)
    assert.equal(errors[0].section, name)
    assert.equal(errors[0].line, at + 1, name)
  }
})

test('a cart error keeps its stage and file line when the code would not compile either', () => {
  // The spec does not say whether the code is still compiled when the cart does not
  // parse. Either way the cart error must be reported as such, and a compile error
  // reported next to it must still use code-section lines.
  const lines = cartLines({ code: ['fn draw() {', '  clear(nope)', '}'] })
  const at = lines.indexOf('1: 01')
  lines[at] = '1: 0'
  const errors = failed(doc(lines))
  const cartErrors = errors.filter((e) => e.stage === 'cart')
  assert.equal(cartErrors.length, 1, 'the one bad flags line is one cart error')
  assert.equal(cartErrors[0].line, at + 1)
  assert.equal(cartErrors[0].section, 'flags')
  for (const e of errors.filter((x) => x.stage === 'compile')) {
    assert.equal(e.code, 'E_UNDEFINED')
    assert.equal(e.line, 2)
  }
})

test('settled in reconciliation: a cart that does not parse is not compiled, so cart errors come alone', () => {
  // 07-interfaces.md §7: "errors are compiler Diagnostics (with stage: 'compile') or
  // cart errors (stage: 'cart')". The question the test above leaves open was settled
  // as "or": see notes/issues/cart-reconcile.md, D1. In its own test so that a
  // different decision breaks this one only.
  const lines = cartLines({ code: ['fn draw() {', '  clear(nope)', '}'] })
  lines[lines.indexOf('1: 01')] = '1: 0'
  assert.deepEqual(failed(doc(lines)).map((e) => e.stage), ['cart'])
  // once the cart parses, the compile error is reported
  lines[lines.indexOf('1: 0')] = '1: 01'
  assert.deepEqual(failed(doc(lines)).map((e) => [e.stage, e.code, e.line]), [['compile', 'E_UNDEFINED', 2]])
})

// ---------------------------------------------------------------------------
// failure: stage 'compile'

const BROKEN = ['var t = 0', '', 'fn update() {', '  t += nope', '}']

test("a compile error fails with stage 'compile' and the compiler's diagnostic", () => {
  const errors = failed(doc(cartLines({ code: BROKEN })))
  const e = errors[0]
  assert.equal(e.stage, 'compile')
  assert.equal(e.code, 'E_UNDEFINED')
  assert.equal(e.line, 4)
  assert.equal(e.col, 8, 'the column of `nope`, 1-based')
  assert.ok(errors.every((x) => x.stage === 'compile'))
})

test('compile error lines are relative to the code section, wherever it is in the file', () => {
  // code first: it starts on file line 7; code last: it starts much further down
  const first = doc(cartLines({ code: BROKEN }))
  const last = doc(cartLines({ code: BROKEN, codeLast: true }))
  assert.equal(parseResult(first).codeStartLine, 7)
  assert.equal(parseResult(last).codeStartLine, cartLines({ code: BROKEN, codeLast: true }).indexOf('== code ==') + 2)
  assert.ok(parseResult(last).codeStartLine > 20)
  for (const text of [first, last]) {
    const e = failed(text)[0]
    assert.equal(e.stage, 'compile')
    assert.equal(e.line, 4)
    assert.equal(e.code, 'E_UNDEFINED')
  }
})

test('compile error lines count blank and comment lines of the code', () => {
  const code = ['', '// a comment', '', 'fn draw() {', '', '  // another', '  clear(missing)', '}']
  const e = failed(doc(cartLines({ code })))[0]
  assert.equal(e.stage, 'compile')
  assert.equal(e.code, 'E_UNDEFINED')
  assert.equal(e.line, 7)
  assert.equal(e.col, 9)
})

test('compile errors are the same for a cart object', () => {
  const cart = blankCart({ title: 'Broken' })
  cart.code = BROKEN.join('\n')
  const e = failed(cart)[0]
  assert.equal(e.stage, 'compile')
  assert.equal(e.code, 'E_UNDEFINED')
  assert.equal(e.line, 4)
  assert.equal(e.col, 8)
})

test('compile error lines are the same with CRLF line endings', () => {
  const text = cartLines({ code: BROKEN, codeLast: true }).map((l) => l + '\r\n').join('')
  const e = failed(text)[0]
  assert.equal(e.stage, 'compile')
  assert.equal(e.line, 4)
  assert.equal(e.col, 8)
})

test('compile error lines are the same with any number of "\\r" before each line feed', () => {
  // 06-cart.md §1: "any `\r` characters directly before it are ignored"
  for (const end of ['\r\r\n', '\r\r\r\n']) {
    const text = cartLines({ code: BROKEN, codeLast: true }).map((l) => l + end).join('')
    const e = failed(text)[0]
    assert.equal(e.stage, 'compile')
    assert.equal(e.line, 4)
    assert.equal(e.col, 8)
  }
})

test('text with CR LF or CR CR LF line ends builds the same ROM as the text with LF', () => {
  const want = built(TEXT)
  for (const end of ['\r\n', '\r\r\n']) {
    const text = TEXT.replaceAll('\n', end)
    const b = built(text)
    assert.deepEqual(b.cart, want.cart, JSON.stringify(end))
    assertBytes(b.rom.code, want.rom.code, 'code')
    assertBytes(b.rom.data, want.rom.data, 'data')
    assert.deepEqual(b.rom.entries, want.rom.entries)
    assert.deepEqual(b.rom.debug, want.rom.debug)
    for (const name of ['sprites', 'flags', 'map', 'audio']) assertBytes(b.rom[name], want.rom[name], name)
    assert.equal(b.rom.source, text, 'rom.source is the cart text that was given')
    assert.equal(serializeCart(b.cart), serializeCart(want.cart))
  }
})

test('a compile error on the first and on the last line of the code', () => {
  const first = failed(doc(cartLines({ code: ['var a = nope', 'fn draw() {', '  clear(1)', '}'] })))[0]
  assert.equal(first.stage, 'compile')
  assert.equal(first.line, 1)
  const last = failed(doc(cartLines({ code: ['fn draw() {', '  clear(1)', '}', 'fn init() { clear(nope) }'], codeLast: true })))[0]
  assert.equal(last.stage, 'compile')
  assert.equal(last.line, 4)
})

// ---------------------------------------------------------------------------
// the built ROM in the rest of the toolchain

test('the built ROM boots: assets are in RAM and the program runs', () => {
  const b = built(TEXT)
  const m = new Machine()
  m.load(b.rom)
  const region = (start, size) => m.ram.slice(start, start + size)
  assertBytes(region(MEM.SPRITES, MEM.SPRITES_SIZE), b.cart.sprites, 'sprite RAM')
  assertBytes(region(MEM.FLAGS, MEM.FLAGS_SIZE), b.cart.flags, 'flag RAM')
  assertBytes(region(MEM.MAP, MEM.MAP_SIZE), b.cart.map, 'map RAM')
  assertBytes(region(MEM.AUDIO, MEM.AUDIO_SIZE), b.cart.audio, 'audio RAM')
  assert.equal(m.tick(0, 0).presented, true)
  assert.equal(m.fault, null)
  assert.equal(m.front[0], 3) // clear(3)
  assert.equal(m.front[56 * 192 + 94], 6) // the sprite's top row "..6666.." at x = 92
})

test('build → encodeRom → decodeRom keeps everything the machine and the debugger need', () => {
  const b = built(TEXT)
  const rom = decodeRom(encodeRom(b.rom))
  assertBytes(rom.code, b.rom.code, 'code')
  assertBytes(rom.data, b.rom.data, 'data')
  assert.deepEqual({ ...rom.entries }, { ...b.rom.entries })
  for (const name of ['sprites', 'flags', 'map', 'audio']) assertBytes(rom[name], b.rom[name], name)
  assert.deepEqual({ ...rom.meta }, { ...b.rom.meta })
  assert.equal(rom.source, b.rom.source)
  assert.deepEqual(rom.debug, JSON.parse(JSON.stringify(b.rom.debug)))
  const m = new Machine()
  m.load(rom)
  m.tick(0, 0)
  assert.equal(m.fault, null)
  assert.equal(m.front[0], 3)
})

test('building the canonical text of a cart gives the same program', () => {
  const b = built(TEXT)
  const again = built(serializeCart(b.cart))
  assertBytes(again.rom.code, b.rom.code, 'code')
  assertSameCart(again.cart, b.cart)
})
