import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import {
  TILE,
  ZOOM_LEVELS,
  createView,
  nearestZoom,
  stepZoom,
  withUnit,
  mapSize,
  clampView,
  resizeView,
  panBy,
  zoomAt,
  centerOn,
  scrollIntoView,
  tileAt,
  tileRect,
  visibleTiles,
  visibleFraction,
  screenOf,
  visibleScreens,
  fitZoom,
} from '../../../../web/tools/map/view.js'

const view = (o = {}) => createView({ width: 800, height: 600, zoom: 2, unit: 1, ...o })

describe('zoom levels', () => {
  test('are whole numbers, smallest first', () => {
    assert.ok(ZOOM_LEVELS.every((z) => Number.isInteger(z) && z > 0))
    assert.deepEqual([...ZOOM_LEVELS].sort((a, b) => a - b), [...ZOOM_LEVELS])
  })

  test('nearestZoom snaps, and anything not a number gives 2', () => {
    assert.equal(nearestZoom(5.4), 6)
    assert.equal(nearestZoom(100), 8)
    assert.equal(nearestZoom(0), 1)
    assert.equal(nearestZoom(NaN), 2)
  })

  test('stepZoom moves one level and stops at the ends', () => {
    assert.equal(stepZoom(2, 1), 3)
    assert.equal(stepZoom(4, 1), 6)
    assert.equal(stepZoom(8, 1), 8)
    assert.equal(stepZoom(1, -1), 1)
  })

  test('scale is zoom × unit (device pixels per map pixel) and always whole', () => {
    const v = createView({ width: 100, height: 100, zoom: 3, unit: 2 })
    assert.equal(v.scale, 6)
    assert.equal(createView({ unit: 1.5 }).unit, 2, 'a 1.5× display still gets whole device pixels')
  })
})

describe('clamping', () => {
  test('a map smaller than the viewport is centred', () => {
    const v = createView({ width: 2000, height: 1000, zoom: 1 })
    assert.equal(v.x, -Math.floor((2000 - 1024) / 2))
    assert.equal(v.y, -Math.floor((1000 - 512) / 2))
  })

  test('a larger map can be pulled in by at most four tiles past an edge', () => {
    const v = view()
    const margin = 4 * TILE * v.scale
    assert.equal(panBy(v, -10000, -10000).x, -margin)
    const size = mapSize(v)
    assert.equal(panBy(v, 1e6, 0).x, size.width - v.width + margin)
  })

  test('the margin is never more than a quarter of the viewport', () => {
    const v = createView({ width: 100, height: 100, zoom: 8 })
    assert.equal(clampView({ ...v, x: -1000 }).x, -25)
  })

  test('resizeView keeps the top-left', () => {
    const v = panBy(view(), 100, 50)
    const r = resizeView(v, 700, 500)
    assert.equal(r.x, v.x)
    assert.equal(r.width, 700)
  })
})

describe('positions', () => {
  test('tileAt and tileRect agree', () => {
    const v = panBy(view(), 37, 11)
    const r = tileRect(v, 10, 4)
    assert.deepEqual(tileAt(v, r.x, r.y), { x: 10, y: 4, inside: true })
    assert.deepEqual(tileAt(v, r.x + r.w - 1, r.y + r.h - 1), { x: 10, y: 4, inside: true })
    assert.deepEqual(tileAt(v, r.x + r.w, r.y), { x: 11, y: 4, inside: true })
  })

  test('tileAt off the map says so and still gives the cell numbers', () => {
    const v = panBy(view(), -1000, -1000)
    const t = tileAt(v, 0, 0)
    assert.equal(t.inside, false)
    assert.ok(t.x < 0 && t.y < 0)
  })

  test('zoomAt keeps the map point under the pointer', () => {
    const v = panBy(view(), 300, 200)
    const before = tileAt(v, 400, 300)
    const z = zoomAt(v, 4, 400, 300)
    assert.equal(z.zoom, 4)
    assert.equal(z.scale, 4)
    const after = tileAt(z, 400, 300)
    assert.deepEqual([after.x, after.y], [before.x, before.y])
  })

  test('zoomAt to the same level returns the same view', () => {
    const v = view()
    assert.equal(zoomAt(v, 2), v)
  })

  test('withUnit keeps the middle where it was', () => {
    const v = panBy(view(), 200, 100)
    const w = withUnit(v, 2)
    assert.equal(w.scale, 4)
    assert.equal(w.x, v.x * 2)
    assert.equal(withUnit(v, 1), v)
  })

  test('centerOn puts a cell in the middle', () => {
    const v = centerOn(view(), 64, 32)
    const middle = tileAt(v, v.width / 2, v.height / 2)
    assert.deepEqual([middle.x, middle.y], [64, 32])
  })

  test('centerOn with inside stops at the map edge', () => {
    const v = view()
    assert.equal(centerOn(v, 0, 0).x < 0, true, 'without: the margin shows')
    const c = centerOn(v, 0, 0, 1, 1, { inside: true })
    assert.deepEqual([c.x, c.y], [0, 0])
    const end = centerOn(v, 127, 63, 1, 1, { inside: true })
    assert.deepEqual([end.x, end.y], [2048 - 800, 1024 - 600])
    const small = createView({ width: 4000, height: 4000, zoom: 1 })
    assert.equal(centerOn(small, 0, 0, 1, 1, { inside: true }).x, small.x, 'a map smaller than the view stays centred')
  })

  test('scrollIntoView moves as little as needed', () => {
    const v = view()
    const same = scrollIntoView(v, 1, 1)
    assert.deepEqual([same.x, same.y], [v.x, v.y], 'already visible: no scroll')
    const far = scrollIntoView(v, 100, 0)
    const r = tileRect(far, 100, 0)
    assert.equal(r.x + r.w, far.width, 'the cell is at the right edge')
  })
})

describe('what is visible', () => {
  test('visibleTiles covers the viewport and is clipped to the map', () => {
    const v = view()
    const t = visibleTiles(v)
    assert.deepEqual(t, { x0: 0, y0: 0, x1: Math.ceil(800 / 16), y1: Math.ceil(600 / 16) })
    const panned = panBy(v, 8, 8)
    assert.equal(visibleTiles(panned).x1, Math.ceil((panned.x + 800) / 16))
    const small = createView({ width: 4000, height: 4000, zoom: 1 })
    assert.deepEqual(visibleTiles(small), { x0: 0, y0: 0, x1: 128, y1: 64 })
  })

  test('visibleTiles is empty for a viewport with no size', () => {
    const t = visibleTiles(createView({ width: 0, height: 0 }))
    assert.ok(t.x1 <= t.x0)
  })

  test('visibleFraction is the part of the map shown, as fractions', () => {
    const f = visibleFraction(view())
    assert.equal(f.x, 0)
    assert.equal(f.w, 800 / 2048)
    assert.equal(f.h, 600 / 1024)
  })

  test('screenOf: 24 × 16 cells per screen', () => {
    assert.deepEqual(screenOf(0, 0), { sx: 0, sy: 0, cx: 0, cy: 0 })
    assert.deepEqual(screenOf(25, 17), { sx: 1, sy: 1, cx: 1, cy: 1 })
    assert.deepEqual(screenOf(127, 63), { sx: 5, sy: 3, cx: 7, cy: 15 })
  })

  test('visibleScreens lists the screens in view', () => {
    const screens = visibleScreens(view())
    // 800 × 600 at 16 px per cell: cells 0–49 by 0–37 → screens 0–2 by 0–2.
    assert.equal(screens.length, 9)
    assert.deepEqual(screens[0], { sx: 0, sy: 0, x: 0, y: 0 })
    assert.deepEqual(screens[screens.length - 1], { sx: 2, sy: 2, x: 48, y: 32 })
  })

  test('fitZoom is the largest level at which a block fits', () => {
    assert.equal(fitZoom(createView({ width: 2100, height: 1100 })), 2)
    assert.equal(fitZoom(createView({ width: 500, height: 500 })), 1)
    assert.equal(fitZoom(createView({ width: 500, height: 500 }), 24, 16), 2)
  })
})
