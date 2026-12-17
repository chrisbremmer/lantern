import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { checkCart, checkDemo, buildLibrary, parseArgs, main } from '../../../../scripts/build-library.js'

const SCRIPT = fileURLToPath(new URL('../../../../scripts/build-library.js', import.meta.url))
const REPO = path.dirname(path.dirname(SCRIPT))

/** A cart whose header is `header` (an object, in order) and whose draw body is `body`. */
function cart(header, body = 'clear(2)\n  print("HI", 10, 10, 6)') {
  const lines = Object.entries(header).map(([k, v]) => `${k}: ${v}`)
  return `lantern cart v1\n${lines.join('\n')}\n\n== code ==\nfn draw() {\n  ${body}\n}\n`
}

const FULL = { title: 'Glow Worm', author: 'Lantern Team', desc: 'Eat the fireflies.', genre: 'Arcade', poster: 40, demo: '0:- 10:RIGHT 30:RIGHT+A' }

let tmp
before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lantern-library-'))
})
after(() => {
  fs.rmSync(tmp, { recursive: true, force: true })
})

/** A fresh games directory holding the given files. */
function gamesDir(files) {
  const dir = fs.mkdtempSync(path.join(tmp, 'games-'))
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text)
  return dir
}

/** Run main() in-process, capturing what it prints. */
function run(...argv) {
  const out = []
  const err = []
  const status = main(argv, { out: (l) => out.push(l), err: (l) => err.push(l) })
  return { status, out: out.join('\n'), err: err.join('\n') }
}

test('checkDemo accepts input scripts and explains bad ones', () => {
  assert.equal(checkDemo(''), null)
  assert.equal(checkDemo('   '), null)
  assert.equal(checkDemo(undefined), null)
  assert.equal(checkDemo('0:- 30:RIGHT 90:RIGHT+A 96:2.LEFT'), null)
  assert.match(checkDemo('0:JUMP'), /JUMP/)
  assert.match(checkDemo('30:A 10:B'), /tick/i)
  assert.match(checkDemo('hello'), /hello/)
})

test('the cart format keeps the header keys the index is made from', async () => {
  // docs/spec/06-cart.md §1: "other keys are kept as extra metadata". The index
  // depends on it, and on values that contain colons (the demo script) staying whole.
  const { parseCart, serializeCart } = await import('../../../../src/cart/text.js')
  const text = cart({ ...FULL, 'x-notes': 'kept: as it is' })
  const parsed = parseCart(text)
  assert.equal(parsed.ok, true)
  assert.deepEqual(Object.entries(parsed.cart.meta), [
    ['title', 'Glow Worm'],
    ['author', 'Lantern Team'],
    ['desc', 'Eat the fireflies.'],
    ['genre', 'Arcade'],
    ['poster', '40'],
    ['demo', '0:- 10:RIGHT 30:RIGHT+A'],
    ['x-notes', 'kept: as it is'],
  ])
  assert.deepEqual(parseCart(serializeCart(parsed.cart)).cart.meta, parsed.cart.meta)
  assert.equal(serializeCart(parsed.cart), text, 'and the header is written back in the same order')
})

describe('checkCart', () => {
  test('a good cart gives its index entry and nothing to say', () => {
    assert.deepEqual(checkCart('glow-worm.lantern', cart(FULL)), {
      file: 'glow-worm.lantern',
      entry: {
        slug: 'glow-worm',
        file: 'glow-worm.lantern',
        title: 'Glow Worm',
        author: 'Lantern Team',
        desc: 'Eat the fireflies.',
        genre: 'Arcade',
        poster: 40,
        demo: '0:- 10:RIGHT 30:RIGHT+A',
      },
      errors: [],
      warnings: [],
    })
  })

  test('header keys the index does not use are allowed and left out', () => {
    const report = checkCart('glow-worm.lantern', cart({ ...FULL, version: '1.2', players: 2 }))
    assert.deepEqual(report.errors, [])
    assert.equal('version' in report.entry, false)
  })

  test('a cart that does not parse is an error with file, line and column', () => {
    const report = checkCart('bad.lantern', 'lantern cart v1\ntitle: Bad\n\n== code ==\nfn draw() { }\n== sprites ==\n# 1\nnot pixels\n', { label: 'games/bad.lantern' })
    assert.equal(report.entry, null)
    assert.ok(report.errors.length >= 1)
    for (const line of report.errors) assert.match(line, /^games\/bad\.lantern:[78]:1: E_CART /)
  })

  test('a cart that does not compile is an error at the line in the cart file', () => {
    const report = checkCart('bad.lantern', cart(FULL, 'clear(1)\n  undefined_thing()'))
    assert.equal(report.entry, null)
    // header: 7 lines + blank + "== code ==" → code line 1 is cart line 10; the bad call is on code line 3
    assert.match(report.errors[0], /^bad\.lantern:12:\d+: E_[A-Z_]+ .*undefined_thing/)
  })

  test('header problems are errors that say how to fix them', () => {
    const noTitle = checkCart('x.lantern', cart({ author: 'A', desc: 'D', genre: 'G' }))
    assert.equal(noTitle.entry, null)
    assert.match(noTitle.errors[0], /^x\.lantern: the header has no title/)

    const poster = checkCart('x.lantern', cart({ ...FULL, poster: 'later' }))
    assert.match(poster.errors[0], /poster is "later"/)

    // A poster far in the future is refused before a single tick is run.
    const started = process.hrtime.bigint()
    const far = checkCart('x.lantern', cart({ ...FULL, poster: 9999999 }))
    assert.match(far.errors[0], /poster is tick 9999999, but the latest allowed is 3600/)
    assert.ok(Number(process.hrtime.bigint() - started) < 2e9, 'it must not play ten million ticks to find out')

    const demo = checkCart('x.lantern', cart({ ...FULL, demo: '0:- 10:JUMP' }))
    assert.equal(demo.entry, null)
    assert.match(demo.errors[0], /^x\.lantern: the demo script in the header is not a valid input script: .*JUMP/)

    const name = checkCart('My Game.lantern', cart(FULL))
    assert.match(name.errors[0], /cannot be used as a slug/)

    const several = checkCart('My Game.lantern', cart({ author: 'A', poster: 'x', demo: 'y' }))
    assert.equal(several.errors.length, 4, 'name, title, poster and demo are all reported together')
  })

  test('missing author, desc and genre are warnings; the cart is still listed', () => {
    const report = checkCart('x.lantern', cart({ title: 'X' }))
    assert.deepEqual(report.errors, [])
    assert.equal(report.entry.poster, 120)
    assert.equal(report.entry.demo, '')
    assert.equal(report.warnings.length, 3)
  })

  test('a game that faults before its poster tick is an error naming the fault, the tick and the line', () => {
    const text = `lantern cart v1\ntitle: Crash\nauthor: A\ndesc: D\ngenre: G\nposter: 30\n\n== code ==\nvar z = 0\nvar t = 0\nfn update() {\n  t += 1\n  if t == 8 { t = t / z }\n}\nfn draw() {\n  clear(2)\n}\n`
    const report = checkCart('crash.lantern', text)
    assert.equal(report.entry, null)
    assert.match(report.errors[0], /^crash\.lantern:13:1: FAULT DIV_ZERO on tick 7, before the poster tick 30: /)

    // The same game is fine if the poster comes before the fault.
    assert.deepEqual(checkCart('crash.lantern', text.replace('poster: 30', 'poster: 5')).errors, [])
  })

  test('a fault only the demo provokes is caught too', () => {
    const text = `lantern cart v1\ntitle: Crash\nauthor: A\ndesc: D\ngenre: G\nposter: 30\ndemo: 0:- 12:A\n\n== code ==\nvar z = 0\nfn update() {\n  if held(BTN_A) { z = 1 / z }\n}\nfn draw() {\n  clear(2)\n}\n`
    assert.match(checkCart('crash.lantern', text).errors[0], /FAULT DIV_ZERO on tick 12/)
    assert.deepEqual(checkCart('crash.lantern', text.replace('demo: 0:- 12:A\n', '')).errors, [])
  })

  test('a poster frame of one flat colour is a warning', () => {
    const report = checkCart('flat.lantern', cart(FULL, 'clear(4)'))
    assert.deepEqual(report.errors, [])
    assert.equal(report.warnings.length, 1)
    assert.match(report.warnings[0], /single flat colour/)
  })
})

describe('buildLibrary', () => {
  test('reads every .lantern file and sorts the entries by title', () => {
    const dir = gamesDir({
      'zebra.lantern': cart({ ...FULL, title: 'apple Cart' }),
      'alpha.lantern': cart({ ...FULL, title: 'Zoo' }),
      'middle.lantern': cart({ ...FULL, title: 'Banana' }),
      'notes.txt': 'not a cart',
      'index.json': '"stale"',
    })
    const result = buildLibrary({ dir })
    assert.equal(result.ok, true)
    assert.deepEqual(result.reports.map((r) => r.file), ['alpha.lantern', 'middle.lantern', 'zebra.lantern'])
    assert.deepEqual(result.entries.map((e) => e.title), ['apple Cart', 'Banana', 'Zoo'])
    assert.deepEqual(JSON.parse(result.text).map((e) => e.slug), ['zebra', 'middle', 'alpha'])
  })

  test('two carts with one title get a warning', () => {
    const dir = gamesDir({ 'a.lantern': cart(FULL), 'b.lantern': cart(FULL) })
    const result = buildLibrary({ dir })
    assert.equal(result.ok, true)
    assert.match(result.reports[1].warnings.join('\n'), /same title as a\.lantern/)
  })

  test('an empty directory is an empty library', () => {
    const result = buildLibrary({ dir: gamesDir({}) })
    assert.equal(result.ok, true)
    assert.equal(result.text, '[]\n')
  })
})

describe('the command line', () => {
  test('parseArgs', () => {
    assert.deepEqual(parseArgs([]), { check: false, keepGoing: false, quiet: false, help: false })
    assert.deepEqual(parseArgs(['--check', '--dir', 'x', '--out', 'y.json', '-q']), { check: true, keepGoing: false, quiet: true, help: false, dir: 'x', out: 'y.json' })
    assert.match(parseArgs(['--dir']).error, /--dir needs a path/)
    assert.match(parseArgs(['--dir', '--check']).error, /--dir needs a path/)
    assert.match(parseArgs(['--wat']).error, /unknown option "--wat"/)
    assert.match(parseArgs(['--check', '--keep-going']).error, /cannot be combined/)
  })

  test('writes index.json for a directory of good carts', () => {
    const dir = gamesDir({
      'glow-worm.lantern': cart(FULL),
      'plain.lantern': cart({ title: 'A Plain Game', author: 'Someone', desc: 'Plain.', genre: 'Puzzle' }),
    })
    const r = run('--dir', dir)
    assert.equal(r.status, 0, r.err)
    assert.equal(r.err, '')
    assert.match(r.out, /glow-worm\s+Glow Worm — Arcade, poster tick 40, demo/)
    assert.match(r.out, /plain\s+A Plain Game — Puzzle, poster tick 120, no demo/)
    assert.match(r.out, /wrote .*index\.json \(2 games\)\./)
    const text = fs.readFileSync(path.join(dir, 'index.json'), 'utf8')
    assert.deepEqual(JSON.parse(text), [
      { slug: 'plain', file: 'plain.lantern', title: 'A Plain Game', author: 'Someone', desc: 'Plain.', genre: 'Puzzle', poster: 120 },
      { slug: 'glow-worm', file: 'glow-worm.lantern', title: 'Glow Worm', author: 'Lantern Team', desc: 'Eat the fireflies.', genre: 'Arcade', poster: 40, demo: '0:- 10:RIGHT 30:RIGHT+A' },
    ])
    assert.ok(text.endsWith('\n'))

    const again = run('--dir', dir)
    assert.equal(again.status, 0)
    assert.match(again.out, /unchanged .*index\.json/)
    assert.equal(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'), text)
  })

  test('a failing cart: clear error, status 1, and the index is left alone', () => {
    const dir = gamesDir({
      'good.lantern': cart(FULL),
      'broken.lantern': cart({ ...FULL, title: 'Broken' }, 'clear(1)\n  nope()'),
      'index.json': '["the old index"]\n',
    })
    const r = run('--dir', dir)
    assert.equal(r.status, 1)
    assert.match(r.err, /^error: .*broken\.lantern:12:\d+: E_[A-Z_]+ /m)
    assert.match(r.err, /1 of 2 carts did not pass \(broken\.lantern\)\. .*index\.json was not changed\./)
    assert.doesNotMatch(r.out, /wrote/)
    assert.equal(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'), '["the old index"]\n')
  })

  test('--keep-going writes the carts that pass and still exits 1', () => {
    const dir = gamesDir({
      'good.lantern': cart(FULL),
      'broken.lantern': cart({ ...FULL, title: 'Broken' }, 'nope()'),
      'untitled.lantern': cart({ author: 'A' }),
    })
    const r = run('--dir', dir, '--keep-going')
    assert.equal(r.status, 1)
    assert.match(r.err, /2 of 3 carts did not pass \(broken\.lantern, untitled\.lantern\)\. The index lists only the others\./)
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).map((e) => e.slug), ['good'])
  })

  test('--check passes only when the index on disk is exactly what would be written', () => {
    const dir = gamesDir({ 'good.lantern': cart(FULL) })
    const missing = run('--dir', dir, '--check')
    assert.equal(missing.status, 1)
    assert.match(missing.err, /index\.json is missing; run "node scripts\/build-library\.js"/)
    assert.equal(fs.existsSync(path.join(dir, 'index.json')), false, '--check writes nothing')

    assert.equal(run('--dir', dir).status, 0)
    const fine = run('--dir', dir, '--check')
    assert.equal(fine.status, 0)
    assert.match(fine.out, /up to date \(1 game\)/)

    fs.writeFileSync(path.join(dir, 'good.lantern'), cart({ ...FULL, desc: 'A new description.' }))
    const stale = run('--dir', dir, '--check')
    assert.equal(stale.status, 1)
    assert.match(stale.err, /index\.json is out of date/)

    fs.writeFileSync(path.join(dir, 'bad.lantern'), 'nope')
    const broken = run('--dir', dir, '--check')
    assert.equal(broken.status, 1)
    assert.match(broken.err, /bad\.lantern:1:1: E_CART/)
  })

  test('--out writes the index somewhere else; --quiet prints only problems', () => {
    const dir = gamesDir({ 'good.lantern': cart(FULL), 'bare.lantern': cart({ title: 'Bare' }) })
    const out = path.join(dir, 'elsewhere.json')
    const r = run('--dir', dir, '--out', out, '--quiet')
    assert.equal(r.status, 0)
    assert.equal(r.out, '')
    assert.match(r.err, /^warning: .*bare\.lantern: the header has no author/m)
    assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).length, 2)
    assert.equal(fs.existsSync(path.join(dir, 'index.json')), false)
  })

  test('bad usage is status 2 with the usage text; a missing directory is status 1', () => {
    const usage = run('--nonsense')
    assert.equal(usage.status, 2)
    assert.match(usage.err, /unknown option "--nonsense"[\s\S]*usage: node scripts\/build-library\.js/)
    assert.equal(run('--help').status, 0)
    const nowhere = run('--dir', path.join(tmp, 'does-not-exist'))
    assert.equal(nowhere.status, 1)
    assert.match(nowhere.err, /cannot read the games directory/)
  })

  test('run as a script: exit status and streams', () => {
    const dir = gamesDir({ 'good.lantern': cart(FULL) })
    const ok = spawnSync(process.execPath, [SCRIPT, '--dir', dir], { encoding: 'utf8', timeout: 60000, killSignal: 'SIGKILL' })
    assert.equal(ok.status, 0, ok.stderr)
    assert.match(ok.stdout, /wrote .*index\.json \(1 game\)\./)
    assert.equal(ok.stderr, '')

    fs.writeFileSync(path.join(dir, 'worse.lantern'), cart({ ...FULL, title: 'Worse' }, 'nope()'))
    const bad = spawnSync(process.execPath, [SCRIPT, '--dir', dir], { encoding: 'utf8', timeout: 60000, killSignal: 'SIGKILL' })
    assert.equal(bad.status, 1)
    assert.match(bad.stderr, /error: .*worse\.lantern:11:\d+: E_/)
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).map((e) => e.slug), ['good'])
  })

  test('the index committed in games/ is what the script generates from the carts there', () => {
    const r = spawnSync(process.execPath, [SCRIPT, '--check', '--quiet'], { encoding: 'utf8', cwd: REPO, timeout: 120000, killSignal: 'SIGKILL' })
    assert.equal(r.status, 0, `games/index.json is stale or a cart in games/ fails:\n${r.stderr}`)
  })
})
