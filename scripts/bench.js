#!/usr/bin/env node
// Machine benchmark: how long one full-budget tick (500,000 cycles) takes.
//
//   node scripts/bench.js            table for a person
//   node scripts/bench.js --json     one JSON object on stdout
//   node scripts/bench.js --ticks N  measured ticks per program (default 300)
//   node scripts/bench.js --warmup N warm-up ticks before measuring (default 150)
//   node scripts/bench.js --only programs|worst   one of the two sections
//
// Two sections:
//   programs    typical workloads: tight loops, compiled Wick, a real cart.
//   worst case  for every syscall, a loop of nothing but the call that does the most
//               host work per cycle it is charged (01-machine.md §2 extra cycles):
//               huge shapes beside or barely inside the clip rectangle, one-pixel
//               clips, enormous sprite and tiles sizes, the densest glyphs, copies of
//               31 bytes (free) and so on. 07-interfaces.md §1 asks that every syscall
//               do host work in proportion to its cycles, so that no program can make
//               a tick slow; the target here is under 8 ms of processor time per tick
//               for every row.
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
import { NO_ENTRY, CYCLES_PER_TICK, SYSCALLS } from '../src/spec/isa.js'
import { MEM } from '../src/spec/memory.js'
import { FONT } from '../src/machine/font.js'

/** Target for every worst-case row: processor time per tick. */
const WORST_TARGET_MS = 8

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
  const opts = { json: false, ticks: 300, warmup: 150, only: null }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') opts.json = true
    else if (argv[i] === '--ticks') opts.ticks = Math.max(10, Number(argv[++i]) | 0)
    else if (argv[i] === '--warmup') opts.warmup = Math.max(0, Number(argv[++i]) | 0)
    else if (argv[i] === '--only' && (argv[i + 1] === 'programs' || argv[i + 1] === 'worst')) opts.only = argv[++i]
    else {
      console.error(`bench: unknown option ${argv[i]} (use --json, --ticks N, --warmup N, --only programs|worst)`)
      process.exit(2)
    }
  }
  return opts
}

/**
 * Time `ticks` ticks of a loaded machine.
 * @param {Machine} m
 * @param {{ ticks: number, warmup: number }} opts
 * @param {boolean} fullBudget every tick must use its whole budget: 500,000 cycles, or
 *   a little more when a costly syscall overruns it (01-machine.md §3)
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
  if (fullBudget && !(cycles >= CYCLES_PER_TICK)) {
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

// ------------------------------------------------------------------ worst case

const DATA = MEM.PROGRAM // where the worst-case ROMs keep their strings

/** The printable characters with the most lit pixels first. */
const DENSE = (() => {
  const chars = []
  for (let code = 33; code <= 126; code++) {
    let lit = 0
    for (let row = 0; row < 8; row++) {
      for (let bits = FONT[(code - 32) * 8 + row]; bits; bits &= bits - 1) lit++
    }
    chars.push([lit, String.fromCharCode(code)])
  }
  return chars.sort((a, b) => b[0] - a[0]).map((c) => c[1])
})()

/**
 * Strings in the worst-case ROMs' data image, by name: their addresses and the image.
 * Each is followed by a NUL.
 */
const STRINGS = (() => {
  const high = (n) => Array.from({ length: n }, (_, i) => String.fromCharCode(0x80 + (i % 128))).join('')
  const texts = {
    empty: '',
    one: DENSE[0],
    s31: DENSE.slice(0, 8).join('').repeat(4).slice(0, 31), // free for len and trace_str
    s63: DENSE.slice(0, 8).join('').repeat(8).slice(0, 63),
    screen: DENSE.slice(0, 8).join('').repeat(4), // 32 characters: a full screen row
    lines: (DENSE.slice(0, 8).join('').repeat(4) + '\n').repeat(16), // the whole screen, 16 rows
    newlines: '\n'.repeat(4000),
    long: DENSE.slice(0, 8).join('').repeat(3000), // 24,000 characters
    a63: 'A'.repeat(63),
    a127: 'A'.repeat(127),
    a255: 'A'.repeat(255),
    a1023: 'A'.repeat(1023),
    // bytes 0x80 … 0xFF: no decoder makes these into text in bulk
    h31: high(31),
    h63: high(63),
    h255: high(255),
    h1023: high(1023),
    h8191: high(8191),
  }
  const data = new Uint8Array(MEM.PROGRAM_SIZE)
  const at = {}
  let p = 0
  for (const [name, text] of Object.entries(texts)) {
    at[name] = DATA + p
    for (let i = 0; i < text.length; i++) data[p + i] = text.charCodeAt(i)
    p += text.length + 1
  }
  return { at, data: data.subarray(0, p) }
})()

const S = STRINGS.at
const BIG = 2147483647
/** Loop tail that adds one to the counter left under the call's arguments. */
const COUNT = 'PUSH8 1\nADD'
/** Push the arguments; a string argument is assembly that pushes one (e.g. 'DUP'). */
const call = (...args) => args.map((a) => (typeof a === 'string' ? a : `PUSH32 ${a}`)).join('\n')
const sys = (name, ...args) => `${call(...args)}\nSYS ${name}\nDROP`
/** clip and camera set once before the loop. */
const clip = (x, y, w, h) => sys('clip', x, y, w, h)
const camera = (x, y) => sys('camera', x, y)

/**
 * Candidate worst calls, by syscall: [label, args, setup?]. Every syscall appears; the
 * table reports each candidate, and the worst per syscall is what the target is for.
 * Free calls are listed with arguments that make them do the most they can.
 */
const WORST = {
  clear: [['clear(1)', [1]]],
  plot: [['plot inside the clip', [100, 64, 7]], ['plot outside the clip', [-5, 64, 7]]],
  point: [['point on the screen', [100, 64]]],
  line: [
    ['one pixel, inside', [100, 64, 100, 64, 7]],
    ['corner to corner of the whole coordinate space, one-pixel clip', [-32768, -32768, 32767, 32767, 7], clip(100, 64, 1, 1)],
    ['steep, from far away, through a one-pixel clip', [-31000, -32768, 30993, 32767, 7], clip(100, 64, 1, 1)],
    ['beside a one-pixel clip, wholly outside it', [-32768, -32767, 32767, 32766, 7], clip(100, 64, 1, 1)],
    ['the screen diagonal', [0, 0, 191, 127, 7]],
    ['a column, the full height', [100, 0, 100, 127, 7]],
  ],
  rect: [
    ['1 × 1', [100, 64, 1, 1, 7]],
    ['2 × 128: two columns', [100, 0, 2, 128, 7]],
    ['enormous, the outline off the screen', [-32768, -32768, 32767, 32767, 7]],
    ['enormous, with a one-pixel clip inside it', [-32768, -32768, 32767, 32767, 7], clip(100, 64, 1, 1)],
  ],
  fill: [
    ['1 × 31: free', [100, 0, 1, 31, 7]],
    ['1 × 127', [100, 0, 1, 127, 7]],
    ['1 × 128', [100, 0, 1, 128, 7]],
    ['2 × 63 across a word boundary', [7, 0, 2, 63, 7]],
    ['2 × 127 across a word boundary', [7, 0, 2, 127, 7]],
    ['2 × 128 across a word boundary', [7, 0, 2, 128, 7]],
    ['2 × 95 across a word boundary', [7, 0, 2, 95, 7]],
    ['9 × 127 across a word boundary', [7, 0, 9, 127, 7]],
    ['10 × 127 across two word boundaries', [7, 0, 10, 127, 7]],
    ['17 × 63, three words', [7, 0, 18, 63, 7]],
    ['31 × 1: free', [1, 64, 31, 1, 7]],
    ['3 × 10 across a word boundary: free, row by row', [7, 0, 3, 10, 7]],
    ['enormous, in a one-pixel clip', [-32768, -32768, 32767, 32767, 7], clip(100, 64, 1, 1)],
    ['the whole screen', [0, 0, 192, 128, 7]],
  ],
  ring: [
    ['radius 0', [100, 64, 0, 7]],
    ['radius 1', [100, 64, 1, 7]],
    ['radius 5', [100, 64, 5, 7]],
    ['radius 32767 crossing a one-pixel clip', [100 + 32767, 64, 32767, 7], clip(100, 64, 1, 1)],
    ['radius 32767 just beside a one-pixel clip', [101 + 32767, 64, 32767, 7], clip(100, 64, 1, 1)],
    ['radius 32767 with the clip inside it', [100, 64, 32767, 7], clip(100, 64, 1, 1)],
    ['radius 32767 whose edge crosses the screen', [96, 64 + 32767 - 10, 32767, 7]],
    ['radius 30000 off a corner, in a one-column clip', [100 - 29999, 64, 30000, 7], clip(100, 0, 1, 128)],
  ],
  disc: [
    ['radius 1: free', [100, 64, 1, 7]],
    ['radius 2: free', [100, 64, 2, 7]],
    ['radius 3', [100, 64, 3, 7]],
    ['radius 4, across a word boundary', [8, 64, 4, 7]],
    ['radius 63 in a one-column clip', [100, 64, 63, 7], clip(100, 0, 1, 128)],
    ['radius 63 in a two-column clip across a word', [100, 64, 63, 7], clip(103, 0, 2, 128)],
    ['radius 63 in a 9-column clip across a word', [100, 64, 63, 7], clip(103, 0, 9, 128)],
    ['radius 63 in a 16-column clip across two words', [100, 64, 63, 7], clip(103, 0, 16, 128)],
    ['radius 63 in a 4-column clip, a word', [100, 64, 63, 7], clip(104, 0, 4, 128)],
    ['radius 63 in an 8-column clip, a word', [100, 64, 63, 7], clip(104, 0, 8, 128)],
    ['radius 63 in a 2-column clip at the centre, across a word', [103, 64, 63, 7], clip(103, 0, 2, 128)],
    ['radius 32767 whose edge crosses a one-pixel clip', [100 + 32767, 64, 32767, 7], clip(100, 64, 1, 1)],
    ['radius 32767 whose edge crosses the screen', [96, 64 + 32767 - 3, 32767, 7]],
    ['radius 32767 whose edge is a sliver down the side', [32767 - 32767 + 2, 64, 32767, 7].map((v, i) => (i === 0 ? 2 - 32767 : v))],
    ['radius 32767, its side in a one-column clip', [100 - 32767, 64, 32767, 7], clip(100, 0, 1, 128)],
    ['the whole screen', [96, 64, 32767, 7]],
  ],
  sprite: [
    ['one cell', [0, 100, 60, 0, 1, 1]],
    ['one cell, one pixel showing', [0, -7, -7, 0, 1, 1]],
    ['16 × 16 cells flipped both ways', [0, 0, 0, 3, 16, 16]],
    ['2147483647 × 2147483647 cells, flipped', [0, 0, 0, 3, BIG, BIG]],
    ['2147483647 × 2147483647 cells, off the screen', [0, 10000, 10000, 0, BIG, BIG]],
    ['2147483647 × 2147483647 cells, one-pixel clip', [0, 0, 0, 3, BIG, BIG], clip(100, 64, 1, 1)],
  ],
  tiles: [
    ['the whole screen, every cell drawn', [0, 0, 0, 0, 24, 16, 0]],
    ['the whole screen, half-cell offset', [0, 0, -4, -4, 25, 17, 0]],
    ['the whole screen, mask matches nothing', [0, 0, 0, 0, 24, 16, 0x40], sys('flag_set', 1, 0)],
    ['2147483647 × 2147483647 cells', [0, 0, 0, 0, BIG, BIG, 0]],
    ['2147483647 × 2147483647 cells off the map', [-2147483648, -2147483648, 0, 0, BIG, BIG, 0]],
    ['2147483647 × 2147483647 cells, one-pixel clip', [0, 0, 0, 0, BIG, BIG, 0], clip(100, 64, 1, 1)],
  ],
  tile: [['tile(5, 5)', [5, 5]]],
  tile_set: [['tile_set(5, 5, 1)', [5, 5, 1]]],
  flag: [['flag(3)', [3]]],
  flag_set: [['flag_set(3, 1)', [3, 1]]],
  print_str: [
    ['empty string', [S.empty, 10, 10, 7]],
    ['one dense character', [S.one, 10, 10, 7]],
    ['32 dense characters: one row', [S.screen, 0, 0, 7]],
    ['16 rows of 32: the whole screen', [S.lines, 0, 0, 7]],
    ['4,000 newlines', [S.newlines, 0, 0, 7]],
    ['24,000 dense characters', [S.long, 0, 0, 7]],
    ['24,000 dense characters off the screen', [S.long, 0, 5000, 7]],
    ['24,000 characters, a one-pixel clip', [S.long, 0, 60, 7], clip(100, 64, 1, 1)],
  ],
  print_int: [['-2147483648', [-2147483648, 10, 10, 7]], ['0', [0, 10, 10, 7]]],
  print_fix: [['-32768.00', [-2147483648, 10, 10, 7]], ['-0.00', [-1, 10, 10, 7]]],
  camera: [['camera(-32768, 32767)', [-32768, 32767]]],
  clip: [['clip(-5, -5, 500, 500)', [-5, -5, 500, 500]]],
  remap: [['remap(-1): reset all', [-1, 0]], ['remap(3, 4)', [3, 4]]],
  key: [['key(-1)', [-1]]],
  palette: [['palette(-1): reset all', [-1, 0, 0, 0]], ['palette(3, 1, 2, 3)', [3, 1, 2, 3]]],
  held: [['held(6, 1)', [6, 1]]],
  pressed: [['pressed(6, 1)', [6, 1]]],
  released: [['released(6, 1)', [6, 1]]],
  play: [['play(0, -1)', [0, -1]], ['play(63, 3)', [63, 3]]],
  music: [['music(0)', [0]], ['music(-1)', [-1]]],
  silence: [['silence(-1)', [-1]]],
  sin: [['sin', [123456789]]],
  cos: [['cos', [-123456789]]],
  atan2: [['atan2', [-123456789, 987654321]]],
  sqrt: [['sqrt(2147483647)', [BIG]]],
  abs: [['abs', [-5]]],
  min: [['min', [3, 4]]],
  max: [['max', [3, 4]]],
  clamp: [['clamp', [3, 4, 5]]],
  sgn: [['sgn', [-3]]],
  floor: [['floor', [-98304]]],
  ceil: [['ceil', [-98304]]],
  round: [['round', [-98304]]],
  rnd: [['rnd(1000)', [1000]]],
  rndf: [['rndf', []]],
  srand: [['srand', [12345]]],
  lerp: [['lerp', [-2147483648, BIG, 98304]]],
  peek: [['peek', [0x9000]]],
  poke: [['poke', [0x9000, 7]]],
  peek32: [['peek32(65535): wraps', [65535]]],
  poke32: [['poke32(65535): wraps', [65535, 7]]],
  memcpy: [
    ['31 bytes: free', [0x9000, 0x9100, 31]],
    ['31 bytes, overlapping, wrapping', [65530, 65520, 31]],
    ['63 bytes', [0x9000, 0x9100, 63]],
    ['65,536 bytes', [0, 1, 65536]],
    ['65,536 bytes, wrapping', [0x9001, 0x9000, BIG]],
  ],
  memset: [
    ['31 bytes: free', [0x9000, 7, 31]],
    ['31 bytes, wrapping', [65530, 7, 31]],
    ['65,536 bytes', [0, 7, 65536]],
  ],
  frame: [['frame', []]],
  // trace: with a listener every trace must become a string (07-interfaces.md §1), so
  // those are the worst; a counter makes every value new (no number-to-text cache).
  trace_int: [
    ['log full, nobody listening', [-2147483648]],
    ['with a listener', [-2147483648], '', true],
    ['a counter, with a listener', ['DUP'], 'PUSH32 -2147483648', true, COUNT],
  ],
  trace_fix: [
    ['log full, nobody listening', [-2147483648]],
    ['with a listener', [-2147483648], '', true],
    ['a counter, with a listener', ['DUP'], 'PUSH32 -2147483648', true, COUNT],
  ],
  trace_str: [
    ['31 characters: free, log full, nobody listening', [S.s31]],
    ['31 characters: free, with a listener', [S.s31], '', true],
    ['63 characters, with a listener', [S.a63], '', true],
    ['127 characters, with a listener', [S.a127], '', true],
    ['255 characters, with a listener', [S.a255], '', true],
    ['1,023 characters, with a listener', [S.a1023], '', true],
    ['24,000 characters, with a listener', [S.long], '', true],
    ['31 bytes over 0x7F: free, with a listener', [S.h31], '', true],
    ['63 bytes over 0x7F, with a listener', [S.h63], '', true],
    ['255 bytes over 0x7F, with a listener', [S.h255], '', true],
    ['1,023 bytes over 0x7F, with a listener', [S.h1023], '', true],
    ['8,191 bytes over 0x7F, with a listener', [S.h8191], '', true],
  ],
  len: [
    ['31 characters: free', [S.s31]],
    ['empty', [S.empty]],
    ['24,000 characters', [S.long]],
  ],
  char_at: [['char_at', [S.long, 5000]]],
  save: [['save(15, -1)', [15, -1]]],
  load: [['load(15)', [15]]],
}

/** A ROM whose init runs `setup` once and then `name(args)` forever. */
function worstRom(name, args, setup, after) {
  const text = `${setup || ''}\nloop:\n${sys(name, ...args)}\n${after || ''}\nJMP loop`
  const sprites = new Uint8Array(MEM.SPRITES_SIZE).fill(0x77) // no key-colour pixels: all drawn
  const map = new Uint8Array(MEM.MAP_SIZE)
  for (let i = 0; i < map.length; i++) map[i] = 1 + (i % 255) // no empty cells
  const flags = new Uint8Array(MEM.FLAGS_SIZE).fill(0x01)
  return {
    code: assemble(text).code,
    entries: { init: 0, update: NO_ENTRY, draw: NO_ENTRY },
    data: STRINGS.data,
    sprites,
    map,
    flags,
  }
}

function worstCase(opts) {
  const missing = SYSCALLS.filter((s) => !WORST[s.name]).map((s) => s.name)
  if (missing.length > 0) throw new Error(`bench: no worst case for ${missing.join(', ')}`)
  const wopts = { ticks: Math.min(opts.ticks, 60), warmup: Math.min(opts.warmup, 20) }
  const out = []
  for (const s of SYSCALLS) {
    for (const [label, args, setup, listener, after] of WORST[s.name]) {
      if (args.length !== s.params.length) throw new Error(`bench: ${s.name} takes ${s.params.length} arguments, the case "${label}" gives ${args.length}`)
      const m = new Machine()
      m.load(worstRom(s.name, args, setup, after))
      if (listener) m.onTrace = () => {}
      const r = measure(m, wopts, true)
      out.push({ syscall: s.name, call: label, ...r, cpuMsPer500k: (r.cpuMs * CYCLES_PER_TICK) / r.cyclesPerTick })
    }
  }
  return out
}

// ------------------------------------------------------------------------ run

const opts = parseArgs(process.argv.slice(2))
const rows = []
const summary = {
  node: process.version,
  platform: `${process.platform}/${process.arch}`,
  ticksPerProgram: opts.ticks,
  warmupTicks: opts.warmup,
}

if (opts.only !== 'worst') {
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

  const fullBudget = rows.filter((r) => r.cyclesPerTick >= CYCLES_PER_TICK)
  const worst = fullBudget.reduce((a, b) => (b.cpuMs > a.cpuMs ? b : a))
  const typical = rows.find((r) => r.program === 'counting loop')
  Object.assign(summary, {
    typicalCpuMsPerTick: Number(typical.cpuMs.toFixed(3)),
    worstCpuMsPerTick: Number(worst.cpuMs.toFixed(3)),
    worstProgram: worst.program,
    rows,
  })
}

if (opts.only !== 'programs') {
  const worstRows = worstCase(opts)
  const slowest = worstRows.reduce((a, b) => (b.cpuMs > a.cpuMs ? b : a))
  Object.assign(summary, {
    worstCase: worstRows,
    worstCaseTargetMs: WORST_TARGET_MS,
    worstCaseCpuMsPerTick: Number(slowest.cpuMs.toFixed(3)),
    worstCaseCall: `${slowest.syscall}: ${slowest.call}`,
    worstCaseOverTarget: worstRows.filter((r) => r.cpuMs >= WORST_TARGET_MS).map((r) => `${r.syscall}: ${r.call}`),
  })
}

if (opts.json) {
  console.log(JSON.stringify(summary))
} else {
  const f = (n) => n.toFixed(3)
  if (summary.rows) {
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
      `full-budget tick: ${f(summary.typicalCpuMsPerTick)} ms cpu for typical compiled code (counting loop), ` +
        `${f(summary.worstCpuMsPerTick)} ms cpu for the slowest program here (${summary.worstProgram})`
    )
  }
  if (summary.worstCase) {
    console.log('\nworst case: a loop of nothing but one call, per syscall')
    console.table(
      summary.worstCase.map((r) => ({
        syscall: r.syscall,
        call: r.call,
        'cycles/tick': r.cyclesPerTick,
        'cpu ms/tick': f(r.cpuMs),
        'cpu ms/500k cycles': f(r.cpuMsPer500k),
        'wall median': f(r.wallMedian),
        target: r.cpuMs < WORST_TARGET_MS ? 'ok' : 'OVER',
      }))
    )
    console.log(
      `slowest worst case: ${f(summary.worstCaseCpuMsPerTick)} ms cpu per tick (${summary.worstCaseCall}); ` +
        `target < ${WORST_TARGET_MS} ms: ${summary.worstCaseOverTarget.length === 0 ? 'met by every row' : `missed by ${summary.worstCaseOverTarget.join('; ')}`}`
    )
  }
  console.log(`${summary.node} on ${summary.platform}, ${opts.ticks} ticks per program after ${opts.warmup} warm-up ticks`)
}
