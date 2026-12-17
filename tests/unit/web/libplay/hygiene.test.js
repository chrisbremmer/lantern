// House rules for the library and the player, checked on the files themselves:
// docs/spec/08-web.md §1 (hosting) and docs/web-style-guide.md.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8')
const list = (dir) =>
  fs
    .readdirSync(path.join(ROOT, dir), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
    .map((entry) => `${dir}/${entry.name}`)

const SCRIPTS = ['web/views/library.js', 'web/views/play.js', ...list('web/views/library'), ...list('web/views/play')]
const SHEETS = ['web/styles/library.css', 'web/styles/play.css']
/** Modules that must work without a page (and are unit-tested in Node). */
const NO_DOM = ['web/views/library/shelf.js', 'web/views/library/scheduler.js', 'web/views/library/poster-job.js', 'web/views/play/pad-core.js', 'web/views/play/fault.js']

/** Source without comments and string contents, for checks about code rather than prose. */
function codeOnly(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')
}

test('every import is a relative path into this repository', () => {
  for (const file of SCRIPTS) {
    const source = read(file)
    const specifiers = [...source.matchAll(/(?:^|\n)\s*(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]/g), ...source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1])
    for (const specifier of specifiers) {
      assert.match(specifier, /^\.\.?\//, `${file} imports "${specifier}": imports must be relative`)
      const target = path.resolve(path.dirname(path.join(ROOT, file)), specifier)
      assert.ok(fs.existsSync(target), `${file} imports "${specifier}", which does not exist`)
      assert.ok(target.startsWith(ROOT + path.sep), `${file} imports "${specifier}" from outside the repository`)
    }
  }
})

test('nothing the hosting forbids: no alert/confirm/prompt, popups, printing, raw storage, absolute paths or other sites', () => {
  for (const file of SCRIPTS) {
    const code = codeOnly(read(file))
    assert.doesNotMatch(code, /\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/, `${file} calls alert, confirm or prompt`)
    assert.doesNotMatch(code, /\bwindow\.(?:open|print)\b|\bprint\(\)/, `${file} opens a window or prints`)
    assert.doesNotMatch(code, /\b(?:localStorage|sessionStorage|indexedDB)\b/, `${file} touches storage directly; use ui.storage`)
    assert.doesNotMatch(code, /\bserviceWorker\b|\biframe\b/, `${file} uses a service worker or an iframe`)
    assert.doesNotMatch(code, /['"`]https?:\/\//, `${file} names another site`)
    assert.doesNotMatch(code, /\bfetch\(\s*['"`]\//, `${file} fetches an absolute path`)
    assert.doesNotMatch(code, /(?:href|src):\s*['"`]\//, `${file} links to an absolute path`)
    assert.doesNotMatch(code, /\bMath\.random\b/, `${file} uses Math.random`)
  }
})

test('links are plain "#name" hashes', () => {
  for (const file of SCRIPTS) {
    const code = codeOnly(read(file))
    for (const match of code.matchAll(/['"`]#([^'"`]*)['"`]/g)) {
      const hash = match[1].replace(/\$\{[^}]*\}/g, 'x')
      assert.match(hash, /^[a-z][a-z0-9-]*$/, `${file} has the hash "#${match[1]}": routes are "#name" or "#name-slug", nothing else`)
    }
  }
})

test('the modules that are tested without a page do not reach for one', async () => {
  for (const file of NO_DOM) {
    const code = codeOnly(read(file))
    assert.doesNotMatch(code, /\b(?:document|window|navigator|localStorage|HTMLElement|matchMedia|getComputedStyle)\b/, `${file} uses the DOM`)
    assert.doesNotMatch(code, /from\s+['"]node:/, `${file} imports from Node`)
    assert.doesNotMatch(code, /lib\/ui(?:\.js|\/)/, `${file} imports the UI kit`)
    // And they really do load here.
    const module = await import(pathToFileURL(path.join(ROOT, file)).href)
    assert.ok(Object.keys(module).length > 0, `${file} exports something`)
  }
})

test('the views export mount(el, ctx)', async () => {
  for (const file of ['web/views/library.js', 'web/views/play.js']) {
    const source = read(file)
    assert.match(source, /export\s+(?:async\s+)?function\s+mount\s*\(\s*el\s*,\s*ctx\s*\)/, `${file} exports mount(el, ctx)`)
    assert.match(source, /unmount\s*\(\s*\)\s*\{/, `${file} returns an unmount()`)
  }
})

test('the style sheets use tokens: no literal colours, fonts or shadows of their own', () => {
  for (const file of SHEETS) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '')
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, `${file} has a hex colour`)
    assert.doesNotMatch(css, /\b(?:rgba?|hsla?)\(\s*[\d.]/, `${file} has a literal rgb()/hsl() colour`)
    assert.doesNotMatch(css, /:\s*(?:white|black|red|yellow|gold|orange|purple|blue|green|gr[ae]y)\s*[;}]/, `${file} names a colour`)
    assert.doesNotMatch(css, /font-family:\s*(?!\s|var\(|inherit)/, `${file} names a font`)
    // Stripes with hard edges (the ridges and pins of a cartridge) are drawn as a
    // gradient whose two stops coincide; anything softer is not allowed.
    const soft = css.replace(/linear-gradient\(90deg, var\(--[\w-]+\) (\d+px), transparent \1\)/g, 'stripes')
    assert.doesNotMatch(soft, /gradient\(|\bblur\(|border-radius:\s*(?!\s|0\b)/, `${file} has a soft gradient, a blur or a round corner`)
    assert.doesNotMatch(css, /@import|url\(/, `${file} pulls in another file`)
  }
})

test("the style sheets keep to their own class names and leave the kit's alone", () => {
  const prefixes = { 'web/styles/library.css': 'library', 'web/styles/play.css': 'play' }
  for (const file of SHEETS) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '')
    const selectors = [...css.matchAll(/(^|\})\s*([^{}@]+)\{/g)].map((m) => m[2]).join(',')
    const classes = new Set([...selectors.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]))
    assert.ok(classes.size > 10, `${file} has rules`)
    for (const name of classes) {
      if (name === 'is-held' || name === 'is-on') continue // states of our own elements
      assert.ok(name === prefixes[file] || name.startsWith(`${prefixes[file]}-`), `${file} styles ".${name}": only ${prefixes[file]}-* classes belong here`)
    }
  }
})

test('every class the style sheets name is one the scripts create', () => {
  const scripts = SCRIPTS.map(read).join('\n')
  for (const file of SHEETS) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '')
    const selectors = [...css.matchAll(/(^|\})\s*([^{}@]+)\{/g)].map((m) => m[2]).join(',')
    const classes = new Set([...selectors.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]))
    for (const name of classes) {
      assert.ok(scripts.includes(name), `${file} styles ".${name}", which no script of the library or the player creates`)
    }
  }
})
