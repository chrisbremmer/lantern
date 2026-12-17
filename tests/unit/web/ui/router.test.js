import test from 'node:test'
import assert from 'node:assert/strict'
import { parseRoute, formatRoute, isSlug, isReservedName, slugify, sameRoute, routeTitle, VIEWS, RESERVED_NAMES } from '../../../../web/lib/router.js'

const shape = (route) => ({ view: route.view, slug: route.slug, page: route.page, hash: route.hash, fallback: route.fallback })

test('no hash and #library are the library', () => {
  for (const hash of ['', '#', '#library', 'library', null, undefined]) {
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
    '#play-',
    '#play-Glow',
    '#play-glow_worm',
    '#play--x',
    '#studio-',
    '#manual-',
    '#kit-extra',
    '#library-x',
    '#/play',
    '#play/glow',
    '#play?x=1',
    '#a=b',
    '#play glow',
    '#play-glöw',
    '#-',
    '#' + 'play-' + 'a'.repeat(65),
  ]
  for (const hash of bad) {
    const route = parseRoute(hash)
    assert.equal(route.view, 'library', hash)
    assert.equal(route.fallback, true, hash)
    assert.equal(route.hash, '#library', hash)
  }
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
    assert.equal(parseRoute(/** @type {any} */ (value)).view, 'library')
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
