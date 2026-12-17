import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_POSTER_TICK,
  MAX_POSTER_TICK,
  isSlug,
  slugFromFile,
  parsePosterTick,
  entryFromCart,
  normalizeEntry,
  sortEntries,
  formatIndex,
} from '../../../../web/lib/library/entry.js'

const META = { title: 'Glow Worm', author: 'Lantern Team', desc: 'Eat the fireflies.', genre: 'Arcade', poster: '240', demo: '0:- 30:RIGHT 90:RIGHT+A' }

test('slugs are lower-case letters, digits and single hyphens', () => {
  for (const good of ['a', 'glow-worm', 'x2', '2048', 'moon-base-9']) assert.equal(isSlug(good), true, good)
  for (const bad of ['', 'Glow', 'glow_worm', 'glow worm', '-glow', 'glow-', 'glow--worm', 'glow.worm', 'é', 'a/b', '#a', 5, null, undefined, 'a'.repeat(65)]) {
    assert.equal(isSlug(bad), false, String(bad))
  }
})

test('the slug is the cart file name without its extension', () => {
  assert.equal(slugFromFile('glow-worm.lantern'), 'glow-worm')
  assert.equal(slugFromFile('x.lantern'), 'x')
  for (const bad of ['Glow.lantern', 'glow worm.lantern', 'glow.txt', 'glow', '.lantern', 'glow.lantern.bak', 'sub/glow.lantern']) {
    assert.equal(slugFromFile(bad), null, bad)
  }
})

test('a poster tick is a whole number of ticks', () => {
  assert.equal(parsePosterTick('240'), 240)
  assert.equal(parsePosterTick('0'), 0)
  assert.equal(parsePosterTick(' 60 '), 60)
  for (const bad of ['', '-1', '2.5', 'soon', '1e3', '0x10', '12345678', undefined]) assert.equal(parsePosterTick(bad), null, String(bad))
})

test('an entry is made from the file name and the header', () => {
  assert.deepEqual(entryFromCart('glow-worm.lantern', META), {
    entry: {
      slug: 'glow-worm',
      file: 'glow-worm.lantern',
      title: 'Glow Worm',
      author: 'Lantern Team',
      desc: 'Eat the fireflies.',
      genre: 'Arcade',
      poster: 240,
      demo: '0:- 30:RIGHT 90:RIGHT+A',
    },
    errors: [],
    warnings: [],
  })
})

test('a header without the extra keys gets the defaults, with warnings for what is worth adding', () => {
  const { entry, errors, warnings } = entryFromCart('plain.lantern', { title: 'Plain', author: '', desc: '' })
  assert.deepEqual(errors, [])
  assert.deepEqual(entry, { slug: 'plain', file: 'plain.lantern', title: 'Plain', author: '', desc: '', genre: '', poster: DEFAULT_POSTER_TICK, demo: '' })
  assert.equal(DEFAULT_POSTER_TICK, 120)
  assert.equal(warnings.length, 3)
  assert.match(warnings.join('\n'), /no author/)
  assert.match(warnings.join('\n'), /no desc/)
  assert.match(warnings.join('\n'), /no genre/)
})

test('keys the index does not know are left out', () => {
  const { entry } = entryFromCart('glow-worm.lantern', { ...META, version: '3', players: '2' })
  assert.deepEqual(Object.keys(entry), ['slug', 'file', 'title', 'author', 'desc', 'genre', 'poster', 'demo'])
})

test('a cart that cannot be listed says why, in words', () => {
  const noTitle = entryFromCart('glow-worm.lantern', { ...META, title: '  ' })
  assert.equal(noTitle.entry, null)
  assert.match(noTitle.errors[0], /no title.*title: /)

  const badName = entryFromCart('Glow Worm.lantern', META)
  assert.equal(badName.entry, null)
  assert.match(badName.errors[0], /"Glow Worm\.lantern" cannot be used as a slug.*lower-case/)

  const badPoster = entryFromCart('glow-worm.lantern', { ...META, poster: 'two seconds in' })
  assert.equal(badPoster.entry, null)
  assert.match(badPoster.errors[0], /poster is "two seconds in".*whole number of ticks/)

  const all = entryFromCart('Bad_Name.lantern', { poster: '-5' })
  assert.equal(all.errors.length, 3, 'every problem is reported at once')
})

test('a poster tick later than one minute is refused, because every tick before it has to be run', () => {
  assert.equal(MAX_POSTER_TICK, 3600)
  const last = entryFromCart('glow-worm.lantern', { ...META, poster: '3600' })
  assert.deepEqual(last.errors, [])
  assert.equal(last.entry.poster, 3600)
  const late = entryFromCart('glow-worm.lantern', { ...META, poster: '3601' })
  assert.equal(late.entry, null)
  assert.match(late.errors[0], /poster is tick 3601, but the latest allowed is 3600/)
  assert.equal(entryFromCart('glow-worm.lantern', { ...META, poster: '9999999' }).entry, null)
})

test('normalizeEntry fills in what an index entry leaves out', () => {
  assert.deepEqual(normalizeEntry({ slug: 'glow-worm' }), {
    entry: { slug: 'glow-worm', file: 'glow-worm.lantern', title: 'glow-worm', author: '', desc: '', genre: '', poster: 120, demo: '' },
    problem: null,
  })
  const full = { slug: 'glow-worm', file: 'glow-worm.lantern', title: 'Glow Worm', author: 'A', desc: 'D', genre: 'Arcade', poster: 240, demo: '0:A' }
  assert.deepEqual(normalizeEntry({ ...full, extra: true }).entry, full)
  assert.equal(normalizeEntry({ ...full, poster: '240' }).entry.poster, 120)
  assert.equal(normalizeEntry({ ...full, poster: -3 }).entry.poster, 120)
  assert.equal(normalizeEntry({ ...full, poster: 0 }).entry.poster, 0)
  assert.equal(normalizeEntry({ ...full, poster: 3600 }).entry.poster, 3600)
  assert.equal(normalizeEntry({ ...full, poster: 1e9 }).entry.poster, 120, 'an index cannot make the library run for ever')
  assert.equal(normalizeEntry({ ...full, poster: 2.5 }).entry.poster, 120)
  assert.equal(normalizeEntry({ ...full, title: 7, demo: null }).entry.title, 'glow-worm')
  assert.equal(normalizeEntry({ ...full, title: 7, demo: null }).entry.demo, '')
})

test('normalizeEntry refuses entries that could not be routed to or fetched', () => {
  for (const bad of [null, 'glow-worm', [], {}, { slug: 'Glow Worm' }, { slug: 'a', file: '../secrets.lantern' }, { slug: 'a', file: 'a.txt' }, { slug: 'a', file: '/abs.lantern' }, { slug: 'a', file: 'http://x/a.lantern' }, { slug: 'a', file: 5 }]) {
    const result = normalizeEntry(bad)
    assert.equal(result.entry, null, JSON.stringify(bad))
    assert.equal(typeof result.problem, 'string')
  }
})

test('entries are sorted by title without regard to case, then by slug, and the input is not changed', () => {
  const e = (slug, title) => ({ slug, file: `${slug}.lantern`, title, author: '', desc: '', genre: '', poster: 120, demo: '' })
  const input = [e('zed', 'zed'), e('b', 'Beta'), e('a2', 'alpha'), e('a1', 'Alpha'), e('ten', '10 Rooms'), e('c', 'Árbol')]
  const sorted = sortEntries(input)
  assert.deepEqual(sorted.map((x) => x.slug), ['ten', 'a1', 'a2', 'b', 'zed', 'c'])
  assert.equal(input[0].slug, 'zed')
})

test('the index file is sorted JSON that ends in a newline and omits an empty demo', () => {
  const a = entryFromCart('glow-worm.lantern', META).entry
  const b = entryFromCart('plain.lantern', { title: 'A Plain Game' }).entry
  const text = formatIndex([a, b])
  assert.ok(text.endsWith(']\n'))
  const rows = JSON.parse(text)
  assert.deepEqual(rows.map((r) => r.slug), ['plain', 'glow-worm'])
  assert.deepEqual(Object.keys(rows[0]), ['slug', 'file', 'title', 'author', 'desc', 'genre', 'poster'])
  assert.deepEqual(Object.keys(rows[1]), ['slug', 'file', 'title', 'author', 'desc', 'genre', 'poster', 'demo'])
  assert.equal(formatIndex([]), '[]\n')
  assert.equal(formatIndex([b, a]), text, 'the order of the input does not matter')
  // What is written reads back as the same entries.
  assert.deepEqual(rows.map((r) => normalizeEntry(r).entry), [b, a])
})
