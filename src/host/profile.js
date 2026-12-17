// The profiler: run a game exactly as the host would, one instruction at a time, and
// count where its cycles go — per tick, per function (self and total), per built-in
// call and per source line. Used by `lantern profile`.
//
// How it runs. Machine.tick() is a black box: it runs a whole tick at once. To see
// each instruction the profiler drives the machine with step() instead and does the
// firmware's per-tick work itself (the button latch, the 500,000-cycle budget, the sound
// chip's step), following docs/spec/01-machine.md §3. It reads two private fields of
// the Machine for this (`_buttons0/1`, the buttons step() latches, and `_inEntry`), so
// every profile also runs the game the ordinary way and reports whether the two runs
// ended with identical RAM (`exact`). The unit tests hold that to true.

import { Machine } from '../machine/machine.js'
import { SYSCALLS } from '../spec/isa.js'
import { REG } from '../spec/memory.js'
import { toRom } from './headless.js'
import { parseInputScript } from './input.js'

export const CYCLES_PER_TICK = 500000
const OP_SYS = 0x2f
const NO_FN = 0xffff

/**
 * @typedef {object} FunctionProfile
 * @property {string} name
 * @property {number} line source line of the declaration (code section)
 * @property {number} calls times it was called (entries count once per frame)
 * @property {number} self cycles spent in the function's own instructions, its
 *   built-in calls included
 * @property {number} total cycles spent in it and everything it called
 */

/**
 * @typedef {object} ProfileResult
 * @property {number} ticks ticks run
 * @property {number} frames ticks on which a frame was presented
 * @property {Int32Array} cycles cycles used on each tick
 * @property {Uint8Array} presented 1 for each tick that presented a frame
 * @property {number} avg average cycles per tick
 * @property {number} peak most cycles used on one tick
 * @property {number} peakTick 0-based tick of the peak
 * @property {number[]} lagTicks ticks that presented no frame (after the first frame)
 * @property {FunctionProfile[]} functions busiest (by total) first
 * @property {{ name: string, calls: number, cycles: number }[]} builtins by cycles, busiest first
 * @property {{ line: number, fn: string, cycles: number }[]} lines by cycles, busiest first
 * @property {number} cycleCount all cycles of the run
 * @property {null | { name: string, tick: number, pc: number }} fault
 * @property {string} state machine state at the end
 * @property {boolean} exact true when an ordinary run with tick() ended with the same RAM
 */

/**
 * Profile a game.
 *
 * @param {string | object | Uint8Array} source cart text, cart object, ROM object or .rom bytes
 * @param {{ ticks?: number, input?: string | ((tick: number) => [number, number]), seed?: number,
 *   save?: Uint8Array, check?: boolean }} [opts] `check: false` skips the comparison run
 * @returns {ProfileResult}
 */
export function profileCart(source, opts = {}) {
  const rom = toRom(source)
  const ticks = opts.ticks ?? 600
  if (!Number.isInteger(ticks) || ticks < 0) throw new RangeError(`profileCart: ticks must be a whole number ≥ 0 (got ${ticks})`)
  const input = typeof opts.input === 'string' ? parseInputScript(opts.input) : opts.input ?? null

  const debug = rom.debug ?? {}
  const fnList = (debug.functions ?? []).slice()
  const code = rom.code
  // Which function and which source line each code address belongs to.
  const fnAt = new Uint16Array(code.length + 1).fill(NO_FN)
  fnList.forEach((f, i) => {
    for (let pc = f.addr; pc < f.end && pc < fnAt.length; pc++) fnAt[pc] = i
  })
  const lineAt = new Int32Array(code.length + 1)
  const lines = (debug.lines ?? []).slice().sort((a, b) => a[0] - b[0])
  for (let k = 0; k < lines.length; k++) {
    const [pc, line] = lines[k]
    const next = k + 1 < lines.length ? lines[k + 1][0] : code.length
    for (let p = pc; p < next && p < lineAt.length; p++) lineAt[p] = line
  }

  const nFn = fnList.length + 1 // the last slot is "outside every function"
  const self = new Float64Array(nFn)
  const total = new Float64Array(nFn)
  const calls = new Float64Array(nFn)
  const stamp = new Int32Array(nFn).fill(-1)
  const sysCycles = new Float64Array(256)
  const sysCalls = new Float64Array(256)
  const lineCycles = new Map()
  const frames = new Int32Array(256 + 2) // function index at each call depth
  const indexOf = (pc) => {
    const i = pc < fnAt.length ? fnAt[pc] : NO_FN
    return i === NO_FN ? nFn - 1 : i
  }

  const machine = new Machine({ seed: opts.seed, save: opts.save })
  machine.load(rom)
  const perTick = new Int32Array(ticks)
  const presented = new Uint8Array(ticks)
  let fault = null
  let stepNo = 0
  let presentPending = false
  let stopTick = ticks // the tick on which the machine halted or faulted

  for (let tick = 0; tick < ticks; tick++) {
    const pads = input ? input(tick) : null
    const start = machine.cpu.cycles
    if (machine.state === 'running') {
      if (presentPending) {
        // The last tick ran out of budget on the frame's final instruction; the real
        // firmware presents at the start of this tick and stops there. step() already
        // presented, so this tick only counts the frame.
        presentPending = false
        presented[tick] = 1
      } else {
        machine._buttons0 = (pads ? pads[0] : 0) & 0x7f
        machine._buttons1 = (pads ? pads[1] : 0) & 0x7f
        const frameBefore = read32(machine.ram, REG.FRAME)
        while (machine.state === 'running' && machine.cpu.cycles - start < CYCLES_PER_TICK) {
          const wasInEntry = machine._inEntry
          let pc = machine.cpu.pc
          const depthBefore = machine.cpu.callDepth
          const isSys = wasInEntry && code[pc] === OP_SYS
          const sysId = isSys ? code[pc + 1] : 0
          const cyclesBefore = machine.cpu.cycles
          machine.step()
          const used = machine.cpu.cycles - cyclesBefore
          if (!wasInEntry) {
            // step() started an entry and ran its first instruction (an ENTER, which
            // does not move control elsewhere), so the pc now is in the same function.
            pc = machine.cpu.pc
            frames[0] = indexOf(pc)
            calls[frames[0]]++
          }
          if (used > 0) {
            const fi = indexOf(pc)
            self[fi] += used
            stepNo++
            const depth = Math.min(wasInEntry ? depthBefore : 0, frames.length - 1)
            frames[depth] = fi
            for (let d = 0; d <= depth; d++) {
              const f = frames[d]
              if (stamp[f] !== stepNo) {
                stamp[f] = stepNo
                total[f] += used
              }
            }
            const line = pc < lineAt.length ? lineAt[pc] : 0
            lineCycles.set(line, (lineCycles.get(line) ?? 0) + used)
            if (isSys) {
              sysCycles[sysId] += used
              sysCalls[sysId]++
            }
          }
          const depthAfter = machine.cpu.callDepth
          if (machine.state === 'running' && depthAfter > (wasInEntry ? depthBefore : 0)) {
            const callee = indexOf(machine.cpu.pc)
            if (depthAfter < frames.length) frames[depthAfter] = callee
            calls[callee]++
          }
          if (read32(machine.ram, REG.FRAME) !== frameBefore) {
            if (machine.cpu.cycles - start >= CYCLES_PER_TICK) presentPending = true
            else presented[tick] = 1
            break
          }
        }
      }
      if (machine.state === 'fault' && !fault) {
        fault = { name: machine.fault?.name ?? 'FAULT', tick, pc: machine.fault?.pc ?? machine.cpu.pc }
      }
      if (machine.state !== 'running') stopTick = tick
    }
    perTick[tick] = machine.cpu.cycles - start
    machine.apu.tick()
  }

  let exact = true
  if (opts.check !== false) {
    const plain = new Machine({ seed: opts.seed, save: opts.save })
    plain.load(rom)
    for (let tick = 0; tick < ticks; tick++) {
      const pads = input ? input(tick) : null
      plain.tick(pads ? pads[0] : 0, pads ? pads[1] : 0)
    }
    exact = plain.state === machine.state && equalBytes(plain.ram, machine.ram)
  }

  let frameCount = 0
  let peak = 0
  let peakTick = 0
  let sum = 0
  const lagTicks = []
  let firstFrame = -1
  for (let t = 0; t < ticks; t++) {
    sum += perTick[t]
    if (perTick[t] > peak) {
      peak = perTick[t]
      peakTick = t
    }
    if (presented[t]) {
      frameCount++
      if (firstFrame < 0) firstFrame = t
    } else if (firstFrame >= 0 && t < stopTick) lagTicks.push(t) // a stopped machine presents nothing: not lag
  }

  const functions = []
  for (let i = 0; i < nFn; i++) {
    if (self[i] === 0 && total[i] === 0 && calls[i] === 0) continue
    const f = fnList[i]
    functions.push({ name: f ? f.name : '(outside functions)', line: f ? f.line : 0, calls: calls[i], self: self[i], total: total[i] })
  }
  functions.sort((a, b) => b.total - a.total || b.self - a.self)
  const builtins = []
  for (let id = 0; id < 256; id++) {
    if (sysCalls[id] === 0) continue
    builtins.push({ name: syscallName(id), calls: sysCalls[id], cycles: sysCycles[id] })
  }
  builtins.sort((a, b) => b.cycles - a.cycles)
  const lineList = [...lineCycles]
    .map(([line, cycles]) => ({ line, cycles, fn: functionOfLine(fnList, line) }))
    .sort((a, b) => b.cycles - a.cycles)

  return {
    ticks,
    frames: frameCount,
    cycles: perTick,
    presented,
    avg: ticks ? sum / ticks : 0,
    peak,
    peakTick,
    lagTicks,
    functions,
    builtins,
    lines: lineList,
    cycleCount: sum,
    fault,
    state: machine.state,
    exact,
  }
}

/** The surface name a program uses for a syscall id (print for print_int, …). */
function syscallName(id) {
  const entry = SYSCALLS.find((s) => s.id === id)
  if (!entry) return `sys ${id}`
  return entry.surface ?? entry.name
}

function functionOfLine(fnList, line) {
  let best = null
  for (const f of fnList) if (f.line <= line && (!best || f.line > best.line)) best = f
  return best ? best.name : ''
}

function read32(ram, a) {
  return (ram[a] | (ram[a + 1] << 8) | (ram[a + 2] << 16) | (ram[a + 3] << 24)) >>> 0
}

function equalBytes(a, b) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

const fmt = (n) => Math.round(n).toLocaleString('en-US')
const pct = (n) => ((n / CYCLES_PER_TICK) * 100).toFixed(1) + '%'

/**
 * A report for a person.
 *
 * @param {ProfileResult} p
 * @param {{ top?: number, code?: string, title?: string, cartLines?: boolean }} [opts] `code`:
 *   the text the line numbers refer to, to show the busiest lines' text; `cartLines`: the
 *   line numbers are lines of the cart file (default: of the code section)
 * @returns {string}
 */
export function formatProfile(p, opts = {}) {
  const top = opts.top ?? 12
  const frames = Math.max(1, p.frames)
  const out = []
  const head = opts.title ? `${opts.title}: ` : ''
  out.push(`${head}${p.ticks} ticks, ${p.frames} frames (${p.ticks ? ((p.frames / p.ticks) * 100).toFixed(1) : '0.0'}%)` +
    (p.fault ? `, stopped by a ${p.fault.name} fault on tick ${p.fault.tick}` : p.state === 'halted' ? ', halted' : ''))
  out.push(`cycles per tick: average ${fmt(p.avg)} (${pct(p.avg)} of 500,000), peak ${fmt(p.peak)} (${pct(p.peak)}) on tick ${p.peakTick}`)
  if (p.lagTicks.length === 0) out.push('lag: none — every tick after the first frame presented a frame')
  else {
    const shown = rangesOf(p.lagTicks)
    out.push(`lag: ${p.lagTicks.length} tick${p.lagTicks.length === 1 ? '' : 's'} without a frame: ${shown}`)
  }
  out.push('')
  out.push('load per second (each mark is one second: the busiest tick in it, as a share of the budget)')
  out.push('  ' + loadBar(p))
  out.push('')
  out.push(`functions — cycles per frame (self: its own instructions and built-in calls; total: with the functions it calls)`)
  out.push(row(['function', 'calls/frame', 'self', 'self %', 'total', 'total %'], [22, 12, 10, 7, 10, 7]))
  for (const f of p.functions.slice(0, top)) {
    out.push(row([
      f.name + (f.line ? ':' + f.line : ''),
      (f.calls / frames).toFixed(f.calls / frames >= 10 ? 0 : 1),
      fmt(f.self / frames),
      share(f.self, p.cycleCount),
      fmt(f.total / frames),
      share(f.total, p.cycleCount),
    ], [22, 12, 10, 7, 10, 7]))
  }
  if (p.functions.length > top) out.push(`  … ${p.functions.length - top} more`)
  out.push('')
  out.push('built-in calls — per frame (drawing calls cost extra cycles for the pixels they touch)')
  out.push(row(['built-in', 'calls/frame', 'cycles', 'share'], [22, 12, 10, 7]))
  for (const b of p.builtins.slice(0, top)) {
    out.push(row([b.name, (b.calls / frames).toFixed(b.calls / frames >= 10 ? 0 : 1), fmt(b.cycles / frames), share(b.cycles, p.cycleCount)], [22, 12, 10, 7]))
  }
  out.push('')
  out.push(`busiest lines — cycles per frame (line numbers are lines of ${opts.cartLines ? 'the cart file' : 'the code section'})`)
  const codeLines = typeof opts.code === 'string' ? opts.code.split('\n') : null
  for (const l of p.lines.slice(0, Math.min(top, 10))) {
    const text = codeLines && l.line > 0 ? (codeLines[l.line - 1] ?? '').trim() : ''
    out.push(row([`line ${l.line}${l.fn ? ' ' + l.fn : ''}`, fmt(l.cycles / frames), share(l.cycles, p.cycleCount), text.slice(0, 60)], [26, 10, 7, 0]))
  }
  if (!p.exact) {
    out.push('')
    out.push('note: the profiled run did not end with the same RAM as an ordinary run; the numbers may be slightly off')
  }
  return out.join('\n') + '\n'
}

function share(n, all) {
  return all ? ((n / all) * 100).toFixed(1) + '%' : '0%'
}

function row(cells, widths) {
  return '  ' + cells.map((c, i) => (widths[i] ? (i === 0 ? String(c).padEnd(widths[i]) : String(c).padStart(widths[i])) : ' ' + c)).join(' ').trimEnd()
}

function rangesOf(ticks) {
  const parts = []
  for (let i = 0; i < ticks.length && parts.length < 12; ) {
    let j = i
    while (j + 1 < ticks.length && ticks[j + 1] === ticks[j] + 1) j++
    parts.push(j > i ? `${ticks[i]}-${ticks[j]}` : String(ticks[i]))
    i = j + 1
  }
  const shownCount = parts.join(' ').split(/[ -]/).length
  return parts.join(' ') + (shownCount < ticks.length && parts.length >= 12 ? ' …' : '')
}

/** One character per second: the peak load of that second, ▁ to █, ! when a tick lagged. */
function loadBar(p) {
  const marks = '▁▂▃▄▅▆▇█'
  let s = ''
  for (let t0 = 0; t0 < p.ticks; t0 += 60) {
    let peak = 0
    let lag = false
    for (let t = t0; t < Math.min(p.ticks, t0 + 60); t++) {
      peak = Math.max(peak, p.cycles[t])
      if (p.lagTicks.includes(t)) lag = true
    }
    s += lag ? '!' : marks[Math.min(7, Math.floor((peak / CYCLES_PER_TICK) * 8))]
  }
  return s
}
