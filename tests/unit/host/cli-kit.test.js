// The command-line tools added for game makers: filmstrips, screen text and dumps,
// watching over time, --demo, profile and sound.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { main } from '../../../src/cli/lantern.js'
import { decodePNG } from '../../../src/host/png.js'
import { stripLayout } from '../../../src/host/strip.js'
import { HELLO, cartWith, scratchDir } from './kit.js'

let dir
function lantern(...argv) {
  let out = ''
  let err = ''
  const code = main(argv, { out: (t) => (out += t), err: (t) => (err += t), cwd: dir })
  return { code, out, err }
}
const write = (name, text) => fs.writeFileSync(path.join(dir, name), text)
const read = (name) => fs.readFileSync(path.join(dir, name))
const summaryOf = (r) => JSON.parse(r.out.trimEnd().split('\n').at(-1))

const MOVER = `struct Thing { x: fix, y: fix, alive: bool }
var things: Thing[4]
var score = 0
fn init() {
  things[2].alive = true
  things[2].y = 40
}
fn update() {
  if held(BTN_RIGHT) { things[2].x += 1.5 }
  if pressed(BTN_A) { score += 10 }
}
fn draw() {
  clear(0)
  fill(things[2].x, things[2].y, 8, 8, 6)
  print("SCORE", 4, 4, 5)
  print(score, 40, 4, 6)
}`
const DEMO_HEADER = 'lantern cart v1\ntitle: Mover\nauthor: tests\ndesc: a box\ngenre: Test\nposter: 30\ndemo: 0:RIGHT 10:RIGHT+A 11:RIGHT 40:-\n\n== code ==\n'

before(() => {
  dir = scratchDir('cli-kit')
  write('hello.lantern', HELLO)
  write('mover.lantern', cartWith(MOVER, 'Mover'))
  write('demo.lantern', DEMO_HEADER + MOVER + '\n')
})
after(() => fs.rmSync(dir, { recursive: true, force: true }))

test('help: profile and sound are listed, and run documents the new options', () => {
  const top = lantern('help')
  assert.match(top.out, /^  profile /m)
  assert.match(top.out, /^  sound /m)
  const run = lantern('help', 'run')
  for (const option of ['--demo', '--strip FROM:TO:STEP', '--strip-scale', '--text', '--dump', '--watch-every']) {
    assert.ok(run.out.includes(option), option)
  }
  assert.match(lantern('help', 'profile').out, /Usage: lantern profile/)
  assert.match(lantern('help', 'sound').out, /Usage: lantern sound/)
})

test('run --strip: one contact sheet with every frame, named by its range, listed in the summary', () => {
  const r = lantern('run', 'hello.lantern', '--strip', '10:80:10', '--out', 'strip')
  assert.equal(r.code, 0, r.err)
  const summary = summaryOf(r)
  assert.deepEqual(summary.strip, ['strip/strip-10-80.png'])
  assert.equal(summary.ticks, 80, 'runs long enough for the strip without --ticks')
  const png = decodePNG(new Uint8Array(read('strip/strip-10-80.png')))
  const layout = stripLayout(8, { scale: 2 })
  assert.equal(png.width, layout.width)
  assert.ok(png.width <= 1600)
  const scale1 = lantern('run', 'hello.lantern', '--strip', '0:400:5', '--strip-scale', '1', '--out', 'strip1')
  assert.equal(scale1.code, 0)
  const files = summaryOf(scale1).strip
  assert.ok(files.length >= 2, 'more frames than fit on one sheet')
  assert.equal(files[1], 'strip1/strip-0-400-2.png')
  for (const f of files) assert.ok(decodePNG(new Uint8Array(read(f))).width <= 1600)
  const bad = lantern('run', 'hello.lantern', '--strip', '10-20')
  assert.equal(bad.code, 2)
  assert.match(bad.err, /--strip: "10-20" is not a strip/)
})

test('run --text and --dump print the screen as text at the chosen ticks', () => {
  const r = lantern('run', 'mover.lantern', '--keys', '0:RIGHT 3:RIGHT+A 4:RIGHT', '--text', '2,10', '--dump', '6', '--ticks', '12')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /text @2:\n  @\(4,4\) c5: SCORE\n  @\(40,4\) c6: 0\n/)
  assert.match(r.out, /text @10:\n  @\(4,4\) c5: SCORE\n  @\(40,4\) c6: 10\n/)
  const dump = r.out.slice(r.out.indexOf('dump @6:')).split('\n')
  assert.match(dump[0], /^dump @6: screen 192x128 at \(0,0\); '\.' is colour 0/)
  // After 6 ticks the box has moved 6 × 1.5 = 9 pixels: x = 9 … 16 at y = 40 … 47.
  assert.equal(dump[1 + 40].slice(8, 18), '.66666666.')
})

test('run --watch with --watch-every prints struct fields and array elements over time', () => {
  const r = lantern('run', 'mover.lantern', '--keys', '0:RIGHT', '--ticks', '30', '--watch', 'things[2].x,things[2],score', '--watch-every', '10')
  assert.equal(r.code, 0, r.err)
  const lines = r.out.split('\n').filter((l) => l.startsWith('watch @'))
  assert.deepEqual(lines.map((l) => l.split(':')[0]), ['watch @10', 'watch @20', 'watch @30'])
  assert.match(lines[0], /^watch @10: things\[2\]\.x=15\.0000 things\[2\]=\{x: 15\.0000, y: 40\.0000, alive: true\} score=0$/)
  assert.deepEqual(summaryOf(r).watch['things[2]'], { x: 45, y: 40, alive: true })
  const missing = lantern('run', 'mover.lantern', '--watch-every', '10')
  assert.equal(missing.code, 2)
  assert.match(missing.err, /--watch-every needs --watch/)
})

test('run --demo plays the cart\'s demo header; a cart without one is refused clearly', () => {
  const r = lantern('run', 'demo.lantern', '--demo', '--ticks', '40', '--watch', 'score,things[2].x')
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(summaryOf(r).watch, { score: 10, 'things[2].x': 60 })
  const none = lantern('run', 'mover.lantern', '--demo')
  assert.equal(none.code, 1)
  assert.match(none.err, /this cart has no "demo:" line in its header/)
  const both = lantern('run', 'demo.lantern', '--demo', '--keys', '0:A')
  assert.equal(both.code, 2)
  assert.match(both.err, /give the input one way only/)
})

test('profile: a report by default, JSON with --json, cart-file line numbers', () => {
  const r = lantern('profile', 'demo.lantern', '--demo', '--ticks', '60', '--top', '5')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /^demo\.lantern: 60 ticks, 60 frames \(100\.0%\)/)
  assert.match(r.out, /lag: none/)
  // draw is declared on code line 12, which is cart line 21 of demo.lantern (code starts on line 10)
  assert.match(r.out, /^  draw:21 /m)
  assert.match(r.out, /^  clear +1\.0 +769 /m)
  assert.match(r.out, /line numbers are lines of the cart file/)
  const j = lantern('profile', 'demo.lantern', '--demo', '--ticks', '30', '--json')
  assert.equal(j.code, 0)
  const data = JSON.parse(j.out)
  assert.equal(data.cycles.length, 30)
  assert.equal(data.frames, 30)
  assert.equal(data.exact, true)
  assert.ok(data.functions.some((f) => f.name === 'update' && f.line === 17))
  const faulty = lantern('profile', 'f.lantern')
  assert.equal(faulty.code, 1)
  write('f.lantern', cartWith('var d = 2\nfn update() { d -= 1\n trace(1 / d) }'))
  const f = lantern('profile', 'f.lantern', '--ticks', '10')
  assert.equal(f.code, 1)
  assert.match(f.err, /DIV_ZERO fault on tick 1/)
})

test('sound: prints the analysis of a cart (code need not compile)', () => {
  const r = lantern('sound', 'hello.lantern')
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /INSTRUMENTS/)
  assert.match(r.out, /song 0: rows 0-0/)
  const p = lantern('sound', 'hello.lantern', '--pattern', '1')
  assert.match(p.out, /# 1 +speed 3/)
  assert.doesNotMatch(p.out, /# 0 /)
  const j = JSON.parse(lantern('sound', 'hello.lantern', '--json').out)
  assert.equal(j.patterns.length, 2)
  write('broken-code.lantern', HELLO.replace('t += 1', 't += '))
  assert.equal(lantern('sound', 'broken-code.lantern').code, 0)
})
