// The command-line tool on the real stack, as a real process: check → build → run on
// the cart and on the ROM file, and the picture in the PNG compared with the frame
// worked out from the cart's text. (tests/unit/host/endtoend.test.js checks the tool's
// output formats in depth; this file checks that the whole chain agrees with the spec.)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import path from 'node:path'
import { DEFAULT_PALETTE } from '../../src/spec/memory.js'
import { SYSCALLS } from '../../src/spec/isa.js'
import { REPO, HELLO_PATH, HELLO_TEXT, expectedFrame } from './kit.js'

const CLI = path.join(REPO, 'src/cli/lantern.js')

function lantern(args, cwd) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 120_000 })
  return { status: r.status, stdout: r.stdout, stderr: r.stderr }
}

function scratch() {
  const base = path.join(REPO, 'out/integrate')
  mkdirSync(base, { recursive: true })
  return mkdtempSync(path.join(base, 'cli-test-'))
}

/** A PNG reader written from the PNG specification: 8-bit RGB or RGBA, not interlaced. */
function readPNG(bytes) {
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'PNG signature')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let width = 0
  let height = 0
  let channels = 0
  const data = []
  for (let at = 8; at < bytes.length; ) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    const body = bytes.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR') {
      width = view.getUint32(at + 8)
      height = view.getUint32(at + 12)
      assert.equal(body[8], 8, 'bit depth')
      channels = { 2: 3, 6: 4 }[body[9]]
      assert.ok(channels, `colour type ${body[9]} is RGB or RGBA`)
      assert.equal(body[12], 0, 'not interlaced')
    } else if (type === 'IDAT') data.push(body)
    at += 12 + length
  }
  const raw = inflateSync(Buffer.concat(data))
  const stride = width * channels
  const out = new Uint8Array(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    for (let i = 0; i < stride; i++) {
      const x = raw[y * (stride + 1) + 1 + i]
      const a = i >= channels ? out[y * stride + i - channels] : 0
      const b = y > 0 ? out[(y - 1) * stride + i] : 0
      const c = i >= channels && y > 0 ? out[(y - 1) * stride + i - channels] : 0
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
      } else assert.equal(filter, 0, 'filter type')
      out[y * stride + i] = (x + predicted) & 255
    }
  }
  return { width, height, channels, pixels: out }
}

/** Every screen pixel of a screenshot must be a scale × scale block of the right colour. */
function assertScreenshot(file, tick, scale) {
  const png = readPNG(readFileSync(file))
  assert.equal(png.width, 192 * scale)
  assert.equal(png.height, 128 * scale)
  const want = expectedFrame(tick)
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const colour = DEFAULT_PALETTE[want[Math.floor(y / scale) * 192 + Math.floor(x / scale)]]
      const at = (y * png.width + x) * png.channels
      if (png.pixels[at] !== colour[0] || png.pixels[at + 1] !== colour[1] || png.pixels[at + 2] !== colour[2]) {
        assert.fail(`${path.basename(file)}: pixel (${x}, ${y}) is rgb(${[...png.pixels.subarray(at, at + 3)]}), expected rgb(${colour})`)
      }
      if (png.channels === 4) assert.equal(png.pixels[at + 3], 255, 'opaque')
    }
  }
}

test('cli: check, build and run agree with the frame the cart describes', () => {
  const dir = scratch()
  try {
    const check = lantern(['check', HELLO_PATH], dir)
    assert.equal(check.status, 0, check.stderr)
    assert.match(check.stdout, /ok/)

    const build = lantern(['build', HELLO_PATH, '-o', 'hello.rom'], dir)
    assert.equal(build.status, 0, build.stderr)
    const rom = readFileSync(path.join(dir, 'hello.rom'))
    assert.equal(rom.subarray(0, 4).toString('latin1'), 'LNTN')

    const fromCart = lantern(['run', HELLO_PATH, '--ticks', '120', '--shot', '0,1,60,120', '--out', 'cart-shots'], dir)
    assert.equal(fromCart.status, 0, fromCart.stderr)
    const summary = JSON.parse(fromCart.stdout.trim().split('\n').at(-1))
    assert.equal(summary.ticks, 120)
    assert.equal(summary.frames, 120)
    assert.equal(summary.state, 'running')
    assert.equal(summary.fault, null)
    assert.equal(summary.shots.length, 4)

    const fromRom = lantern(['run', 'hello.rom', '--ticks', '120', '--shot', '60', '--out', 'rom-shots', '--scale', '1'], dir)
    assert.equal(fromRom.status, 0, fromRom.stderr)

    // shot n is the screen after n ticks: 0 is the blank boot screen (colour 0)
    const blank = readPNG(readFileSync(path.join(dir, 'cart-shots/shot-0.png')))
    const night = DEFAULT_PALETTE[0]
    for (let i = 0; i < blank.width * blank.height; i++) {
      assert.deepEqual([...blank.pixels.subarray(i * blank.channels, i * blank.channels + 3)], [...night], `boot screen pixel ${i}`)
    }
    for (const tick of [1, 60, 120]) assertScreenshot(path.join(dir, `cart-shots/shot-${tick}.png`), tick, 3)
    assertScreenshot(path.join(dir, 'rom-shots/shot-60.png'), 60, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('cli: a cart that faults exits 1 and names the line of the cart file', () => {
  const dir = scratch()
  try {
    const text = HELLO_TEXT.replace('var t = 0\n', 'var t = 0\nvar seen: byte[10]\n').replace('  t += 1\n', '  seen[t] = 1\n  t += 1\n')
    const line = text.split('\n').indexOf('  seen[t] = 1') + 1
    assert.ok(line > 7)
    writeFileSync(path.join(dir, 'faulty.lantern'), text)
    const run = lantern(['run', 'faulty.lantern', '--ticks', '30', '--shot', '30', '--out', 'shots'], dir)
    assert.equal(run.status, 1)
    assert.match(run.stderr, /BOUNDS/)
    assert.ok(run.stderr.includes(`faulty.lantern:${line}:`), `the report names line ${line}:\n${run.stderr}`)
    assert.ok(run.stderr.includes('seen[t] = 1'), 'and shows the source line')
    const summary = JSON.parse(run.stdout.trim().split('\n').at(-1))
    assert.equal(summary.state, 'fault')
    assert.equal(summary.fault.name, 'BOUNDS')
    assert.equal(summary.fault.line, line)
    assert.equal(summary.frames, 10)
    // the screenshot after the fault is the last frame the cart drew
    assertScreenshot(path.join(dir, 'shots/shot-30.png'), 10, 3)

    // check on a cart with a compile error: file:line:col: CODE message, exit 1
    writeFileSync(path.join(dir, 'broken.lantern'), HELLO_TEXT.replace('  t += 1\n', '  t += nothing\n'))
    const check = lantern(['check', 'broken.lantern'], dir)
    assert.equal(check.status, 1)
    const brokenLine = HELLO_TEXT.split('\n').indexOf('  t += 1') + 1
    assert.match(check.stdout + check.stderr, new RegExp(`broken\\.lantern:${brokenLine}:8: E_UNDEFINED `))
    assert.equal(existsSync(path.join(dir, 'broken.rom')), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('scripts/bench.js runs and reports a full-budget tick well inside a frame', () => {
  const r = spawnSync(process.execPath, [path.join(REPO, 'scripts/bench.js'), '--json', '--ticks', '20', '--warmup', '30'], {
    encoding: 'utf8',
    timeout: 300_000,
  })
  assert.equal(r.status, 0, r.stderr)
  const report = JSON.parse(r.stdout)
  assert.ok(report.rows.length >= 8)
  for (const row of report.rows) assert.ok(row.cpuMs > 0 && Number.isFinite(row.wallMedian), row.program)
  // 07-interfaces.md §1: "well under 16 ms (aim for < 5 ms)" for a full budget.
  // Processor time, so a busy computer does not change the answer much; the typical
  // program is the counting loop (about 1 to 2.5 ms).
  assert.ok(report.typicalCpuMsPerTick < 16, `typical full-budget tick: ${report.typicalCpuMsPerTick} ms`)
  // The worst-case section covers every syscall, each with a full-budget tick (or a
  // little more: a costly call may overrun the budget, 01-machine.md §3). Its timings
  // are reported, not asserted here: see the bench's own summary.
  const covered = new Set(report.worstCase.map((r) => r.syscall))
  for (const s of SYSCALLS) assert.ok(covered.has(s.name), `no worst case for ${s.name}`)
  for (const row of report.worstCase) {
    assert.ok(row.cyclesPerTick >= 500000, `${row.syscall}: ${row.call}: ${row.cyclesPerTick} cycles per tick`)
    assert.ok(row.cpuMs > 0, `${row.syscall}: ${row.call}`)
  }
})
