// The studio's logic modules must run without a browser, and the whole studio must
// follow the hosting rules of docs/spec/08-web.md §1.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const root = new URL('../../../../', import.meta.url)
const DOM_FREE = ['web/views/studio/deck.js', 'web/views/studio/status.js', 'web/views/studio/meta.js', 'web/views/studio/cart-io.js']
const ALL = ['web/views/studio.js', ...fs.readdirSync(new URL('web/views/studio/', root)).map((name) => `web/views/studio/${name}`), 'web/styles/studio.css']

const withoutComments = (code) => code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')

test('the logic modules import in Node', async () => {
  assert.equal(typeof globalThis.document, 'undefined', 'this test must run without a DOM')
  for (const file of DOM_FREE) await import(new URL(file, root).href)
})

test('the logic modules do not mention the DOM or Node', () => {
  for (const file of DOM_FREE) {
    const code = withoutComments(fs.readFileSync(new URL(file, root), 'utf8'))
    for (const banned of [/\bdocument\b/, /\bwindow\b/, /\bnavigator\b/, /\blocalStorage\b/, /from 'node:/, /\bprocess\./, /\bBuffer\b/]) {
      assert.doesNotMatch(code, banned, `${file} uses ${banned}`)
    }
  }
})

test('the studio loads by relative path only and uses nothing the hosting page forbids', () => {
  for (const file of ALL) {
    const text = fs.readFileSync(new URL(file, root), 'utf8')
    const code = withoutComments(text)
    const refuse = (pattern, where, why) => assert.ok(!pattern.test(where), `${file} ${why} (${pattern.exec(where)?.[0]})`)
    refuse(/(?:from|import\()\s*['"]\//, text, 'imports an absolute path')
    refuse(/(?:from|import\()\s*['"]https?:/, text, 'imports from another host')
    refuse(/url\(\s*['"]?(?:\/|https?:)/, text, 'loads a url() from elsewhere')
    refuse(/\b(?:alert|confirm|prompt)\s*\(/, code, 'calls alert/confirm/prompt')
    refuse(/window\.(?:open|print)\b|pushState|replaceState|serviceWorker/, code, 'uses a forbidden API')
    refuse(/\blocalStorage\b|\bsessionStorage\b/, code, 'touches storage directly; use ui.storage()')
    refuse(/Date\.now\(|Math\.random\(/, code, 'uses the clock or randomness')
  }
})

test('studio.css uses tokens for every colour and only its own class prefix', () => {
  const css = fs.readFileSync(new URL('web/styles/studio.css', root), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, 'a literal hex colour')
  assert.doesNotMatch(css, /\b(?:rgb|rgba|hsl|hsla)\(\s*\d/, 'a literal rgb()/hsl() colour')
  const classes = [...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1])
  const foreign = [...new Set(classes.filter((name) => name !== 'studio' && !name.startsWith('studio-') && !name.startsWith('is-')))]
  assert.deepEqual(foreign, [], 'studio.css styles classes that belong to someone else')
})

test('every tool module the studio loads exists', () => {
  const source = fs.readFileSync(new URL('web/views/studio.js', root), 'utf8')
  const paths = [...source.matchAll(/import\('(\.\.\/tools\/[\w-]+\.js)'\)/g)].map((m) => m[1])
  assert.deepEqual(paths, ['../tools/code.js', '../tools/sprites.js', '../tools/map.js', '../tools/sound.js', '../tools/debug.js'])
  for (const path of paths) assert.ok(fs.existsSync(new URL(path, new URL('web/views/studio.js', root))), `${path} is missing`)
})
