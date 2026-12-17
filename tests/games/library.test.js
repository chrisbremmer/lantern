// The launch library: every games/*.lantern must meet the bar of docs/games/brief.md
// that a program can check. New carts are picked up automatically.
//
// For one cart, the same checks with a readable report: lantern verify games/<slug>.lantern
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildCart } from '../../src/cart/build.js'
import { verifyCart, REQUIRED_HEADER, HARMLESS_WARNINGS } from '../../src/host/verify.js'

const GAMES = fileURLToPath(new URL('../../games/', import.meta.url))
const carts = readdirSync(GAMES).filter((f) => f.endsWith('.lantern')).sort()

test('the games folder has at least one cart', () => {
  assert.ok(carts.length > 0, `no .lantern files in ${GAMES}`)
})

for (const file of carts) {
  describe(`games/${file}`, () => {
    const text = readFileSync(GAMES + file, 'utf8')
    const built = buildCart(text)

    test('parses and builds without warnings that matter', () => {
      assert.ok(built.ok, `build errors:\n${(built.errors ?? []).map((e) => `  line ${e.cartLine ?? e.line}: ${e.code} ${e.message}`).join('\n')}`)
      const serious = built.warnings.filter((w) => !HARMLESS_WARNINGS.includes(w.code))
      assert.deepEqual(serious.map((w) => `line ${w.cartLine ?? w.line}: ${w.code} ${w.message}`), [])
    })

    test('the header has title, author, desc, genre, poster and demo', () => {
      assert.ok(built.ok, 'the cart must build first')
      const missing = REQUIRED_HEADER.filter((k) => !String(built.cart.meta[k] ?? '').trim())
      assert.deepEqual(missing, [], `missing header keys: ${missing.join(', ')}`)
      assert.match(String(built.cart.meta.poster).trim(), /^[1-9]\d*$/, 'poster must be a tick number ≥ 1')
    })

    test('3,600 ticks with the demo: no fault, frames on ≥ 99% of ticks, poster not blank, two runs identical', () => {
      assert.ok(built.ok, 'the cart must build first')
      const r = verifyCart(text, { ticks: 3600 })
      assert.deepEqual(r.problems, [], `lantern verify games/${file} reports problems`)
      assert.equal(r.run.fault, null)
      assert.ok(r.run.presented >= Math.ceil(r.run.ticks * 0.99), `${r.run.presented} of ${r.run.ticks} ticks presented`)
      assert.ok(r.run.posterColours >= 2, 'the poster frame is blank')
      assert.equal(r.run.deterministic, true)
    })
  })
}
