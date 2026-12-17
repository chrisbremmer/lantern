// Carts in and out of the studio as text: tidying what was pasted, the reasons a text
// is not a cart, file names for export, and when replacing the cart needs a question.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { Workspace } from '../../../../web/lib/workspace.js'
import { serializeCart } from '../../../../src/cart/text.js'
import { tidyCartText, readCartText, exportFilename, hasUnexportedWork, describeUnwritable, CART_MAGIC, MAX_IMPORT_CHARS } from '../../../../web/views/studio/cart-io.js'

const HELLO = fs.readFileSync(new URL('../../../../games/hello-lantern.lantern', import.meta.url), 'utf8')
const SMALL = 'lantern cart v1\ntitle: Small\n\n== code ==\nfn draw() { clear(2) }\n'

test('a cart file reads as it is', () => {
  const read = readCartText(HELLO)
  assert.equal(read.ok, true)
  assert.equal(read.text, HELLO)
  assert.equal(read.cart.meta.title, 'Hello Lantern')
  assert.deepEqual(read.warnings, [])
})

test('what the studio exports, it imports again unchanged', () => {
  const workspace = new Workspace({ cart: HELLO })
  workspace.edit('meta', 'Rename', (cart) => void (cart.meta.title = 'Round Trip'))
  workspace.edit('sprites', 'Dot', (cart) => void (cart.sprites[5] = 0x6c))
  const exported = workspace.toText()
  const read = readCartText(exported)
  assert.equal(read.ok, true)
  const other = new Workspace()
  other.load(read.text)
  assert.equal(other.toText(), exported)
  assert.equal(serializeCart(read.cart), exported)
})

test('tidyCartText drops a byte-order mark, leading blank lines and a Markdown fence', () => {
  assert.equal(tidyCartText('﻿' + SMALL), SMALL)
  assert.equal(tidyCartText('\n\n   \n' + SMALL), SMALL)
  assert.equal(tidyCartText('```\n' + SMALL + '```\n'), SMALL)
  assert.equal(tidyCartText('```text\n' + SMALL + '```'), SMALL)
  assert.equal(tidyCartText('~~~\n' + SMALL + '~~~\n\n'), SMALL)
  assert.equal(tidyCartText(SMALL), SMALL, 'a plain cart is untouched')
  assert.equal(tidyCartText(42), '')
})

test('a fence inside the code of an unfenced cart is left alone', () => {
  const cart = 'lantern cart v1\ntitle: T\n\n== code ==\n// ```\nfn draw() { }\n// ```\n'
  assert.equal(tidyCartText(cart), cart)
  assert.equal(readCartText(cart).ok, true)
})

test('pasted with a fence or leading blank lines still loads', () => {
  for (const wrapped of ['\n\n' + SMALL, '```\n' + SMALL + '```', '﻿' + SMALL]) {
    const read = readCartText(wrapped)
    assert.equal(read.ok, true)
    assert.equal(read.cart.meta.title, 'Small')
    assert.ok(read.text.startsWith(CART_MAGIC))
  }
})

test('nothing pasted: says what a cart starts with', () => {
  for (const empty of ['', '   \n ', null, undefined]) {
    const read = readCartText(empty)
    assert.equal(read.ok, false)
    assert.match(read.message, /nothing to load/i)
    assert.match(read.message, /lantern cart v1/)
  }
  assert.equal(readCartText('', { source: 'empty.lantern' }).message, '"empty.lantern" is empty.')
})

test('text that is not a cart: quotes its first line and names the right one', () => {
  const read = readCartText('Dear diary,\ntoday I made a game')
  assert.equal(read.ok, false)
  assert.match(read.message, /does not look like a cart/)
  assert.match(read.message, /"Dear diary,"/)
  assert.match(read.message, /"lantern cart v1"/)
  const long = readCartText('x'.repeat(200))
  assert.ok(long.message.length < 260, 'a long first line is cut short')
  assert.match(readCartText('nope', { source: 'notes.txt' }).message, /^"notes\.txt" does not look like a cart/)
})

test('a ROM, a binary file and an absurdly long text are each named for what they are', () => {
  assert.match(readCartText('LNTN\u0001\u0002rest').message, /built ROM/)
  assert.match(readCartText('PNG\u0000\u0001\u0002').message, /is not text/)
  const huge = readCartText('lantern cart v1\n' + 'a'.repeat(MAX_IMPORT_CHARS))
  assert.equal(huge.ok, false)
  assert.match(huge.message, /far more than a cart can hold/)
})

test('a cart with mistakes: every problem with its line, up to four', () => {
  const broken = 'lantern cart v1\ntitle: Broken\n\n== sprites ==\n# 300\n== flags ==\n1: zz\n== map ==\n@ 900 900\n01\n== songs ==\n9: start=0\n== nonsense ==\n'
  const read = readCartText(broken)
  assert.equal(read.ok, false)
  assert.ok(read.errors.length >= 4, `the cart has ${read.errors.length} problems`)
  const lines = read.message.split('\n')
  assert.match(lines[0], new RegExp(`^This cart has ${read.errors.length} problems, so it was not loaded\\.$`))
  assert.equal(lines.filter((l) => /^Line \d+: /.test(l)).length, 4)
  assert.match(lines[1], new RegExp(`^Line ${read.errors[0].line}: `))
  if (read.errors.length > 4) assert.match(lines[lines.length - 1], new RegExp(`and ${read.errors.length - 4} more`))
  const one = readCartText('lantern cart v1\ntitle: One\n== flags ==\n1: zz\n', { source: 'one.lantern' })
  assert.match(one.message, /^"one\.lantern" has a problem, so it was not loaded\.\nLine 4: /)
})

test('the exported file is named after the title, then the slug', () => {
  assert.equal(exportFilename({ meta: { title: 'Glow Worm!' } }, null), 'glow-worm.lantern')
  assert.equal(exportFilename({ meta: { title: 'Glow Worm II' } }, 'glow-worm'), 'glow-worm-ii.lantern')
  assert.equal(exportFilename({ meta: { title: '???' } }, 'glow-worm'), 'glow-worm.lantern')
  assert.equal(exportFilename({ meta: { title: '' } }, null), 'cart.lantern')
  assert.equal(exportFilename(null), 'cart.lantern')
})

test('unexported work: only a dirty cart, and only until that exact text was exported', () => {
  const workspace = new Workspace({ cart: SMALL })
  assert.equal(hasUnexportedWork(workspace, null), false, 'a freshly loaded cart has nothing to lose')
  workspace.edit('meta', 'Rename', (cart) => void (cart.meta.title = 'Edited'))
  assert.equal(hasUnexportedWork(workspace, null), true)
  const exported = workspace.toText()
  assert.equal(hasUnexportedWork(workspace, exported), false, 'exported as it is now')
  workspace.edit('meta', 'Rename', (cart) => void (cart.meta.title = 'Edited again'))
  assert.equal(hasUnexportedWork(workspace, exported), true, 'edited since the export')
  workspace.undo()
  assert.equal(hasUnexportedWork(workspace, exported), false, 'back at the exported text')
  workspace.undo()
  assert.equal(hasUnexportedWork(workspace, exported), false, 'back at the loaded cart: not dirty')
  assert.equal(hasUnexportedWork(null, null), false)
})

test('a cart that cannot be written counts as unexported and says why', () => {
  const workspace = new Workspace({ cart: SMALL })
  workspace.edit('code', 'Type', (cart) => void (cart.code = 'fn draw() { }\n== map =='))
  assert.equal(workspace.textOrNull(), null)
  assert.equal(hasUnexportedWork(workspace, SMALL), true)
  const message = describeUnwritable(workspace.problems())
  assert.match(message, /cannot be written as text until this is fixed/)
  assert.match(message, /\[code\] code line 2/)
})
