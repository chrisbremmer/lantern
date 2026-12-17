// docs/spec/08-web.md §1 (hosting constraints), checked mechanically on every file the
// hosted page can load: index.html and everything under web/. The run-time half (links
// on screen, requests made, audio started from a click, the claude.hot round trip) is
// checked by tests/ui/smoke.mjs in a real browser.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseRoute, isReservedName } from '../../../../web/lib/router.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')

/** Every file under a directory, as repository-relative paths with forward slashes. */
function walk(dir) {
  const out = []
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) out.push(...walk(rel))
    else out.push(rel)
  }
  return out
}

const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8')
const WEB = walk('web')
const JS = WEB.filter((f) => f.endsWith('.js'))
const CSS = WEB.filter((f) => f.endsWith('.css'))
const HTML = ['index.html', ...WEB.filter((f) => f.endsWith('.html'))]
const MD = WEB.filter((f) => f.endsWith('.md'))

/**
 * JavaScript with comments removed and the contents of string, template and regular
 * expression literals blanked (quotes kept), so checks see code and not prose.
 * `${…}` inside templates is kept as code.
 * @param {string} source
 * @returns {string}
 */
function codeOnly(source) {
  let out = ''
  let i = 0
  const n = source.length
  /** Stack of open template literals: the brace depth at which each `${` was opened. */
  const templates = []
  let depth = 0
  let last = '' // last significant character of code, to tell a regex from a division
  const regexCanStart = () => last === '' || '(,=:[!&|?{};+-*%<>~^'.includes(last) || /\b(?:return|typeof|case|in|of|void|delete|throw|new)$/.test(out.trimEnd())

  const readTemplate = () => {
    // at the character after ` or after the } that closes a ${
    while (i < n) {
      const c = source[i]
      if (c === '\\') {
        i += 2
        continue
      }
      if (c === '`') {
        out += '`'
        i++
        last = '`'
        return
      }
      if (c === '$' && source[i + 1] === '{') {
        out += '${'
        i += 2
        templates.push(depth)
        depth++
        last = '{'
        return
      }
      if (c === '\n') out += '\n'
      i++
    }
  }

  while (i < n) {
    const c = source[i]
    const d = source[i + 1]
    if (c === '/' && d === '/') {
      while (i < n && source[i] !== '\n') i++
      continue
    }
    if (c === '/' && d === '*') {
      const end = source.indexOf('*/', i + 2)
      const stop = end < 0 ? n : end + 2
      out += source.slice(i, stop).replace(/[^\n]/g, '')
      i = stop
      continue
    }
    if (c === "'" || c === '"') {
      out += c
      i++
      while (i < n && source[i] !== c && source[i] !== '\n') i += source[i] === '\\' ? 2 : 1
      out += c
      i++
      last = c
      continue
    }
    if (c === '`') {
      out += '`'
      i++
      readTemplate()
      continue
    }
    if (c === '/' && regexCanStart()) {
      out += '/'
      i++
      let inClass = false
      while (i < n && source[i] !== '\n') {
        const r = source[i]
        if (r === '\\') {
          i += 2
          continue
        }
        if (r === '[') inClass = true
        else if (r === ']') inClass = false
        else if (r === '/' && !inClass) break
        i++
      }
      out += '/'
      i++
      while (i < n && /[a-z]/.test(source[i])) out += source[i++]
      last = '/'
      continue
    }
    if (c === '{') depth++
    if (c === '}') {
      depth--
      if (templates.length && templates[templates.length - 1] === depth) {
        templates.pop()
        out += '}'
        i++
        readTemplate()
        continue
      }
    }
    out += c
    if (!/\s/.test(c)) last = c
    i++
  }
  return out
}

/** Line number of an offset, for messages. */
const lineOf = (text, index) => text.slice(0, index).split('\n').length

/** All matches of a regex in a text as "file:line: excerpt". */
function hits(file, text, regex) {
  return [...text.matchAll(regex)].map((m) => `${file}:${lineOf(text, m.index)}: ${m[0].trim().slice(0, 80)}`)
}

test('the code stripper keeps code and blanks prose', () => {
  assert.equal(codeOnly(`a('alert(1)') // confirm(\nb`), `a('') \nb`)
  assert.equal(codeOnly('x = `say ${name("prompt(")} now` + y'), 'x = `${name("")}` + y')
  assert.equal(codeOnly('const r = /https?:\\/\\//g; z = a / b / c'), 'const r = //g; z = a / b / c')
  assert.equal(codeOnly('/* window.open() */ w()'), ' w()')
})

/** Static and literal dynamic import specifiers of a module. */
function importsOf(source) {
  return [
    ...source.matchAll(/^\s*(?:import|export)\s(?:[^'";]*?\sfrom\s)?\s*['"]([^'"]+)['"]/gm),
    ...source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g),
  ].map((m) => m[1])
}

test('every import is relative and resolves inside the repository', () => {
  const problems = []
  for (const file of JS) {
    for (const spec of importsOf(read(file))) {
      if (!/^\.\.?\//.test(spec)) {
        problems.push(`${file} imports "${spec}": use a relative path ("./…" or "../…")`)
        continue
      }
      const target = path.resolve(path.dirname(path.join(ROOT, file)), spec)
      if (!target.startsWith(ROOT + path.sep)) problems.push(`${file} imports "${spec}", which is outside the repository`)
      else if (!fs.existsSync(target)) problems.push(`${file} imports "${spec}", which does not exist`)
    }
  }
  assert.deepEqual(problems, [])
})

/** Every repository file the page can load as a module, starting from web/, followed through src/. */
function pageModules() {
  const seen = new Set()
  const queue = [...JS]
  while (queue.length) {
    const file = queue.pop()
    if (seen.has(file)) continue
    seen.add(file)
    for (const spec of importsOf(read(file))) {
      if (!/^\.\.?\//.test(spec)) continue
      const target = path.relative(ROOT, path.resolve(path.dirname(path.join(ROOT, file)), spec)).split(path.sep).join('/')
      if (fs.existsSync(path.join(ROOT, target)) && target.endsWith('.js')) queue.push(target)
    }
  }
  return [...seen]
}

test('everything the page imports from src/ runs in a browser: no Node built-ins, process or Buffer', () => {
  // 07-interfaces.md calls src/host Node-only, but the page uses three of its modules
  // (input.js, starter.js, report.js; see notes/issues/web-*.md). They must stay free of Node.
  const fromSrc = pageModules().filter((f) => f.startsWith('src/'))
  assert.ok(fromSrc.length > 10, 'the page uses the console core')
  const problems = []
  for (const file of fromSrc) {
    if (/^src\/cli\//.test(file)) problems.push(`${file}: the command-line tool is not for the page`)
    const code = codeOnly(read(file))
    problems.push(...hits(file, read(file), /from\s+['"]node:[^'"]*['"]|import\(\s*['"]node:[^'"]*['"]\)/g), ...hits(file, code, /\bprocess\.|\bBuffer\b|\brequire\(/g))
  }
  assert.deepEqual(problems, [])
})

test('no absolute "/" paths in imports, fetches, links, sources or styles', () => {
  const problems = []
  for (const file of JS) {
    const source = read(file)
    problems.push(
      ...hits(file, source, /(?:^|\n)\s*(?:import|export)\s[^'"]*?from\s+['"]\/[^'"]*['"]/g),
      ...hits(file, source, /\bimport\(\s*['"`]\/[^'"`]*['"`]/g),
      ...hits(file, source, /\bfetch\(\s*['"`]\/[^'"`]*/g),
      ...hits(file, source, /\bnew URL\(\s*['"`]\/(?!\/)[^'"`]*/g),
      ...hits(file, source, /\b(?:href|src|action)\s*[:=]\s*['"`]\/[^'"`]*/g),
      ...hits(file, source, /setAttribute\(\s*['"](?:href|src)['"]\s*,\s*['"`]\//g)
    )
  }
  for (const file of HTML) problems.push(...hits(file, read(file), /\b(?:href|src|action)\s*=\s*["']\/[^"']*/g))
  for (const file of CSS) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '')
    problems.push(...hits(file, css, /url\(\s*['"]?(?!data:|['"]?\.\.?\/)[^)]*\)/g), ...hits(file, css, /@import\b[^;]*/g))
  }
  for (const file of MD) problems.push(...hits(file, read(file), /\]\(\s*\/[^)]*\)/g))
  assert.deepEqual(problems, [])
})

test('no other hosts: no URLs to load, fetch or link to (XML namespace names are not requests)', () => {
  const NAMESPACE = /^https?:\/\/www\.w3\.org\//
  // 08-web.md §1: the about page may link (a plain <a href>, never a load) to the source.
  const SOURCE_LINK = { file: 'web/views/about.js', url: 'https://github.com/chrisbremmer/lantern' }
  const problems = []
  const urls = (file, text) =>
    [...text.matchAll(/\b(?:https?:)?\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+[^\s'"`)<>]*/gi)]
      .filter((m) => !NAMESPACE.test(m[0]))
      .filter((m) => !(file.endsWith(SOURCE_LINK.file) && m[0] === SOURCE_LINK.url))
      .map((m) => `${file}:${lineOf(text, m.index)}: ${m[0]}`)
  for (const file of JS) {
    // URLs inside strings are what matter here, so look at the source, minus comments.
    const source = read(file).replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, '')).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
    problems.push(...urls(file, source))
  }
  for (const file of [...HTML, ...CSS]) problems.push(...urls(file, read(file).replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '')))
  for (const file of MD) problems.push(...hits(file, read(file), /\]\(\s*(?:https?:)?\/\/[^)]*\)/g), ...hits(file, read(file), /<(?:img|script|iframe|link)\b[^>]*>/g))
  assert.deepEqual(problems, [])
})

test('no alert, confirm, prompt, window.open, print, popups, service workers, iframes or capture', () => {
  const problems = []
  for (const file of [...JS, ...HTML]) {
    const code = file.endsWith('.js') ? codeOnly(read(file)) : read(file).replace(/<!--[\s\S]*?-->/g, '')
    problems.push(
      ...hits(file, code, /(?<![.\w$])(?:alert|confirm|prompt)\s*\(/g),
      ...hits(file, code, /\b(?:window|globalThis|self|top|parent)\s*\.\s*(?:alert|confirm|prompt|open|print)\b/g),
      ...hits(file, code, /(?<![.\w$])(?:open|print)\s*\(\s*\)(?!\s*\{)/g).filter((hit) => {
        const name = hit.match(/(open|print)\s*\(/)[1]
        const ownDeclaration = new RegExp(`\\bfunction\\s+${name}\\b|\\b(?:const|let|var)\\s+${name}\\b|\\bget\\s+${name}\\s*\\(`)
        return !ownDeclaration.test(code)
      }),
      ...hits(file, code, /\bserviceWorker\b|\bgetUserMedia\b|\bgetDisplayMedia\b|\bshowModalDialog\b|\bdocument\.domain\b/g),
      ...hits(file, code, /<iframe\b|['"`]iframe['"`]|\bHTMLIFrameElement\b|\bshowSaveFilePicker\b/g)
    )
  }
  assert.deepEqual(problems, [])
})

test('routes are plain "#name" hashes the router knows, and nothing else changes the address', () => {
  const problems = []
  const checkHash = (where, hash) => {
    const sample = hash.replace(/\$\{[^}]*\}/g, 'x')
    if (!/^#[A-Za-z0-9-]+$/.test(sample)) problems.push(`${where}: "${hash}" is not a plain #name`)
    else if (isReservedName(sample.slice(1))) problems.push(`${where}: "${hash}" is a name the hosting page reserves`)
    else if (sample === hash && parseRoute(hash).fallback) problems.push(`${where}: "${hash}" is not a route the app has`)
  }
  for (const file of JS) {
    const source = read(file)
    const code = codeOnly(source)
    problems.push(...hits(file, code, /\b(?:pushState|replaceState)\b|\blocation\.(?:search|pathname)\s*=|\bURLSearchParams\b|\blocation\.search\b/g))
    // Hashes that become addresses: links and navigation calls.
    const routeLiterals = /(?:\bhref\s*[:=]\s*|\bnavigate\(\s*|\blocation\.hash\s*=\s*|\blocation\.replace\(\s*|\blocation\.assign\(\s*)(['"`])(#[^'"`]*)\1(\s*\+)?/g
    // '#' + name is checked where it is used (and by the router at run time): read it as '#x'.
    for (const m of source.matchAll(routeLiterals)) checkHash(`${file}:${lineOf(source, m.index)}`, m[3] ? `${m[2]}\${x}` : m[2])
    for (const m of source.matchAll(/\b(?:location\.href|location)\s*=\s*['"`]([^'"`]*)/g)) problems.push(`${file}:${lineOf(source, m.index)}: sets the whole address to "${m[1]}"; set location.hash instead`)
  }
  for (const file of HTML) for (const m of read(file).matchAll(/\bhref\s*=\s*"(#[^"]*)"/g)) checkHash(`${file}:${lineOf(read(file), m.index)}`, m[1])
  for (const file of MD) {
    const text = read(file)
    for (const m of text.matchAll(/\]\(\s*(#[^)\s]*)\s*\)/g)) checkHash(`${file}:${lineOf(text, m.index)}`, m[1])
  }
  assert.deepEqual(problems, [])
})

test('the router itself never produces a reserved or malformed route', () => {
  for (const name of ['settings', 'sidebar', 'customize', 'upgrade', 'downloads', 'comment-12', '/play', 'a=b', 'play?x', 'play/glow-worm']) {
    assert.equal(parseRoute('#' + name).fallback, true, `#${name} must fall back to the library`)
  }
  for (const hash of ['#library', '#play', '#play-glow-worm', '#studio', '#studio-glow-worm', '#manual', '#manual-wick']) {
    const route = parseRoute(hash)
    assert.equal(route.fallback, false, hash)
    assert.equal(route.hash, hash)
  }
})

test('localStorage is touched only inside the two storage wrappers, and they never throw', async () => {
  const WRAPPERS = ['web/lib/ui/layout.js', 'web/lib/runtime/storage.js']
  const problems = []
  for (const file of [...JS, ...HTML]) {
    const code = file.endsWith('.js') ? codeOnly(read(file)) : read(file)
    for (const hit of hits(file, code, /\b(?:localStorage|sessionStorage|indexedDB|document\.cookie)\b/g)) if (!WRAPPERS.includes(file)) problems.push(`${hit} — use ui.storage() (web/lib/ui.js) or safeStorage() (web/lib/runtime/storage.js)`)
  }
  assert.deepEqual(problems, [])

  // Behaviour: a storage that throws on every touch, and one that is missing, change nothing.
  const throwing = {
    getItem() {
      throw new Error('SecurityError')
    },
    setItem() {
      throw new Error('QuotaExceededError')
    },
    removeItem() {
      throw new Error('SecurityError')
    },
  }
  const { createStorage } = await import(pathToFileURL(path.join(ROOT, 'web/lib/ui/storage-core.js')).href)
  for (const backend of [() => throwing, () => null, () => { throw new Error('access denied') }]) {
    const store = createStorage('lantern.test.hosting', backend)
    assert.doesNotThrow(() => store.set({ a: 1 }))
    assert.equal(store.set({ a: 1 }), false, 'set says the value did not reach storage')
    assert.deepEqual(store.get(null), { a: 1 }, 'the value is kept in memory for the life of the page')
    assert.doesNotThrow(() => store.remove())
  }
  const { safeStorage } = await import(pathToFileURL(path.join(ROOT, 'web/lib/runtime/storage.js')).href)
  for (const backend of [throwing, null]) {
    const store = safeStorage(backend)
    assert.doesNotThrow(() => store.set('k', 'v'))
    assert.equal(store.get('k'), 'v')
    assert.doesNotThrow(() => store.remove('k'))
  }
})

test('audio is created only by AudioOut.unlock(), and unlock() is called only from gesture handlers', async () => {
  const problems = []
  for (const file of JS) {
    const code = codeOnly(read(file))
    if (file !== 'web/lib/audio-out.js') problems.push(...hits(file, code, /\b(?:AudioContext|webkitAudioContext|OfflineAudioContext|AudioWorklet)\b/g).map((h) => `${h} — sound goes through web/lib/audio-out.js`))
    for (const hit of hits(file, code, /\.unlock\(\s*\)/g)) {
      if (!['web/lib/runtime.js', 'web/tools/sound.js', 'web/tools/sound/player.js'].includes(file)) problems.push(`${hit} — only the runtime's gesture listeners and the sound tool's buttons unlock audio`)
    }
    for (const hit of hits(file, code, /\.(?:requestFullscreen|webkitRequestFullscreen|requestPointerLock)\b/g)) {
      if (file !== 'web/views/play.js') problems.push(`${hit} — fullscreen and pointer lock belong to the player's buttons`)
    }
  }
  assert.deepEqual(problems, [])

  // Behaviour: making an AudioOut creates no context; unlock() does, once; a refusal is quiet.
  const { AudioOut } = await import(pathToFileURL(path.join(ROOT, 'web/lib/audio-out.js')).href)
  let made = 0
  const fakeContext = () => {
    made++
    return { state: 'suspended', sampleRate: 48000, currentTime: 0, destination: {}, createGain: () => ({ gain: { value: 1 }, connect() {} }), resume: () => Promise.resolve(), close: () => Promise.resolve() }
  }
  const out = new AudioOut({ createContext: fakeContext })
  assert.equal(made, 0, 'no AudioContext before unlock()')
  assert.equal(out.unlock(), true)
  assert.equal(out.unlock(), true)
  assert.equal(made, 1, 'unlock() creates exactly one context')
  const refused = new AudioOut({ createContext: () => { throw new Error('NotAllowedError') } })
  assert.equal(refused.unlock(), false, 'a refused context is reported, not thrown')

  // The runtime asks for sound only from its pointerdown/keydown listeners, or when the
  // browser says a gesture is active right now.
  const runtime = read('web/lib/runtime.js')
  assert.match(runtime, /addEventListener\('pointerdown', this\._onGesture/, 'the runtime listens for clicks to unlock audio')
  assert.match(runtime, /addEventListener\('keydown', this\._onGesture/, 'and for key presses')
  assert.match(read('web/lib/runtime.js'), /userActivation/, 'the runtime checks navigator.userActivation before unlocking outside a listener')
})

test('clipboard writes go through ui.copyText, which has a textarea fallback', () => {
  const problems = []
  for (const file of JS) {
    const code = codeOnly(read(file))
    for (const hit of hits(file, code, /\bclipboard\s*\.\s*writeText\b/g)) if (!file.startsWith('web/lib/ui/')) problems.push(`${hit} — use ui.copyText(text)`)
    // An image (the player's screenshot) cannot go through copyText; it must expect refusal.
    for (const hit of hits(file, code, /\bclipboard\s*\.\s*write\s*\(/g)) if (!/try\s*\{[^}]*clipboard\s*\.\s*write\s*\(/.test(code)) problems.push(`${hit} — wrap it in try/catch: the clipboard may be refused`)
  }
  assert.deepEqual(problems, [])
  const kit = WEB.filter((f) => f.startsWith('web/lib/ui/') && f.endsWith('.js')).map(read).join('\n')
  assert.match(kit, /export (?:async )?function copyText\b/, 'ui.copyText exists')
  assert.match(kit, /execCommand\(\s*['"]copy['"]\s*\)|\.select\(\)/, 'copyText falls back to selecting text in a textarea')
})

test('web/app.js registers the claude.hot snapshot and restores from claude.hot.data, then localStorage', () => {
  const app = codeOnly(read('web/app.js'))
  assert.match(app, /claude\?\.hot\?\.snapshot\?*\.?\(/, 'window.claude?.hot?.snapshot(() => state) is called')
  assert.match(app, /claude\?\.hot\?\.data/, 'window.claude?.hot?.data is read on boot')
  assert.match(read('web/app.js'), /route:\s*location\.hash/, 'the snapshot holds the route')
  assert.match(read('web/app.js'), /draft:\s*draftOf\(/, 'the snapshot holds the workspace cart')
  assert.ok(app.indexOf('hotData()') < app.indexOf('draftStore.get('), 'the hot data is tried before localStorage')
})

test('index.html: title, then claude:search with two to four sentences, then a viewport without viewport-fit', () => {
  const html = read('index.html')
  const title = html.indexOf('<title>')
  const search = html.indexOf('<meta name="claude:search"')
  const viewport = html.indexOf('<meta name="viewport"')
  assert.ok(title > 0 && search > title && viewport > search, 'the order is <title>, claude:search, viewport')
  const content = html.match(/<meta name="claude:search" content="([^"]+)"/)[1]
  const sentences = content.split(/(?<=[.!?])\s+/).filter(Boolean)
  assert.ok(sentences.length >= 2 && sentences.length <= 4, `claude:search has ${sentences.length} sentences`)
  assert.doesNotMatch(html.match(/<meta name="viewport"[^>]*>/)[0], /viewport-fit/)
  assert.match(html, /<script type="module" src="\.\/web\/app\.js"><\/script>/, 'index.html imports ./web/app.js')
  assert.doesNotMatch(html, /<script(?![^>]*src="\.\/)[^>]*src=/, 'every script is loaded by a ./ path')
})
