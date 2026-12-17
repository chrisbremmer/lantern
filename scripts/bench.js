#!/usr/bin/env node
// Machine benchmark: how long one full-budget tick (500,000 instructions) takes.
//
//   node scripts/bench.js            table for a person
//   node scripts/bench.js --json     one JSON object on stdout
//   node scripts/bench.js --ticks N  measured ticks per program (default 300)
//   node scripts/bench.js --warmup N warm-up ticks before measuring (default 150)
//
// Two clocks are reported for every program:
//   cpu ms/tick   processor time this process used, per tick (process.cpuUsage). This
//                 is the cost of the machine itself and barely moves when the computer
//                 is busy with other work.
//   wall ms/tick  elapsed time per tick: the fastest, the median and the 99th
//                 percentile. On a quiet computer the median equals the cpu figure; on
//                 a busy one it also counts the time spent waiting for a processor.
// 07-interfaces.md §1 asks for "well under 16 ms (aim for < 5 ms)".
import { readFileSync } from 'node:fs'
import { Machine } from '../src/machine/machine.js'
import { assemble } from '../src/asm/assembler.js'
import { compile } from '../src/wick/compile.js'
import { buildCart } from '../src/cart/build.js'
import { NO_ENTRY, CYCLES_PER_TICK } from '../src/spec/isa.js'

/** Assembly programs that never return from init, so every tick uses its whole budget. */
const ASM_PROGRAMS = {
  // the cheapest instruction there is
  'jmp self': `l:\nJMP l`,
  // locals, add, branch: the shape of most compiled code
  'counting loop': `
    ENTER 2
  loop:
    LOAD 1
    LOAD 0
    ADD
    STORE 1
    LOAD 0
    PUSH8 1
    ADD
    STORE 0
    JMP loop`,
  // fixed-point multiply and divide, global and indirect memory traffic
  'fix math + memory': `
    ENTER 1
  loop:
    LDG32 0x8000
    PUSH32 98304
    MULF
    PUSH32 163840
    ADD
    DUP
    STG32 0x8000
    PUSH32 65537
    DIVF
    PUSH32 0x9000
    SWAP
    ST32
    PUSH32 0x9000
    LD32
    DROP
    LOAD 0
    PUSH8 1
    ADD
    STORE 0
    JMP loop`,
  'call/ret': `
  loop:
    PUSH8 3
    PUSH8 4
    CALL add 2
    DROP
    JMP loop
  add:
    LOAD 0
    LOAD 1
    ADD
    RET`,
  // syscalls the machine implements itself
  'math syscalls': `
    ENTER 1
  loop:
    LOAD 0
    SYS sin
    SYS abs
    PUSH8 100
    SYS rnd
    SYS max
    DROP
    LOAD 0
    PUSH16 1000
    ADD
    STORE 0
    JMP loop`,
}

/** Wick programs whose init never returns: compiled code, bounds checks, real GPU. */
const WICK_PROGRAMS = {
  // array and struct traffic with bounds checks, as a game's update loop does
  'wick: structs + bounds': `
struct Dot { x: fix, y: fix, vx: fix, vy: fix }
var dots: Dot[64]
fn init() {
  for i in 0..64 { dots[i].vx = rndf() - 0.5; dots[i].vy = rndf() - 0.5 }
  loop {
    for i in 0..64 {
      let d = &dots[i]
      d.x += d.vx
      d.y += d.vy
      if d.x < 0 || d.x > 191 { d.vx = -d.vx }
      if d.y < 0 || d.y > 127 { d.vy = -d.vy }
    }
  }
}`,
  // drawing syscalls through the real GPU: the most expensive honest workload
  'wick: drawing (gpu)': `
var t = 0
fn init() {
  loop {
    t += 1
    clear(1)
    for i in 0..40 { disc(rnd(192), rnd(128), 3, 6 + i % 4) }
    for i in 0..24 { sprite(1, i * 8, 60 + sin(fix(t + i * 4) / 64) * 20) }
    for i in 0..16 { line(rnd(192), rnd(128), rnd(192), rnd(128), i) }
    print("LANTERN", 75, 100, 6)
    print(t, 4, 4, 5)
  }
}`,
}

function parseArgs(argv) {
  const opts = { json: false, ticks: 300, warmup: 150 }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') opts.json = true
    else if (argv[i] === '--ticks') opts.ticks = Math.max(10, Number(argv[++i]) | 0)
    else if (argv[i] === '--warmup') opts.warmup = Math.max(0, Number(argv[++i]) | 0)
    else {
      console.error(`bench: unknown option ${argv[i]} (use --json, --ticks N, --warmup N)`)
      process.exit(2)
    }
  }
  return opts
}

/**
 * Time `ticks` ticks of a loaded machine.
 * @param {Machine} m
 * @param {{ ticks: number, warmup: number }} opts
 * @param {boolean} fullBudget every tick must execute exactly 500,000 instructions
 */
function measure(m, opts, fullBudget) {
  const { ticks } = opts
  for (let i = 0; i < opts.warmup; i++) m.tick(0, 0) // let the JIT settle
  const samples = new Float64Array(ticks)
  const cyclesBefore = m.cpu.cycles
  const cpuBefore = process.cpuUsage()
  for (let i = 0; i < ticks; i++) {
    const t0 = performance.now()
    m.tick(0, 0)
    samples[i] = performance.now() - t0
  }
  const cpu = process.cpuUsage(cpuBefore)
  if (m.state !== 'running') throw new Error(`machine stopped: ${JSON.stringify(m.fault)}`)
  const cycles = (m.cpu.cycles - cyclesBefore) / ticks
  if (fullBudget && cycles !== CYCLES_PER_TICK) {
    throw new Error(`expected full-budget ticks, got ${cycles} cycles per tick`)
  }
  samples.sort()
  return {
    cyclesPerTick: Math.round(cycles),
    cpuMs: (cpu.user + cpu.system) / 1000 / ticks,
    wallMin: samples[0],
    wallMedian: samples[ticks >> 1],
    wallP99: samples[Math.min(ticks - 1, Math.floor(ticks * 0.99))],
  }
}

function fromAsm(text) {
  const m = new Machine()
  m.load({ code: assemble(text).code, entries: { init: 0, update: NO_ENTRY, draw: NO_ENTRY } })
  return m
}

function fromWick(source) {
  const r = compile(source)
  if (!r.ok) throw new Error(r.errors.map((e) => `${e.line}:${e.col} ${e.code} ${e.message}`).join('\n'))
  const sprites = new Uint8Array(8192)
  for (let i = 0; i < sprites.length; i++) sprites[i] = (i * 37 + (i >> 6) * 11) & 0xff
  const m = new Machine()
  m.load({ code: r.code, data: r.data, entries: r.entries, sprites })
  return m
}

const opts = parseArgs(process.argv.slice(2))
const rows = []
for (const [name, text] of Object.entries(ASM_PROGRAMS)) {
  rows.push({ program: name, ...measure(fromAsm(text), opts, true) })
}
for (const [name, source] of Object.entries(WICK_PROGRAMS)) {
  rows.push({ program: name, ...measure(fromWick(source), opts, true) })
}

// The counting loop again with a breakpoint armed somewhere it never reaches: the
// debugger's checked path.
{
  const m = fromAsm(ASM_PROGRAMS['counting loop'])
  m.breakpoints.add(0xfff0)
  rows.push({ program: 'counting loop, breakpoint armed', ...measure(m, opts, true) })
}

// A real cart, which uses a small part of the budget and presents every tick.
{
  const text = readFileSync(new URL('../examples/hello.lantern', import.meta.url), 'utf8')
  const built = buildCart(text)
  if (!built.ok) throw new Error('examples/hello.lantern does not build')
  const m = new Machine()
  m.load(built.rom)
  rows.push({ program: 'examples/hello.lantern (whole frame)', ...measure(m, opts, false) })
}

const fullBudget = rows.filter((r) => r.cyclesPerTick === CYCLES_PER_TICK)
const worst = fullBudget.reduce((a, b) => (b.cpuMs > a.cpuMs ? b : a))
const typical = rows.find((r) => r.program === 'counting loop')
const summary = {
  node: process.version,
  platform: `${process.platform}/${process.arch}`,
  ticksPerProgram: opts.ticks,
  warmupTicks: opts.warmup,
  typicalCpuMsPerTick: Number(typical.cpuMs.toFixed(3)),
  worstCpuMsPerTick: Number(worst.cpuMs.toFixed(3)),
  worstProgram: worst.program,
  rows,
}

if (opts.json) {
  console.log(JSON.stringify(summary))
} else {
  const f = (n) => n.toFixed(3)
  console.table(
    rows.map((r) => ({
      program: r.program,
      'cycles/tick': r.cyclesPerTick,
      'cpu ms/tick': f(r.cpuMs),
      'wall min': f(r.wallMin),
      'wall median': f(r.wallMedian),
      'wall p99': f(r.wallP99),
      'ns/instr (cpu)': ((r.cpuMs * 1e6) / r.cyclesPerTick).toFixed(2),
    }))
  )
  console.log(
    `full-budget tick: ${f(typical.cpuMs)} ms cpu for typical compiled code (counting loop), ` +
      `${f(worst.cpuMs)} ms cpu for the slowest program here (${worst.program})`
  )
  console.log(`${summary.node} on ${summary.platform}, ${opts.ticks} ticks per program after ${opts.warmup} warm-up ticks`)
}
