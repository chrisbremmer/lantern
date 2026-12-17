// Error messages that name the real mistake for two things game makers tripped over
// (notes/issues/game-kiln-breaker.md, game-night-market.md; notes/platform-triage.md).
// The carts are still rejected exactly as docs/spec/06-cart.md says; only the words change.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cartText, errorsOf, oneError, parsed } from './_util.js'

const HINT = /A ";" starts a comment only at the start of a line: move the comment to a line of its own/

test('a trailing "; comment" on a data line is still an error, and the error says why', () => {
  const cases = [
    [['== map ==', '@ 0 0', '0101 ; wall'], 4, 'map'],
    [['== flags ==', '1: 01 ; solid'], 3, 'flags'],
    [['== sprites ==', '# 1 ; block', ...Array(8).fill('11111111')], 3, 'sprites'],
    [['== instruments ==', '0: wave=1 ; lead'], 3, 'instruments'],
    [['== patterns ==', '# 0 speed=4', 'C-4 0 c ; hi'], 4, 'patterns'],
    [['== order ==', '00 -- -- -- ; intro'], 3, 'order'],
    [['== songs ==', '0: start=0 end=0 ; x'], 3, 'songs'],
  ]
  for (const [lines, line, section] of cases) {
    const errors = errorsOf(cartText(...lines))
    const onLine = errors.filter((e) => e.line === line)
    assert.ok(onLine.length >= 1, `${section}: ${JSON.stringify(errors)}`)
    for (const e of onLine) {
      assert.equal(e.section, section)
      assert.match(e.message, HINT, section)
    }
  }
})

test('the hint is only given on lines that have a ";", and whole-line comments stay fine', () => {
  const e = oneError(cartText('== flags ==', '1: 0x1'), 3, 'flags', /two hex digits/)
  assert.doesNotMatch(e.message, HINT)
  parsed(cartText('== flags ==', '; bit 0 solid', '1: 01', '  ; indented comment'))
})

test('a decimal instrument number in a pattern row says how to write it in hex', () => {
  const e = oneError(cartText('== patterns ==', '# 0', 'C-4 12 f'), 4, 'patterns', /the instrument must be one hex digit \(0–f\), found "12"/)
  assert.match(e.message, /instrument 12 is written "c" here/)
  const other = oneError(cartText('== patterns ==', '# 0', 'C-4 16 f'), 4, 'patterns', /one hex digit/)
  assert.doesNotMatch(other.message, /is written/)
})
