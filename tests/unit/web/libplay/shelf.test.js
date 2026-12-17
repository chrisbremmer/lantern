// The shelf's layout arithmetic and the wording on cards.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shelfLayout, posterScales, shelfCount, byline, brokenCard, faultNote, CART_SIDE, GAP_MIN, GAP_MAX, GAP_FULL_MAX, POSTER_W } from '../../../../web/views/library/shelf.js'

test('poster scales are whole numbers of device pixels between 1x and 2x', () => {
  assert.deepEqual(posterScales(1), [1, 2])
  assert.deepEqual(posterScales(2), [1, 1.5, 2])
  assert.deepEqual(posterScales(3).map((s) => Math.round(s * 3)), [3, 4, 5, 6])
  for (const dpr of [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.625, 3, 4]) {
    const scales = posterScales(dpr)
    assert.ok(scales.length > 0, `dpr ${dpr} has a scale`)
    for (const scale of scales) {
      const device = scale * dpr
      assert.ok(Math.abs(device - Math.round(device)) < 1e-9, `dpr ${dpr}: ${scale} is ${device} device pixels`)
      assert.ok(scale >= 1 - 1e-9, `dpr ${dpr}: ${scale} is at least 1x`)
    }
  }
  assert.deepEqual(posterScales(NaN), [1, 2], 'a nonsense ratio counts as 1')
  assert.deepEqual(posterScales(0.25), [4], 'zoomed far out: one device pixel per console pixel')
})

test('a desktop shelf: big cartridges for a small library, three or more in a row for a large one', () => {
  // 1280 px window: the page is 1120 wide with 24 px of padding on each side.
  const one = shelfLayout({ width: 1072, dpr: 1, cards: 2 })
  assert.equal(one.scale, 2)
  assert.equal(one.columns, 2)
  assert.equal(one.cardWidth, 384 + CART_SIDE * 2)
  assert.equal(one.gap, GAP_MAX)

  const many = shelfLayout({ width: 1072, dpr: 1, cards: 18 })
  assert.equal(many.scale, 1)
  assert.equal(many.columns, 4)
  assert.ok(many.gap >= GAP_MIN && many.gap <= GAP_FULL_MAX)
  assert.equal(many.columns * many.cardWidth + (many.columns - 1) * many.gap, 1072, 'a shelf of several rows reaches both edges')

  const retina = shelfLayout({ width: 1072, dpr: 2, cards: 18 })
  assert.equal(retina.scale, 1.5)
  assert.equal(retina.columns, 3)
  assert.equal(retina.posterW, 288)
  assert.equal(retina.posterH, 192)
})

test('a phone shelf is one column of the largest cartridge that fits', () => {
  const phone = shelfLayout({ width: 358, dpr: 2, cards: 18 })
  assert.equal(phone.columns, 1)
  assert.equal(phone.scale, 1.5)
  assert.ok(phone.cardWidth <= 358)
  const phone3 = shelfLayout({ width: 358, dpr: 3, cards: 2 })
  assert.equal(phone3.columns, 1)
  assert.ok(phone3.cardWidth <= 358)
  assert.ok(Math.abs(phone3.scale * 3 - Math.round(phone3.scale * 3)) < 1e-9)
})

test('the layout never divides by zero or returns nonsense', () => {
  for (const width of [0, -5, NaN, 50, 219, 220, 221, 5000]) {
    for (const dpr of [1, 1.5, 2, 3]) {
      for (const cards of [0, 1, 2, 3, 40]) {
        const layout = shelfLayout({ width, dpr, cards })
        assert.ok(layout.columns >= 1, `columns for ${width}/${dpr}/${cards}`)
        assert.ok(layout.scale >= 1 && layout.scale <= 2, `scale for ${width}/${dpr}/${cards}`)
        assert.equal(layout.cardWidth, Math.round(POSTER_W * layout.scale) + CART_SIDE * 2)
        assert.ok(layout.gap >= GAP_MIN && layout.gap <= (cards > layout.columns ? GAP_FULL_MAX : GAP_MAX))
        assert.ok(Number.isInteger(layout.titleWrap) && layout.titleWrap >= 8)
        if (width >= layout.cardWidth) {
          assert.ok(layout.columns * layout.cardWidth + (layout.columns - 1) * layout.gap <= width, `the row fits in ${width}`)
        }
      }
    }
  }
})

test('titles wrap to what fits on the label', () => {
  assert.equal(shelfLayout({ width: 1072, dpr: 1, cards: 18 }).titleWrap, 16)
  assert.equal(shelfLayout({ width: 1072, dpr: 1, cards: 2 }).titleWrap, 32)
})

test('wording', () => {
  assert.equal(shelfCount(0), 'No games yet')
  assert.equal(shelfCount(1), '1 game')
  assert.equal(shelfCount(17), '17 games')
  assert.equal(byline({ author: ' Ada ' }), 'by Ada')
  assert.equal(byline({ author: '' }), '')
  assert.equal(byline({}), '')
  assert.equal(faultNote(null, 3), '')
  assert.equal(faultNote({ name: 'DIV_ZERO' }, 1), 'Stops with DIV_ZERO after 1 tick.')
  assert.equal(faultNote({ name: 'BOUNDS' }, 90), 'Stops with BOUNDS after 90 ticks.')
})

test('a broken cartridge says what is wrong and what can be done', () => {
  const compile = brokenCard({ stage: 'compile', message: 'Glow Worm has an error on code line 3: x is not defined', text: 'lantern cart v1' })
  assert.equal(compile.heading, 'DOES NOT BUILD')
  assert.match(compile.text, /code line 3/)
  assert.equal(compile.canOpen, true)
  assert.equal(compile.canRetry, false)

  const fetch = brokenCard({ stage: 'fetch', message: 'Glow Worm could not be loaded (the server answered 404).' })
  assert.equal(fetch.canRetry, true)
  assert.equal(fetch.canOpen, false)

  assert.equal(brokenCard({ stage: 'cart', message: 'bad', text: 'x' }).canOpen, true)
  assert.equal(brokenCard({ stage: 'cart', message: 'bad' }).canOpen, false)
  assert.equal(brokenCard({ stage: 'boot', message: 'm' }).heading, 'DOES NOT START')
  assert.ok(brokenCard({}).text.length > 0, 'there is always a sentence')
  assert.ok(brokenCard(null).text.length > 0)
  for (const stage of ['index', 'fetch', 'cart', 'compile', 'boot', undefined]) {
    assert.ok(brokenCard({ stage }).heading.length <= 16, 'the heading fits a 1x poster in the console font')
  }
})
