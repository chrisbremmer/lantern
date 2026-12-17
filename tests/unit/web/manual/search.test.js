// The manual's search.

import test from 'node:test'
import assert from 'node:assert/strict'
import { manual } from './helpers.js'
import { buildIndex, search, snippetOf, wordsOf } from '../../../../web/views/manual/search.js'

const book = manual()
const index = buildIndex(book)
const top = (query) => search(index, query)[0]
const routes = (query, n = 5) => search(index, query).slice(0, n).map((r) => r.route)

test('the index covers every section of every page', () => {
  const sections = book.pages.reduce((sum, page) => sum + page.sections.length, 0)
  assert.equal(index.length, sections)
  for (const doc of index) assert.ok(book.resolve(doc.route), `the result ${doc.route} can be opened`)
})

test('the name of a built-in finds its entry first', () => {
  for (const entry of book.reference.entries) {
    const first = top(entry.name)
    assert.ok(first, `"${entry.name}" finds something`)
    assert.equal(first.route, entry.anchor, `"${entry.name}" finds its own entry first, not ${first.route}`)
    assert.equal(first.kind, 'entry')
  }
})

test('plain words find the page a beginner needs', () => {
  assert.ok(routes('tutorial').includes('tutorial'))
  assert.ok(routes('palette', 6).some((r) => r === 'fn-palette'))
  assert.ok(routes('palette', 6).some((r) => r.startsWith('screen')))
  assert.ok(routes('memory map').some((r) => r.startsWith('memory')))
  assert.ok(routes('loops').includes('wick-loops'))
  assert.ok(routes('struct', 6).includes('wick-structs'))
  assert.ok(routes('cheat').includes('cheatsheet'))
  assert.ok(routes('instrument', 6).some((r) => r.startsWith('sound')))
  assert.ok(routes('E_TYPE', 6).some((r) => r.startsWith('errors')))
  assert.ok(routes('random', 8).includes('fn-rnd'))
  assert.ok(routes('transparent', 6).includes('fn-key'))
  assert.ok(routes('save', 3).includes('fn-save'))
  assert.ok(routes('cart format').includes('cart'))
})

test('several words must all be there; a prefix is enough', () => {
  const both = search(index, 'sprite flip')
  assert.ok(both.length > 0)
  assert.equal(both[0].route, 'fn-sprite')
  assert.ok(search(index, 'spri').some((r) => r.route === 'fn-sprite'), 'a prefix matches')
  assert.deepEqual(search(index, 'sprite zzzqqq'), [])
  assert.deepEqual(search(index, 'zzzqqq'), [])
})

test('an empty query gives nothing, punctuation and case do not matter', () => {
  assert.deepEqual(search(index, ''), [])
  assert.deepEqual(search(index, '   ?! '), [])
  assert.equal(top('TILE_SET').route, 'fn-tile-set')
  assert.equal(top('tile_set(').route, 'fn-tile-set')
  assert.equal(top('btn_a').route, 'const-btn-a')
  assert.ok(search(index, 'tile set').some((r) => r.route === 'fn-tile-set'), '"tile set" finds tile_set')
})

test('results are limited, sorted, and say where they are', () => {
  const results = search(index, 'the', 10)
  assert.equal(results.length, 10)
  for (let i = 1; i < results.length; i++) assert.ok(results[i - 1].score >= results[i].score)
  const first = top('clamp')
  assert.equal(first.pageTitle, 'Math functions')
  assert.equal(first.title, 'clamp')
  assert.ok(first.snippet.length > 0)
})

test('the snippet shows the match and marks it', () => {
  const first = top('transparent')
  const hit = first.snippet.filter((part) => part.hit).map((part) => part.text.toLowerCase())
  assert.ok(hit.includes('transparent'), `the snippet marks the word (got ${JSON.stringify(first.snippet)})`)
  const text = first.snippet.map((part) => part.text).join('')
  assert.ok(text.length <= 130, 'a snippet is short')
  const doc = { text: 'x '.repeat(100) + 'needle in the hay ' + 'y '.repeat(100), lowerText: '' }
  const parts = snippetOf(doc, ['needle'])
  assert.equal(parts[0].text, '… ')
  assert.equal(parts[parts.length - 1].text, ' …')
  assert.ok(parts.some((p) => p.hit && p.text === 'needle'))
  // No match in the text (the match was in the title): the start of the text is shown.
  assert.equal(snippetOf({ text: 'plain words here', lowerText: '' }, ['zzz']).map((p) => p.text).join(''), 'plain words here')
})

test('wordsOf splits like a reader would', () => {
  assert.deepEqual(wordsOf('tile_set(mx, 3)'), ['tile_set', 'tile', 'set', 'mx', '3'])
  assert.deepEqual(wordsOf('Hello, WORLD!'), ['hello', 'world'])
})
