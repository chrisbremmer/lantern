// Every example cart builds cleanly and runs its demo for a minute with no fault and a
// frame on every tick. The examples are what game makers copy: they must stay sound.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { verifyCart } from '../../src/host/verify.js'

const DIR = fileURLToPath(new URL('../../examples/', import.meta.url))
const carts = readdirSync(DIR).filter((f) => f.endsWith('.lantern')).sort()

/** The examples the game-maker's guide points to; each must exist. */
const KIT = ['motion', 'tilemap', 'pool', 'states', 'text', 'sound', 'palette', 'timers', 'random', 'sprites']

test('every example the guide refers to exists', () => {
  for (const name of KIT) assert.ok(carts.includes(`${name}.lantern`), `examples/${name}.lantern is missing`)
})

for (const file of carts) {
  test(`examples/${file}: builds clean, a minute of its demo has no fault and full frames`, () => {
    const text = readFileSync(DIR + file, 'utf8')
    // hello.lantern predates the library header; the kit examples carry it in full.
    const kit = KIT.includes(file.replace(/\.lantern$/, ''))
    const r = verifyCart(text, { ticks: 3600, minShare: 1, requireHeader: kit })
    assert.deepEqual(r.problems, [])
    assert.deepEqual(r.notes, [], 'notes (a short demo, a busy tick) should not appear for an example')
  })
}
