// The DOM-free parts of the UI kit must load and run without a browser.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const DOM_FREE = ['web/lib/router.js', 'web/lib/ui/keys-core.js', 'web/lib/ui/storage-core.js', 'web/lib/ui/icons.js', 'web/lib/ui/pixel-font.js', 'web/lib/ui/palette.js', 'web/lib/ui/scale.js']
const root = new URL('../../../../', import.meta.url)

test('DOM-free modules import in Node', async () => {
  assert.equal(typeof globalThis.document, 'undefined', 'this test must run without a DOM')
  for (const file of DOM_FREE) await import(new URL(file, root).href)
})

test('DOM-free modules do not mention the DOM or Node', () => {
  for (const file of DOM_FREE) {
    const code = fs.readFileSync(new URL(file, root), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
    for (const banned of [/\bdocument\b/, /\bwindow\b/, /\bnavigator\b/, /\blocalStorage\b/, /from 'node:/, /\bprocess\./, /\bBuffer\b/]) {
      assert.doesNotMatch(code, banned, `${file} uses ${banned}`)
    }
  }
})

test('web code loads by relative path only and makes no requests to other hosts', () => {
  const files = ['index.html', 'web/app.js', 'web/lib/ui.js', 'web/lib/router.js', ...fs.readdirSync(new URL('web/lib/ui/', root)).map((name) => `web/lib/ui/${name}`), 'web/styles/tokens.css', 'web/styles/base.css', 'web/styles/components.css']
  for (const file of files) {
    const text = fs.readFileSync(new URL(file, root), 'utf8')
    assert.doesNotMatch(text, /(?:from|import\()\s*['"]\//, `${file} imports an absolute path`)
    assert.doesNotMatch(text, /(?:src|href)=["']\//, `${file} links an absolute path`)
    assert.doesNotMatch(text, /url\(\s*['"]?(?:\/|https?:)/, `${file} loads a url() from elsewhere`)
    assert.doesNotMatch(text, /(?:src|href)=["']https?:/, `${file} links another host`)
    assert.doesNotMatch(text, /\b(?:alert|confirm|prompt)\s*\((?!\))/, `${file} calls alert/confirm/prompt`)
    assert.doesNotMatch(text, /window\.(?:open|print)\b|pushState|serviceWorker/, `${file} uses a forbidden API`)
  }
})

test('index.html follows the hosting rules', () => {
  const html = fs.readFileSync(new URL('index.html', root), 'utf8')
  const title = html.indexOf('<title>')
  const search = html.indexOf('<meta name="claude:search"')
  const viewport = html.indexOf('<meta name="viewport"')
  assert.ok(title > 0 && search > title && viewport > search, 'title, then claude:search, then viewport')
  const content = html.match(/<meta name="claude:search" content="([^"]+)"/)[1]
  const sentences = content.split(/(?<=\.)\s+/).filter(Boolean)
  assert.ok(sentences.length >= 2 && sentences.length <= 4, `claude:search has ${sentences.length} sentences`)
  assert.doesNotMatch(html.match(/<meta name="viewport"[^>]*>/)[0], /viewport-fit/)
  assert.match(html, /<script type="module" src="\.\/web\/app\.js"><\/script>/)
  for (const sheet of ['tokens', 'base', 'components', 'library', 'play', 'studio', 'manual', 'tool-code', 'tool-sprites', 'tool-map', 'tool-sound', 'tool-debug']) {
    assert.ok(html.includes(`href="./web/styles/${sheet}.css"`), `${sheet}.css is linked`)
    assert.ok(fs.existsSync(new URL(`web/styles/${sheet}.css`, root)), `${sheet}.css exists`)
  }
  const order = ['tokens', 'base', 'components', 'library'].map((sheet) => html.indexOf(`${sheet}.css`))
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'tokens, base, components come first, in that order')
})
