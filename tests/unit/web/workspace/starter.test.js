import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { parseCart } from '../../../../src/cart/text.js'
import { buildCart } from '../../../../src/cart/build.js'
import { Machine } from '../../../../src/machine/machine.js'
import { starterCart } from '../../../../src/host/starter.js'
import { newCartText, titleFromName, NEW_CART_TITLE, Workspace } from '../../../../web/lib/workspace.js'

const source = (path) => fs.readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8')

test('the new cart is the starter cart that `lantern new` writes', () => {
  assert.equal(NEW_CART_TITLE, 'Untitled')
  assert.equal(newCartText(), starterCart({ title: 'Untitled', author: '' }))
  assert.equal(newCartText({ title: 'Glow Worm', author: 'Me' }), starterCart({ title: 'Glow Worm', author: 'Me' }))
  assert.equal(titleFromName('glow-worm'), 'Glow Worm')
})

test('the new cart parses, builds without warnings and has something in every editor', () => {
  const text = newCartText({ title: 'My Game' })
  const parsed = parseCart(text)
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.warnings, [])
  assert.equal(parsed.cart.meta.title, 'My Game')
  assert.ok(parsed.cart.code.includes('fn update()'))
  for (const name of ['sprites', 'flags', 'map', 'audio']) {
    assert.ok(parsed.cart[name].some((b) => b !== 0), `${name} should not be empty`)
  }
  const built = buildCart(text)
  assert.equal(built.ok, true, JSON.stringify(built.errors))
  assert.deepEqual(built.warnings, [])
})

test('the new cart runs for ten seconds without a fault and draws something', () => {
  const ws = new Workspace()
  const machine = new Machine()
  machine.load(ws.build().rom)
  for (let tick = 0; tick < 600; tick++) machine.tick(tick % 120 < 60 ? 0b10 : 0b01, 0)
  assert.equal(machine.fault, null)
  assert.equal(machine.state, 'running')
  assert.ok(new Set(machine.front).size >= 3, 'the frame should use several colours')
})

test('the modules the browser borrows from src/host stay free of Node', () => {
  // web/ imports these two files although src/host is Node-only by convention
  // (docs/spec/07-interfaces.md). That is safe only while they import nothing from Node.
  const allowed = {
    'src/host/starter.js': [],
    'src/host/input.js': ['../spec/memory.js'],
  }
  for (const [file, imports] of Object.entries(allowed)) {
    const text = source(file)
    const found = [...text.matchAll(/^\s*(?:import|export)\b[^'"\n]*\bfrom\s*['"]([^'"]+)['"]/gm)].map((m) => m[1])
    const bare = [...text.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm)].map((m) => m[1])
    assert.deepEqual([...found, ...bare].sort(), imports, `${file} imports`)
    assert.doesNotMatch(text, /\bimport\s*\(/, `${file}: dynamic import`)
    assert.doesNotMatch(text, /\b(process|Buffer|require|__dirname|__filename)\b\s*[.(\[]/, `${file}: Node globals`)
  }
})

test('nothing under web/lib/workspace or web/lib/library touches the DOM or Node', () => {
  const root = new URL('../../../../web/lib/', import.meta.url)
  const files = ['workspace.js', 'library.js']
  for (const dir of ['workspace', 'library']) {
    for (const name of fs.readdirSync(new URL(`${dir}/`, root))) if (name.endsWith('.js')) files.push(`${dir}/${name}`)
  }
  assert.ok(files.length >= 6)
  for (const file of files) {
    const text = fs.readFileSync(new URL(file, root), 'utf8')
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    assert.doesNotMatch(code, /\b(document|window|navigator|localStorage|sessionStorage)\b\s*[.\[]/, `${file}: DOM`)
    assert.doesNotMatch(code, /from\s*['"]node:/, `${file}: node: import`)
    assert.doesNotMatch(code, /\b(process|Buffer|require)\b\s*[.(\[]/, `${file}: Node globals`)
    for (const m of code.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)) {
      assert.match(m[1], /^\.\.?\//, `${file}: import "${m[1]}" must be relative`)
    }
    assert.doesNotMatch(code, /fetch\(\s*['"]\//, `${file}: fetch of an absolute path`)
  }
})
