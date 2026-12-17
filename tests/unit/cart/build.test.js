// buildCart: cart text or cart object → ROM object (docs/spec/07-interfaces.md §7,
// docs/spec/06-cart.md §3). Uses the real compiler and machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildCart } from '../../../src/cart/build.js'
import { parseCart, serializeCart, emptyCart } from '../../../src/cart/text.js'
import { encodeRom, decodeRom } from '../../../src/cart/rom.js'
import { compile } from '../../../src/wick/compile.js'
import { Machine } from '../../../src/machine/machine.js'
import { HELLO, cartText } from './_util.js'

test('a successful build returns the ROM, the cart and the warnings', () => {
  const b = buildCart(HELLO)
  assert.equal(b.ok, true, JSON.stringify(b.errors))
  assert.deepEqual(Object.keys(b).sort(), ['cart', 'codeStartLine', 'ok', 'rom', 'warnings'])
  assert.deepEqual(b.warnings, [])
  assert.equal(b.codeStartLine, 7)
  assert.deepEqual(b.cart, parseCart(HELLO).cart)
  assert.deepEqual(Object.keys(b.rom), ['code', 'entries', 'data', 'sprites', 'flags', 'map', 'audio', 'meta', 'debug', 'source'])
})

test('the ROM holds what the compiler produced for the code section', () => {
  const b = buildCart(HELLO)
  const direct = compile(b.cart.code)
  assert.equal(direct.ok, true)
  assert.deepEqual(b.rom.code, direct.code)
  assert.deepEqual(b.rom.data, direct.data)
  assert.deepEqual(b.rom.entries, direct.entries)
  assert.deepEqual(b.rom.debug, direct.debug)
  assert.ok(b.rom.debug.functions.some((f) => f.name === 'draw'))
})

test('the ROM carries the cart\'s assets as copies, and the cart text as its source', () => {
  const b = buildCart(HELLO)
  for (const name of ['sprites', 'flags', 'map', 'audio']) {
    assert.deepEqual(b.rom[name], b.cart[name], name)
    assert.notEqual(b.rom[name], b.cart[name], `${name} is a copy`)
  }
  assert.equal(b.rom.sprites.length, 8192)
  assert.equal(b.rom.flags.length, 256)
  assert.equal(b.rom.map.length, 8192)
  assert.equal(b.rom.audio.length, 3584)
  assert.equal(b.rom.source, HELLO)
})

test('rom.meta is exactly { title, author, desc }, even when the header has more', () => {
  const b = buildCart(cartText('version: 3', 'title: T', 'desc: D', '== code ==', 'fn draw() { }'))
  assert.equal(b.ok, true)
  assert.deepEqual(b.rom.meta, { title: 'T', author: '', desc: 'D' })
  assert.equal(b.cart.meta.version, '3')
})

test('a cart with no code builds to a ROM with no entries', () => {
  for (const text of ['lantern cart v1\n', cartText('== code =='), cartText('== flags ==', '1: 01')]) {
    const b = buildCart(text)
    assert.equal(b.ok, true)
    assert.deepEqual(b.rom.entries, { init: 0xffff, update: 0xffff, draw: 0xffff })
    const m = new Machine()
    m.load(b.rom)
    m.tick(0, 0)
    assert.equal(m.fault, null)
  }
})

test('options reach the compiler', () => {
  const code = 'var a: int[4]\nvar i = 1\nfn init() { a[i] = 2 }'
  const checked = buildCart(cartText('== code ==', code))
  const unchecked = buildCart(cartText('== code ==', code), { boundsChecks: false })
  assert.equal(checked.ok && unchecked.ok, true)
  assert.deepEqual(checked.rom.code, compile(code).code)
  assert.deepEqual(unchecked.rom.code, compile(code, { boundsChecks: false }).code)
  assert.ok(unchecked.rom.code.length < checked.rom.code.length)
  assert.equal(buildCart(HELLO, undefined).ok, true)
  assert.equal(buildCart(HELLO, null).ok, true)
})

test('compile errors keep code-section lines and gain stage and cartLine', () => {
  const b = buildCart(HELLO.replace('t += 1', 't += nope'))
  assert.equal(b.ok, false)
  assert.equal('rom' in b, false)
  assert.equal(b.errors.length, 1)
  const e = b.errors[0]
  assert.equal(e.stage, 'compile')
  assert.equal(e.code, 'E_UNDEFINED')
  assert.equal(e.line, 9)
  assert.equal(e.col, 8)
  assert.equal(e.cartLine, 15)
  assert.equal(b.codeStartLine, 7)
  const text = HELLO.replace('t += 1', 't += nope')
  assert.equal(text.split('\n')[e.cartLine - 1], '  t += nope')
  // exactly what the compiler said, plus the two added fields
  const direct = compile(parseCart(text).cart.code).errors[0]
  assert.deepEqual(e, { ...direct, stage: 'compile', cartLine: 15 })
})

test('cart errors have stage "cart", the absolute line and the section', () => {
  const b = buildCart(HELLO.replace('1: 01', '1: 1'))
  assert.equal(b.ok, false)
  assert.deepEqual(b.errors, [
    {
      stage: 'cart',
      code: 'E_CART',
      message: 'the flag byte must be exactly two hex digits (00–ff), found "1"',
      line: 37,
      col: 1,
      cartLine: 37,
      section: 'flags',
    },
  ])
  const pixel = buildCart(HELLO.replace('.6....6.', '.6..x.6.')).errors[0]
  assert.equal(pixel.line, 29)
  assert.equal(pixel.col, 5)
  assert.equal(pixel.section, 'sprites')
  assert.equal(buildCart('not a cart').errors[0].stage, 'cart')
  assert.equal(buildCart('').errors[0].line, 1)
})

test('cart problems and compile errors are reported together, cart problems first', () => {
  const text = HELLO.replace('t += 1', 't += nope').replace('1: 01', '1: 1').replace('00 -- -- --', '00 -- --')
  const b = buildCart(text)
  assert.equal(b.ok, false)
  assert.deepEqual(b.errors.map((e) => [e.stage, e.cartLine, e.code]), [['cart', 37, 'E_CART'], ['cart', 61, 'E_CART'], ['compile', 15, 'E_UNDEFINED']])
})

test('code is not compiled when the code section cannot be trusted', () => {
  const twice = buildCart(cartText('== code ==', 'fn init() { nope }', '== code ==', 'fn init() { nope }'))
  assert.equal(twice.ok, false)
  assert.deepEqual(twice.errors.map((e) => e.stage), ['cart'])
  const notACart = buildCart('fn init() { nope }')
  assert.deepEqual(notACart.errors.map((e) => e.stage), ['cart'])
})

test('warnings: the compiler\'s gain stage "compile", the cart\'s have stage "cart"', () => {
  const text = cartText('title: w', '== code ==', 'fn init() {', '  let unused = 3', '}', '== flags ==', '1: 01', '1: 02')
  const b = buildCart(text)
  assert.equal(b.ok, true, JSON.stringify(b.errors))
  assert.equal(b.warnings.length, 2)
  const cartWarning = b.warnings.find((w) => w.stage === 'cart')
  assert.deepEqual(
    { ...cartWarning, message: '' },
    { stage: 'cart', code: 'W_CART', message: '', line: 9, col: 1, cartLine: 9, section: 'flags' }
  )
  assert.match(cartWarning.message, /already set on line 8/)
  const compileWarning = b.warnings.find((w) => w.stage === 'compile')
  assert.equal(compileWarning.code, 'W_UNUSED')
  assert.equal(compileWarning.line, 2)
  assert.equal(compileWarning.cartLine, 5)
  assert.equal(b.rom.flags[1], 2)
  // warnings are also returned when the build fails
  const failed = buildCart(text.replace('let unused = 3', 'nope()'))
  assert.equal(failed.ok, false)
  assert.deepEqual(failed.warnings.map((w) => w.stage), ['cart'])
})

test('a cart object builds like its canonical text', () => {
  const cart = parseCart(HELLO).cart
  const fromObject = buildCart(cart)
  const text = serializeCart(cart)
  const fromText = buildCart(text)
  assert.equal(fromObject.ok, true, JSON.stringify(fromObject.errors))
  assert.deepEqual(fromObject, fromText)
  assert.equal(fromObject.rom.source, text)
  assert.deepEqual(fromObject.cart, cart)
  assert.notEqual(fromObject.cart, cart)
  // the caller's object is not touched
  assert.deepEqual(cart, parseCart(HELLO).cart)
  assert.equal(buildCart(emptyCart()).ok, true)
})

test('a cart object with compile errors reports lines of its canonical text', () => {
  const cart = emptyCart()
  cart.meta.title = 'Broken'
  cart.code = 'fn init() {\n  nope()\n}'
  const b = buildCart(cart)
  assert.equal(b.ok, false)
  assert.equal(b.errors[0].stage, 'compile')
  assert.equal(b.errors[0].line, 2)
  assert.equal(serializeCart(cart).split('\n')[b.errors[0].cartLine - 1], '  nope()')
})

test('an invalid cart object is refused with cart-stage errors, not an exception', () => {
  const cart = emptyCart()
  cart.audio[0] = 9
  cart.sprites = new Uint8Array(5)
  const b = buildCart(cart)
  assert.equal(b.ok, false)
  assert.deepEqual(b.errors.map((e) => [e.stage, e.section, e.line, e.code]), [['cart', 'sprites', 0, 'E_CART'], ['cart', 'instruments', 0, 'E_CART']])
  for (const value of [null, undefined, 42, {}, [], new Uint8Array(4)]) {
    const r = buildCart(value)
    assert.equal(r.ok, false)
    assert.ok(r.errors.length > 0 && r.errors.every((e) => e.stage === 'cart' && typeof e.message === 'string'))
  }
  assert.match(buildCart(new TextEncoder().encode(HELLO)).errors[0].message, /not bytes; decode them as UTF-8 text first/)
})

test('a built ROM, saved to a file and loaded again, plays identically', () => {
  const b = buildCart(HELLO)
  const fresh = new Machine()
  fresh.load(b.rom)
  const reloaded = new Machine()
  const decoded = decodeRom(encodeRom(b.rom))
  reloaded.load(decoded)
  assert.equal(decoded.source, HELLO)
  assert.deepEqual(decoded.debug, b.rom.debug)
  assert.deepEqual(decoded.meta, b.rom.meta)
  for (let tick = 0; tick < 90; tick++) {
    const buttons = tick === 40 ? 16 : 0
    fresh.tick(buttons, 0)
    reloaded.tick(buttons, 0)
  }
  assert.equal(fresh.fault, null)
  assert.equal(reloaded.fault, null)
  assert.deepEqual(reloaded.front, fresh.front)
  assert.deepEqual(reloaded.ram, fresh.ram)
  assert.ok(fresh.front.some((c) => c === 6), 'the lantern was drawn')
})

test('the source stored in a ROM rebuilds to the same ROM', () => {
  const first = buildCart(HELLO)
  const again = buildCart(decodeRom(encodeRom(first.rom)).source)
  assert.equal(again.ok, true)
  assert.deepEqual(encodeRom(again.rom), encodeRom(first.rom))
})
