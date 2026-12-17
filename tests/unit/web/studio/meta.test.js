// Cart details: what the dialog shows, how typed values are checked, and how they are
// written into the header as one undo step.

import test from 'node:test'
import assert from 'node:assert/strict'
import { Workspace } from '../../../../web/lib/workspace.js'
import { parseCart } from '../../../../src/cart/text.js'
import { entryFromCart } from '../../../../web/lib/library/entry.js'
import { META_FIELDS, cleanHeaderValue, readMeta, validateMeta, metaChanged, applyMeta, displayTitle } from '../../../../web/views/studio/meta.js'

const CART = `lantern cart v1
title: Glow Worm
author: Lantern Team
desc: Eat the fireflies, mind the walls.
genre: Arcade
mood: cosy
poster: 240
demo: 0:- 30:RIGHT 90:RIGHT+A

== code ==
fn draw() { clear(1) }
`

test('the dialog edits the six keys the task names, standard ones first', () => {
  assert.deepEqual(META_FIELDS.map((f) => f.key), ['title', 'author', 'desc', 'genre', 'poster', 'demo'])
  assert.deepEqual(META_FIELDS.filter((f) => f.standard).map((f) => f.key), ['title', 'author', 'desc'])
  for (const field of META_FIELDS) assert.ok(field.label && field.maxLength > 0)
})

test('readMeta gives every field as a string', () => {
  const { cart } = parseCart(CART)
  assert.deepEqual(readMeta(cart), {
    title: 'Glow Worm',
    author: 'Lantern Team',
    desc: 'Eat the fireflies, mind the walls.',
    genre: 'Arcade',
    poster: '240',
    demo: '0:- 30:RIGHT 90:RIGHT+A',
  })
  assert.deepEqual(readMeta({ meta: { title: 'X' } }), { title: 'X', author: '', desc: '', genre: '', poster: '', demo: '' })
  assert.deepEqual(readMeta(null), { title: '', author: '', desc: '', genre: '', poster: '', demo: '' })
})

test('header values are one tidy line', () => {
  assert.equal(cleanHeaderValue('  Glow   Worm \n'), 'Glow Worm')
  assert.equal(cleanHeaderValue('two\r\nlines\there'), 'two lines here')
  assert.equal(cleanHeaderValue('a b'), 'a b')
  assert.equal(cleanHeaderValue(null), '')
  assert.equal(cleanHeaderValue(12), '12')
})

test('good values pass and come back cleaned', () => {
  const checked = validateMeta({ title: '  Moth Light ', author: 'Me', desc: '', genre: 'Puzzle', poster: ' 060 ', demo: '0:-   30:A' })
  assert.equal(checked.ok, true)
  assert.deepEqual(checked.errors, {})
  assert.deepEqual(checked.values, { title: 'Moth Light', author: 'Me', desc: '', genre: 'Puzzle', poster: '60', demo: '0:- 30:A' })
})

test('a cart needs a title', () => {
  const checked = validateMeta({ title: '   ' })
  assert.equal(checked.ok, false)
  assert.match(checked.errors.title, /needs a title/)
})

test('poster must be a whole number of ticks within a minute', () => {
  assert.equal(validateMeta({ title: 'T', poster: '0' }).ok, true)
  assert.equal(validateMeta({ title: 'T', poster: '3600' }).ok, true)
  assert.equal(validateMeta({ title: 'T', poster: '' }).ok, true, 'empty means the default')
  for (const bad of ['soon', '-5', '1.5', '12 ticks']) {
    const checked = validateMeta({ title: 'T', poster: bad })
    assert.equal(checked.ok, false, bad)
    assert.match(checked.errors.poster, /whole number of ticks/)
  }
  assert.match(validateMeta({ title: 'T', poster: '3601' }).errors.poster, /at most 3600/)
})

test('the demo must be an input script; the error says what is wrong', () => {
  assert.equal(validateMeta({ title: 'T', demo: '0:- 30:RIGHT 90:RIGHT+A 2.LEFT'.replace(' 2.LEFT', ' 120:2.LEFT') }).ok, true)
  const checked = validateMeta({ title: 'T', demo: '0:- 30:JUMP' })
  assert.equal(checked.ok, false)
  assert.match(checked.errors.demo, /JUMP/)
  assert.doesNotMatch(checked.errors.demo, /^input script line/, 'the dialog has one line: no line number')
  assert.match(checked.errors.demo, /^[A-Z]/)
})

test('values that are too long are refused with the limit', () => {
  const title = META_FIELDS.find((f) => f.key === 'title')
  const checked = validateMeta({ title: 'x'.repeat(title.maxLength + 1) })
  assert.match(checked.errors.title, new RegExp(`${title.maxLength} or fewer`))
})

test('what validateMeta accepts, the library index builder accepts too', () => {
  const checked = validateMeta({ title: 'Moth Light', author: 'Me', desc: 'Fly.', genre: 'Arcade', poster: '90', demo: '0:- 10:A' })
  const { entry, errors } = entryFromCart('moth-light.lantern', checked.values)
  assert.deepEqual(errors, [])
  assert.equal(entry.poster, 90)
  assert.equal(entry.demo, '0:- 10:A')
})

test('applyMeta writes the header in place: order kept, unknown keys kept, empty extras removed', () => {
  const { cart } = parseCart(CART)
  const meta = cart.meta
  applyMeta(cart, { title: 'Glow Worm II', author: '', desc: 'More fireflies.', genre: '', poster: '300', demo: '' })
  assert.equal(cart.meta, meta, 'the same object')
  assert.deepEqual(Object.entries(cart.meta), [
    ['title', 'Glow Worm II'],
    ['author', ''],
    ['desc', 'More fireflies.'],
    ['mood', 'cosy'],
    ['poster', '300'],
  ])
})

test('applyMeta adds missing extra keys at the end', () => {
  const cart = { meta: { title: 'A', author: '', desc: '' } }
  applyMeta(cart, { title: 'A', author: 'B', desc: '', genre: 'Demo', poster: '', demo: '0:A' })
  assert.deepEqual(Object.entries(cart.meta), [['title', 'A'], ['author', 'B'], ['desc', ''], ['genre', 'Demo'], ['demo', '0:A']])
})

test('metaChanged: saving the dialog untouched changes nothing', () => {
  const { cart } = parseCart(CART)
  const same = validateMeta(readMeta(cart)).values
  assert.equal(metaChanged(cart, same), false)
  assert.equal(metaChanged(cart, { ...same, title: 'Other' }), true)
  assert.equal(metaChanged(cart, { ...same, genre: '' }), true)
  const bare = { meta: { title: 'A', author: '', desc: '', genre: '' } }
  assert.equal(metaChanged(bare, { title: 'A', author: '', desc: '', genre: '', poster: '', demo: '' }), true, 'an empty extra key in the header would be removed')
})

test('through the workspace: one undo step, valid cart text, undo restores the header exactly', () => {
  const workspace = new Workspace({ cart: CART })
  const before = workspace.toText()
  const { values } = validateMeta({ ...readMeta(workspace.cart), title: 'Moth Light', genre: '', demo: '0:- 5:B' })
  assert.equal(workspace.edit('meta', 'Edit cart details', (cart) => applyMeta(cart, values)), true)
  assert.equal(workspace.cart.meta.title, 'Moth Light')
  assert.ok(!('genre' in workspace.cart.meta))
  assert.equal(workspace.undoLabel, 'Edit cart details')
  const reparsed = parseCart(workspace.toText())
  assert.equal(reparsed.ok, true)
  assert.deepEqual(reparsed.cart.meta, { ...workspace.cart.meta })
  assert.equal(workspace.undo(), true)
  assert.equal(workspace.toText(), before)
  assert.equal(workspace.canUndo, false)
  assert.equal(workspace.dirty, false)
  workspace.redo()
  assert.equal(workspace.cart.meta.title, 'Moth Light')
})

test('displayTitle has a stand-in for a cart without a title', () => {
  assert.equal(displayTitle({ meta: { title: ' Glow Worm ' } }), 'Glow Worm')
  assert.equal(displayTitle({ meta: { title: '' } }), 'Untitled cart')
  assert.equal(displayTitle(null), 'Untitled cart')
})
