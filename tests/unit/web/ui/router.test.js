import test from 'node:test'
import assert from 'node:assert/strict'
import { parseRoute, formatRoute, isSlug, isReservedName, slugify, sameRoute, routeTitle, VIEWS, RESERVED_NAMES } from '../../../../web/lib/router.js'

const shape = (route) => ({ view: route.view, slug: route.slug, page: route.page, hash: route.hash, fallback: route.fallback })
const play = (route) => ({ view: route.view, slug: route.slug, hash: route.hash, fallback: route.fallback, missing: route.missing })

test('no hash and #about are the about page, the landing page', () => {
  for (const hash of ['', '#', '#about', 'about', null, undefined]) {
    assert.deepEqual(shape(parseRoute(hash)), { view: 'about', slug: null, page: null, hash: '#about', fallback: false }, `hash ${JSON.stringify(hash)}`)
  }
})

test('#library is the library', () => {
  for (const hash of ['#library', 'library']) {
    assert.deepEqual(shape(parseRoute(hash)), { view: 'library', slug: null, page: null, hash: '#library', fallback: false }, `hash ${JSON.stringify(hash)}`)
  }
})

test('the routes of 08-web.md §3', () => {
  assert.deepEqual(shape(parseRoute('#play')), { view: 'play', slug: null, page: null, hash: '#play', fallback: false })
  assert.deepEqual(shape(parseRoute('#play-glow-worm')), { view: 'play', slug: 'glow-worm', page: null, hash: '#play-glow-worm', fallback: false })
  assert.deepEqual(shape(parseRoute('#studio')), { view: 'studio', slug: null, page: null, hash: '#studio', fallback: false })
  assert.deepEqual(shape(parseRoute('#studio-glow-worm')), { view: 'studio', slug: 'glow-worm', page: null, hash: '#studio-glow-worm', fallback: false })
  assert.deepEqual(shape(parseRoute('#manual')), { view: 'manual', slug: null, page: null, hash: '#manual', fallback: false })
  assert.deepEqual(shape(parseRoute('#manual-wick-language')), { view: 'manual', slug: null, page: 'wick-language', hash: '#manual-wick-language', fallback: false })
  assert.deepEqual(shape(parseRoute('#kit')), { view: 'kit', slug: null, page: null, hash: '#kit', fallback: false })
})

test('slugs may hold digits and several hyphens', () => {
  assert.equal(parseRoute('#play-2048').slug, '2048')
  assert.equal(parseRoute('#play-a-b-c-9').slug, 'a-b-c-9')
  assert.equal(parseRoute('#play-a--b').slug, 'a--b')
})

test('unknown and malformed hashes fall back to the library', () => {
  const bad = [
    '#nope',
    '#Library',
    '#studio-',
    '#studio-glow_worm',
    '#studio--x',
    '#manual-',
    '#kit-extra',
    '#library-x',
    '#/play',
    '#play/glow',
    '#play?x=1',
    '#a=b',
    '#play glow',
    '#studio-glöw',
    '#-',
    '#' + 'studio-' + 'a'.repeat(65),
  ]
  for (const hash of bad) {
    const route = parseRoute(hash)
    assert.equal(route.view, 'library', hash)
    assert.equal(route.fallback, true, hash)
    assert.equal(route.hash, '#library', hash)
  }
})

test('a slug in the wrong case is looked up in lower case', () => {
  assert.deepEqual(play(parseRoute('#play-HELLO-LANTERN')), { view: 'play', slug: 'hello-lantern', hash: '#play-hello-lantern', fallback: false, missing: false })
  assert.deepEqual(play(parseRoute('#play-Glow-Worm2')), { view: 'play', slug: 'glow-worm2', hash: '#play-glow-worm2', fallback: false, missing: false })
  assert.deepEqual(play(parseRoute('#studio-Glow-Worm')), { view: 'studio', slug: 'glow-worm', hash: '#studio-glow-worm', fallback: false, missing: false })
  // Manual pages are not slugs of games: their case is left alone (and so not a page).
  assert.equal(parseRoute('#manual-Wick').fallback, true)
  // The view name itself is not folded.
  assert.equal(parseRoute('#PLAY-glow-worm').fallback, true)
})

test('#play-<anything that cannot be a game> is the player on a missing cart, not the library', () => {
  // The player looks the slug up, finds nothing and shows its "No cart in the slot" card,
  // as it does for #play-no-such-game.
  assert.deepEqual(play(parseRoute('#play-no-such-game')), { view: 'play', slug: 'no-such-game', hash: '#play-no-such-game', fallback: false, missing: false })
  assert.deepEqual(play(parseRoute('#play-')), { view: 'play', slug: '-', hash: '#play-', fallback: false, missing: true })
  assert.deepEqual(play(parseRoute('play-')), { view: 'play', slug: '-', hash: '#play-', fallback: false, missing: true })
  assert.deepEqual(play(parseRoute('#play-glow_worm')), { view: 'play', slug: 'glow_worm', hash: '#play-glow_worm', fallback: false, missing: true })
  assert.deepEqual(play(parseRoute('#play--x')), { view: 'play', slug: '-x', hash: '#play--x', fallback: false, missing: true })
  assert.equal(parseRoute('#play-gl%C3%B6w').slug, 'glöw')
  assert.equal(parseRoute('#play-%E0%A4%A').slug, '%E0%A4%A')
  assert.equal(parseRoute('#play-' + 'a'.repeat(65)).missing, true)
  assert.equal(parseRoute('#play-' + 'a'.repeat(200)).slug.length, 80)
  for (const hash of ['#play-', '#play-a_b', '#play--x', '#play-x y']) {
    const route = parseRoute(hash)
    assert.equal(isSlug(route.slug), false, `${hash}: the slug of a missing game is never a real slug`)
    assert.ok(route.slug.length > 0, `${hash}: and never empty, which would mean the workspace cart`)
    assert.equal(routeTitle(route), 'No such game', hash)
  }
  for (const hash of ['#play', '#play-glow-worm', '#library', '#nope']) assert.equal(parseRoute(hash).missing, false, hash)
})

test('names the hosting page reserves are never routes', () => {
  for (const name of [...RESERVED_NAMES, 'comment-12', 'comment-']) {
    assert.equal(isReservedName(name), true, name)
    assert.equal(parseRoute('#' + name).fallback, true, name)
  }
  assert.equal(isReservedName('manual-settings'), false)
  assert.equal(parseRoute('#manual-settings').page, 'settings')
  for (const view of VIEWS) assert.equal(isReservedName(view), false)
})

test('parseRoute never throws', () => {
  for (const value of [42, {}, [], '#%E0%A4%A', '#\u0000', '####']) {
    // Not a string is no hash at all (the about page); a malformed one falls back to the library.
    assert.ok(['about', 'library'].includes(parseRoute(/** @type {any} */ (value)).view), String(value))
  }
})

test('formatRoute is the inverse of parseRoute', () => {
  for (const hash of ['#library', '#play', '#play-glow-worm', '#studio', '#studio-x1', '#manual', '#manual-cheat-sheet', '#kit']) {
    assert.equal(formatRoute(parseRoute(hash)), hash)
  }
  assert.equal(formatRoute({ view: 'play', slug: 'glow-worm' }), '#play-glow-worm')
  assert.equal(formatRoute({ view: 'manual', page: 'wick' }), '#manual-wick')
  assert.equal(formatRoute({ view: 'library', slug: 'ignored' }), '#library')
  assert.equal(formatRoute({ view: 'play', slug: '' }), '#play')
})

test('formatRoute refuses what could not be parsed back', () => {
  assert.throws(() => formatRoute({ view: 'settings' }), /no view called "settings"/)
  assert.throws(() => formatRoute({ view: 'play', slug: 'Glow Worm' }), /lower-case letters, digits and hyphens/)
  assert.throws(() => formatRoute({ view: 'manual', page: 'a/b' }), /cannot be part of a route/)
})

test('isSlug', () => {
  for (const good of ['a', 'glow-worm', '2048', 'a1-b2', 'x--y']) assert.equal(isSlug(good), true, good)
  for (const bad of ['', '-a', 'A', 'a b', 'a_b', 'é', 'a/b', 'a'.repeat(65), null, 7]) assert.equal(isSlug(bad), false, String(bad))
})

test('slugify makes slugs', () => {
  assert.equal(slugify('Glow Worm!'), 'glow-worm')
  assert.equal(slugify('  --Hello,   World--  '), 'hello-world')
  assert.equal(slugify('ÉTÉ 2'), 't-2')
  assert.equal(slugify('!!!'), '')
  assert.equal(isSlug(slugify('x'.repeat(200) + ' y')), true)
  assert.ok(slugify('x'.repeat(63) + ' yz').length <= 64)
  assert.equal(slugify('x'.repeat(63) + ' yz').endsWith('-'), false)
})

test('sameRoute and routeTitle', () => {
  assert.equal(sameRoute(parseRoute('#play-a'), parseRoute('play-a')), true)
  assert.equal(sameRoute(parseRoute('#play-a'), parseRoute('#play-b')), false)
  assert.equal(sameRoute(null, parseRoute('#play')), false)
  assert.equal(routeTitle(parseRoute('')), 'Library')
  assert.equal(routeTitle(parseRoute('#play-glow-worm')), 'Play Glow Worm')
  assert.equal(routeTitle(parseRoute('#play')), 'Play')
  assert.equal(routeTitle(parseRoute('#studio-glow-worm')), 'Studio: Glow Worm')
  assert.equal(routeTitle(parseRoute('#manual-cheat-sheet')), 'Manual: Cheat Sheet')
  assert.equal(routeTitle(parseRoute('#kit')), 'Component kit')
})

test('routes are frozen', () => {
  const route = parseRoute('#play-a')
  assert.throws(() => {
    'use strict'
    route.view = 'studio'
  })
})
