// The built-in reference is generated from src/spec/isa.js and cannot drift: these
// tests fail when a built-in has no hand-written description or no runnable example,
// when the text describes something the tables do not have, or when a signature in
// the manual differs from the table.

import test from 'node:test'
import assert from 'node:assert/strict'
import { SYSCALLS, INTRINSICS, BUILTIN_CONSTS, OPCODES, FAULTS } from '../../../../src/spec/isa.js'
import { MEM, REG } from '../../../../src/spec/memory.js'
import { manual, readManualFile } from './helpers.js'
import { tableEntries, builtinReference, parseBuiltinDocs, GROUPS, entrySlug, describeKinds, describeResult } from '../../../../web/views/manual/reference.js'
import { REGION_NOTES, REGISTER_NOTES, FAULT_NOTES, OPCODE_NOTES } from '../../../../web/manual/hardware.js'
import { blockText, walkBlocks } from '../../../../web/views/manual/markup.js'
import { exampleCartText } from '../../../../web/views/manual/examples.js'
import { buildCart } from '../../../../src/cart/build.js'

const book = manual()
const { entries, byName, unknown } = book.reference

const surfaceNames = [...new Set(SYSCALLS.map((s) => s.surface ?? s.name))]

test('the reference has one entry for every callable name, cast and constant in the tables', () => {
  const expected = [...surfaceNames, ...INTRINSICS.map((i) => i.name), ...Object.keys(BUILTIN_CONSTS)]
  assert.deepEqual(entries.map((e) => e.name), expected)
  // Every syscall id is covered exactly once.
  const ids = entries.flatMap((e) => e.ids).sort((a, b) => a - b)
  assert.deepEqual(ids, SYSCALLS.map((s) => s.id).sort((a, b) => a - b))
})

test('every built-in has a hand-written description', () => {
  const missing = entries.filter((e) => e.missing.includes('description')).map((e) => e.name)
  assert.deepEqual(missing, [], `web/manual/builtins.md has no description for: ${missing.join(', ')}`)
  for (const entry of entries) {
    assert.ok(entry.summary.length >= 12, `${entry.name}: the summary is too short to say anything ("${entry.summary}")`)
    assert.ok(entry.summary.length <= 80, `${entry.name}: the summary must fit on one line of a table`)
    const words = entry.description.map(blockText).join(' ').split(/\s+/).length
    assert.ok(words >= 12, `${entry.name}: the description is only ${words} words`)
  }
})

test('every built-in has a runnable example that uses it', () => {
  const missing = entries.filter((e) => e.missing.includes('example')).map((e) => e.name)
  assert.deepEqual(missing, [], `web/manual/builtins.md has no "try" example for: ${missing.join(', ')}`)
  for (const entry of entries) {
    const block = entry.example
    assert.equal(block.lang, 'wick', `${entry.name}: the example is Wick`)
    assert.ok(block.flags.try, `${entry.name}: the example has a "Try it" button`)
    const uses = entry.kind === 'constant' ? new RegExp(`\\b${entry.name}\\b`) : new RegExp(`\\b${entry.name}\\s*\\(`)
    assert.match(block.text, uses, `${entry.name}: its example never uses it`)
    const built = buildCart(exampleCartText(block, book.assetsText))
    assert.ok(built.ok, `${entry.name}: its example does not build`)
  }
})

test('the text describes nothing that is not in the tables', () => {
  assert.deepEqual(unknown, [], `web/manual/builtins.md describes built-ins that do not exist: ${unknown.join(', ')}`)
})

test('a built-in added to the tables without text is reported as missing', () => {
  // Build the reference from text that lacks one entry and one example.
  const source = readManualFile('builtins.md')
  const withoutClear = source.replace(/\n## clear\n[\s\S]*?(?=\n## )/, '\n')
  const cut = builtinReference(withoutClear)
  assert.deepEqual(cut.byName.get('clear').missing, ['description', 'example'])
  const noExample = builtinReference('## plot\ngroup: graphics\nsummary: Draw one pixel.\n\nSets a pixel.\n')
  assert.deepEqual(noExample.byName.get('plot').missing, ['example'])
  const noText = builtinReference('## plot\ngroup: graphics\nsummary: Draw one pixel.\n\n```wick try\nfn draw() { plot(1, 1, 1) }\n```\n')
  assert.deepEqual(noText.byName.get('plot').missing, ['description'])
  const extra = builtinReference('## teleport\ngroup: graphics\nsummary: Not a real function at all.\n\nNothing.\n')
  assert.deepEqual(extra.unknown, ['teleport'])
  assert.throws(() => parseBuiltinDocs('## plot\n\ntext\n\n## plot\n\ntext'), /described twice/)
})

test('signatures come from the table: names, order and defaults', () => {
  for (const sys of SYSCALLS) {
    const entry = byName.get(sys.surface ?? sys.name)
    assert.equal(entry.params.length, sys.params.length, `${entry.name}: parameter count`)
    sys.params.forEach((param, index) => {
      assert.equal(entry.params[index].name, param.name)
      assert.ok(entry.params[index].kinds.includes(param.kind))
      assert.equal(entry.params[index].default, param.default)
    })
  }
  assert.equal(byName.get('sprite').signature, 'sprite(n, x, y, flip = 0, w = 1, h = 1)')
  assert.equal(byName.get('clip').signature, 'clip(x = 0, y = 0, w = 192, h = 128)')
  assert.equal(byName.get('remap').signature, 'remap(from = -1, to = 0)')
  assert.equal(byName.get('rndf').signature, 'rndf()')
  assert.equal(byName.get('BTN_START').signature, 'BTN_START = 6')
  assert.equal(byName.get('SCREEN_W').value, 192)
})

test('overloaded names are one entry that accepts every overload', () => {
  const print = byName.get('print')
  assert.deepEqual(print.ids, [14, 15, 16])
  assert.deepEqual(print.params[0].kinds, ['str', 'int', 'fix'])
  assert.equal(print.returns, 'int')
  assert.deepEqual(byName.get('trace').params[0].kinds.sort(), ['fix', 'int', 'str'])
  assert.equal(describeKinds(print.params[0]), 'str, int, fix')
  assert.equal(describeKinds(print.params[1]), 'int or fix (a fix is rounded down)')
  assert.equal(describeResult(byName.get('abs')), 'int if every argument is an int, otherwise fix')
  assert.equal(describeResult(byName.get('clear')), 'nothing')
  assert.equal(describeResult(byName.get('held')), 'bool')
})

test('every entry is in a known group and each group has a page that shows it', () => {
  const groupIds = GROUPS.map((g) => g.id)
  for (const entry of entries) assert.ok(groupIds.includes(entry.group), `${entry.name} is in the unknown group "${entry.group}"`)
  for (const entry of entries) {
    if (entry.kind === 'cast') assert.equal(entry.group, 'casts')
    if (entry.kind === 'constant') assert.equal(entry.group, 'constants')
    if (entry.kind === 'function') assert.ok(!['casts', 'constants'].includes(entry.group))
  }
  for (const group of GROUPS) {
    const page = book.byId.get(group.page)
    assert.ok(page, `the page ${group.page} exists`)
    const shown = page.sections.filter((s) => s.entry).map((s) => s.entry)
    assert.deepEqual(shown, entries.filter((e) => e.group === group.id).map((e) => e.name), `${group.page} shows its group, in table order`)
  }
})

test('every entry is described on exactly one page and has an address of its own', () => {
  const seen = new Map()
  for (const page of book.pages) for (const section of page.sections) if (section.entry) seen.set(section.entry, (seen.get(section.entry) ?? 0) + 1)
  for (const entry of entries) {
    assert.equal(seen.get(entry.name), 1, `${entry.name} is described ${seen.get(entry.name) ?? 0} times`)
    const found = book.resolve(entry.anchor)
    assert.ok(found && found.page, `#manual-${entry.anchor} opens a page`)
    assert.equal(found.anchor, entry.anchor)
    assert.match(entry.anchor, /^[a-z0-9-]+$/)
  }
  assert.equal(entrySlug('tile_set'), 'tile-set')
  assert.equal(byName.get('tile_set').anchor, 'fn-tile-set')
  assert.equal(byName.get('BTN_A').anchor, 'const-btn-a')
})

test('the full table on the reference page lists every entry with its signature', () => {
  const page = book.byId.get('reference')
  const cells = []
  walkBlocks(page.blocks, (block) => {
    if (block.type === 'table') for (const row of block.rows) cells.push(blockText({ type: 'para', inline: row[0] }))
  })
  for (const entry of entries) assert.ok(cells.includes(entry.signature), `the reference page lists ${entry.signature}`)
  const sheet = book.byId.get('cheatsheet')
  const sheetCells = []
  walkBlocks(sheet.blocks, (block) => {
    if (block.type === 'table') for (const row of block.rows) sheetCells.push(blockText({ type: 'para', inline: row[0] }))
  })
  for (const entry of entries) assert.ok(sheetCells.includes(entry.signature), `the cheat sheet lists ${entry.signature}`)
})

test('tableEntries needs no text', () => {
  const bare = tableEntries()
  assert.equal(bare.length, entries.length)
  assert.ok(bare.every((e) => e.missing.length === 2 && e.group === null))
})

test('every memory region, register, fault and instruction has a note, and no note is stale', () => {
  const regions = Object.keys(MEM).filter((k) => !k.endsWith('_SIZE'))
  assert.deepEqual(Object.keys(REGION_NOTES).sort(), regions.sort())
  assert.deepEqual(Object.keys(REGISTER_NOTES).sort(), Object.keys(REG).sort())
  assert.deepEqual(Object.keys(FAULT_NOTES).sort(), Object.keys(FAULTS).sort())
  assert.deepEqual(Object.keys(OPCODE_NOTES).sort(), OPCODES.map((o) => o.name).sort())
  for (const [name, note] of Object.entries(OPCODE_NOTES)) assert.ok(note[1].length > 5, `${name} has a meaning`)
})

test('register sizes fit between their neighbours and inside the register page', () => {
  const sorted = Object.keys(REG).sort((a, b) => REG[a] - REG[b])
  sorted.forEach((name, index) => {
    const end = REG[name] + REGISTER_NOTES[name].size
    const next = index + 1 < sorted.length ? REG[sorted[index + 1]] : MEM.REGS + MEM.REGS_SIZE
    assert.ok(end <= next, `${name} (${REGISTER_NOTES[name].size} bytes) runs into the next register`)
  })
})

test('the generated tables show the numbers of the spec modules', () => {
  const text = (id) => book.byId.get(id).sections.map((s) => s.text).join('\n')
  const memory = text('memory')
  assert.match(memory, /0x0000–0x2FFF\s+12,288\s+VRAM/)
  assert.match(memory, /0x8000–0xFFFF\s+32,768\s+PROGRAM/)
  assert.match(memory, /0x7190\s+64\s+SAVE/)
  assert.match(memory, /0x715C\s+4\s+FRAME/)
  const machine = text('machine')
  for (const op of OPCODES) assert.ok(machine.includes(op.name), `the instruction table has ${op.name}`)
  for (const [name, code] of Object.entries(FAULTS)) assert.match(machine, new RegExp(`${code}\\s+${name}`))
  assert.match(text('sound'), /0x7280\s+48 × 66 = 3,168/)
  const palette = book.byId.get('screen').blocks.find((b) => b.type === 'palette')
  assert.equal(palette.colors.length, 16)
  assert.deepEqual([palette.colors[6].name, palette.colors[6].hex], ['lantern', '#ffd866'])
  assert.deepEqual([palette.colors[13].name, palette.colors[13].hex], ['deep teal', '#1f5c5a'])
})
