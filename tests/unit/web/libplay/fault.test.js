// What the player's fault screen says, checked against real faults in the real machine.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describeFault, buildErrorLines, FAULT_PLAIN } from '../../../../web/views/play/fault.js'
import { buildCart } from '../../../../src/cart/build.js'
import { Machine } from '../../../../src/machine/machine.js'
import { FAULTS } from '../../../../src/spec/isa.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')

function run(code, ticks = 30) {
  const built = buildCart(`lantern cart v1\ntitle: Test\n\n== code ==\n${code}`)
  assert.equal(built.ok, true, built.ok ? '' : built.errors.map((e) => e.message).join('; '))
  const machine = new Machine()
  machine.load(built.rom)
  for (let i = 0; i < ticks && machine.state === 'running'; i++) machine.tick()
  return { machine, code: built.cart.code }
}

test('a division by zero in a called function: name, sentence, place, source line, caller', () => {
  const { machine, code } = run(
    [
      'var zero = 0',
      '',
      'fn share(n: int) -> int {',
      '    return 100 / n',
      '}',
      '',
      'fn update() {',
      '  let x = share(zero)',
      '}',
      '',
      'fn draw() {',
      '  clear(1)',
      '}',
      '',
    ].join('\n')
  )
  const view = describeFault(machine, code)
  assert.equal(view.name, 'DIV_ZERO')
  assert.equal(view.plain, 'The program divided a number by zero.')
  assert.match(view.message, /division by zero/)
  assert.equal(view.fn, 'share')
  assert.equal(view.line, 4)
  assert.equal(view.text, 'return 100 / n', 'the line without its indentation')
  assert.ok(view.caret >= 1 && view.caret <= view.text.length, `the caret is under the line (${view.caret})`)
  assert.equal(view.where, 'in share, code line 4')
  assert.deepEqual(view.stack[0], { fn: 'update', line: 8 })
})

test('an index outside an array is BOUNDS, on its own line', () => {
  const { machine, code } = run(['var cells: int[4]', 'var i = 0', '', 'fn update() {', '  i += 1', '  cells[i] = 7', '}', '', 'fn draw() {', '  clear(0)', '}', ''].join('\n'))
  const view = describeFault(machine, code)
  assert.equal(view.name, 'BOUNDS')
  assert.equal(view.line, 6)
  assert.equal(view.text, 'cells[i] = 7')
  assert.equal(view.fn, 'update')
  assert.deepEqual(view.stack, [], 'update was called by the machine, not by the program')
})

test('a function that calls itself for ever is CALL_OVERFLOW, with a short stack', () => {
  const { machine, code } = run(['fn down(n: int) -> int {', '  return down(n + 1)', '}', '', 'fn update() {', '  let x = down(0)', '}', '', 'fn draw() {', '  clear(0)', '}', ''].join('\n'))
  const view = describeFault(machine, code)
  assert.equal(view.name, 'CALL_OVERFLOW')
  assert.equal(view.fn, 'down')
  assert.ok(view.stack.length <= 6, 'the stack shown is cut to six callers')
  assert.equal(view.stack[0].fn, 'down')
})

test('no fault, no debug information, no source: each is handled', () => {
  assert.equal(describeFault({ fault: null }, ''), null)
  assert.equal(describeFault(null, ''), null)
  const bare = describeFault({ fault: { code: 5, name: 'DIV_ZERO', pc: 6, message: 'division by zero at pc 0x0006' }, rom: {} }, null)
  assert.equal(bare.name, 'DIV_ZERO')
  assert.equal(bare.line, 0)
  assert.equal(bare.text, null)
  assert.equal(bare.where, '')
  assert.deepEqual(bare.stack, [])
  const { machine } = run('var z = 0\nfn update() {\n  z = 1 / z\n}\nfn draw() {\n  clear(0)\n}\n')
  const noSource = describeFault(machine, undefined)
  assert.equal(noSource.line, 3)
  assert.equal(noSource.text, null)
  assert.equal(noSource.where, 'in update, code line 3')
  const short = describeFault(machine, 'only one line')
  assert.equal(short.text, null, 'a line the source does not have is not invented')
  const odd = describeFault({ fault: { code: 99, name: 'SOMETHING_NEW', pc: 0, message: 'm' } }, '')
  assert.match(odd.plain, /cannot do/)
})

test('a very long source line is cut, and tabs do not move the caret off the line', () => {
  const long = `  z = 1 / z ${'+ 0 '.repeat(60)}`
  const { machine } = run(`var z = 0\nfn update() {\n${long}\n}\nfn draw() {\n  clear(0)\n}\n`)
  const view = describeFault(machine, `var z = 0\nfn update() {\n${long}\n}\n`)
  assert.ok(view.text.endsWith(' …'))
  assert.ok(view.text.length <= 122)
  const tabbed = describeFault(machine, 'var z = 0\nfn update() {\n\t\tz = 1 / z\n}\n')
  assert.equal(tabbed.text, 'z = 1 / z')
  assert.ok(tabbed.caret >= 0 && tabbed.caret <= tabbed.text.length + 1)
})

test('every fault the machine can raise has a plain sentence', () => {
  const names = Object.keys(FAULTS).filter((name) => name !== 'NONE')
  assert.ok(names.length >= 8, `the spec lists the faults (${names.join(', ')})`)
  for (const name of names) assert.ok(FAULT_PLAIN[name], `FAULT_PLAIN has a sentence for ${name}`)
})

test('build errors become lines for a person', () => {
  const built = buildCart('lantern cart v1\ntitle: T\n\n== code ==\nfn update() {\n  wobble += 1\n}\nfn draw() {\n  clear(nothing)\n}\n')
  assert.equal(built.ok, false)
  const { lines, more } = buildErrorLines(built.errors)
  assert.deepEqual(lines, ["Code line 2: unknown variable 'wobble'", "Code line 5: unknown variable 'nothing'"])
  assert.equal(more, 0)
  const many = Array.from({ length: 7 }, (_, i) => ({ stage: 'compile', line: i + 1, message: `m${i}` }))
  assert.deepEqual(buildErrorLines(many), { lines: ['Code line 1: m0', 'Code line 2: m1', 'Code line 3: m2'], more: 4 })
  assert.deepEqual(buildErrorLines([{ stage: 'cart', cartLine: 3, message: 'bad header' }]).lines, ['Line 3: bad header'])
  assert.deepEqual(buildErrorLines([{ message: 'no place' }]).lines, ['no place'])
  assert.deepEqual(buildErrorLines(null), { lines: [], more: 0 })
})

test('src/host/report.js, which the fault screen borrows `locate` from, still runs in a browser', () => {
  // The player imports it; if it ever grows a Node import the page breaks.
  const seen = new Set()
  const visit = (file) => {
    if (seen.has(file)) return
    seen.add(file)
    const source = fs.readFileSync(file, 'utf8')
    assert.doesNotMatch(source, /from\s+['"]node:|require\(|\bprocess\.|\bBuffer\b/, `${path.relative(ROOT, file)} uses something only Node has`)
    for (const match of source.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+['"](\.[^'"]+)['"]/gm)) visit(path.resolve(path.dirname(file), match[1]))
  }
  visit(path.join(ROOT, 'src/host/report.js'))
  assert.ok(seen.size >= 2)
})
