// First-principles checks of the command-line tool, written at reconcile time.
//
// The other host tests use the host's own helpers (runCart, decodePNG, decodeWAV) to look
// at what the tool wrote. These do not: the tool runs as a real process, its files are
// read with small readers written here from the file formats, and the expected pixels,
// buttons and samples come from a Machine that this file ticks by hand. A shared
// misreading inside src/host/ cannot make both sides agree.

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { spawnSync } from 'node:child_process'
import { Machine } from '../../../src/machine/machine.js'
import { buildCart } from '../../../src/cart/build.js'
import { REPO, HELLO, HELLO_PATH, cartWith, scratchDir } from './kit.js'

const CLI = path.join(REPO, 'src/cli/lantern.js')
let dir

before(() => {
  dir = scratchDir('endtoend-test')
})
after(() => fs.rmSync(dir, { recursive: true, force: true }))

/** Run `node src/cli/lantern.js …` with the scratch folder as the working directory. */
function lantern(...args) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8' })
}

/** A machine with `text` built and loaded, ticked by hand: no host code involved. */
function machineFor(text, opts = {}) {
  const built = buildCart(text)
  assert.equal(built.ok, true, JSON.stringify(built.errors))
  const machine = new Machine(opts)
  machine.load(built.rom)
  return machine
}

/** A PNG reader from the PNG specification: chunks, CRCs, zlib, the five row filters. */
function readPng(bytes) {
  assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'PNG signature')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const chunks = []
  for (let offset = 8; offset < bytes.length; ) {
    const length = view.getUint32(offset)
    const type = bytes.subarray(offset + 4, offset + 8).toString('latin1')
    const data = bytes.subarray(offset + 8, offset + 8 + length)
    if (typeof zlib.crc32 === 'function') {
      assert.equal(view.getUint32(offset + 8 + length), zlib.crc32(bytes.subarray(offset + 4, offset + 8 + length)), `CRC of ${type}`)
    }
    chunks.push({ type, data })
    offset += 12 + length
  }
  assert.equal(chunks[0].type, 'IHDR', 'IHDR comes first')
  assert.equal(chunks.at(-1).type, 'IEND', 'IEND comes last')
  const header = chunks[0].data
  const width = header.readUInt32BE(0)
  const height = header.readUInt32BE(4)
  assert.deepEqual([...header.subarray(8, 13)], [8, 6, 0, 0, 0], '8-bit RGBA, deflate, standard filters, not interlaced')
  const raw = zlib.inflateSync(Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data)))
  const stride = width * 4
  assert.equal(raw.length, (stride + 1) * height, 'one filter byte and width × 4 bytes per row')
  const rgba = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? rgba[y * stride + x - 4] : 0
      const b = y > 0 ? rgba[(y - 1) * stride + x] : 0
      const c = x >= 4 && y > 0 ? rgba[(y - 1) * stride + x - 4] : 0
      let predicted = 0
      if (filter === 1) predicted = a
      else if (filter === 2) predicted = b
      else if (filter === 3) predicted = (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      } else assert.equal(filter, 0, `row ${y} has filter type ${filter}`)
      rgba[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + predicted) & 255
    }
  }
  return { width, height, rgba }
}

/** Assert that a screenshot is exactly `machine`'s presented frame, each pixel a scale × scale block. */
function assertShowsFront(png, machine, scale, label) {
  assert.equal(png.width, 192 * scale, `${label}: width`)
  assert.equal(png.height, 128 * scale, `${label}: height`)
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const colour = machine.front[Math.floor(y / scale) * 192 + Math.floor(x / scale)]
      const o = (y * png.width + x) * 4
      const want = [machine.frontPalette[colour * 3], machine.frontPalette[colour * 3 + 1], machine.frontPalette[colour * 3 + 2], 255]
      const got = [png.rgba[o], png.rgba[o + 1], png.rgba[o + 2], png.rgba[o + 3]]
      if (got[0] !== want[0] || got[1] !== want[1] || got[2] !== want[2] || got[3] !== want[3]) {
        assert.fail(`${label}: PNG pixel (${x}, ${y}) is ${got} but the machine shows ${want} (colour ${colour})`)
      }
    }
  }
}

// CLAUDE.md gives `node src/cli/lantern.js run <cart> --ticks 120 --shot 60 --out /tmp/shots`,
// and 07-interfaces §9 says run "writes PNG screenshots as <out>/shot-<tick>.png" with
// `[--scale 3]`. Shot n is the frame on screen after n ticks (notes/issues/host.md).
test('run: the documented command writes the frames a hand-ticked machine shows', () => {
  const out = path.join(dir, 'abs-shots') // an absolute --out, as in CLAUDE.md
  const r = lantern('run', HELLO_PATH, '--ticks', '120', '--shot', '60', '--shot', '30,90', '--out', out)
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(fs.readdirSync(out).sort(), ['shot-30.png', 'shot-60.png', 'shot-90.png'])

  const machine = machineFor(HELLO)
  const frames = new Map()
  for (let n = 1; n <= 120; n++) {
    machine.tick(0, 0)
    if (n === 30 || n === 60 || n === 90) {
      assertShowsFront(readPng(fs.readFileSync(path.join(out, `shot-${n}.png`))), machine, 3, `shot ${n}`)
      frames.set(n, Uint8Array.from(machine.front))
    }
  }
  // hello.lantern draws the lantern at 92 + sin(t / 120) × 8: a quarter turn right at
  // t = 30, back in the middle at 60, a quarter turn left at 90. Three different pictures.
  assert.notDeepEqual(frames.get(30), frames.get(60))
  assert.notDeepEqual(frames.get(60), frames.get(90))
  assert.notDeepEqual(frames.get(30), frames.get(90))

  // "a one-line JSON summary": the last line of stdout, and valid JSON on its own
  const lines = r.stdout.trimEnd().split('\n')
  const summary = JSON.parse(lines.at(-1))
  assert.equal(summary.ticks, 120)
  assert.equal(summary.fault, null)
})

test('run: --scale 1 is the screen pixel for pixel, with a palette changed by the cart', () => {
  fs.writeFileSync(
    path.join(dir, 'pal.lantern'),
    cartWith('fn draw() {\n  clear(3)\n  palette(3, 10, 200, 30)\n  fill(1, 2, 5, 4, 9)\n}')
  )
  const r = lantern('run', 'pal.lantern', '--ticks', '2', '--shot', '2', '--scale', '1', '--out', 'pal')
  assert.equal(r.status, 0, r.stderr)
  const png = readPng(fs.readFileSync(path.join(dir, 'pal/shot-2.png')))
  const machine = machineFor(fs.readFileSync(path.join(dir, 'pal.lantern'), 'utf8'))
  machine.tick(0, 0)
  machine.tick(0, 0)
  assertShowsFront(png, machine, 1, 'shot 2')
  assert.deepEqual([...png.rgba.subarray(0, 4)], [10, 200, 30, 255], 'the reprogrammed colour 3')
})

// 07-interfaces §8: "A token sets what is held from that tick (0-based) until the next
// token. Example: `0:- 30:RIGHT 90:RIGHT+A 96:RIGHT 200:-`", "prefix a name with `2.` for
// pad 2". 01-machine §3: the buttons passed to a tick are latched before its update().
const PAD_CART = cartWith('fn update() {\n  trace(peek(0x7150) + peek(0x7151) * 256)\n}')
const RIGHT = 1 << 1
const A = 1 << 4

test("run --keys: the spec's example script reaches the button registers on the stated ticks", () => {
  fs.writeFileSync(path.join(dir, 'pad.lantern'), PAD_CART)
  const r = lantern('run', 'pad.lantern', '--ticks', '210', '--keys', '0:- 30:RIGHT 90:RIGHT+A 96:RIGHT 200:-')
  assert.equal(r.status, 0, r.stderr)
  const traced = r.stdout.trimEnd().split('\n').slice(0, -1).map(Number)
  const expected = []
  for (let tick = 0; tick < 210; tick++) {
    expected.push(tick < 30 ? 0 : tick < 90 ? RIGHT : tick < 96 ? RIGHT | A : tick < 200 ? RIGHT : 0)
  }
  assert.deepEqual(traced, expected)
})

test('run --input: a script file with comments, both pads and every button name', () => {
  fs.writeFileSync(path.join(dir, 'pad.lantern'), PAD_CART)
  fs.writeFileSync(
    path.join(dir, 'all.txt'),
    '# every button once, then pad 2\n0:LEFT 1:RIGHT 2:UP 3:DOWN\n4:A 5:B 6:START\n# both pads together\n7:2.LEFT+A 8:2.START+2.B 9:-\n'
  )
  const r = lantern('run', 'pad.lantern', '--ticks', '11', '--input', 'all.txt')
  assert.equal(r.status, 0, r.stderr)
  const traced = r.stdout.trimEnd().split('\n').slice(0, -1).map(Number)
  // bits: LEFT 0, RIGHT 1, UP 2, DOWN 3, A 4, B 5, START 6 (00-overview, 01-machine §1)
  assert.deepEqual(traced, [1, 2, 4, 8, 16, 32, 64, 16 + 256 * 1, 256 * (64 + 32), 0, 0])
})

// 03-audio §5: "The host calls it [apu.render] once per tick with sampleRate / 60 samples."
// 07-interfaces §8: encodeWAV → "16-bit mono PCM".
test('run --wav: the file is 16-bit mono PCM holding what the sound chip rendered tick by tick', () => {
  const r = lantern('run', HELLO_PATH, '--ticks', '45', '--keys', '0:- 20:A 22:-', '--wav', 'tune.wav')
  assert.equal(r.status, 0, r.stderr)
  const file = fs.readFileSync(path.join(dir, 'tune.wav'))
  // the canonical 44-byte RIFF header
  assert.equal(file.toString('latin1', 0, 4), 'RIFF')
  assert.equal(file.readUInt32LE(4), file.length - 8)
  assert.equal(file.toString('latin1', 8, 16), 'WAVEfmt ')
  assert.equal(file.readUInt32LE(16), 16, 'fmt chunk size')
  assert.equal(file.readUInt16LE(20), 1, 'PCM')
  assert.equal(file.readUInt16LE(22), 1, 'mono')
  const rate = file.readUInt32LE(24)
  assert.equal(rate, 44100)
  assert.equal(file.readUInt32LE(28), rate * 2, 'bytes per second')
  assert.equal(file.readUInt16LE(32), 2, 'block align')
  assert.equal(file.readUInt16LE(34), 16, 'bits per sample')
  assert.equal(file.toString('latin1', 36, 40), 'data')
  const perTick = rate / 60
  assert.equal(file.readUInt32LE(40), 45 * perTick * 2)
  assert.equal(file.length, 44 + 45 * perTick * 2)

  const machine = machineFor(HELLO)
  const chunk = new Float32Array(perTick)
  let loudest = 0
  for (let tick = 0; tick < 45; tick++) {
    machine.tick(tick >= 20 && tick < 22 ? A : 0, 0)
    machine.apu.render(chunk, rate)
    for (let i = 0; i < perTick; i++) {
      const got = file.readInt16LE(44 + (tick * perTick + i) * 2)
      const want = Math.max(-1, Math.min(1, chunk[i])) * 32767
      loudest = Math.max(loudest, Math.abs(got))
      if (Math.abs(got - want) > 1) {
        assert.fail(`tick ${tick}, sample ${i}: the file has ${got}, the sound chip rendered ${want.toFixed(2)}`)
      }
    }
  }
  assert.ok(loudest > 1000, `the tune is audible (peak ${loudest} of 32767)`)
})

// 07-interfaces §9: "print diagnostics as file:line:col: CODE message; exit 1 on errors".
test('check: every diagnostic line is file:line:col: CODE message and points at the mistake', () => {
  const text =
    'lantern cart v1\ntitle: Mistakes\n\n== code ==\nvar score = 0\n\nfn update() {\n  score += bonuz\n  let spare = 2\n}\n'
  fs.writeFileSync(path.join(dir, 'mistakes.lantern'), text)
  const r = lantern('check', 'mistakes.lantern')
  assert.equal(r.status, 1)
  const diagnostics = r.stderr.split('\n').filter((line) => line.startsWith('mistakes.lantern:') && /:\d+:\d+: /.test(line))
  assert.ok(diagnostics.length >= 1, r.stderr)
  const cartLines = text.split('\n')
  let sawUndefined = false
  for (const line of diagnostics) {
    const m = /^mistakes\.lantern:(\d+):(\d+): ([EW]_[A-Z0-9_]+) (\S.*)$/.exec(line)
    assert.ok(m, `not file:line:col: CODE message — ${line}`)
    if (m[3] === 'E_UNDEFINED') {
      sawUndefined = true
      assert.equal(cartLines[Number(m[1]) - 1].slice(Number(m[2]) - 1, Number(m[2]) - 1 + 5), 'bonuz', 'line and column are those of the cart file')
    }
  }
  assert.ok(sawUndefined, r.stderr)

  // fixed, the same cart is clean apart from its warning, and exits 0
  fs.writeFileSync(path.join(dir, 'mistakes.lantern'), text.replace('bonuz', '1'))
  const fixed = lantern('check', 'mistakes.lantern')
  assert.equal(fixed.status, 0, fixed.stderr)
  assert.match(fixed.stderr, /^mistakes\.lantern:9:7: W_UNUSED /m)
})

// 07-interfaces §9: "a fault report if any (with source line)".
test('run: a fault report quotes the line of the cart file that faulted', () => {
  const text = cartWith('var grid: int[4]\nvar i = 2\n\nfn update() {\n  i += 1\n  grid[i] = 7\n}', 'Bounds')
  fs.writeFileSync(path.join(dir, 'bounds.lantern'), text)
  const r = lantern('run', 'bounds.lantern', '--ticks', '5')
  assert.equal(r.status, 1)
  const faultLine = text.split('\n').findIndex((line) => line.includes('grid[i] = 7')) + 1
  assert.match(r.stderr, /^FAULT BOUNDS /)
  assert.ok(r.stderr.includes(`bounds.lantern:${faultLine}:`), r.stderr)
  assert.ok(r.stderr.includes('grid[i] = 7'), r.stderr)
  const summary = JSON.parse(r.stdout.trimEnd().split('\n').at(-1))
  assert.equal(summary.state, 'fault')
  assert.equal(summary.fault.name, 'BOUNDS')
  assert.equal(summary.fault.tick, 1, 'i is 3 on the first tick and 4 on the second')
  assert.equal(summary.fault.line, faultLine)
})

test('build, then run the ROM: the same pictures as running the cart', () => {
  assert.equal(lantern('build', HELLO_PATH, '-o', 'hello.rom').status, 0)
  const rom = fs.readFileSync(path.join(dir, 'hello.rom'))
  assert.equal(rom.toString('latin1', 0, 4), 'LNTN', '06-cart §4: magic')
  assert.equal(rom[4], 1, '06-cart §4: version')
  assert.equal(lantern('run', 'hello.rom', '--ticks', '30', '--shot', '30', '--out', 'from-rom').status, 0)
  assert.equal(lantern('run', HELLO_PATH, '--ticks', '30', '--shot', '30', '--out', 'from-cart').status, 0)
  assert.deepEqual(
    fs.readFileSync(path.join(dir, 'from-rom/shot-30.png')),
    fs.readFileSync(path.join(dir, 'from-cart/shot-30.png'))
  )
})
