import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { Machine } from '../../../../src/machine/machine.js'
import { parseCart } from '../../../../src/cart/text.js'
import { runCart } from '../../../../src/host/headless.js'
import { Library, LibraryError, library, GAMES_BASE } from '../../../../web/lib/library.js'
import { entryFromCart } from '../../../../web/lib/library/entry.js'
import { Workspace } from '../../../../web/lib/workspace.js'

/** A small cart that builds; `body` is the draw function's body. */
function cart(title, body = 'clear(2)') {
  return `lantern cart v1\ntitle: ${title}\nauthor: Test\ndesc: A test cart.\n\n== code ==\nfn draw() {\n  ${body}\n}\n`
}

const GOOD = cart('Good Game', 'clear(3)\n  print("GOOD", 10, 10, 6)')
const OTHER = cart('Other Game')
const WONT_COMPILE = cart('Broken Code', 'clear(1)\n  this is not wick(')
const NOT_A_CART = 'title: Missing First Line\n== code ==\n'
const BAD_SECTION = 'lantern cart v1\ntitle: Bad Sprites\n\n== code ==\nfn draw() { }\n== sprites ==\n# 1\nxyz\n'

const INDEX = [
  { slug: 'good', file: 'good.lantern', title: 'Good Game', author: 'Test', desc: 'A test cart.', genre: 'Arcade', poster: 30, demo: '0:- 10:A' },
  { slug: 'broken-code', file: 'broken-code.lantern', title: 'Broken Code' },
  { slug: 'not-a-cart', file: 'not-a-cart.lantern', title: 'Not A Cart' },
  { slug: 'bad-section', file: 'bad-section.lantern', title: 'Bad Sprites' },
  { slug: 'missing', file: 'missing.lantern', title: 'Missing File' },
  { slug: 'other', file: 'other.lantern', title: 'Other Game' },
]

/**
 * A stand-in for fetch over a table of files. A value that is a number is an HTTP
 * status; an Error is thrown (the network is down); a string is the body.
 */
function fakeFetch(files) {
  const calls = []
  const fetch = async (url) => {
    calls.push(url)
    await null
    const body = files[url]
    if (body instanceof Error) throw body
    if (typeof body === 'number') return { ok: false, status: body, text: async () => '' }
    if (body === undefined) return { ok: false, status: 404, text: async () => 'not found' }
    return { ok: true, status: 200, text: async () => body }
  }
  return { fetch, calls, files }
}

function shelf(overrides = {}) {
  const net = fakeFetch({
    './games/index.json': JSON.stringify(INDEX),
    './games/good.lantern': GOOD,
    './games/other.lantern': OTHER,
    './games/broken-code.lantern': WONT_COMPILE,
    './games/not-a-cart.lantern': NOT_A_CART,
    './games/bad-section.lantern': BAD_SECTION,
    ...overrides,
  })
  return { lib: new Library({ fetch: net.fetch }), ...net }
}

describe('the index', () => {
  test('is fetched once from ./games/index.json and normalised', async () => {
    const { lib, calls } = shelf()
    const entries = await lib.index()
    assert.deepEqual(entries.map((e) => e.slug), ['good', 'broken-code', 'not-a-cart', 'bad-section', 'missing', 'other'])
    assert.deepEqual(entries[0], INDEX[0])
    assert.deepEqual(entries[1], { slug: 'broken-code', file: 'broken-code.lantern', title: 'Broken Code', author: '', desc: '', genre: '', poster: 120, demo: '' })
    assert.equal(await lib.index(), entries)
    await Promise.all([lib.index(), lib.index()])
    assert.deepEqual(calls, ['./games/index.json'])
    assert.deepEqual(lib.indexProblems, [])
    assert.equal(GAMES_BASE, './games/')
  })

  test('every URL is relative: never a leading slash, never another host', async () => {
    const { lib, calls } = shelf()
    await lib.all()
    assert.ok(calls.length >= 6)
    for (const url of calls) assert.match(url, /^\.\/games\/[a-z0-9.-]+$/)
    assert.equal(lib.url('x.lantern'), './games/x.lantern')
    assert.equal(new Library({ base: '../../games', fetch: async () => ({ ok: false }) }).url('index.json'), '../../games/index.json')
  })

  test('entry() finds a game by slug', async () => {
    const { lib } = shelf()
    assert.equal((await lib.entry('other')).title, 'Other Game')
    assert.equal(await lib.entry('nope'), null)
  })

  test('malformed and repeated entries are skipped and reported; the rest are kept', async () => {
    const rows = [INDEX[0], { slug: 'Not A Slug' }, 'junk', { slug: 'other', file: '../other.lantern' }, INDEX[5], { ...INDEX[0], title: 'Good Game Again' }]
    const { lib } = shelf({ './games/index.json': JSON.stringify(rows) })
    const entries = await lib.index()
    assert.deepEqual(entries.map((e) => e.slug), ['good', 'other'])
    assert.equal(entries[0].title, 'Good Game')
    assert.equal(lib.indexProblems.length, 4)
    assert.match(lib.indexProblems.join('\n'), /"good" is listed twice/)
    assert.equal((await lib.game('other')).ok, true)
  })

  test('an index that cannot be loaded rejects with a LibraryError, and the next call tries again', async () => {
    for (const [body, pattern] of [
      [404, /could not be loaded.*404/],
      [new Error('offline'), /could not be loaded.*offline/],
      ['{ nope', /not valid JSON.*build-library/],
      ['{"slug":"good"}', /should be a list of games/],
    ]) {
      const { lib, files, calls } = shelf({ './games/index.json': body })
      await assert.rejects(lib.index(), (e) => e instanceof LibraryError && pattern.test(e.message), String(body))
      assert.equal(await lib.entry('good'), null)

      const failed = await lib.game('good')
      assert.equal(failed.ok, false)
      assert.equal(failed.stage, 'index')
      assert.equal(failed.entry, null)
      await assert.rejects(lib.all(), LibraryError)

      files['./games/index.json'] = JSON.stringify(INDEX)
      const before = calls.length
      assert.equal((await lib.index()).length, 6)
      assert.equal(calls.length, before + 1)
      assert.equal((await lib.game('good')).ok, true, 'a game that failed for want of an index loads once the index does')
    }
  })
})

describe('a game', () => {
  test('is fetched, parsed and built into a ROM that runs', async () => {
    const { lib } = shelf()
    const game = await lib.game('good')
    assert.equal(game.ok, true)
    assert.equal(game.slug, 'good')
    assert.deepEqual(game.entry, INDEX[0])
    assert.equal(game.text, GOOD)
    assert.deepEqual(game.cart, parseCart(GOOD).cart)
    assert.deepEqual(game.warnings, [])
    assert.deepEqual(game.rom.meta, { title: 'Good Game', author: 'Test', desc: 'A test cart.' })
    const machine = new Machine()
    machine.load(game.rom)
    machine.tick()
    assert.equal(machine.fault, null)
    assert.equal(machine.front[0], 3)

    const run = runCart(game.rom, { ticks: game.entry.poster, input: game.entry.demo })
    assert.equal(run.presentedFrames, 30)
    assert.equal(run.fault, null)
  })

  test('is built once: later and concurrent calls share the result', async () => {
    let builds = 0
    const net = fakeFetch({ './games/index.json': JSON.stringify(INDEX), './games/good.lantern': GOOD })
    const { buildCart } = await import('../../../../src/cart/build.js')
    const lib = new Library({
      fetch: net.fetch,
      build: (text) => {
        builds++
        return buildCart(text)
      },
    })
    assert.equal(lib.peek('good'), null)
    const [a, b] = await Promise.all([lib.game('good'), lib.game('good')])
    const c = await lib.game('good')
    assert.equal(a, b)
    assert.equal(a, c)
    assert.equal(lib.peek('good'), a)
    assert.equal(builds, 1)
    assert.deepEqual(net.calls, ['./games/index.json', './games/good.lantern'])

    lib.forget('good')
    assert.equal(lib.peek('good'), null)
    assert.notEqual(await lib.game('good'), a)
    assert.equal(builds, 2)
    assert.equal(net.calls.length, 3, 'forgetting one game keeps the index')

    lib.forget()
    await lib.game('good')
    assert.equal(net.calls.filter((u) => u.endsWith('index.json')).length, 2)
  })

  test('can be opened in the workspace without the cache being changed by edits', async () => {
    const { lib } = shelf()
    const game = await lib.game('good')
    const ws = new Workspace()
    ws.load(game.cart, { slug: game.slug })
    ws.edit('sprites', 'Paint', (c) => c.sprites.fill(0x11))
    ws.edit('code', 'Type', (c) => (c.code = 'fn draw() { }'))
    assert.equal(game.cart.sprites[0], 0)
    assert.deepEqual((await lib.game('good')).cart, parseCart(GOOD).cart)
    assert.equal(ws.slug, 'good')
  })
})

describe('a failing cart in the index', () => {
  test('code that does not compile: stage compile, with diagnostics and the text to fix', async () => {
    const { lib, calls } = shelf()
    const game = await lib.game('broken-code')
    assert.equal(game.ok, false)
    assert.equal(game.stage, 'compile')
    assert.equal(game.slug, 'broken-code')
    assert.equal(game.entry.title, 'Broken Code')
    assert.ok(game.errors.length > 0)
    assert.equal(game.errors[0].stage, 'compile')
    assert.equal(game.errors[0].line, 3)
    assert.match(game.message, /^Broken Code has .*error.* on code line 3: /)
    assert.equal(game.text, WONT_COMPILE)
    assert.equal(game.rom, undefined)

    // The studio can still open it to fix it.
    const ws = new Workspace()
    ws.load(game.text, { slug: game.slug })
    assert.equal(ws.build().ok, false)

    // A build failure will not get better by asking again, so it is cached.
    assert.equal(await lib.game('broken-code'), game)
    assert.equal(calls.filter((u) => u.includes('broken-code')).length, 1)
  })

  test('a file that is not a cart: stage cart, with the cart errors', async () => {
    const { lib } = shelf()
    const game = await lib.game('not-a-cart')
    assert.equal(game.ok, false)
    assert.equal(game.stage, 'cart')
    assert.equal(game.errors[0].stage, 'cart')
    assert.match(game.message, /^Not A Cart has an error on line 1: /)

    const sprites = await lib.game('bad-section')
    assert.equal(sprites.stage, 'cart')
    assert.equal(sprites.errors[0].section, 'sprites')
    assert.ok(sprites.errors[0].cartLine >= 7)
    assert.match(sprites.message, new RegExp(`^Bad Sprites has .* on line ${sprites.errors[0].cartLine}: `))
  })

  test('a file that cannot be fetched: stage fetch, and it is tried again next time', async () => {
    const { lib, files, calls } = shelf()
    const game = await lib.game('missing')
    assert.equal(game.ok, false)
    assert.equal(game.stage, 'fetch')
    assert.equal(game.entry.title, 'Missing File')
    assert.deepEqual(game.errors, [])
    assert.match(game.message, /^Missing File could not be loaded \(.*missing\.lantern.*404\)\.$/)
    assert.equal(lib.peek('missing'), null)

    files['./games/missing.lantern'] = new Error('connection reset')
    assert.match((await lib.game('missing')).message, /connection reset/)

    files['./games/missing.lantern'] = cart('Missing File')
    const again = await lib.game('missing')
    assert.equal(again.ok, true)
    assert.equal(calls.filter((u) => u.includes('missing')).length, 3)
  })

  test('a slug that is not in the index: stage index', async () => {
    const { lib, calls } = shelf()
    for (const slug of ['nope', 'Good', '../good', '', undefined]) {
      const game = await lib.game(slug)
      assert.equal(game.ok, false, String(slug))
      assert.equal(game.stage, 'index')
      assert.equal(game.entry, null)
      assert.equal(typeof game.message, 'string')
    }
    assert.match((await lib.game('nope')).message, /no game called "nope"/)
    assert.ok(calls.every((u) => u === './games/index.json'), 'nothing but the index was fetched')
  })

  test('does not break the rest: all() gives one result per entry, in order', async () => {
    const { lib } = shelf()
    const results = await lib.all()
    assert.deepEqual(
      results.map((r) => [r.slug, r.ok ? 'ok' : r.stage]),
      [
        ['good', 'ok'],
        ['broken-code', 'compile'],
        ['not-a-cart', 'cart'],
        ['bad-section', 'cart'],
        ['missing', 'fetch'],
        ['other', 'ok'],
      ]
    )
    for (const r of results) assert.equal(r.entry.slug, r.slug)
  })

  test('a builder that throws is reported like any other failure', async () => {
    const net = fakeFetch({ './games/index.json': JSON.stringify(INDEX), './games/good.lantern': GOOD, './games/other.lantern': OTHER })
    const { buildCart } = await import('../../../../src/cart/build.js')
    const lib = new Library({
      fetch: net.fetch,
      build: (text) => {
        if (text === GOOD) throw new Error('compiler exploded')
        return buildCart(text)
      },
    })
    const game = await lib.game('good')
    assert.equal(game.ok, false)
    assert.equal(game.stage, 'cart')
    assert.match(game.message, /Good Game could not be built \(compiler exploded\)/)
    assert.equal(game.text, GOOD)
    assert.equal((await lib.game('other')).ok, true)
  })
})

describe('the real library in games/', () => {
  const gamesDir = new URL('../../../../games/', import.meta.url)
  /** fetch over the files of games/, the way the dev server would answer. */
  const fromDisk = async (url) => {
    assert.match(url, /^\.\/games\/[^/]+$/)
    const file = new URL(url.slice('./games/'.length), gamesDir)
    if (!fs.existsSync(file)) return { ok: false, status: 404, text: async () => '' }
    return { ok: true, status: 200, text: async () => fs.readFileSync(file, 'utf8') }
  }

  test('the default library reads ./games/ with the platform fetch', () => {
    assert.ok(library instanceof Library)
    assert.equal(library.url('index.json'), './games/index.json')
  })

  test('every game in games/index.json loads, builds and reaches its poster tick', async () => {
    const lib = new Library({ fetch: fromDisk })
    const entries = await lib.index()
    assert.deepEqual(lib.indexProblems, [])
    assert.ok(entries.some((e) => e.slug === 'hello-lantern'), 'hello-lantern is on the shelf')
    for (const result of await lib.all()) {
      assert.equal(result.ok, true, `${result.slug}: ${result.message}`)
      const run = runCart(result.rom, { ticks: result.entry.poster, input: result.entry.demo })
      assert.equal(run.fault, null, `${result.slug}: fault before the poster tick`)
    }
  })

  test('every entry of games/index.json matches the header of its cart', async () => {
    const lib = new Library({ fetch: fromDisk })
    for (const entry of await lib.index()) {
      const text = fs.readFileSync(new URL(entry.file, gamesDir), 'utf8')
      const made = entryFromCart(entry.file, parseCart(text).cart.meta)
      assert.deepEqual(made.errors, [], entry.slug)
      assert.deepEqual(entry, made.entry, `${entry.slug}: run "node scripts/build-library.js" to refresh the index`)
    }
  })

  test('hello-lantern is a friendly first cart: Demo genre, a poster tick and a demo that chimes', async () => {
    const lib = new Library({ fetch: fromDisk })
    const game = await lib.game('hello-lantern')
    assert.equal(game.ok, true, game.message)
    assert.equal(game.entry.title, 'Hello Lantern')
    assert.equal(game.entry.genre, 'Demo')
    assert.ok(game.entry.poster > 0)
    assert.match(game.entry.demo, /\bA\b/)
    assert.deepEqual(game.warnings, [])
    assert.ok(game.cart.code.split('\n').length < 60, 'short enough to read in one sitting')

    const run = runCart(game.rom, { ticks: game.entry.poster, input: game.entry.demo })
    assert.equal(run.presentedFrames, game.entry.poster)
    assert.ok(new Set(run.machine.front).size >= 5, 'the poster frame shows the scene')
    // The chime is ringing on the poster: the demo pressed A just before it.
    const quiet = runCart(game.rom, { ticks: game.entry.poster })
    assert.notDeepEqual(run.machine.front, quiet.machine.front)
  })
})
