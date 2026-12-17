// The manual as a whole: every page loads, every address is a legal route, every link
// goes somewhere, and the DOM-free modules really are DOM-free.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { manual, manualTexts } from './helpers.js'
import { buildManual, loadManual, internalLinks, newLines } from '../../../../web/views/manual/book.js'
import { NAV, PAGES, manualFiles, pageFile, TUTORIAL_STEPS } from '../../../../web/manual/index.js'
import { parseRoute, isSlug, isReservedName } from '../../../../web/lib/router.js'
import { walkBlocks } from '../../../../web/views/manual/markup.js'

const book = manual()
const root = new URL('../../../../', import.meta.url)

test('the manual has the parts the specification asks for', () => {
  const ids = book.pages.map((page) => page.id)
  for (const id of ['start', 'tutorial', 'wick', 'reference', 'memory', 'screen', 'sound', 'cart', 'cheatsheet']) {
    assert.ok(ids.includes(id), `there is a page "${id}"`)
  }
  assert.deepEqual(ids, PAGES.map((page) => page.id), 'pages are in the order of the contents')
  for (const page of book.pages) {
    assert.ok(page.title.length > 2, `${page.id} has a title`)
    assert.ok(page.summary.length > 10, `${page.id} has a summary for the contents page`)
    assert.ok(page.blocks.length > 3, `${page.id} has content`)
  }
})

test('every file the manual needs exists, and no page file is left out of the contents', () => {
  for (const file of manualFiles()) assert.ok(fs.existsSync(new URL('web/manual/' + file, root)), `web/manual/${file} exists`)
  const onDisk = fs.readdirSync(new URL('web/manual/pages/', root)).filter((name) => name.endsWith('.md')).sort()
  assert.deepEqual(onDisk, PAGES.map((page) => pageFile(page.id).replace('pages/', '')).sort())
  const steps = fs.readdirSync(new URL('web/manual/tutorial/', root)).filter((name) => name.endsWith('.lantern'))
  assert.equal(steps.length, TUTORIAL_STEPS)
})

test('page ids are plain route names and never shadow each other', () => {
  for (const page of book.pages) {
    assert.match(page.id, /^[a-z0-9][a-z0-9-]*$/)
    assert.ok(!isReservedName(page.id))
    assert.ok(!page.id.startsWith('fn-') && !page.id.startsWith('const-'), `${page.id} would hide a built-in's address`)
    for (const other of book.pages) {
      if (other !== page) assert.ok(!other.id.startsWith(page.id + '-'), `"${other.id}" starts with the page id "${page.id}-"`)
    }
  }
})

test('every page and section has an address the router accepts, and it resolves back', () => {
  const routes = new Set()
  for (const page of book.pages) {
    for (const section of page.sections) {
      assert.ok(isSlug(section.route), `"${section.route}" is not a legal route argument`)
      const hash = '#manual-' + section.route
      assert.match(hash, /^#[A-Za-z0-9-]+$/, 'letters, digits and hyphens only')
      const route = parseRoute(hash)
      assert.equal(route.view, 'manual', `${hash} is a manual route`)
      assert.equal(route.page, section.route)
      assert.ok(!routes.has(section.route), `two sections share the address ${hash}`)
      routes.add(section.route)
      const found = book.resolve(route.page)
      assert.ok(found, `${hash} resolves`)
      assert.equal(found.page.id, page.id)
      assert.equal(found.anchor ?? '', section.id)
    }
  }
  assert.ok(routes.size > 150, `only ${routes.size} addresses`)
})

test('resolve handles the contents, pages, sections, built-ins and nonsense', () => {
  assert.deepEqual(book.resolve(null), { page: null, anchor: null })
  assert.deepEqual(book.resolve(''), { page: null, anchor: null })
  assert.equal(book.resolve('wick').page.id, 'wick')
  assert.equal(book.resolve('wick').anchor, null)
  assert.equal(book.resolve('wick-loops').anchor, 'loops')
  assert.equal(book.resolve('fn-clear').page.id, 'ref-graphics')
  assert.equal(book.resolve('fn-tile-set').anchor, 'fn-tile-set')
  assert.equal(book.resolve('const-btn-a').page.id, 'ref-constants')
  assert.equal(book.resolve('ref-memory').page.id, 'ref-memory')
  assert.equal(book.resolve('memory').page.id, 'memory')
  assert.equal(book.resolve('no-such-page'), null)
  assert.equal(book.resolve('wick-no-such-section'), null)
  assert.equal(book.resolve('fn-teleport'), null)
})

test('every link in the manual goes somewhere', () => {
  const links = internalLinks(book)
  assert.ok(links.length > 150, `only ${links.length} links`)
  for (const { page, href } of links) {
    assert.ok(book.resolve(href), `on the page "${page}": the link (${href}) leads nowhere`)
  }
  // Full hashes may only name other views of the app.
  walkBlocks(book.pages.flatMap((p) => p.blocks), (block) => {
    const scan = (inline) => {
      for (const node of inline ?? []) {
        if (node.t === 'link' && node.href.startsWith('#')) assert.ok(!parseRoute(node.href).fallback, `${node.href} is not a route`)
        if (node.c) scan(node.c)
      }
    }
    if (block.type === 'para') scan(block.inline)
    if (block.type === 'list') block.items.forEach(scan)
  })
})

test('inline calls of built-ins are linked to their entries', () => {
  const start = book.byId.get('start')
  const hrefs = []
  walkBlocks(start.blocks, (block) => {
    const scan = (inline) => {
      for (const node of inline ?? []) {
        if (node.t === 'link') hrefs.push(node.href)
        if (node.c) scan(node.c)
      }
    }
    if (block.type === 'para') scan(block.inline)
    if (block.type === 'list') block.items.forEach(scan)
    if (block.type === 'table') block.rows.forEach((row) => row.forEach(scan))
  })
  assert.ok(hrefs.includes('fn-clear'), '`clear(1)` links to its entry')
  assert.ok(hrefs.includes('fn-held'))
  assert.ok(hrefs.includes('const-btn-a'), '`BTN_A` links to its entry')
  // An entry does not link to itself.
  const graphics = book.byId.get('ref-graphics')
  let inClear = false
  for (const block of graphics.blocks) {
    if (block.type === 'heading' && block.level === 3) inClear = block.id === 'fn-clear'
    if (inClear && block.type === 'para') {
      for (const node of block.inline) assert.ok(!(node.t === 'link' && node.href === 'fn-clear'), 'clear links to itself')
    }
  }
})

test('sections carry their words for the search', () => {
  const loops = book.byId.get('wick').sections.find((s) => s.id === 'loops')
  assert.match(loops.text, /continue/)
  const clear = book.byId.get('ref-graphics').sections.find((s) => s.id === 'fn-clear')
  assert.equal(clear.entry, 'clear')
  assert.match(clear.text, /Fill the whole screen/)
  assert.match(clear.text, /clear\(c = 0\)/)
})

test('neighbours follow the reading order', () => {
  assert.equal(book.neighbours('start').prev, null)
  assert.equal(book.neighbours('start').next.id, 'tutorial')
  assert.equal(book.neighbours('cheatsheet').next, null)
  assert.equal(book.neighbours('tutorial').prev.id, 'start')
})

test('loadManual reads every file once through the reader it is given', async () => {
  const texts = manualTexts()
  const asked = []
  const loaded = await loadManual(async (file) => {
    asked.push(file)
    return texts[file]
  })
  assert.deepEqual(asked.sort(), manualFiles().sort())
  assert.equal(loaded.pages.length, book.pages.length)
})

test('a missing or malformed file is reported by name', () => {
  const texts = manualTexts()
  assert.throws(() => buildManual({ ...texts, 'pages/wick.md': undefined }), /web\/manual\/pages\/wick\.md is missing/)
  assert.throws(() => buildManual({ ...texts, 'pages/wick.md': 'no title here' }), /pages\/wick\.md: a page starts with "# Title"/)
  assert.throws(() => buildManual({ ...texts, 'pages/wick.md': '# T\n\n{{nonsense}}' }), /pages\/wick\.md: line 3: there is no directive \{\{nonsense\}\}/)
  assert.throws(() => buildManual({ ...texts, 'pages/wick.md': '# T\n\n```wick\nfn' }), /pages\/wick\.md: line 3: this ``` block is never closed/)
  assert.throws(() => buildManual({ ...texts, 'assets.lantern': 'nope' }), /assets\.lantern is not a valid cart/)
  assert.throws(() => buildManual({ ...texts, 'tutorial/step-3.lantern': 'nope' }), /step-3\.lantern is not a valid cart/)
})

test('newLines marks what was added and nothing else', () => {
  assert.deepEqual(newLines(['a', 'b'], ['a', 'x', 'b']), [false, true, false])
  assert.deepEqual(newLines(['a', 'b'], ['a', '', 'b', 'c']), [false, false, false, true])
  assert.deepEqual(newLines(['  a'], ['a']), [false], 'indentation alone is not a change')
  assert.deepEqual(newLines([], ['a', '']), [true, false])
})

test('the manual modules that need no DOM do not touch it, and load by relative path', () => {
  const files = ['web/manual/index.js', 'web/manual/hardware.js', ...fs.readdirSync(new URL('web/views/manual/', root)).map((name) => `web/views/manual/${name}`), 'web/views/manual.js']
  const domFree = ['markup.js', 'highlight.js', 'reference.js', 'examples.js', 'book.js', 'search.js', 'index.js', 'hardware.js']
  for (const file of files) {
    const text = fs.readFileSync(new URL(file, root), 'utf8')
    const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
    assert.doesNotMatch(text, /(?:from|import\()\s*['"]\//, `${file} imports an absolute path`)
    assert.doesNotMatch(code, /fetch\(\s*['"]\//, `${file} fetches an absolute path`)
    assert.doesNotMatch(code, /https?:\/\//, `${file} names another host`)
    assert.doesNotMatch(code, /\b(?:alert|confirm|prompt)\s*\((?!\))/, `${file} calls alert/confirm/prompt`)
    assert.doesNotMatch(code, /window\.(?:open|print)\b|pushState|serviceWorker|\blocalStorage\b/, `${file} uses a forbidden API`)
    assert.doesNotMatch(code, /from 'node:|\bprocess\.|\bBuffer\b/, `${file} uses Node`)
    if (domFree.some((name) => file.endsWith('/' + name))) {
      for (const banned of [/\bdocument\b/, /\bwindow\b/, /\bnavigator\b/]) assert.doesNotMatch(code, banned, `${file} uses ${banned}`)
    }
  }
})

test('the manual style sheet uses tokens, not literal colours', () => {
  const css = fs.readFileSync(new URL('web/styles/manual.css', root), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, 'a literal hex colour')
  assert.doesNotMatch(css, /\brgba?\(\s*\d/, 'a literal rgb() colour')
  assert.doesNotMatch(css, /url\(/, 'a url()')
  for (const selector of css.match(/(^|[\s,>+~(])\.[a-z][a-z0-9_-]*/gm) ?? []) {
    const name = selector.trim().replace(/^[,>+~(]/, '').trim()
    assert.ok(name.startsWith('.manual') || name.startsWith('.lt-') || name.startsWith('.is-'), `${name}: classes in manual.css start with "manual-"`)
  }
})

test('prose does not mention things the console does not have', () => {
  // Names of other consoles and their APIs have no place in an original manual.
  const all = Object.values(manualTexts()).join('\n').toLowerCase()
  for (const word of ['pico-8', 'pico8', 'tic-80', 'spr(', 'btnp(', 'cls(', 'pset(', 'mget(', 'sfx(']) {
    assert.ok(!all.includes(word), `the manual mentions "${word}"`)
  }
})
