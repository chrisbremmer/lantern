// The Lantern machine: CPU interpreter, firmware frame loop and syscall dispatch.
// Contract: docs/spec/01-machine.md, 05-syscalls.md, 07-interfaces.md §1.
// Isomorphic (Node + browser) and deterministic: no host APIs, no float state.

import {
  OPCODES,
  OPERAND_SIZE,
  SYSCALLS,
  FAULTS,
  FAULT_NAMES,
  CYCLES_PER_TICK,
  STACK_CELLS,
  CALL_DEPTH,
  TRACE_LIMIT,
  NO_ENTRY,
} from '../spec/isa.js'
import { MEM, REG, SCREEN_W, SCREEN_H, VRAM_STRIDE, SAVE_SLOTS, DEFAULT_SEED, DEFAULT_PALETTE } from '../spec/memory.js'
import { Gpu } from './gpu.js'
import { Apu } from './apu.js'
import { mulf, divf, fsin, fcos, fatan2, fsqrt, formatFix, xorshift32 } from './mathlib.js'

const RAM_SIZE = 0x10000
const CODE_MAX = 0x10000
const SAVE_BYTES = SAVE_SLOTS * 4
const PALETTE_BYTES = 48
/** memcpy, memset, len and trace of a string cost one extra cycle per 32 bytes (01-machine.md §2). */
const BYTES_PER_CYCLE_SHIFT = 5

/** Bytes of each instruction, opcode included; 1 for bytes that are not opcodes. */
const INSTR_SIZE = new Uint8Array(256).fill(1)
/** Mnemonic of each opcode byte ('' when it is not an opcode), for fault messages. */
const OP_NAME = new Array(256).fill('')
for (const o of OPCODES) {
  INSTR_SIZE[o.op] = 1 + o.operands.reduce((n, type) => n + OPERAND_SIZE[type], 0)
  OP_NAME[o.op] = o.name
}

/** Number of arguments each syscall pops; NOT_A_SYSCALL for ids that are not in the table. */
const NOT_A_SYSCALL = 255
const SYS_ARGC = new Uint8Array(256).fill(NOT_A_SYSCALL)
const SYS_NAME = new Array(256).fill('')
for (const s of SYSCALLS) {
  SYS_ARGC[s.id] = s.params.length
  SYS_NAME[s.id] = s.name
}

const F_BAD_OPCODE = FAULTS.BAD_OPCODE
const F_STACK_OVERFLOW = FAULTS.STACK_OVERFLOW
const F_STACK_UNDERFLOW = FAULTS.STACK_UNDERFLOW
const F_CALL_OVERFLOW = FAULTS.CALL_OVERFLOW
const F_DIV_ZERO = FAULTS.DIV_ZERO
const F_BOUNDS = FAULTS.BOUNDS
const F_BAD_PC = FAULTS.BAD_PC
const F_BAD_SYSCALL = FAULTS.BAD_SYSCALL
/** Not a program fault: the host implementation itself threw (a bug in Lantern). */
const F_INTERNAL = 0

// Firmware sequence: init once, then [latch input → update → draw → present] forever.
const PHASE_INIT = 0
const PHASE_UPDATE = 1
const PHASE_DRAW = 2
const PHASE_PRESENT = 3

const hex4 = (v) => '0x' + (v >>> 0).toString(16).padStart(4, '0')

/** Clamp a coordinate argument to −32768 … 32767 (02-graphics.md §1). */
function coord(v) {
  return v < -32768 ? -32768 : v > 32767 ? 32767 : v
}

/**
 * formatFix(raw, 4) for trace, which is free: the same text with integer arithmetic only
 * (Math.pow, a division and padStart made it the slowest free call). The fraction
 * (raw & 0xFFFF) · 10,000 is below 2^30, so the shift is the floor of the division.
 * @param {number} raw
 * @returns {string}
 */
export function traceFix(raw) {
  if (raw < 0) {
    if (raw === -2147483648) return '-32768.0000'
    raw = -raw
    const fp = ((raw & 0xffff) * 10000) >> 16
    return '-' + (raw >> 16) + (fp < 10 ? '.000' : fp < 100 ? '.00' : fp < 1000 ? '.0' : '.') + fp
  }
  const fp = ((raw & 0xffff) * 10000) >> 16
  return (raw >> 16) + (fp < 10 ? '.000' : fp < 100 ? '.00' : fp < 1000 ? '.0' : '.') + fp
}

/** Copy `src` (if any) into ram at `base`, at most `size` bytes. */
function copySection(ram, base, size, src) {
  if (!src) return
  const n = Math.min(src.length, size)
  for (let i = 0; i < n; i++) ram[base + i] = src[i]
}

// Turning the bytes of a string into text is the one thing a traced string costs the
// host, and trace is charged only one cycle per 32 bytes, so it has to be a bulk
// operation. Measured (Node 25, arm64), per call:
//   - up to SHORT_STRING bytes: String.fromCharCode applied to a plain array of
//     exactly that length (about 2 ns a byte; a loop of += is 8 ns a byte);
//   - longer and plain ASCII: the UTF-8 decoder (85 ns, then 0.07 ns a byte);
//   - longer with bytes above 0x7F: the same array up to LONG_STRING bytes, beyond
//     that widened to 16-bit units for the UTF-16 decoder. Either way about 2 ns a
//     byte: there is no faster way to make such a string (notes/issues/revisions-machine.md).
const SHORT_STRING = 40
const LONG_STRING = 256
const HAS_DECODER = typeof TextDecoder === 'function'
const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1
const asciiDecoder = HAS_DECODER ? new TextDecoder('utf-8') : null
const wideDecoder = HAS_DECODER && LITTLE_ENDIAN ? new TextDecoder('utf-16le') : null
const wideUnits = wideDecoder === null ? null : new Uint16Array(RAM_SIZE)
/** charCodes[n] is a scratch array of n character codes, made when first needed. */
const charCodes = []

/** A wrapping memcpy of at most this many bytes is a byte loop: quicker than block moves. */
const SMALL_COPY = 160

function checkSection(rom, name, max) {
  const s = rom[name]
  if (s === undefined || s === null) return
  if (typeof s.length !== 'number') {
    throw new Error(`Machine.load: rom.${name} must be a Uint8Array (or left out)`)
  }
  if (s.length > max) {
    throw new Error(`Machine.load: rom.${name} is ${s.length} bytes but at most ${max} fit`)
  }
}

function checkEntry(entries, name) {
  const v = entries[name]
  if (v === undefined || v === null) return NO_ENTRY
  if (!Number.isInteger(v) || v < 0 || v > 0xffff) {
    throw new Error(
      `Machine.load: rom.entries.${name} must be a code address 0–65535 (0xFFFF when absent), found ${v}`
    )
  }
  return v
}

/**
 * @typedef {{ code: number, name: string, pc: number, message: string }} Fault
 * @typedef {{ pc: number, sp: number, fp: number, cycles: number, callDepth: number, stack: Int32Array }} CpuView
 */

/** A complete Lantern console: 64 KB of RAM, the CPU, the firmware, graphics and sound. */
export class Machine {
  /**
   * @param {{ seed?: number, save?: Uint8Array }} [opts] seed for the RNG register
   *   (0 or missing means the default) and the 64 battery-backed SAVE bytes.
   */
  constructor(opts = {}) {
    /** The whole 64 KB address space. @type {Uint8Array} */
    this.ram = new Uint8Array(RAM_SIZE)
    this.gpu = new Gpu(this.ram)
    /** The sound chip. */
    this.apu = new Apu(this.ram)
    /** The installed ROM object, or null before the first load(). */
    this.rom = null
    /** @type {'running' | 'halted' | 'fault'} */
    this.state = 'halted'
    /** @type {Fault | null} */
    this.fault = null
    /**
     * The last presented frame, one colour index per pixel. Every present installs a
     * new array, so a reference a host keeps is a stable snapshot of that frame —
     * read `machine.front` again to see the next one.
     * @type {Uint8Array}
     */
    this.front = new Uint8Array(SCREEN_W * SCREEN_H)
    /** The PALETTE bytes at the last present; a new array per present, like `front`. */
    this.frontPalette = new Uint8Array(PALETTE_BYTES)
    /** Text of every trace() so far (at most TRACE_LIMIT entries). @type {string[]} */
    this.traceLog = []
    /** Called with the text of every trace(). @type {((text: string) => void) | null} */
    this.onTrace = null
    /** Code addresses at which tick() stops before executing. @type {Set<number>} */
    this.breakpoints = new Set()
    /** True after tick() stopped at a breakpoint; cleared by resume(). */
    this.paused = false

    const seed = Number(opts.seed) >>> 0
    this._seed = seed === 0 ? DEFAULT_SEED : seed
    this._save = new Uint8Array(SAVE_BYTES)
    if (opts.save) copySection(this._save, 0, SAVE_BYTES, opts.save)

    // CPU. The code array is padded so operand fetches never leave it.
    this._code = new Uint8Array(CODE_MAX + 8)
    this._codeLen = 0
    this._stack = new Int32Array(STACK_CELLS)
    this._callPc = new Int32Array(CALL_DEPTH)
    this._callFp = new Int32Array(CALL_DEPTH)
    this._pc = 0
    this._sp = 0
    this._fp = 0
    this._csp = 0
    this._cycles = 0

    // Firmware.
    this._entryInit = NO_ENTRY
    this._entryUpdate = NO_ENTRY
    this._entryDraw = NO_ENTRY
    this._phase = PHASE_INIT
    this._inEntry = false
    this._buttons0 = 0
    this._buttons1 = 0

    // Debugger.
    this._bpMap = new Uint8Array(CODE_MAX + 8)
    this._bpList = []
    this._skipBreak = false

    this._hostError = null
    this._scratch = null
    // Extra cycles of the syscall being performed (01-machine.md §2); set by _sys().
    this._extra = 0
    // The same RAM four bytes at a time, for scanning strings.
    this._words = new Uint32Array(this.ram.buffer)

    const m = this
    /** Live view of the CPU registers. @type {CpuView} */
    this.cpu = {
      get pc() {
        return m._pc
      },
      get sp() {
        return m._sp
      },
      get fp() {
        return m._fp
      },
      get cycles() {
        return m._cycles
      },
      get callDepth() {
        return m._csp
      },
      stack: this._stack,
    }

    this._resetHardware(false)
  }

  // -------------------------------------------------------------------------
  // Loading and booting

  /**
   * Install a ROM object (06-cart.md §3) and boot it.
   * @param {object} rom only `code` and `entries` are required
   * @throws {Error} if the ROM object is malformed
   */
  load(rom) {
    if (rom === null || typeof rom !== 'object') {
      throw new Error('Machine.load: expected a ROM object { code, entries, … }')
    }
    const code = rom.code
    if (!code || typeof code.length !== 'number') {
      throw new Error('Machine.load: rom.code is missing; it must be a Uint8Array of bytecode')
    }
    if (code.length > CODE_MAX) {
      throw new Error(`Machine.load: rom.code is ${code.length} bytes but the code ROM holds at most ${CODE_MAX}`)
    }
    if (rom.entries === null || typeof rom.entries !== 'object') {
      throw new Error('Machine.load: rom.entries is missing; it must be { init, update, draw }')
    }
    const init = checkEntry(rom.entries, 'init')
    const update = checkEntry(rom.entries, 'update')
    const draw = checkEntry(rom.entries, 'draw')
    checkSection(rom, 'data', MEM.PROGRAM_SIZE)
    checkSection(rom, 'sprites', MEM.SPRITES_SIZE)
    checkSection(rom, 'flags', MEM.FLAGS_SIZE)
    checkSection(rom, 'map', MEM.MAP_SIZE)
    checkSection(rom, 'audio', MEM.AUDIO_SIZE)

    this.rom = rom
    this._entryInit = init
    this._entryUpdate = update
    this._entryDraw = draw
    this._code.fill(0)
    for (let i = 0; i < code.length; i++) this._code[i] = code[i]
    this._codeLen = code.length
    this._boot(false)
  }

  /** Reboot the installed ROM. The SAVE bytes are kept exactly as they are. */
  reset() {
    if (this.rom === null) return
    this._boot(true)
  }

  _boot(keepSave) {
    this._resetHardware(keepSave)
    this.state = 'running'
  }

  /** Boot state of 01-machine.md §1. */
  _resetHardware(keepSave) {
    const ram = this.ram
    // reset keeps the battery-backed bytes as they are; load starts from the host's.
    const save = keepSave ? ram.slice(REG.SAVE, REG.SAVE + SAVE_BYTES) : this._save
    ram.fill(0)

    const rom = this.rom
    if (rom !== null) {
      copySection(ram, MEM.SPRITES, MEM.SPRITES_SIZE, rom.sprites)
      copySection(ram, MEM.FLAGS, MEM.FLAGS_SIZE, rom.flags)
      copySection(ram, MEM.MAP, MEM.MAP_SIZE, rom.map)
      copySection(ram, MEM.AUDIO, MEM.AUDIO_SIZE, rom.audio)
      copySection(ram, MEM.PROGRAM, MEM.PROGRAM_SIZE, rom.data)
    }

    for (let i = 0; i < 16; i++) {
      ram[REG.PALETTE + i * 3] = DEFAULT_PALETTE[i][0]
      ram[REG.PALETTE + i * 3 + 1] = DEFAULT_PALETTE[i][1]
      ram[REG.PALETTE + i * 3 + 2] = DEFAULT_PALETTE[i][2]
      ram[REG.REMAP + i] = i
    }
    ram[REG.KEY] = 0
    ram[REG.CLIP_X] = 0
    ram[REG.CLIP_Y] = 0
    ram[REG.CLIP_W] = SCREEN_W
    ram[REG.CLIP_H] = SCREEN_H
    this._write32(REG.RNG, this._seed)
    this._write32(REG.FRAME, 0)
    ram.set(save, REG.SAVE)

    this.gpu.reset()
    this.apu.reset()

    this._stack.fill(0)
    this._callPc.fill(0)
    this._callFp.fill(0)
    this._pc = 0
    this._sp = 0
    this._fp = 0
    this._csp = 0
    this._cycles = 0
    this._phase = PHASE_INIT
    this._inEntry = false
    this._buttons0 = 0
    this._buttons1 = 0
    this._skipBreak = false
    this._hostError = null
    this.paused = false
    this.fault = null
    this.traceLog = []
    this.front = new Uint8Array(SCREEN_W * SCREEN_H)
    this.frontPalette = ram.slice(REG.PALETTE, REG.PALETTE + PALETTE_BYTES)
  }

  // -------------------------------------------------------------------------
  // Running

  /**
   * One 1/60 s step: a budget of 500,000 CPU cycles (ending early when a frame is
   * presented), then one step of the sound chip. Never throws. A costly syscall that
   * starts inside the budget may overrun it; the next tick starts with a full budget
   * all the same.
   *
   * While `paused` is true (a breakpoint was hit) tick() does nothing; call resume()
   * or step() first.
   * @param {number} [buttons0] pad 1 button bits (bit 0 LEFT … bit 6 START)
   * @param {number} [buttons1] pad 2 button bits
   * @returns {{ presented: boolean }}
   */
  tick(buttons0 = 0, buttons1 = 0) {
    let presented = false
    if (this.paused) return { presented }
    if (this.state === 'running') {
      this._buttons0 = buttons0 & 0x7f
      this._buttons1 = buttons1 & 0x7f
      try {
        presented = this._runFrame(CYCLES_PER_TICK)
      } catch (err) {
        this._internalFault(err)
      }
    }
    try {
      this.apu.tick()
    } catch (err) {
      this._internalFault(err)
    }
    return { presented }
  }

  /**
   * Execute exactly one instruction (for a debugger), ignoring breakpoints. Pending
   * firmware work — latching input (with the buttons of the last tick), starting the
   * next entry, presenting a finished frame — is done around it. On a ROM with nothing
   * left to run (no update and no draw) a step presents one frame instead.
   *
   * 07-interfaces.md §1 only says "execute exactly one instruction (debugger); returns
   * false if not running"; the firmware work around the instruction is the reading
   * settled in notes/issues/machine-reconcile.md.
   * @returns {boolean} false if the machine is halted or faulted (nothing was done)
   */
  step() {
    if (this.state !== 'running') return false
    try {
      // 01-machine.md §3: "If no entry is in progress, start the next one in the
      // sequence … Absent entries are skipped."
      const nothingToRun = this._entryUpdate === NO_ENTRY && this._entryDraw === NO_ENTRY
      while (!this._inEntry) {
        // With neither update nor draw there is never an instruction to execute once
        // init is done: the frame presented here is the whole step. (It must stop
        // right at the present, or the next frame's input would be latched early.)
        if (this._firmware() && nothingToRun) return true
      }
      this._skipBreak = false
      this._run(1, false)
      // The frame is finished as soon as its last instruction has run: draw's final
      // RET, or update's when draw is absent ("Absent entries are skipped"). Present
      // it now, so a debugger shows the frame the moment it is complete.
      if (this.state === 'running' && !this._inEntry) {
        if (this._phase === PHASE_DRAW && this._entryDraw === NO_ENTRY) this._phase = PHASE_PRESENT
        if (this._phase === PHASE_PRESENT) this._firmware()
      }
    } catch (err) {
      this._internalFault(err)
    }
    return true
  }

  /** Continue after a breakpoint: the next tick() runs on from the current instruction. */
  resume() {
    if (!this.paused) return
    this.paused = false
    // Do not stop again on the instruction we continue from. If stepping already
    // finished the entry there is no such instruction, and nothing to skip.
    this._skipBreak = this._inEntry
  }

  /**
   * The call stack as return addresses, innermost call last.
   * @returns {{ pc: number, fp: number }[]} `pc` is where the call returns to, `fp` the caller's frame pointer
   */
  callStack() {
    const out = []
    for (let i = 0; i < this._csp; i++) out.push({ pc: this._callPc[i], fp: this._callFp[i] })
    return out
  }

  /**
   * Colour index currently in VRAM at screen position (x, y); 0 if off screen.
   * @param {number} x
   * @param {number} y
   * @returns {number}
   */
  pixel(x, y) {
    x = Math.floor(x)
    y = Math.floor(y)
    if (!(x >= 0 && x < SCREEN_W && y >= 0 && y < SCREEN_H)) return 0
    const b = this.ram[MEM.VRAM + y * VRAM_STRIDE + (x >> 1)]
    return (x & 1) === 0 ? b & 15 : b >> 4
  }

  // -------------------------------------------------------------------------
  // Firmware (01-machine.md §3)

  /** Run the frame loop with a cycle budget. @returns {boolean} true if a frame was presented */
  _runFrame(budget) {
    const useBreakpoints = this._syncBreakpoints()
    for (;;) {
      // "Run until the budget is used up or a frame is presented": with no cycles
      // left the tick's CPU work is over, even if only the present remains.
      if (budget <= 0) return false
      if (!this._inEntry) {
        if (this._firmware()) return true
        if (!this._inEntry) continue
      }
      budget = this._run(budget, useBreakpoints)
      // Still inside the entry: out of budget, stopped at a breakpoint, halted or faulted.
      if (this._inEntry) return false
    }
  }

  /**
   * One firmware transition; only valid while no entry is in progress.
   * @returns {boolean} true if it presented a frame
   */
  _firmware() {
    switch (this._phase) {
      case PHASE_INIT:
        this._phase = PHASE_UPDATE
        this._enter(this._entryInit)
        return false
      case PHASE_UPDATE: {
        const ram = this.ram
        ram[REG.BTN0_PREV] = ram[REG.BTN0]
        ram[REG.BTN1_PREV] = ram[REG.BTN1]
        ram[REG.BTN0] = this._buttons0
        ram[REG.BTN1] = this._buttons1
        this._phase = PHASE_DRAW
        this._enter(this._entryUpdate)
        return false
      }
      case PHASE_DRAW:
        this._phase = PHASE_PRESENT
        this._enter(this._entryDraw)
        return false
      default:
        this._present()
        this._phase = PHASE_UPDATE
        return true
    }
  }

  _enter(addr) {
    if (addr === NO_ENTRY) return
    this._sp = 0
    this._fp = 0
    this._csp = 0
    this._pc = addr
    this._inEntry = true
  }

  _present() {
    const ram = this.ram
    // New arrays each time: a frame a host kept (a screenshot) must not change under it.
    const front = new Uint8Array(SCREEN_W * SCREEN_H)
    for (let i = 0, j = 0; i < MEM.VRAM_SIZE; i++) {
      const b = ram[MEM.VRAM + i]
      front[j++] = b & 15
      front[j++] = b >> 4
    }
    this.front = front
    this.frontPalette = ram.slice(REG.PALETTE, REG.PALETTE + PALETTE_BYTES)
    this._write32(REG.FRAME, this._read32(REG.FRAME) + 1)
  }

  /** Rebuild the breakpoint bitmap from the public Set. @returns {boolean} true if any are set */
  _syncBreakpoints() {
    const map = this._bpMap
    const list = this._bpList
    for (let i = 0; i < list.length; i++) map[list[i]] = 0
    list.length = 0
    if (this.breakpoints.size === 0) return false
    for (const addr of this.breakpoints) {
      if (Number.isInteger(addr) && addr >= 0 && addr < CODE_MAX) {
        map[addr] = 1
        list.push(addr)
      }
    }
    return list.length > 0
  }

  // -------------------------------------------------------------------------
  // CPU (01-machine.md §2)

  /**
   * Execute instructions of the current entry until the budget is used up, the entry
   * returns to the firmware, the machine halts or faults, or a breakpoint is reached.
   * An instruction starts only while cycles are left; a syscall's extra cycles can take
   * the count below zero (01-machine.md §3).
   * @param {number} budget cycles available
   * @param {boolean} useBreakpoints
   * @returns {number} cycles left; zero or less when the budget is used up
   */
  _run(budget, useBreakpoints) {
    const code = this._code
    const stack = this._stack
    const ram = this.ram
    const callPc = this._callPc
    const callFp = this._callFp
    const codeLen = this._codeLen
    const breakAt = useBreakpoints ? this._bpMap : null
    // Instructions that start below `fastEnd` lie entirely inside the ROM and need no
    // further checks. With breakpoints on, every instruction takes the checked path.
    const fastEnd = breakAt === null ? codeLen - 4 : 0
    let skipBreak = this._skipBreak
    this._skipBreak = false

    let pc = this._pc
    let sp = this._sp
    let fp = this._fp
    let csp = this._csp
    let n = budget | 0
    let fault = -1
    let halted = false
    let paused = false
    let entryDone = false
    let a = 0
    let b = 0

    run: while (n > 0) {
      n--
      if (pc >= fastEnd) {
        if (pc >= codeLen || pc + INSTR_SIZE[code[pc]] > codeLen) {
          fault = F_BAD_PC
          break
        }
        if (breakAt !== null) {
          if (skipBreak) skipBreak = false
          else if (breakAt[pc] !== 0) {
            paused = true
            break
          }
        }
      }
      switch (code[pc]) {
        case 0x00: // HALT
          halted = true
          break run
        case 0x01: // NOP
          pc++
          break
        case 0x02: // PUSH8 i8
          if (sp >= 4096) {
            fault = F_STACK_OVERFLOW
            break run
          }
          stack[sp++] = (code[pc + 1] << 24) >> 24
          pc += 2
          break
        case 0x03: // PUSH16 i16
          if (sp >= 4096) {
            fault = F_STACK_OVERFLOW
            break run
          }
          stack[sp++] = ((code[pc + 1] | (code[pc + 2] << 8)) << 16) >> 16
          pc += 3
          break
        case 0x04: // PUSH32 i32
          if (sp >= 4096) {
            fault = F_STACK_OVERFLOW
            break run
          }
          stack[sp++] = code[pc + 1] | (code[pc + 2] << 8) | (code[pc + 3] << 16) | (code[pc + 4] << 24)
          pc += 5
          break
        case 0x05: // DUP ( a -- a a )
          if (sp < 1) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          if (sp >= 4096) {
            fault = F_STACK_OVERFLOW
            break run
          }
          stack[sp] = stack[sp - 1]
          sp++
          pc++
          break
        case 0x06: // DROP ( a -- )
          if (sp < 1) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          pc++
          break
        case 0x07: // SWAP ( a b -- b a )
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          a = stack[sp - 1]
          stack[sp - 1] = stack[sp - 2]
          stack[sp - 2] = a
          pc++
          break
        case 0x08: // OVER ( a b -- a b a )
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          if (sp >= 4096) {
            fault = F_STACK_OVERFLOW
            break run
          }
          stack[sp] = stack[sp - 2]
          sp++
          pc++
          break
        case 0x09: // LOAD u8 ( -- v )
          a = fp + code[pc + 1]
          if (a >= 4096 || sp >= 4096) {
            fault = F_STACK_OVERFLOW
            break run
          }
          stack[sp++] = stack[a]
          pc += 2
          break
        case 0x0a: // STORE u8 ( v -- )
          if (sp < 1) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          a = fp + code[pc + 1]
          if (a >= 4096) {
            fault = F_STACK_OVERFLOW
            break run
          }
          stack[a] = stack[--sp]
          pc += 2
          break
        case 0x0b: // LDG8 u16 ( -- v )
          if (sp >= 4096) {
            fault = F_STACK_OVERFLOW
            break run
          }
          stack[sp++] = ram[code[pc + 1] | (code[pc + 2] << 8)]
          pc += 3
          break
        case 0x0c: // LDG32 u16 ( -- v )
          if (sp >= 4096) {
            fault = F_STACK_OVERFLOW
            break run
          }
          a = code[pc + 1] | (code[pc + 2] << 8)
          stack[sp++] =
            ram[a] | (ram[(a + 1) & 0xffff] << 8) | (ram[(a + 2) & 0xffff] << 16) | (ram[(a + 3) & 0xffff] << 24)
          pc += 3
          break
        case 0x0d: // STG8 u16 ( v -- )
          if (sp < 1) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          ram[code[pc + 1] | (code[pc + 2] << 8)] = stack[--sp]
          pc += 3
          break
        case 0x0e: // STG32 u16 ( v -- )
          if (sp < 1) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          a = code[pc + 1] | (code[pc + 2] << 8)
          b = stack[--sp]
          ram[a] = b
          ram[(a + 1) & 0xffff] = b >> 8
          ram[(a + 2) & 0xffff] = b >> 16
          ram[(a + 3) & 0xffff] = b >> 24
          pc += 3
          break
        case 0x0f: // LD8 ( addr -- v )
          if (sp < 1) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          stack[sp - 1] = ram[stack[sp - 1] & 0xffff]
          pc++
          break
        case 0x10: // LD32 ( addr -- v )
          if (sp < 1) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          a = stack[sp - 1] & 0xffff
          stack[sp - 1] =
            ram[a] | (ram[(a + 1) & 0xffff] << 8) | (ram[(a + 2) & 0xffff] << 16) | (ram[(a + 3) & 0xffff] << 24)
          pc++
          break
        case 0x11: // ST8 ( addr v -- )
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp -= 2
          ram[stack[sp] & 0xffff] = stack[sp + 1]
          pc++
          break
        case 0x12: // ST32 ( addr v -- )
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp -= 2
          a = stack[sp] & 0xffff
          b = stack[sp + 1]
          ram[a] = b
          ram[(a + 1) & 0xffff] = b >> 8
          ram[(a + 2) & 0xffff] = b >> 16
          ram[(a + 3) & 0xffff] = b >> 24
          pc++
          break
        case 0x13: // ADD
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          stack[sp - 1] = stack[sp - 1] + stack[sp]
          pc++
          break
        case 0x14: // SUB
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          stack[sp - 1] = stack[sp - 1] - stack[sp]
          pc++
          break
        case 0x15: // MUL
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          stack[sp - 1] = Math.imul(stack[sp - 1], stack[sp])
          pc++
          break
        case 0x16: // DIV (truncates toward zero)
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          b = stack[sp - 1]
          if (b === 0) {
            fault = F_DIV_ZERO
            break run
          }
          sp--
          stack[sp - 1] = (stack[sp - 1] / b) | 0
          pc++
          break
        case 0x17: // MOD (sign follows the dividend)
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          b = stack[sp - 1]
          if (b === 0) {
            fault = F_DIV_ZERO
            break run
          }
          sp--
          stack[sp - 1] = stack[sp - 1] % b
          pc++
          break
        case 0x18: // NEG
          if (sp < 1) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          stack[sp - 1] = -stack[sp - 1]
          pc++
          break
        case 0x19: // MULF
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          stack[sp - 1] = mulf(stack[sp - 1], stack[sp])
          pc++
          break
        case 0x1a: // DIVF
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          b = stack[sp - 1]
          if (b === 0) {
            fault = F_DIV_ZERO
            break run
          }
          sp--
          stack[sp - 1] = divf(stack[sp - 1], b)
          pc++
          break
        case 0x1b: // AND
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          stack[sp - 1] = stack[sp - 1] & stack[sp]
          pc++
          break
        case 0x1c: // OR
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          stack[sp - 1] = stack[sp - 1] | stack[sp]
          pc++
          break
        case 0x1d: // XOR
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          stack[sp - 1] = stack[sp - 1] ^ stack[sp]
          pc++
          break
        case 0x1e: // NOT
          if (sp < 1) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          stack[sp - 1] = ~stack[sp - 1]
          pc++
          break
        case 0x1f: // SHL
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          stack[sp - 1] = stack[sp - 1] << (stack[sp] & 31)
          pc++
          break
        case 0x20: // SHR (logical)
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          stack[sp - 1] = stack[sp - 1] >>> (stack[sp] & 31)
          pc++
          break
        case 0x21: // SAR (arithmetic)
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          stack[sp - 1] = stack[sp - 1] >> (stack[sp] & 31)
          pc++
          break
        case 0x22: // EQ
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          stack[sp - 1] = stack[sp - 1] === stack[sp] ? 1 : 0
          pc++
          break
        case 0x23: // NE
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          stack[sp - 1] = stack[sp - 1] !== stack[sp] ? 1 : 0
          pc++
          break
        case 0x24: // LT
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          stack[sp - 1] = stack[sp - 1] < stack[sp] ? 1 : 0
          pc++
          break
        case 0x25: // LE
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          stack[sp - 1] = stack[sp - 1] <= stack[sp] ? 1 : 0
          pc++
          break
        case 0x26: // GT
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          stack[sp - 1] = stack[sp - 1] > stack[sp] ? 1 : 0
          pc++
          break
        case 0x27: // GE
          if (sp < 2) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          sp--
          stack[sp - 1] = stack[sp - 1] >= stack[sp] ? 1 : 0
          pc++
          break
        case 0x28: // LNOT
          if (sp < 1) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          stack[sp - 1] = stack[sp - 1] === 0 ? 1 : 0
          pc++
          break
        case 0x29: // JMP u16
          pc = code[pc + 1] | (code[pc + 2] << 8)
          break
        case 0x2a: // JZ u16 ( c -- )
          if (sp < 1) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          pc = stack[--sp] === 0 ? code[pc + 1] | (code[pc + 2] << 8) : pc + 3
          break
        case 0x2b: // JNZ u16 ( c -- )
          if (sp < 1) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          pc = stack[--sp] !== 0 ? code[pc + 1] | (code[pc + 2] << 8) : pc + 3
          break
        case 0x2c: // CALL u16 addr, u8 nargs
          if (csp >= 256) {
            fault = F_CALL_OVERFLOW
            break run
          }
          a = code[pc + 3]
          if (a > sp) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          callPc[csp] = pc + 4
          callFp[csp] = fp
          csp++
          fp = sp - a
          pc = code[pc + 1] | (code[pc + 2] << 8)
          break
        case 0x2d: // ENTER u8 n: reserve n zeroed locals
          a = sp + code[pc + 1]
          if (a > 4096) {
            fault = F_STACK_OVERFLOW
            break run
          }
          while (sp < a) stack[sp++] = 0
          pc += 2
          break
        case 0x2e: // RET ( v -- )
          if (sp < 1) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          if (csp === 0) {
            // The entry has finished: back to the firmware.
            sp = 0
            entryDone = true
            break run
          }
          if (fp >= 4096) {
            fault = F_STACK_OVERFLOW
            break run
          }
          a = stack[sp - 1]
          sp = fp
          csp--
          pc = callPc[csp]
          fp = callFp[csp]
          stack[sp++] = a
          break
        case 0x2f: // SYS u8 id: pop the arguments, push exactly one result
          a = SYS_ARGC[code[pc + 1]]
          if (a === 255) {
            fault = F_BAD_SYSCALL
            break run
          }
          if (sp < a) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          if (a === 0 && sp >= 4096) {
            fault = F_STACK_OVERFLOW
            break run
          }
          sp -= a
          this._pc = pc // so a trace listener sees where the call is
          this._extra = 0
          stack[sp] = this._sys(code[pc + 1], sp)
          if (this._hostError !== null) {
            sp += a
            fault = F_INTERNAL
            break run
          }
          // 01-machine.md §2: "The extra cycles are added to `cycles` when the SYS
          // instruction completes." They may take n below zero: the overrun ends the
          // tick and is not carried into the next one (§3).
          n -= this._extra
          sp++
          pc += 2
          break
        case 0x30: // BOUND u16 n ( i -- i )
          if (sp < 1) {
            fault = F_STACK_UNDERFLOW
            break run
          }
          a = stack[sp - 1]
          if (a < 0 || a >= (code[pc + 1] | (code[pc + 2] << 8))) {
            fault = F_BOUNDS
            break run
          }
          pc += 3
          break
        default:
          fault = F_BAD_OPCODE
          break run
      }
    }

    // An instruction that faulted, or was not reached because of a breakpoint, did not execute.
    if (fault >= 0 || paused) n++
    this._pc = pc
    this._sp = sp
    this._fp = fp
    this._csp = csp
    this._cycles += (budget | 0) - n
    if (entryDone) this._inEntry = false
    else if (halted) this.state = 'halted'
    else if (paused) this.paused = true
    else if (fault >= 0) this._raise(fault, pc)
    return n
  }

  /** Stop the machine with a fault at `pc` and compose a message for a person. */
  _raise(code, pc) {
    if (code === F_INTERNAL) {
      const err = this._hostError
      this._hostError = null
      this._internalFault(err)
      return
    }
    const at = `at pc ${hex4(pc)}`
    const op = this._code[pc]
    const mnemonic = pc < this._codeLen ? OP_NAME[op] : ''
    const sp = this._sp
    let message
    switch (code) {
      case F_BAD_OPCODE:
        message = `unknown opcode 0x${op.toString(16).padStart(2, '0')} ${at}: the program jumped into data, or the ROM is damaged`
        break
      case F_STACK_OVERFLOW:
        message = `data stack overflow ${at} (${mnemonic}): the stack holds at most ${STACK_CELLS} cells; look for runaway recursion or very large locals`
        break
      case F_STACK_UNDERFLOW:
        message = `data stack underflow ${at}: ${mnemonic} needs more values than the ${sp} on the stack`
        break
      case F_CALL_OVERFLOW:
        message = `call stack overflow ${at}: more than ${CALL_DEPTH} nested calls; look for recursion that never stops`
        break
      case F_DIV_ZERO:
        message = `division by zero ${at} (${mnemonic}): check the divisor before dividing`
        break
      case F_BOUNDS: {
        const limit = this._code[pc + 1] | (this._code[pc + 2] << 8)
        const index = sp > 0 ? this._stack[sp - 1] : 0
        message = `index ${index} is out of bounds ${at}: it must be from 0 to ${limit - 1}`
        break
      }
      case F_BAD_PC:
        message =
          pc >= this._codeLen
            ? `pc ${hex4(pc)} is outside the code ROM (${this._codeLen} bytes): the program ran off the end of its code or jumped to a bad address`
            : `the instruction ${at} (${mnemonic}) runs past the end of the code ROM (${this._codeLen} bytes)`
        break
      case F_BAD_SYSCALL:
        message = `unknown syscall id ${this._code[pc + 1]} ${at}: valid ids are 0 to ${SYSCALLS.length - 1}`
        break
      default:
        message = `fault ${code} ${at}`
    }
    this.state = 'fault'
    this.fault = { code, name: FAULT_NAMES[code], pc, message }
  }

  /**
   * The implementation threw — a bug in Lantern, not in the program. tick() must not
   * throw, so the machine stops with a fault that is outside the spec's table
   * (code 0, name INTERNAL) and keeps the original error for whoever is debugging.
   */
  _internalFault(err) {
    this._hostError = null
    if (this.state === 'fault') return
    const detail = err instanceof Error ? err.message : String(err)
    this.state = 'fault'
    this.fault = {
      code: F_INTERNAL,
      name: 'INTERNAL',
      pc: this._pc,
      message: `internal error in the Lantern machine at pc ${hex4(this._pc)} (this is a bug in Lantern, not in your program): ${detail}`,
      error: err,
    }
  }

  // -------------------------------------------------------------------------
  // Syscalls (05-syscalls.md). Arguments are stack[base], stack[base + 1], …

  /**
   * Perform syscall `id`. Never throws: a host exception is parked in `_hostError`.
   * @param {number} id a valid syscall id
   * @param {number} base stack index of the first argument
   * @returns {number} the result cell (0 for void syscalls)
   */
  _sys(id, base) {
    const s = this._stack
    const ram = this.ram
    const gpu = this.gpu
    const a0 = s[base]
    const a1 = s[base + 1]
    const a2 = s[base + 2]
    try {
      switch (id) {
        // ---- graphics ----
        case 0: // clear(c)
          gpu.clear(a0)
          this._extra = gpu.cost | 0
          return 0
        case 1: // plot(x, y, c)
          gpu.plot(coord(a0), coord(a1), a2)
          return 0
        case 2: // point(x, y)
          return gpu.point(coord(a0), coord(a1)) | 0
        case 3: // line(x0, y0, x1, y1, c)
          gpu.line(coord(a0), coord(a1), coord(a2), coord(s[base + 3]), s[base + 4])
          this._extra = gpu.cost | 0
          return 0
        case 4: // rect(x, y, w, h, c)
          gpu.rect(coord(a0), coord(a1), coord(a2), coord(s[base + 3]), s[base + 4])
          this._extra = gpu.cost | 0
          return 0
        case 5: // fill(x, y, w, h, c)
          gpu.fill(coord(a0), coord(a1), coord(a2), coord(s[base + 3]), s[base + 4])
          this._extra = gpu.cost | 0
          return 0
        case 6: // ring(x, y, r, c)
          gpu.ring(coord(a0), coord(a1), coord(a2), s[base + 3])
          this._extra = gpu.cost | 0
          return 0
        case 7: // disc(x, y, r, c)
          gpu.disc(coord(a0), coord(a1), coord(a2), s[base + 3])
          this._extra = gpu.cost | 0
          return 0
        case 8: // sprite(n, x, y, flip, w, h)
          gpu.sprite(a0, coord(a1), coord(a2), s[base + 3], s[base + 4], s[base + 5])
          this._extra = gpu.cost | 0
          return 0
        case 9: // tiles(mx, my, x, y, w, h, mask)
          gpu.tiles(a0, a1, coord(a2), coord(s[base + 3]), s[base + 4], s[base + 5], s[base + 6])
          this._extra = gpu.cost | 0
          return 0
        case 10: // tile(mx, my)
          return gpu.tile(a0, a1) | 0
        case 11: // tile_set(mx, my, t)
          gpu.tileSet(a0, a1, a2)
          return 0
        case 12: // flag(n)
          return gpu.flag(a0) | 0
        case 13: // flag_set(n, v)
          gpu.flagSet(a0, a1)
          return 0
        case 14: // print_str(v, x, y, c)
          return this._print(this._readString(a0), base)
        case 15: // print_int(v, x, y, c)
          return this._print(String(a0), base)
        case 16: // print_fix(v, x, y, c)
          return this._print(formatFix(a0, 2), base)
        case 17: // camera(x, y)
          gpu.camera(coord(a0), coord(a1))
          return 0
        case 18: // clip(x, y, w, h)
          gpu.clip(a0, a1, a2, s[base + 3])
          return 0
        case 19: // remap(from, to)
          gpu.remap(a0, a1)
          return 0
        case 20: // key(c)
          gpu.key(a0)
          return 0
        case 21: // palette(i, r, g, b)
          gpu.palette(a0, a1, a2, s[base + 3])
          return 0

        // ---- input ----
        case 22: // held(b, p)
          if (a0 < 0 || a0 > 6 || a1 < 0 || a1 > 1) return 0
          return (ram[REG.BTN0 + a1] >> a0) & 1
        case 23: // pressed(b, p)
          if (a0 < 0 || a0 > 6 || a1 < 0 || a1 > 1) return 0
          return ((ram[REG.BTN0 + a1] & ~ram[REG.BTN0_PREV + a1]) >> a0) & 1
        case 24: // released(b, p)
          if (a0 < 0 || a0 > 6 || a1 < 0 || a1 > 1) return 0
          return ((~ram[REG.BTN0 + a1] & ram[REG.BTN0_PREV + a1]) >> a0) & 1

        // ---- sound ----
        case 25: // play(pattern, channel)
          this.apu.play(a0, a1)
          return 0
        case 26: // music(song)
          this.apu.music(a0)
          return 0
        case 27: // silence(channel)
          this.apu.silence(a0)
          return 0

        // ---- math ----
        case 28: // sin(t)
          return fsin(a0)
        case 29: // cos(t)
          return fcos(a0)
        case 30: // atan2(dy, dx)
          return fatan2(a0, a1)
        case 31: // sqrt(x)
          return fsqrt(a0)
        case 32: // abs(x)
          return a0 < 0 ? -a0 : a0
        case 33: // min(a, b)
          return a0 < a1 ? a0 : a1
        case 34: // max(a, b)
          return a0 > a1 ? a0 : a1
        case 35: { // clamp(x, lo, hi) = max(lo, min(x, hi))
          const m = a0 < a2 ? a0 : a2
          return a1 > m ? a1 : m
        }
        case 36: // sgn(x)
          return a0 > 0 ? 1 : a0 < 0 ? -1 : 0
        case 37: // floor(x)
          return a0 >> 16
        case 38: // ceil(x)
          return (a0 + 65535) >> 16
        case 39: // round(x)
          return (a0 + 32768) >> 16
        case 40: { // rnd(n)
          const x = xorshift32(this._read32(REG.RNG))
          this._write32(REG.RNG, x)
          if (a0 <= 0) return 0
          // Unsigned 32-bit modulo; written so the JIT keeps it in integer registers.
          const r = (x >>> 0) % (a0 >>> 0)
          return r | 0
        }
        case 41: { // rndf()
          const x = xorshift32(this._read32(REG.RNG))
          this._write32(REG.RNG, x)
          return x >>> 16
        }
        case 42: // srand(seed)
          this._write32(REG.RNG, a0 === 0 ? DEFAULT_SEED : a0)
          return 0
        case 43: // lerp(a, b, t) = a + MULF(b − a, t)
          return a0 + mulf((a1 - a0) | 0, a2)

        // ---- memory ----
        case 44: // peek(addr)
          return ram[a0 & 0xffff]
        case 45: // poke(addr, v)
          ram[a0 & 0xffff] = a1
          return 0
        case 46: // peek32(addr)
          return this._read32(a0 & 0xffff)
        case 47: // poke32(addr, v)
          this._write32(a0 & 0xffff, a1)
          return 0
        case 48: { // memcpy(dst, src, n)
          const n = a2 <= 0 ? 0 : a2 > RAM_SIZE ? RAM_SIZE : a2
          this._extra = n >> BYTES_PER_CYCLE_SHIFT
          this._memcpy(a0 & 0xffff, a1 & 0xffff, n)
          return 0
        }
        case 49: { // memset(dst, v, n)
          const n = a2 <= 0 ? 0 : a2 > RAM_SIZE ? RAM_SIZE : a2
          this._extra = n >> BYTES_PER_CYCLE_SHIFT
          this._memset(a0 & 0xffff, a1 & 0xff, n)
          return 0
        }

        // ---- system ----
        case 50: // frame()
          return this._read32(REG.FRAME)
        case 51: // trace_int(v)
          if (this._traceWanted()) this._trace(String(a0))
          return 0
        case 52: // trace_fix(v)
          if (this._traceWanted()) this._trace(traceFix(a0))
          return 0
        case 53: { // trace_str(v)
          const n = a0 === 0 ? 0 : this._stringLength(a0 & 0xffff)
          this._extra = n >> BYTES_PER_CYCLE_SHIFT
          // Building the text is the expensive part; skip it when nobody will see it.
          if (this._traceWanted()) this._trace(this._text(a0 & 0xffff, n))
          return 0
        }
        case 54: { // len(s)
          const n = a0 === 0 ? 0 : this._stringLength(a0 & 0xffff)
          this._extra = n >> BYTES_PER_CYCLE_SHIFT
          return n
        }
        case 55: // char_at(s, i)
          return a0 === 0 ? 0 : ram[(a0 + a1) & 0xffff]
        case 56: // save(slot, v)
          if (a0 >= 0 && a0 < SAVE_SLOTS) this._write32(REG.SAVE + a0 * 4, a1)
          return 0
        case 57: // load(slot)
          return a0 >= 0 && a0 < SAVE_SLOTS ? this._read32(REG.SAVE + a0 * 4) : 0
        default:
          throw new Error(`syscall ${id} (${SYS_NAME[id]}) is in the table but has no implementation`)
      }
    } catch (err) {
      this._hostError = err === null || err === undefined ? new Error('unknown error') : err
      return 0
    }
  }

  /** print(text, x, y, c) with x, y, c at stack[base + 1 …]: 16 extra cycles per character. */
  _print(text, base) {
    const s = this._stack
    const gpu = this.gpu
    const penX = gpu.print(text, coord(s[base + 1]), coord(s[base + 2]), s[base + 3]) | 0
    this._extra = gpu.cost | 0
    return penX
  }

  /** Little-endian signed 32-bit read; the address wraps to 16 bits. */
  _read32(addr) {
    const ram = this.ram
    return (
      ram[addr & 0xffff] |
      (ram[(addr + 1) & 0xffff] << 8) |
      (ram[(addr + 2) & 0xffff] << 16) |
      (ram[(addr + 3) & 0xffff] << 24)
    )
  }

  /** Little-endian 32-bit write; the address wraps to 16 bits. */
  _write32(addr, v) {
    const ram = this.ram
    ram[addr & 0xffff] = v
    ram[(addr + 1) & 0xffff] = v >>> 8
    ram[(addr + 2) & 0xffff] = v >>> 16
    ram[(addr + 3) & 0xffff] = v >>> 24
  }

  /**
   * Bytes before the NUL of the string at `addr` (already wrapped to 16 bits). The
   * search wraps past the top of memory and gives up after one lap (65,536).
   */
  _stringLength(addr) {
    let end = this._findZero(addr, RAM_SIZE)
    if (end >= 0) return end - addr
    end = this._findZero(0, addr)
    return end >= 0 ? RAM_SIZE - addr + end : RAM_SIZE
  }

  /**
   * Address of the first zero byte in ram[from … to), or −1.
   *
   * len and trace are charged one cycle per 32 bytes, so the scan may not look at
   * bytes one by one (Uint8Array.indexOf does, at over a nanosecond each): it reads
   * eight at a time and uses the classic test for "some byte of this word is zero".
   */
  _findZero(from, to) {
    const ram = this.ram
    let i = from
    for (; i < to && (i & 7) !== 0; i++) if (ram[i] === 0) return i
    const words = this._words
    const stop = (to >> 3) << 1
    let w = i >> 2
    for (; w < stop; w += 2) {
      const lo = words[w]
      const hi = words[w + 1]
      if ((((lo - 0x01010101) & ~lo) | ((hi - 0x01010101) & ~hi)) & 0x80808080) break
    }
    for (i = w << 2; i < to; i++) if (ram[i] === 0) return i
    return -1
  }

  /**
   * The NUL-terminated string at `addr` as a JS string, one character per byte.
   * Null (the value 0) is the empty string; any other value wraps to 16 bits.
   */
  _readString(addr) {
    if (addr === 0) return ''
    addr &= 0xffff
    return this._text(addr, this._stringLength(addr))
  }

  /** The n bytes at `addr` (0 … 65,535; the range may wrap) as a string, one character per byte. */
  _text(addr, n) {
    if (n === 0) return ''
    const first = Math.min(n, RAM_SIZE - addr)
    const text = this._bytesToString(addr, addr + first)
    return first < n ? text + this._bytesToString(0, n - first) : text
  }

  /** ram[start … end) as a string, one character per byte. */
  _bytesToString(start, end) {
    const ram = this.ram
    const n = end - start
    if (n > SHORT_STRING) {
      if (asciiDecoder !== null && this._isAscii(start, end)) return asciiDecoder.decode(ram.subarray(start, end))
      if (n > LONG_STRING && wideDecoder !== null) {
        wideUnits.set(ram.subarray(start, end))
        return wideDecoder.decode(wideUnits.subarray(0, n))
      }
    }
    let text = ''
    for (let i = start; i < end; i += LONG_STRING) {
      const count = end - i < LONG_STRING ? end - i : LONG_STRING
      let codes = charCodes[count]
      if (codes === undefined) codes = charCodes[count] = new Array(count).fill(0)
      for (let k = 0; k < count; k++) codes[k] = ram[i + k]
      const part = String.fromCharCode.apply(null, codes)
      text = i === start ? part : text + part
    }
    return text
  }

  /** True if every byte of ram[from … to) is below 0x80 (read eight bytes at a time). */
  _isAscii(from, to) {
    const ram = this.ram
    let i = from
    for (; i < to && (i & 7) !== 0; i++) if (ram[i] > 0x7f) return false
    const words = this._words
    const stop = (to >> 3) << 1
    let w = i >> 2
    for (; w < stop; w += 2) if ((words[w] | words[w + 1]) & 0x80808080) return false
    for (i = w << 2; i < to; i++) if (ram[i] > 0x7f) return false
    return true
  }

  /** Copy n bytes (0 … 65,536) as if through a temporary buffer; addresses wrap. */
  _memcpy(dst, src, n) {
    if (n <= 0) return
    const ram = this.ram
    if (dst + n <= RAM_SIZE && src + n <= RAM_SIZE) {
      ram.copyWithin(dst, src, src + n)
      return
    }
    // A range wraps past the top of memory. A few bytes go by hand (the block moves
    // below cost 120 ns whatever they move, more than a short copy is charged for),
    // in the direction that reads every byte before it is overwritten ...
    if (n <= SMALL_COPY) {
      const ahead = (dst - src) & 0xffff // how far the destination is past the source
      if (ahead >= n) {
        for (let i = 0; i < n; i++) ram[(dst + i) & 0xffff] = ram[(src + i) & 0xffff]
      } else if (ahead !== 0) {
        for (let i = n - 1; i >= 0; i--) ram[(dst + i) & 0xffff] = ram[(src + i) & 0xffff]
      }
      return
    }
    // ... and many go through a temporary buffer, each side in at most two block moves
    // (a byte loop for these cost 9 s per tick in a tight loop).
    if (this._scratch === null) this._scratch = new Uint8Array(RAM_SIZE)
    const tmp = this._scratch
    const srcHead = Math.min(n, RAM_SIZE - src)
    tmp.set(ram.subarray(src, src + srcHead), 0)
    if (srcHead < n) tmp.set(ram.subarray(0, n - srcHead), srcHead)
    const dstHead = Math.min(n, RAM_SIZE - dst)
    ram.set(tmp.subarray(0, dstHead), dst)
    if (dstHead < n) ram.set(tmp.subarray(dstHead, n), 0)
  }

  /** Fill n bytes (0 … 65,536) with v; the range wraps past the top of memory. */
  _memset(dst, v, n) {
    if (n <= 0) return
    const ram = this.ram
    const end = dst + n
    if (end <= RAM_SIZE) {
      ram.fill(v, dst, end)
    } else {
      ram.fill(v, dst, RAM_SIZE)
      ram.fill(v, 0, end - RAM_SIZE)
    }
  }

  /** Will a trace made now reach the log or a listener? If not, its text need not be built. */
  _traceWanted() {
    return this.traceLog.length < TRACE_LIMIT || typeof this.onTrace === 'function'
  }

  _trace(text) {
    if (this.traceLog.length < TRACE_LIMIT) this.traceLog.push(text)
    const listener = this.onTrace
    if (typeof listener === 'function') {
      try {
        listener(text)
      } catch {
        // A failing host listener must not disturb the machine.
      }
    }
  }
}
