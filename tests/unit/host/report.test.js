import { test } from 'node:test'
import assert from 'node:assert/strict'
import { locate, excerpt, faultReport, formatListing } from '../../../src/host/report.js'
import { runCart } from '../../../src/host/headless.js'
import { buildCart } from '../../../src/cart/build.js'
import { assemble } from '../../../src/asm/assembler.js'
import { Machine } from '../../../src/machine/machine.js'
import { NO_ENTRY } from '../../../src/spec/isa.js'
import { HELLO, cartWith, CODE_START } from './kit.js'

const FAULTY = `var d = 3
fn helper(a: int) -> int {
  return 100 / a
}
fn advance() {
  d -= 1
  trace(helper(d))
}
fn update() {
  advance()
}`

test('excerpt shows the line with a caret under the column', () => {
  const text = 'one\n  two = 2\nthree'
  assert.equal(excerpt(text, 2, 3), '     2 |   two = 2\n       |   ^')
  assert.equal(excerpt(text, 1, 1), '     1 | one\n       | ^')
  assert.equal(excerpt(text, 3), '     3 | three')
  assert.equal(excerpt(text, 3, 0), '     3 | three')
  // a column just past the end of the line is still shown; further out is not
  assert.equal(excerpt(text, 1, 4), '     1 | one\n       |    ^')
  assert.equal(excerpt(text, 1, 9), '     1 | one')
  // the number printed can differ from the line looked up
  assert.equal(excerpt(text, 2, 0, 40), '    40 |   two = 2')
  assert.equal(excerpt(text, 4, 1), '')
  assert.equal(excerpt(text, 0, 1), '')
  assert.equal(excerpt(undefined, 1, 1), '')
})

test('excerpt keeps carets aligned with tabs and CRLF, and shortens very long lines', () => {
  assert.equal(excerpt('\tx = 1\r\n', 1, 2), '     1 |  x = 1\n       |  ^')
  const long = excerpt('a'.repeat(500), 1, 1)
  assert.ok(long.split('\n')[0].length < 180)
  assert.match(long, / …\n/)
})

test('excerpt strips every trailing carriage return, not just one', () => {
  // A file saved with a doubled line ending ("\r\r\n") must not leave a stray \r
  // that sends the terminal's cursor back to the start of the line.
  assert.equal(excerpt('let x = 1\r\r\nnext', 1, 5), '     1 | let x = 1\n       |     ^')
  assert.equal(excerpt('a\r\r\r', 1), '     1 | a')
  // a \r inside the line is left alone
  assert.equal(excerpt('a\rb\r\r', 1), '     1 | a\rb')
})

test('locate maps a pc to its function and statement', () => {
  const { rom } = buildCart(cartWith(FAULTY))
  const fn = (name) => rom.debug.functions.find((f) => f.name === name)
  const helper = fn('helper')
  assert.deepEqual(locate(rom.debug, helper.addr), { fn: 'helper', line: 2, col: 1 })
  // the DIV is in the return statement on line 3
  const inside = locate(rom.debug, helper.end - 2)
  assert.equal(inside.fn, 'helper')
  assert.equal(inside.line, 3)
  assert.equal(inside.col, 3)
  assert.equal(locate(rom.debug, fn('update').end - 1).fn, 'update')
  assert.equal(locate(rom.debug, 60000), null, 'outside every function and after every line: nothing sensible to say')
  assert.equal(locate(undefined, 0), null)
  assert.equal(locate({ lines: [], functions: [] }, 0), null)
})

test('locate works on every pc of a real program without leaving its function', () => {
  const { rom } = buildCart(HELLO)
  for (let pc = 0; pc < rom.code.length; pc++) {
    const where = locate(rom.debug, pc)
    assert.ok(where && where.fn, `pc ${pc}`)
    const f = rom.debug.functions.find((x) => x.name === where.fn)
    assert.ok(where.line >= f.line, `pc ${pc}: line ${where.line} is before fn ${f.name} (line ${f.line})`)
  }
})

test('a fault report names the fault, the function, the cart line and the callers', () => {
  const text = cartWith(FAULTY)
  const run = runCart(text, { ticks: 10 })
  assert.equal(run.fault.name, 'DIV_ZERO')
  const built = buildCart(text)
  const report = faultReport(
    run.machine,
    { file: 'game.lantern', text, codeStartLine: built.codeStartLine, code: built.cart.code },
    { tick: run.faultTick }
  )
  assert.equal(report.fn, 'helper')
  assert.equal(report.line, 3)
  assert.equal(report.cartLine, CODE_START + 2)
  assert.deepEqual(report.stack.map((s) => s.fn), ['advance', 'update'])
  assert.deepEqual(report.stack.map((s) => s.line), [7, 10])
  const lines = report.text.split('\n')
  assert.match(lines[0], /^FAULT DIV_ZERO \(code 5\) at pc 0x[0-9a-f]{4} on tick 2$/)
  assert.equal(lines[1], '  ' + run.fault.message)
  assert.equal(lines[2], `  at game.lantern:${CODE_START + 2}:3, in fn helper`)
  assert.equal(lines[3], `     ${CODE_START + 2} |   return 100 / a`)
  assert.equal(lines[4], '       |   ^')
  assert.equal(lines[5], `  called from fn advance at game.lantern:${CODE_START + 6}:3`)
  assert.equal(lines[6], `  called from fn update at game.lantern:${CODE_START + 9}:3`)
  assert.equal(lines.length, 7)
})

test('without the cart text the report falls back to code-section lines', () => {
  const built = buildCart(cartWith(FAULTY))
  const run = runCart(built.rom, { ticks: 10 })
  const withCode = faultReport(run.machine, { code: built.cart.code })
  assert.match(withCode.text, /\n  at code line 3:3, in fn helper\n     3 \|   return 100 \/ a\n/)
  assert.equal(withCode.cartLine, 0)
  const bare = faultReport(run.machine)
  assert.match(bare.text, /at code line 3:3, in fn helper/)
  assert.doesNotMatch(bare.text, /return 100/)
  assert.doesNotMatch(bare.text, /on tick/)
})

test('a ROM with no debug information still gets a useful report', () => {
  const { code } = assemble('PUSH8 1\nPUSH8 0\nDIV\nRET\n')
  const machine = new Machine()
  machine.load({ code, entries: { init: 0, update: NO_ENTRY, draw: NO_ENTRY } })
  machine.tick()
  assert.equal(machine.state, 'fault')
  const report = faultReport(machine, { file: 'x.rom' }, { tick: 0 })
  assert.match(report.text, /^FAULT DIV_ZERO \(code 5\) at pc 0x0004 on tick 0\n/)
  assert.match(report.text, /no debug information/)
  assert.equal(report.fn, null)
  assert.equal(report.line, 0)
})

test('deep recursion lists the nearest callers and counts the rest', () => {
  const code = `fn dive(n: int) -> int {
  return dive(n + 1) + 1
}
fn update() {
  trace(dive(0))
}`
  const run = runCart(cartWith(code), { ticks: 2 })
  assert.ok(['CALL_OVERFLOW', 'STACK_OVERFLOW'].includes(run.fault.name), run.fault.name)
  const report = faultReport(run.machine, {}, {})
  const callers = report.text.split('\n').filter((l) => l.startsWith('  called from'))
  assert.equal(callers.length, 8)
  assert.match(report.text, /… and \d+ more$/)
  assert.equal(report.fn, 'dive')
})

test('no fault, empty report', () => {
  const run = runCart(HELLO, { ticks: 2 })
  assert.equal(faultReport(run.machine).text, '')
})

test('a listing shows entries, functions, source lines, bytes and names', () => {
  const built = buildCart(HELLO)
  const listing = formatListing(built.rom, { code: built.cart.code, codeStartLine: built.codeStartLine })
  const lines = listing.split('\n')
  assert.equal(lines[0], '; Hello Lantern')
  assert.match(lines[1], /^; code: 110 bytes   data: \d+ bytes at 0x8000$/)
  assert.match(lines[2], /^; entries: init 0x0000  update 0x[0-9a-f]{4}  draw 0x[0-9a-f]{4}$/)
  assert.ok(lines.includes(`; fn init()   line ${built.codeStartLine + 3}`))
  assert.ok(lines.some((l) => /^;\s+\d+ \| music\(0\)$/.test(l)))
  assert.ok(lines.includes('0000  2d 00           ENTER 0'))
  assert.ok(lines.some((l) => /^[0-9a-f]{4}  2f 1a\s+SYS music$/.test(l)))
  assert.ok(lines.some((l) => /LDG32 0x8000\s+; t$/.test(l)), 'globals are named')
  assert.ok(lines.some((l) => /^;\s+0x8000\s+4\s+t: int$/.test(l)), 'globals table')
  assert.ok(listing.endsWith('\n'))

  // every code byte appears exactly once, in order
  const bytes = lines
    .filter((l) => /^[0-9a-f]{4}  /.test(l))
    .flatMap((l) => l.slice(6, 22).trim().split(' '))
    .map((h) => parseInt(h, 16))
  assert.deepEqual(bytes, [...built.rom.code])
})

test('a listing names called functions and their parameters', () => {
  const built = buildCart(cartWith(FAULTY))
  const listing = formatListing(built.rom, { code: built.cart.code })
  assert.match(listing, /; fn helper\(a: int\)   line 2\n/)
  assert.match(listing, /CALL 0x0000 1\s+; helper\n/)
  assert.match(listing, /;    3 \| return 100 \/ a\n/)
})

test('a bare ROM (no debug, no meta) is listed without decoration', () => {
  const { code } = assemble('PUSH8 1\nSYS trace_int\nDROP\nPUSH8 0\nRET\n')
  const listing = formatListing({ code, entries: { init: 0, update: NO_ENTRY, draw: NO_ENTRY } })
  assert.equal(
    listing,
    '; code: 8 bytes   data: 0 bytes at 0x8000\n' +
      '; entries: init 0x0000  update (none)  draw (none)\n' +
      '0000  02 01           PUSH8 1\n' +
      '0002  2f 33           SYS trace_int\n' +
      '0004  06              DROP\n' +
      '0005  02 00           PUSH8 0\n' +
      '0007  2e              RET\n'
  )
})
