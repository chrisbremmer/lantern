import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { main } from '../../../src/cli/lantern.js'
import { decodePNG } from '../../../src/host/png.js'
import { decodeWAV } from '../../../src/host/wav.js'
import { decodeRom } from '../../../src/cart/rom.js'
import { buildCart } from '../../../src/cart/build.js'
import { DEFAULT_PALETTE } from '../../../src/spec/memory.js'
import { REPO, HELLO, HELLO_PATH, cartWith, CODE_START, scratchDir } from './kit.js'

let dir

/** Run the tool in-process with the scratch folder as the working directory. */
function lantern(...argv) {
  let out = ''
  let err = ''
  const code = main(argv, { out: (t) => (out += t), err: (t) => (err += t), cwd: dir })
  return { code, out, err }
}
const write = (name, text) => fs.writeFileSync(path.join(dir, name), text)
const read = (name) => fs.readFileSync(path.join(dir, name))
const exists = (name) => fs.existsSync(path.join(dir, name))
/** The JSON summary is the last line `run` prints. */
const summaryOf = (result) => JSON.parse(result.out.trimEnd().split('\n').at(-1))

const FAULTY = `var d = 3
fn helper(a: int) -> int {
  return 100 / a
}
fn update() {
  d -= 1
  trace(helper(d))
}`

const BROKEN = `var lives = 3
fn update() {
  lives = 1.5
  missing(3)
}`

before(() => {
  dir = scratchDir('cli-test')
  write('hello.lantern', HELLO)
  write('faulty.lantern', cartWith(FAULTY, 'Faulty'))
  write('broken.lantern', cartWith(BROKEN, 'Broken'))
  write('warn.lantern', cartWith('fn update() {\n  let spare = 1\n}', 'Warn'))
  write('badart.lantern', cartWith('fn update() { oops( }') + '== sprites ==\n# 1\n..66zz..\n')
})
after(() => fs.rmSync(dir, { recursive: true, force: true }))

// --- help and usage -------------------------------------------------------

test('help: lists every command; each command has its own help', () => {
  const top = lantern('--help')
  assert.equal(top.code, 0)
  for (const command of ['check', 'build', 'run', 'disasm', 'sheet', 'new', 'help']) {
    assert.match(top.out, new RegExp(`^  ${command} `, 'm'), command)
    const viaHelp = lantern('help', command)
    const viaFlag = lantern(command, '--help')
    assert.equal(viaHelp.code, 0)
    assert.match(viaHelp.out, new RegExp(`^Usage: lantern ${command}`), command)
    assert.equal(viaFlag.out, viaHelp.out)
    assert.equal(lantern(command, '-h').out, viaHelp.out)
  }
  assert.equal(lantern('help').out, top.out)
  for (const option of ['--ticks', '--keys', '--input', '--seed', '--shot', '--shot-every', '--out', '--scale', '--wav', '--quiet']) {
    assert.ok(lantern('help', 'run').out.includes(option), option)
  }
})

test('no command prints the help and exits 2', () => {
  const r = lantern()
  assert.equal(r.code, 2)
  assert.match(r.out, /Usage: lantern <command>/)
})

test('usage mistakes exit 2 and say what to do', () => {
  const cases = [
    [['rnu', 'x'], /unknown command "rnu". Did you mean "run"\?/],
    [['frobnicate'], /unknown command "frobnicate"\. Commands: check, build, run/],
    [['run'], /"run" needs a cart or ROM file/],
    [['check'], /"check" needs a cart file/],
    [['check', 'a.lantern', 'b.lantern'], /takes one cart file, but got 2/],
    [['run', 'hello.lantern', '--tikcs', '3'], /no option "--tikcs". Did you mean --ticks\?/],
    [['check', 'hello.lantern', '--ticks', '3'], /"check" has no option "--ticks".*takes no options/],
    [['run', 'hello.lantern', '--ticks'], /--ticks needs a value/],
    [['run', 'hello.lantern', '--ticks', 'many'], /--ticks must be a whole number from 0 to 10000000 \(got "many"\)/],
    [['run', 'hello.lantern', '--ticks', '-1'], /--ticks must be a whole number/],
    [['run', 'hello.lantern', '--ticks', '5', '--ticks', '6'], /--ticks was given twice/],
    [['run', 'hello.lantern', '--scale', '0'], /--scale must be a whole number from 1 to 16/],
    [['run', 'hello.lantern', '--shot', '1,x'], /--shot must be a whole number/],
    [['run', 'hello.lantern', '--shot-every', '0'], /--shot-every must be a whole number/],
    [['run', 'hello.lantern', '--quiet=yes'], /--quiet does not take a value/],
    [['run', 'hello.lantern', '--keys', '0:JUMP'], /--keys: input script line 1, token "0:JUMP": unknown button "JUMP"/],
    [['run', 'hello.lantern', '--keys', '0:A', '--input', 'x.txt'], /give the input one way only: --keys "…", --input FILE or --demo \(got --keys and --input\)/],
    [['run', 'hello.lantern', '--watch', 'nope'], /--watch: cannot watch "nope": there is no global named "nope". The globals are: t\./],
    [['build', 'hello.lantern'], /needs to know where to write the ROM: lantern build hello.lantern -o hello.rom/],
    [['sheet', 'hello.lantern'], /needs to know where to write the picture: lantern sheet hello.lantern -o hello-sheet.png/],
    [['new'], /"new" needs a name/],
    [['help', 'nope'], /there is no command "nope"/],
  ]
  for (const [argv, pattern] of cases) {
    const r = lantern(...argv)
    assert.equal(r.code, 2, argv.join(' '))
    assert.match(r.err, pattern, argv.join(' '))
    assert.equal(r.out, '', argv.join(' '))
  }
  assert.match(lantern('run').err, /Run "lantern help run" for usage/)
})

test('files that are missing or not games exit 1 with a plain message', () => {
  const missing = lantern('run', 'nope.lantern')
  assert.equal(missing.code, 1)
  assert.equal(missing.err, 'lantern: cannot find "nope.lantern"\n')
  assert.match(lantern('check', 'hello').err, /cannot find "hello" \(did you mean hello.lantern\?\)/)
  assert.match(lantern('check', '.').err, /"\." is a folder, not a file/)
  fs.writeFileSync(path.join(dir, 'noise.bin'), Buffer.from([0, 1, 2, 3, 0, 9]))
  const noise = lantern('run', 'noise.bin')
  assert.equal(noise.code, 1)
  assert.match(noise.err, /neither a cart .* nor a ROM/)
  fs.writeFileSync(path.join(dir, 'damaged.rom'), Buffer.from('LNTN\x01garbage'))
  const damaged = lantern('run', 'damaged.rom')
  assert.equal(damaged.code, 1)
  assert.match(damaged.err, /"damaged.rom" is not a usable ROM: /)
  assert.match(lantern('run', 'hello.lantern', '--input', 'nope.txt').err, /cannot find "nope.txt"/)
})

// --- check ----------------------------------------------------------------

test('check: a good cart is ok and exits 0', () => {
  const r = lantern('check', 'hello.lantern')
  assert.equal(r.code, 0)
  assert.equal(r.err, '')
  assert.match(r.out, /^hello\.lantern: ok — code 110 of 65536 bytes, data \d+ of 32768 bytes\n$/)
})

test('check: errors are file:line:col: CODE message with cart line numbers, and exit 1', () => {
  const r = lantern('check', 'broken.lantern')
  assert.equal(r.code, 1)
  assert.equal(r.out, '')
  const lines = r.err.split('\n')
  assert.match(lines[0], new RegExp(`^broken\\.lantern:${CODE_START + 2}:11: E_TYPE .*fix.*int`))
  assert.equal(lines[1], `     ${CODE_START + 2} |   lives = 1.5`)
  assert.equal(lines[2], '       |           ^')
  assert.match(lines[3], new RegExp(`^broken\\.lantern:${CODE_START + 3}:3: E_UNDEFINED .*missing`))
  assert.match(r.err, /broken\.lantern: 2 errors; the cart was not built\n$/)
  // every diagnostic line has the documented shape
  const diagnostics = lines.filter((l) => l.startsWith('broken.lantern:') && !l.includes('errors;'))
  assert.equal(diagnostics.length, 2)
  for (const d of diagnostics) assert.match(d, /^broken\.lantern:\d+:\d+: E_[A-Z_]+ \S/)
})

test('check: problems in the art sections are reported with their cart line', () => {
  // (Whether the code's own errors are listed in the same run is the builder's choice.)
  const r = lantern('check', 'badart.lantern')
  assert.equal(r.code, 1)
  assert.equal(r.out, '')
  // the cart is 7 lines; then "== sprites ==", "# 1" and the bad row on line 10
  const line = CODE_START + 3
  assert.match(r.err, new RegExp(`^badart\\.lantern:${line}:5: E_CART .*"z" is not a pixel`, 'm'))
  assert.match(r.err, new RegExp(`^ +${line} \\| \\.\\.66zz\\.\\.\\n +\\|     \\^$`, 'm'))
  assert.match(r.err, /badart\.lantern: \d+ errors?; the cart was not built\n$/)
})

test('check: warnings are printed but the cart is ok', () => {
  const r = lantern('check', 'warn.lantern')
  assert.equal(r.code, 0)
  assert.match(r.err, new RegExp(`^warn\\.lantern:${CODE_START + 1}:\\d+: W_UNUSED .*spare`))
  assert.match(r.out, /^warn\.lantern: ok, 1 warning — /)
})

test('check: something that is not a cart at all', () => {
  write('notes.txt', 'just some text\n')
  const r = lantern('check', 'notes.txt')
  assert.equal(r.code, 1)
  assert.match(r.err, /^notes\.txt:1:1: E_CART .*lantern cart v1/)
})

// --- build ----------------------------------------------------------------

test('build: writes a ROM that decodes to the same program', () => {
  const r = lantern('build', 'hello.lantern', '-o', 'roms/hello.rom')
  assert.equal(r.code, 0)
  assert.match(r.out, /^wrote roms\/hello\.rom \(\d+ bytes: code 110, data \d+\)\n$/)
  const rom = decodeRom(new Uint8Array(read('roms/hello.rom')))
  const expected = buildCart(HELLO).rom
  assert.deepEqual(rom.code, expected.code)
  assert.deepEqual(rom.entries, expected.entries)
  assert.deepEqual(rom.sprites, expected.sprites)
  assert.equal(rom.meta.title, 'Hello Lantern')
  assert.equal(rom.source, HELLO)
  assert.equal(lantern('build', 'hello.lantern', '--out=roms/again.rom').code, 0)
  assert.deepEqual(read('roms/again.rom'), read('roms/hello.rom'))
})

test('build: a cart with errors writes nothing and exits 1', () => {
  const r = lantern('build', 'broken.lantern', '-o', 'roms/broken.rom')
  assert.equal(r.code, 1)
  assert.match(r.err, /E_TYPE/)
  assert.equal(exists('roms/broken.rom'), false)
  const again = lantern('build', 'roms/hello.rom', '-o', 'roms/x.rom')
  assert.equal(again.code, 1)
  assert.match(again.err, /already a ROM/)
})

// --- run ------------------------------------------------------------------

test('run: screenshots, summary and exit code for hello.lantern', () => {
  const r = lantern('run', 'hello.lantern', '--ticks', '120', '--shot', '60,120', '--out', 'shots')
  assert.equal(r.code, 0)
  assert.equal(r.err, '')
  assert.equal(r.out.trimEnd().split('\n').length, 1, 'no traces, so the summary is the only line')
  const summary = summaryOf(r)
  assert.deepEqual(Object.keys(summary), ['cart', 'title', 'ticks', 'frames', 'state', 'fault', 'traces', 'cpu', 'shots'])
  assert.deepEqual(
    { ...summary, cpu: null },
    {
      cart: 'hello.lantern',
      title: 'Hello Lantern',
      ticks: 120,
      frames: 120,
      state: 'running',
      fault: null,
      traces: 0,
      cpu: null,
      shots: ['shots/shot-60.png', 'shots/shot-120.png'],
    }
  )
  // a tiny program: well under half a percent of the budget, but not nothing
  // (956 cycles a tick since syscalls cost extra cycles; its clear() alone is 768)
  assert.ok(summary.cpu.avg > 0 && summary.cpu.avg < 0.5, JSON.stringify(summary.cpu))
  assert.ok(summary.cpu.peak >= summary.cpu.avg && summary.cpu.peak < 0.5, JSON.stringify(summary.cpu))
  const png = decodePNG(new Uint8Array(read('shots/shot-120.png')))
  assert.equal(png.width, 192 * 3)
  assert.equal(png.height, 128 * 3)
  const pixel = (x, y) => [...png.rgba.subarray((y * 3 * png.width + x * 3) * 4, (y * 3 * png.width + x * 3) * 4 + 4)]
  assert.deepEqual(pixel(0, 0), [...DEFAULT_PALETTE[1], 255], 'plum background')
  assert.deepEqual(pixel(94, 56), [...DEFAULT_PALETTE[6], 255], 'top of the lantern')
  assert.deepEqual(pixel(94, 58), [...DEFAULT_PALETTE[7], 255], 'flame inside the lantern')
  assert.ok(exists('shots/shot-60.png'))
})

test('run: --scale, --shot-every, shot 0 and the default tick count', () => {
  const r = lantern('run', 'hello.lantern', '--ticks', '10', '--shot', '0', '--shot-every', '4', '--scale', '1', '--out', 'every')
  assert.deepEqual(summaryOf(r).shots, ['every/shot-0.png', 'every/shot-4.png', 'every/shot-8.png'])
  const first = decodePNG(new Uint8Array(read('every/shot-0.png')))
  assert.equal(first.width, 192)
  assert.deepEqual([...first.rgba.subarray(0, 4)], [...DEFAULT_PALETTE[0], 255], 'nothing presented yet')
  // with no --ticks the run is long enough for the last shot (and at least 60)
  assert.equal(summaryOf(lantern('run', 'hello.lantern', '--shot', '90', '--out', 'auto')).ticks, 90)
  assert.equal(summaryOf(lantern('run', 'hello.lantern', '--shot', '5', '--out', 'auto')).ticks, 60)
  assert.equal(summaryOf(lantern('run', 'hello.lantern')).ticks, 60)
})

test('run: a shot beyond the end of the run is reported, not silently dropped', () => {
  const r = lantern('run', 'hello.lantern', '--ticks', '10', '--shot', '5,50', '--out', 'late')
  assert.equal(r.code, 0)
  assert.match(r.err, /no screenshot for tick 50: the run is only 10 ticks long \(raise --ticks\)/)
  assert.deepEqual(summaryOf(r).shots, ['late/shot-5.png'])
})

test('run: traces are printed in order, then the summary; --trace-ticks adds the tick; --quiet hides them', () => {
  write('tracer.lantern', cartWith('var n = 0\nfn init() { trace("boot") }\nfn update() {\n  n += 1\n  if n % 2 == 0 { trace(n) }\n}'))
  const plain = lantern('run', 'tracer.lantern', '--ticks', '6')
  assert.deepEqual(plain.out.trimEnd().split('\n').slice(0, -1), ['boot', '2', '4', '6'])
  assert.equal(summaryOf(plain).traces, 4)
  const ticked = lantern('run', 'tracer.lantern', '--ticks', '6', '--trace-ticks')
  assert.deepEqual(ticked.out.trimEnd().split('\n').slice(0, -1), ['[0] boot', '[1] 2', '[3] 4', '[5] 6'])
  const quiet = lantern('run', 'tracer.lantern', '--ticks', '6', '--quiet')
  assert.equal(quiet.out.trimEnd().split('\n').length, 1)
  assert.equal(summaryOf(quiet).traces, 4)
})

test('run: --keys and --input feed the buttons', () => {
  write('pad.lantern', cartWith('fn update() {\n  if pressed(BTN_A) { trace("A") }\n  if held(BTN_LEFT, 1) { trace("P2") }\n}'))
  const keys = lantern('run', 'pad.lantern', '--ticks', '10', '--keys', '0:- 3:A 5:2.LEFT 6:-', '--trace-ticks')
  assert.deepEqual(keys.out.trimEnd().split('\n').slice(0, -1), ['[3] A', '[5] P2'])
  write('script.txt', '# press A, then pad 2 left\n0:-\n3:A\n5:2.LEFT 6:-\n')
  const file = lantern('run', 'pad.lantern', '--ticks', '10', '--input', 'script.txt', '--trace-ticks')
  assert.equal(file.out, keys.out)
  write('badscript.txt', '0:-\n3:FIRE\n')
  const bad = lantern('run', 'pad.lantern', '--input', 'badscript.txt')
  assert.equal(bad.code, 2)
  assert.match(bad.err, /badscript\.txt: input script line 2, token "3:FIRE": unknown button "FIRE"/)
})

test('run: --seed changes the random numbers and is echoed in the summary', () => {
  write('dice.lantern', cartWith('fn init() { trace(rnd(1000000)) }'))
  const a = lantern('run', 'dice.lantern', '--ticks', '1', '--seed', '77')
  const b = lantern('run', 'dice.lantern', '--ticks', '1', '--seed', '0x4d')
  const c = lantern('run', 'dice.lantern', '--ticks', '1', '--seed', '78')
  assert.equal(a.out.split('\n')[0], b.out.split('\n')[0], '77 and 0x4d are the same seed')
  assert.notEqual(a.out.split('\n')[0], c.out.split('\n')[0])
  assert.equal(summaryOf(a).seed, 77)
  assert.equal('seed' in summaryOf(lantern('run', 'dice.lantern', '--ticks', '1')), false)
})

test('run: a fault prints a report with the cart line and exits 1', () => {
  const r = lantern('run', 'faulty.lantern', '--ticks', '10')
  assert.equal(r.code, 1)
  assert.deepEqual(r.out.trimEnd().split('\n').slice(0, -1), ['50', '100'])
  const err = r.err.split('\n')
  assert.match(err[0], /^FAULT DIV_ZERO \(code 5\) at pc 0x[0-9a-f]{4} on tick 2$/)
  assert.match(err[1], /division by zero/)
  assert.equal(err[2], `  at faulty.lantern:${CODE_START + 2}:3, in fn helper`)
  assert.equal(err[3], `     ${CODE_START + 2} |   return 100 / a`)
  assert.equal(err[4], '       |   ^')
  assert.equal(err[5], `  called from fn update at faulty.lantern:${CODE_START + 6}:3`)
  const summary = summaryOf(r)
  assert.equal(summary.state, 'fault')
  assert.equal(summary.frames, 2)
  assert.equal(summary.ticks, 10)
  assert.deepEqual(
    { ...summary.fault, message: undefined },
    { code: 5, name: 'DIV_ZERO', pc: summary.fault.pc, tick: 2, fn: 'helper', line: CODE_START + 2, message: undefined }
  )
  assert.match(summary.fault.message, /division by zero/)
  // --quiet still reports the fault
  const quiet = lantern('run', 'faulty.lantern', '--ticks', '10', '--quiet')
  assert.equal(quiet.code, 1)
  assert.match(quiet.err, /^FAULT DIV_ZERO/)
})

test('run: a built ROM runs the same and its faults still show the source line', () => {
  assert.equal(lantern('build', 'faulty.lantern', '-o', 'faulty.rom').code, 0)
  const r = lantern('run', 'faulty.rom', '--ticks', '10')
  assert.equal(r.code, 1)
  assert.match(r.err, /^FAULT DIV_ZERO/)
  assert.match(r.err, new RegExp(`at faulty\\.rom \\(source\\):${CODE_START + 2}:3, in fn helper\\n\\s+${CODE_START + 2} \\|   return 100 / a`))
  assert.equal(summaryOf(r).title, 'Faulty')

  assert.equal(lantern('build', 'hello.lantern', '-o', 'hello.rom').code, 0)
  lantern('run', 'hello.lantern', '--ticks', '40', '--shot', '40', '--out', 'from-cart')
  lantern('run', 'hello.rom', '--ticks', '40', '--shot', '40', '--out', 'from-rom')
  assert.deepEqual(read('from-rom/shot-40.png'), read('from-cart/shot-40.png'))
})

test('run: a cart that does not build prints its errors, no summary, exit 1', () => {
  const r = lantern('run', 'broken.lantern')
  assert.equal(r.code, 1)
  assert.equal(r.out, '')
  assert.match(r.err, /E_TYPE/)
  assert.match(r.err, /the cart was not built/)
})

test('run: warnings go to stderr unless --quiet', () => {
  assert.match(lantern('run', 'warn.lantern', '--ticks', '1').err, /W_UNUSED/)
  assert.equal(lantern('run', 'warn.lantern', '--ticks', '1', '--quiet').err, '')
})

test('run: --wav records the sound chip', () => {
  const r = lantern('run', 'hello.lantern', '--ticks', '90', '--wav', 'sound/hello.wav')
  assert.equal(r.code, 0)
  assert.equal(summaryOf(r).wav, 'sound/hello.wav')
  const wav = decodeWAV(new Uint8Array(read('sound/hello.wav')))
  assert.equal(wav.sampleRate, 44100)
  assert.equal(wav.samples.length, 90 * 735, 'a second and a half')
  let peak = 0
  for (const s of wav.samples) peak = Math.max(peak, Math.abs(s))
  assert.ok(peak > 0.01, `the tune should be audible (peak ${peak})`)
  // pressing A adds the chime, so the recording differs
  lantern('run', 'hello.lantern', '--ticks', '90', '--wav', 'sound/chime.wav', '--keys', '30:A')
  assert.notDeepEqual(read('sound/chime.wav'), read('sound/hello.wav'))
  assert.deepEqual(read('sound/chime.wav').subarray(0, 44 + 2 * 735 * 30), read('sound/hello.wav').subarray(0, 44 + 2 * 735 * 30))
})

// 07-interfaces §1: "The machine persists nothing itself: the host reads ram 0x7190–0x71CF
// to save." 01-machine §1: SAVE is 16 signed 32-bit little-endian slots; on load it is "the
// host-supplied save bytes (default zeros)".
test('run: --save keeps save memory in a battery file from one run to the next', () => {
  write(
    'best.lantern',
    cartWith('fn init() {\n  let best = load(0)\n  trace(best)\n  save(0, best + 5)\n  save(15, -2)\n}\nfn update() {\n  let x = 1 / load(3)\n}')
  )
  assert.ok(!exists('battery/best.sav'))
  const first = lantern('run', 'best.lantern', '--ticks', '2', '--save', 'battery/best.sav')
  // the cart faults in update() (slot 3 is 0), and what it saved in init() is kept all the same
  assert.equal(first.code, 1)
  assert.equal(first.out.split('\n')[0], '0', 'no file yet: save memory starts as zeros')
  const expected = new Array(16).fill(0)
  expected[0] = 5
  expected[15] = -2
  assert.deepEqual(summaryOf(first).save, expected)
  const file = read('battery/best.sav')
  assert.equal(file.length, 64)
  assert.deepEqual([...file.subarray(0, 4)], [5, 0, 0, 0])
  assert.deepEqual([...file.subarray(60, 64)], [0xfe, 0xff, 0xff, 0xff])
  assert.ok(file.subarray(4, 60).every((b) => b === 0))

  // a file edited by hand is what load() sees next time
  const edited = Buffer.from(file)
  edited.writeInt32LE(4, 12) // slot 3
  write('battery/best.sav', edited)
  const second = lantern('run', 'best.lantern', '--ticks', '2', '--save', 'battery/best.sav')
  assert.equal(second.code, 0, second.err)
  assert.equal(second.out.split('\n')[0], '5')
  expected[0] = 10
  expected[3] = 4
  assert.deepEqual(summaryOf(second).save, expected)
  assert.equal(read('battery/best.sav').readInt32LE(0), 10)

  // without --save nothing is read or written, and the summary has no save field
  const without = lantern('run', 'best.lantern', '--ticks', '1')
  assert.equal(without.out.split('\n')[0], '0')
  assert.ok(!('save' in summaryOf(without)))
  assert.equal(read('battery/best.sav').readInt32LE(0), 10)

  write('short.sav', Buffer.from([1, 2, 3]))
  const bad = lantern('run', 'best.lantern', '--save', 'short.sav')
  assert.equal(bad.code, 1)
  assert.match(bad.err, /"short\.sav" is not a save file: it holds 3 bytes, and save memory is exactly 64/)
  assert.equal(read('short.sav').length, 3, 'left alone')
  assert.ok(lantern('help', 'run').out.includes('--save'))
})

test('run: --watch prints globals at each shot and puts them in the summary', () => {
  write('watch.lantern', cartWith('struct P { x: fix, hp: int }\nvar p: P\nvar n = 0\nfn update() {\n  n += 1\n  p.x += 0.5\n  p.hp = n * 2\n}'))
  const r = lantern('run', 'watch.lantern', '--ticks', '8', '--shot', '4,8', '--out', 'w', '--watch', 'n,p.x', '--watch', 'p')
  assert.equal(r.code, 0)
  const lines = r.out.trimEnd().split('\n')
  assert.equal(lines[0], 'watch @4: n=4 p.x=2.0000 p={x: 2.0000, hp: 8}')
  assert.equal(lines[1], 'watch @8: n=8 p.x=4.0000 p={x: 4.0000, hp: 16}')
  assert.deepEqual(summaryOf(r).watch, { n: 8, 'p.x': 4, p: { x: 4, hp: 16 } })
})

test('run: cpu use is reported as a share of the 500,000-cycle budget', () => {
  write('busy.lantern', cartWith('var x = 0\nfn update() {\n  let i = 0\n  while i < 10000 { x += i; i += 1 }\n}'))
  const cpu = summaryOf(lantern('run', 'busy.lantern', '--ticks', '30')).cpu
  assert.ok(cpu.avg > 5 && cpu.avg <= 100, JSON.stringify(cpu))
  assert.ok(cpu.peak >= cpu.avg && cpu.peak <= 100, JSON.stringify(cpu))
})

// --- disasm ---------------------------------------------------------------

test('disasm: lists a cart with source lines, and a ROM the same way', () => {
  const r = lantern('disasm', 'hello.lantern')
  assert.equal(r.code, 0)
  assert.equal(r.err, '')
  assert.match(r.out, /^; Hello Lantern\n; code: 110 bytes/)
  assert.match(r.out, /\n; fn init\(\)   line \d+\n/)
  assert.match(r.out, /\n0000  2d 00           ENTER 0\n/)
  assert.match(r.out, /SYS music\n/)
  assert.match(r.out, /\| music\(0\)\n/)
  lantern('build', 'hello.lantern', '-o', 'd.rom')
  assert.equal(lantern('disasm', 'd.rom').out, r.out)
  assert.equal(lantern('disasm', 'broken.lantern').code, 1)
})

// --- sheet ----------------------------------------------------------------

test('sheet: writes a PNG of the art and describes it', () => {
  const r = lantern('sheet', 'hello.lantern', '-o', 'art/hello.png')
  assert.equal(r.code, 0)
  const png = decodePNG(new Uint8Array(read('art/hello.png')))
  assert.match(r.out, new RegExp(`^wrote art/hello\\.png \\(${png.width} x ${png.height}\\)\\n`))
  assert.match(r.out, /^sprites: 1 of 256 used — 1$/m)
  assert.match(r.out, /^flags: 1:01$/m)
  assert.match(r.out, /^map: 4 x 2 tiles at \(2, 1\), 4 cells set, tiles used: 1$/m)
  // the lantern colours are in the picture
  const has = (c) => {
    for (let i = 0; i < png.rgba.length; i += 4) {
      if (png.rgba[i] === c[0] && png.rgba[i + 1] === c[1] && png.rgba[i + 2] === c[2]) return true
    }
    return false
  }
  assert.ok(has(DEFAULT_PALETTE[6]) && has(DEFAULT_PALETTE[7]))
})

test('sheet: options, ROM input, and a cart whose code does not compile', () => {
  const small = lantern('sheet', 'hello.lantern', '-o', 'art/small.png', '--scale', '2', '--no-map')
  assert.equal(small.code, 0)
  assert.match(small.out, /\(not drawn\)/)
  const a = decodePNG(new Uint8Array(read('art/small.png')))
  const b = decodePNG(new Uint8Array(read('art/hello.png')))
  assert.ok(a.width < b.width && a.height < b.height)

  lantern('build', 'hello.lantern', '-o', 's.rom')
  assert.equal(lantern('sheet', 's.rom', '-o', 'art/rom.png').code, 0)
  assert.deepEqual(read('art/rom.png'), read('art/hello.png'))

  // broken.lantern has compile errors but fine art sections (none): still drawn
  const broken = lantern('sheet', 'broken.lantern', '-o', 'art/broken.png')
  assert.equal(broken.code, 0)
  assert.match(broken.out, /sprites: 0 of 256 used\n/)
  assert.match(broken.out, /map: empty/)

  // a broken sprite section cannot be drawn
  const bad = lantern('sheet', 'badart.lantern', '-o', 'art/bad.png')
  assert.equal(bad.code, 1)
  assert.match(bad.err, /^badart\.lantern:\d+:\d+: E_CART /)
  assert.match(bad.err, /no picture was written/)
  assert.equal(exists('art/bad.png'), false)
})

// --- new ------------------------------------------------------------------

test('new: writes a starter cart that checks clean and runs', () => {
  const r = lantern('new', 'glow-worm')
  assert.equal(r.code, 0)
  assert.match(r.out, /^wrote glow-worm\.lantern — "Glow Worm"\n/)
  assert.match(r.out, /lantern\.js check glow-worm\.lantern/)
  const check = lantern('check', 'glow-worm.lantern')
  assert.equal(check.code, 0)
  assert.equal(check.err, '', 'no warnings')
  const run = lantern('run', 'glow-worm.lantern', '--ticks', '300', '--keys', '0:RIGHT 60:DOWN+A', '--watch', 'px')
  assert.equal(run.code, 0)
  const summary = summaryOf(run)
  assert.equal(summary.title, 'Glow Worm')
  assert.equal(summary.frames, 300)
  assert.equal(summary.watch.px, 144, 'walked right from 92 until the pillar at map column 19 (x = 152)')
})

test('new: refuses to overwrite, unless forced; takes folders, titles and authors', () => {
  assert.equal(lantern('new', 'twice').code, 0)
  const again = lantern('new', 'twice')
  assert.equal(again.code, 1)
  assert.match(again.err, /"twice\.lantern" already exists; choose another name, or pass --force/)
  fs.appendFileSync(path.join(dir, 'twice.lantern'), '; edited\n')
  assert.equal(lantern('new', 'twice.lantern', '--force', '--title', 'Second Go', '--author', 'Ada').code, 0)
  const text = read('twice.lantern').toString()
  assert.match(text, /^lantern cart v1\ntitle: Second Go\nauthor: Ada\n/)
  assert.doesNotMatch(text, /; edited/)
  assert.equal(lantern('new', 'games/deep/moon-base').code, 0)
  assert.ok(exists('games/deep/moon-base.lantern'))
  assert.equal(lantern('new', '.hidden').code, 2)
})

// --- as a real process ------------------------------------------------------

test('as a process: exit codes, stdout and stderr', () => {
  const cli = path.join(REPO, 'src/cli/lantern.js')
  const spawn = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' })

  const ok = spawn('run', HELLO_PATH, '--ticks', '120', '--shot', '120', '--out', 'proc')
  assert.equal(ok.status, 0, ok.stderr)
  assert.equal(JSON.parse(ok.stdout.trim().split('\n').at(-1)).frames, 120)
  assert.ok(exists('proc/shot-120.png'))

  const fault = spawn('run', 'faulty.lantern')
  assert.equal(fault.status, 1)
  assert.match(fault.stderr, /^FAULT DIV_ZERO/)
  assert.equal(JSON.parse(fault.stdout.trim().split('\n').at(-1)).state, 'fault')

  const broken = spawn('check', 'broken.lantern')
  assert.equal(broken.status, 1)
  assert.match(broken.stderr, /^broken\.lantern:\d+:\d+: E_TYPE /)

  const usage = spawn('run')
  assert.equal(usage.status, 2)
  assert.match(usage.stderr, /needs a cart or ROM file/)

  const help = spawn('--help')
  assert.equal(help.status, 0)
  assert.match(help.stdout, /Usage: lantern <command>/)
  assert.match(spawn('--version').stdout, /^lantern \d+\.\d+\.\d+\n$/)
})
