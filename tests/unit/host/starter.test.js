import { test } from 'node:test'
import assert from 'node:assert/strict'
import { starterCart, titleFromName } from '../../../src/host/starter.js'
import { runCart } from '../../../src/host/headless.js'
import { buildCart } from '../../../src/cart/build.js'
import { parseCart, serializeCart } from '../../../src/cart/text.js'
import { resolveWatch, readWatch } from '../../../src/host/watch.js'

test('titleFromName', () => {
  assert.equal(titleFromName('glow-worm'), 'Glow Worm')
  assert.equal(titleFromName('glow_worm.lantern'), 'Glow Worm')
  assert.equal(titleFromName('x'), 'X')
  assert.equal(titleFromName('moonBase 2'), 'MoonBase 2')
  assert.equal(titleFromName('---'), 'Untitled')
})

test('the starter cart builds with no warnings', () => {
  const built = buildCart(starterCart({ title: 'Glow Worm', author: 'Me' }))
  assert.equal(built.ok, true, JSON.stringify(built.errors))
  assert.deepEqual(built.warnings, [])
  assert.deepEqual(built.rom.meta, {
    title: 'Glow Worm',
    author: 'Me',
    desc: 'Walk the lantern around with the arrows. Press A to chime.',
  })
  for (const entry of ['init', 'update', 'draw']) assert.notEqual(built.rom.entries[entry], 0xffff, entry)
})

test('the starter cart survives a round trip through the cart format', () => {
  const cart = parseCart(starterCart({ title: 'T' })).cart
  assert.deepEqual(parseCart(serializeCart(cart)).cart, cart)
})

test('the starter cart runs: every tick presents, the player walks and walls stop it', () => {
  const text = starterCart({ title: 'Glow Worm' })
  const r = runCart(text, { ticks: 600, shots: [600], input: '0:RIGHT 200:DOWN+A 400:LEFT+UP 401:LEFT' })
  assert.equal(r.fault, null)
  assert.equal(r.presentedFrames, 600)
  const debug = r.rom.debug
  const value = (name) => readWatch(r.machine.ram, resolveWatch(name, debug), debug)
  // 200 ticks right from x = 92 would be 292; the wall on the right stops the 8-pixel box at 176
  // then down to the floor above the bottom wall, then left to the wall on the left
  assert.equal(value('py'), 112 - 1, 'stopped by the bottom wall, then one step up')
  assert.equal(value('px'), 8, 'stopped by the left wall')
  assert.ok(value('steps') > 200)
  // the screen: title text in colour 6, walls in the corners, floor colour 1 inside
  const front = r.shots.get(600).front
  const at = (x, y) => front[y * 192 + x]
  assert.equal(at(100, 60), 1)
  assert.notEqual(at(0, 0), 1)
  assert.notEqual(at(191, 127), 1)
  let titlePixels = 0
  for (let y = 12; y < 20; y++) for (let x = 0; x < 192; x++) if (at(x, y) === 6) titlePixels++
  assert.ok(titlePixels > 40, `title pixels: ${titlePixels}`)
})

test('the chime plays when A is pressed', () => {
  const text = starterCart()
  const quiet = runCart(text, { ticks: 30 })
  const chimed = runCart(text, { ticks: 30, input: '20:A' })
  const status = (m) => [...m.ram.subarray(0x7160, 0x7180)]
  assert.notDeepEqual(status(chimed.machine), status(quiet.machine))
})

test('odd titles cannot break the cart', () => {
  for (const title of ['Say "hi"', 'back\\slash', 'line\nbreak', 'café ünïcode', '   ', 'x'.repeat(80), '== code ==']) {
    const text = starterCart({ title, author: 'a\nb' })
    const built = buildCart(text)
    assert.equal(built.ok, true, `${JSON.stringify(title)}: ${JSON.stringify(built.errors)}`)
    assert.equal(runCart(built.rom, { ticks: 3 }).fault, null)
    assert.ok(!built.rom.meta.title.includes('\n'))
  }
  assert.equal(buildCart(starterCart()).rom.meta.title, 'Untitled')
})
