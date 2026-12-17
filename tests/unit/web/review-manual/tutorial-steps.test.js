// The tutorial is followed from a "New cart" (web/lib/workspace/starter.js). These
// tests check that its instructions still work on that cart when they are carried out
// literally, so that a change to the starter or to the cart format cannot quietly turn
// a step into a dead end. Found in the manual review (notes/review/web-manual.md).

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { newCartText } from '../../../../web/lib/workspace/starter.js'
import { parseCart, SECTION_NAMES } from '../../../../src/cart/text.js'

const read = (file) => fs.readFileSync(new URL(`../../../../web/manual/${file}`, import.meta.url), 'utf8')
const tutorial = read('pages/tutorial.md')
const listings = [...tutorial.matchAll(/```lantern\n([\s\S]*?)```/g)].map((m) => m[1])
const soundListing = listings.find((text) => text.includes('== instruments =='))

/** One 8 × 8 sprite of a parsed cart, as rows of '.' and hex digits. */
function spriteRows(cart, n) {
  const rows = []
  for (let y = 0; y < 8; y++) {
    let row = ''
    for (let x = 0; x < 8; x++) {
      const px = (n % 16) * 8 + x
      const py = Math.floor(n / 16) * 8 + y
      const v = (cart.sprites[py * 64 + (px >> 1)] >> (px & 1 ? 4 : 0)) & 15
      row += v === 0 ? '.' : v.toString(16)
    }
    rows.push(row)
  }
  return rows
}

test('step 7: the sound listing goes in place of the new cart\'s own sound sections, and that loads', () => {
  assert.ok(soundListing, 'the tutorial has a listing with the sound sections')
  const exported = newCartText({ title: 'Untitled' })
  const at = exported.indexOf('== instruments ==')
  assert.ok(at > 0, 'the new cart has sound sections of its own')

  // Pasting the listing after them is what the old wording invited: it cannot load.
  const appended = parseCart(exported.replace(/\n*$/, '\n') + soundListing)
  assert.equal(appended.ok, false, 'a second copy of a section is refused')

  // What the tutorial says now: select from "== instruments ==" to the end, type the listing.
  const replaced = parseCart(exported.slice(0, at) + soundListing)
  assert.equal(replaced.ok, true, JSON.stringify(replaced.errors))
  const step7 = parseCart(read('tutorial/step-7.lantern'))
  assert.equal(step7.ok, true)
  assert.deepEqual([...replaced.cart.audio], [...step7.cart.audio], 'the result has exactly the sounds of step 7')
})

test('step 7: "from == instruments == to the end" holds only sound sections', () => {
  const sound = SECTION_NAMES.slice(SECTION_NAMES.indexOf('instruments'))
  assert.deepEqual(sound, ['instruments', 'patterns', 'order', 'songs'])
  assert.match(tutorial, /select everything from the line `== instruments ==` to the end/)
  assert.match(tutorial, /\*\*replace\*\* the cart's own/)
})

test('steps 2 and 4: the tutorial says to clear the sprites the new cart already has', () => {
  const starter = parseCart(newCartText()).cart
  const blank = Array(8).fill('........')
  // If the starter ever stops using sprites 1 and 2, this advice can go.
  assert.notDeepEqual(spriteRows(starter, 1), blank, 'the new cart has a picture in sprite 1')
  assert.notDeepEqual(spriteRows(starter, 2), blank, 'the new cart has a picture in sprite 2')
  assert.match(tutorial, /keeps a lantern there: press the bin button/)
  assert.match(tutorial, /clear the brick the new cart\s+keeps there/)
})

test('the jar and firefly listings are the sprites of the step carts', () => {
  const jar = listings[0].split('\n').filter((line) => /^[.0-9a-f]{8}$/.test(line))
  const fly = listings[1].split('\n').filter((line) => /^[.0-9a-f]{8}$/.test(line))
  const step4 = parseCart(read('tutorial/step-4.lantern')).cart
  assert.deepEqual(jar, spriteRows(step4, 1))
  assert.deepEqual(fly, spriteRows(step4, 2))
})

test('"Make it yours": the tutorial warns that the new cart\'s map is built from tile 2, the firefly', () => {
  const starter = parseCart(newCartText()).cart
  // If the starter's map stops using tile 2, this warning can go.
  assert.ok(starter.map.includes(2), 'the new cart\'s map uses tile 2')
  assert.match(tutorial, /built from tile 2, which is now your firefly/)
})
