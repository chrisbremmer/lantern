import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyCart } from '../../../../src/cart/text.js'
import {
  SECTIONS,
  BYTE_SECTIONS,
  isSection,
  isByteSection,
  readSection,
  writeSection,
  diffSection,
  patchValue,
  patchCart,
  cloneCart,
} from '../../../../web/lib/workspace/sections.js'

/** A small deterministic generator, so failures repeat. */
function rng(seed) {
  let s = seed >>> 0
  return (n) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return Math.floor((s / 0x100000000) * n)
  }
}

test('the sections are the six the spec names, and the byte sections have the cart sizes', () => {
  assert.deepEqual([...SECTIONS], ['code', 'sprites', 'flags', 'map', 'audio', 'meta'])
  const cart = emptyCart()
  for (const [name, size] of Object.entries(BYTE_SECTIONS)) {
    assert.equal(cart[name].length, size, name)
    assert.equal(isByteSection(name), true)
  }
  assert.equal(isByteSection('code'), false)
  assert.equal(isByteSection('meta'), false)
  assert.equal(isSection('map'), true)
  assert.equal(isSection('order'), false)
  assert.equal(isSection(undefined), false)
})

test('equal values give no patch', () => {
  assert.equal(diffSection('code', 'abc', 'abc'), null)
  assert.equal(diffSection('flags', new Uint8Array(256), new Uint8Array(256)), null)
  assert.equal(diffSection('meta', [['title', 'A']], [['title', 'A']]), null)
})

test('a text patch holds only the part that changed', () => {
  assert.deepEqual(diffSection('code', 'let a = 1\nlet b = 2', 'let a = 1\nlet c = 2'), {
    section: 'code',
    at: 14,
    removed: 'b',
    inserted: 'c',
  })
  assert.deepEqual(diffSection('code', 'abc', 'abXc'), { section: 'code', at: 2, removed: '', inserted: 'X' })
  assert.deepEqual(diffSection('code', 'abXc', 'abc'), { section: 'code', at: 2, removed: 'X', inserted: '' })
  assert.deepEqual(diffSection('code', '', 'new'), { section: 'code', at: 0, removed: '', inserted: 'new' })
})

test('text patches are right when the change repeats its surroundings', () => {
  for (const [before, after] of [
    ['aaa', 'aa'],
    ['aa', 'aaa'],
    ['ab', 'abab'],
    ['abab', 'ab'],
    ['xyx', 'x'],
    ['x', 'xyx'],
    ['', ''],
    ['same', 'same'],
  ]) {
    const patch = diffSection('code', before, after)
    if (before === after) {
      assert.equal(patch, null)
      continue
    }
    assert.equal(patchValue(before, patch, true), after, `${before} → ${after}`)
    assert.equal(patchValue(after, patch, false), before, `${after} → ${before}`)
  }
})

test('random text edits patch forwards and backwards', () => {
  const pick = rng(7)
  const alphabet = 'ab\n {}'
  const random = (n) => Array.from({ length: n }, () => alphabet[pick(alphabet.length)]).join('')
  for (let i = 0; i < 500; i++) {
    const before = random(pick(12))
    const at = pick(before.length + 1)
    const after = before.slice(0, at) + random(pick(4)) + before.slice(Math.min(before.length, at + pick(4)))
    const patch = diffSection('code', before, after)
    if (patch === null) {
      assert.equal(before, after)
      continue
    }
    assert.equal(patchValue(before, patch, true), after)
    assert.equal(patchValue(after, patch, false), before)
    // Nothing shared is stored: the two sides differ at both ends (or one is empty).
    const { removed, inserted } = patch
    if (removed && inserted) {
      assert.notEqual(removed[0], inserted[0])
      assert.notEqual(removed[removed.length - 1], inserted[inserted.length - 1])
    }
  }
})

test('a byte patch covers from the first changed byte to the last, and owns its data', () => {
  const before = new Uint8Array(8192)
  const after = before.slice()
  after[100] = 7
  after[103] = 9
  const patch = diffSection('sprites', before, after)
  assert.equal(patch.at, 100)
  assert.deepEqual([...patch.removed], [0, 0, 0, 0])
  assert.deepEqual([...patch.inserted], [7, 0, 0, 9])
  after[100] = 1 // later changes to the cart must not reach into the history
  assert.equal(patch.inserted[0], 7)

  for (const index of [0, 5, 4000, 8191]) {
    const one = before.slice()
    one[index] = 1
    const single = diffSection('map', before, one)
    assert.equal(single.at, index)
    assert.equal(single.inserted.length, 1, `one changed byte at ${index} is a one-byte patch`)
    assert.equal(single.removed.length, 1)
  }
})

test('random byte edits patch forwards and backwards', () => {
  const pick = rng(11)
  for (let i = 0; i < 200; i++) {
    const before = new Uint8Array(256)
    for (let k = 0; k < 20; k++) before[pick(256)] = pick(256)
    const after = before.slice()
    for (let k = pick(4); k > 0; k--) after[pick(256)] = pick(256)
    const patch = diffSection('flags', before, after)
    if (patch === null) {
      assert.deepEqual(after, before)
      continue
    }
    assert.deepEqual(patchValue(before.slice(), patch, true), after)
    assert.deepEqual(patchValue(after.slice(), patch, false), before)
  }
})

test('a meta patch notices values, added and removed keys, and order', () => {
  const base = [['title', 'A'], ['author', ''], ['desc', '']]
  assert.notEqual(diffSection('meta', base, [['title', 'B'], ['author', ''], ['desc', '']]), null)
  assert.notEqual(diffSection('meta', base, [...base, ['genre', 'Demo']]), null)
  assert.notEqual(diffSection('meta', [...base, ['genre', 'Demo']], base), null)
  assert.notEqual(diffSection('meta', [['a', '1'], ['b', '2']], [['b', '2'], ['a', '1']]), null)
  assert.notEqual(diffSection('meta', [...base, ['genre', 'x']], [...base, ['kind', 'x']]), null, 'a renamed key')
  const patch = diffSection('meta', base, [...base, ['genre', 'Demo']])
  assert.deepEqual(patchValue(base, patch, true), [...base, ['genre', 'Demo']])
  assert.deepEqual(patchValue([...base, ['genre', 'Demo']], patch, false), base)
})

test('readSection copies and writeSection writes in place', () => {
  const cart = emptyCart()
  cart.meta.genre = 'Demo'
  cart.code = 'fn init() { }'
  cart.sprites[3] = 0x12

  const sprites = readSection(cart, 'sprites')
  assert.notEqual(sprites, cart.sprites)
  sprites[3] = 0x99
  assert.equal(cart.sprites[3], 0x12)

  const spritesRef = cart.sprites
  const metaRef = cart.meta
  writeSection(cart, 'sprites', sprites)
  writeSection(cart, 'meta', [['title', 'T'], ['zebra', '1'], ['apple', '2']])
  writeSection(cart, 'code', 'x')
  assert.equal(cart.sprites, spritesRef)
  assert.equal(cart.sprites[3], 0x99)
  assert.equal(cart.meta, metaRef)
  assert.deepEqual(Object.entries(cart.meta), [['title', 'T'], ['zebra', '1'], ['apple', '2']])
  assert.equal(cart.code, 'x')
  assert.deepEqual(readSection(cart, 'meta'), [['title', 'T'], ['zebra', '1'], ['apple', '2']])
})

test('patchCart applies and takes back a patch for every section', () => {
  const cart = emptyCart()
  const edits = {
    code: (c) => (c.code = 'fn draw() { clear(3) }'),
    sprites: (c) => c.sprites.fill(0x11, 64, 96),
    flags: (c) => (c.flags[9] = 0x80),
    map: (c) => (c.map[8191] = 4),
    audio: (c) => (c.audio[0] = 2),
    meta: (c) => (c.meta.genre = 'Puzzle'),
  }
  for (const section of SECTIONS) {
    const before = readSection(cart, section)
    const refs = { sprites: cart.sprites, meta: cart.meta }
    edits[section](cart)
    const after = readSection(cart, section)
    const patch = diffSection(section, before, after)
    assert.notEqual(patch, null, section)
    assert.equal(patch.section, section)
    patchCart(cart, patch, false)
    assert.deepEqual(readSection(cart, section), before, `${section} undone`)
    patchCart(cart, patch, true)
    assert.deepEqual(readSection(cart, section), after, `${section} redone`)
    assert.equal(cart.sprites, refs.sprites)
    assert.equal(cart.meta, refs.meta)
  }
})

test('cloneCart shares nothing and puts the standard keys first', () => {
  const cart = emptyCart()
  cart.sprites[0] = 5
  const copy = cloneCart({ ...cart, meta: { genre: 'Demo', title: 'T' } })
  assert.deepEqual(Object.keys(copy.meta), ['title', 'author', 'desc', 'genre'])
  assert.equal(copy.meta.title, 'T')
  assert.equal(copy.meta.author, '')
  copy.sprites[0] = 9
  assert.equal(cart.sprites[0], 5)
  for (const name of Object.keys(BYTE_SECTIONS)) assert.notEqual(copy[name], cart[name])
})
