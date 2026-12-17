// Review of the studio (notes/review/web-studio-code.md): a cart that builds but has no
// draw() runs to a dark screen, and the status says why.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { buildCart } from '../../../../src/cart/build.js'
import { emptyCart } from '../../../../src/cart/text.js'
import { summarizeBuild } from '../../../../web/views/studio/status.js'

const HELLO = fs.readFileSync(new URL('../../../../games/hello-lantern.lantern', import.meta.url), 'utf8')

function cartWithCode(code) {
  const cart = emptyCart()
  cart.meta.title = 'Test'
  cart.code = code
  return cart
}

test('an empty program builds, and the note says nothing will be drawn', () => {
  for (const code of ['', '// nothing yet\n', 'var x = 1\nfn update() { x += 1 }\n']) {
    const summary = summarizeBuild(buildCart(cartWithCode(code)))
    assert.equal(summary.kind, 'ok', JSON.stringify(code))
    assert.match(summary.note ?? '', /no draw\(\)/)
  }
})

test('a program with draw() has no note', () => {
  assert.equal(summarizeBuild(buildCart(cartWithCode('fn draw() { clear(1) }\n'))).note, null)
  assert.equal(summarizeBuild(buildCart(HELLO)).note, null)
})

test('no note while the cart does not build, or before it is built', () => {
  assert.equal(summarizeBuild(buildCart(cartWithCode('fn update() { nope() }\n'))).note, null)
  assert.equal(summarizeBuild(null).note, null)
})
