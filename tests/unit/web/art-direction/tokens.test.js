// The design system holds together: tokens.css carries Lantern-16 exactly, no other
// style sheet paints with a literal colour or a private font size, the roles of the UI
// (text, secondary text, the accent) can be read on every surface, and the JS copy of
// the secondary text colour matches the CSS one.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { DEFAULT_PALETTE, PALETTE_NAMES } from '../../../../src/spec/memory.js'
import { resolveColor } from '../../../../web/lib/ui/palette.js'

const ROOT = new URL('../../../../', import.meta.url)
const STYLES = new URL('web/styles/', ROOT)
const read = (name) => fs.readFileSync(new URL(name, STYLES), 'utf8')
const sheets = fs.readdirSync(STYLES).filter((name) => name.endsWith('.css'))
const tokens = read('tokens.css')

/** Every `--name: value;` declared in tokens.css, with var() references resolved. */
function tokenTable() {
  const raw = new Map()
  for (const m of tokens.matchAll(/^\s*(--[a-z0-9-]+):\s*([^;]+);/gm)) if (!raw.has(m[1])) raw.set(m[1], m[2].trim())
  const resolve = (value, depth = 0) => (depth > 8 ? value : value.replace(/var\((--[a-z0-9-]+)\)/g, (_, name) => resolve(raw.get(name) ?? '', depth + 1)))
  return new Map([...raw].map(([name, value]) => [name, resolve(value)]))
}

const hex = (rgb) => '#' + rgb.map((c) => c.toString(16).padStart(2, '0')).join('')
const channels = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
const luminance = (h) => {
  const [r, g, b] = channels(h).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** The style sheet with its comments taken out, so a comment may mention #fff. */
const code = (name) => read(name).replace(/\/\*[\s\S]*?\*\//g, '')

test('tokens.css carries Lantern-16 exactly, by index and by name', () => {
  const table = tokenTable()
  DEFAULT_PALETTE.forEach((rgb, i) => {
    assert.equal(table.get(`--pal-${i}`)?.toLowerCase(), hex(rgb), `--pal-${i} should be ${PALETTE_NAMES[i]} ${hex(rgb)}`)
  })
})

test('no style sheet but tokens.css paints with a literal colour', () => {
  for (const name of sheets.filter((n) => n !== 'tokens.css')) {
    const found = code(name).match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(\s*\d/g)
    assert.equal(found, null, `${name} uses ${found?.join(', ')}: define the colour in tokens.css and use the custom property`)
  }
})

test('font sizes come from the type scale', () => {
  for (const name of sheets.filter((n) => n !== 'tokens.css')) {
    for (const m of code(name).matchAll(/font-size:\s*([^;]+);/g)) {
      const value = m[1].trim()
      const ok = /^var\(--(fs-[a-z]+|code-size)\)$/.test(value) || ['inherit', '0', '0.93em'].includes(value)
      assert.ok(ok, `${name}: font-size: ${value} is not on the type scale (--fs-xs … --fs-xl, --fs-code)`)
    }
  }
})

test('text can be read on every surface', () => {
  const table = tokenTable()
  const surfaces = ['--bg-well', '--bg', '--bg-bench', '--bg-raised', '--bg-control', '--bg-control-hover', '--bg-selected']
  for (const role of ['--text', '--text-body', '--text-dim', '--accent', '--warn']) {
    for (const surface of surfaces) {
      const ratio = contrast(table.get(role), table.get(surface))
      assert.ok(ratio >= 4.5, `${role} on ${surface} is ${ratio.toFixed(2)}:1; text needs 4.5:1`)
    }
  }
  // The focus ring must stand out from every surface it can be drawn on (3:1 for non-text).
  for (const surface of surfaces) assert.ok(contrast(table.get('--focus'), table.get(surface)) >= 3, `--focus on ${surface}`)
  // Dark ink on the accent (primary buttons, selected segments).
  assert.ok(contrast(table.get('--text-on-accent'), table.get('--accent')) >= 7)
})

test('the canvas role "dim" is the same colour as --text-dim', () => {
  assert.equal(resolveColor('dim').toLowerCase(), tokenTable().get('--text-dim').toLowerCase())
})

test('syntax colours are defined once, in tokens.css, and used by all three highlighters', () => {
  const table = tokenTable()
  for (const name of ['keyword', 'type', 'number', 'string', 'builtin', 'call', 'constant', 'punct', 'plain', 'comment']) {
    assert.ok(table.has(`--syn-${name}`), `tokens.css defines --syn-${name}`)
  }
  for (const sheet of ['tool-code.css', 'tool-debug.css', 'manual.css']) {
    assert.match(read(sheet), /var\(--syn-keyword\)/, `${sheet} colours keywords with --syn-keyword`)
    assert.doesNotMatch(code(sheet), /--tok-/, `${sheet} has no private syntax palette`)
  }
})

test('the style sheets index.html links all exist, tokens first', () => {
  const html = fs.readFileSync(new URL('index.html', ROOT), 'utf8')
  const linked = [...html.matchAll(/href="\.\/web\/styles\/([a-z-]+\.css)"/g)].map((m) => m[1])
  assert.equal(linked[0], 'tokens.css')
  for (const name of linked) assert.ok(sheets.includes(name), `index.html links ${name}, which is missing`)
  for (const name of sheets) assert.ok(linked.includes(name), `${path.join('web/styles', name)} is not linked from index.html`)
})
