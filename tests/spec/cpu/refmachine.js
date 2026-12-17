// RefMachine — a test-side model of the Lantern machine, written from
// docs/spec/01-machine.md and 05-syscalls.md only (never from src/machine/machine.js).
//
// It exists for two reasons:
//   1. differential.test.js runs generated programs on the real machine and on this
//      model and compares every observable result;
//   2. LANTERN_CPU_TARGET=reference runs the whole directory against it, which checks
//      that the hand-written expectations agree with a second reading of the spec.
//
// It is written to be obviously right rather than fast: one instruction at a time,
// every check spelled out, BigInt wherever 32 bits are not enough. Sound syscalls and
// the drawing itself (but for clear) are NOT modelled (those calls pop their arguments and push 0); the
// tests that use this model never rely on them. What graphics calls *cost* is modelled
// (01-machine.md §2): the graphics model of tests/spec/gfx/model.js, itself written from
// the spec, counts the pixels and cells of each shape over a copy of this machine's RAM,
// and the register-writing calls (camera, clip, remap, key, palette, tile_set, flag_set)
// and their readers (tile, flag) go through it too, so the camera and clip a cost
// depends on are the ones the program set.
//
// Where the spec leaves a corner open, the model follows the reading settled in
// notes/issues/machine-reconcile.md; each such place is marked "settled:" below.
import {
  OPCODES,
  SYSCALLS,
  FAULTS,
  CYCLES_PER_TICK,
  STACK_CELLS,
  CALL_DEPTH,
  TRACE_LIMIT,
  NO_ENTRY,
} from '../../../src/spec/isa.js'
import {
  MEM,
  REG,
  SCREEN_W,
  SCREEN_H,
  VRAM_STRIDE,
  DEFAULT_PALETTE,
  DEFAULT_SEED,
  SAVE_SLOTS,
} from '../../../src/spec/memory.js'
import { Model as GfxModel } from '../gfx/model.js'

const OP_BY_CODE = new Map(OPCODES.map((o) => [o.op, o]))
const SYS_BY_ID = new Map(SYSCALLS.map((s) => [s.id, s]))

const s32 = (big) => Number(BigInt.asIntN(32, big))

/** 01-machine.md §2: ⌊n / 32⌋ for memcpy, memset, len and trace_str. */
const perByteCost = (n) => Math.floor(n / 32)

/** Graphics calls whose cost (and effect on registers) the graphics model works out. */
const GFX_METHODS = {
  line: 'line',
  rect: 'rect',
  fill: 'fill',
  ring: 'ring',
  disc: 'disc',
  sprite: 'sprite',
  tiles: 'tiles',
  camera: 'camera',
  clip: 'clip',
  remap: 'remap',
  key: 'key',
  palette: 'palette',
  tile: 'tile',
  tile_set: 'tileSet',
  flag: 'flag',
  flag_set: 'flagSet',
}
const RETURNS_VALUE = new Set(['tile', 'flag'])

class Trap extends Error {
  constructor(name, message) {
    super(message)
    this.faultName = name
  }
}

function isqrt(n) {
  if (n < 2n) return n
  let x = n
  let y = (x + 1n) >> 1n
  while (y < x) {
    x = y
    y = (x + n / x) >> 1n
  }
  return x
}

const mulf = (a, b) => s32((BigInt(a) * BigInt(b)) >> 16n)
const divf = (a, b) => s32((BigInt(a) * 65536n) / BigInt(b))
const sinRaw = (raw) => Math.round(Math.sin((2 * Math.PI * ((raw >> 4) & 0xfff)) / 4096) * 65536) | 0

function formatFix(raw, digits) {
  const neg = raw < 0
  const a = neg ? -BigInt(raw) : BigInt(raw)
  const fp = ((a & 0xffffn) * 10n ** BigInt(digits)) >> 16n
  return (neg ? '-' : '') + (a >> 16n).toString() + '.' + fp.toString().padStart(digits, '0')
}

export class RefMachine {
  constructor(opts = {}) {
    this.ram = new Uint8Array(65536)
    this.front = new Uint8Array(SCREEN_W * SCREEN_H)
    this.frontPalette = new Uint8Array(48)
    this.state = 'running'
    this.fault = null
    this.traceLog = []
    this.onTrace = null
    this.cpu = { pc: 0, sp: 0, fp: 0, cycles: 0, stack: new Int32Array(STACK_CELLS), callDepth: 0 }
    this.apu = { voices: [], reset() {}, tick() {}, play() {}, music() {}, silence() {} }
    this.rom = null
    this.breakpoints = new Set()
    this.paused = false
    this._seed = opts.seed
    this._save = opts.save
    this._calls = []
    this._inEntry = false
    this._next = 'init'
    this._skipBreakAt = -1
    this._buttons = [0, 0]
    this._gfx = new GfxModel()
    /** Extra cycles of the instruction being executed (01-machine.md §2). */
    this._extra = 0
  }

  // --- boot -----------------------------------------------------------------

  load(rom) {
    if (!rom || !(rom.code instanceof Uint8Array) || rom.code.length > 65536 || !rom.entries) {
      throw new Error('malformed ROM object')
    }
    if (rom.data && rom.data.length > MEM.PROGRAM_SIZE) throw new Error('data image too large')
    this.rom = rom
    this._boot(true)
  }

  reset() {
    this._boot(false)
  }

  _boot(isLoad) {
    const ram = this.ram
    const save = isLoad
      ? this._save
        ? Uint8Array.from(this._save)
        : new Uint8Array(4 * SAVE_SLOTS)
      : ram.slice(REG.SAVE, REG.SAVE + 4 * SAVE_SLOTS)
    ram.fill(0)
    const rom = this.rom
    if (rom.sprites) ram.set(rom.sprites.subarray(0, MEM.SPRITES_SIZE), MEM.SPRITES)
    if (rom.map) ram.set(rom.map.subarray(0, MEM.MAP_SIZE), MEM.MAP)
    if (rom.flags) ram.set(rom.flags.subarray(0, MEM.FLAGS_SIZE), MEM.FLAGS)
    if (rom.audio) ram.set(rom.audio.subarray(0, MEM.AUDIO_SIZE), MEM.AUDIO)
    if (rom.data) ram.set(rom.data, MEM.PROGRAM)
    DEFAULT_PALETTE.forEach(([r, g, b], i) => {
      ram[REG.PALETTE + 3 * i] = r
      ram[REG.PALETTE + 3 * i + 1] = g
      ram[REG.PALETTE + 3 * i + 2] = b
    })
    for (let i = 0; i < 16; i++) ram[REG.REMAP + i] = i
    ram[REG.KEY] = 0
    ram[REG.CLIP_X] = 0
    ram[REG.CLIP_Y] = 0
    ram[REG.CLIP_W] = SCREEN_W
    ram[REG.CLIP_H] = SCREEN_H
    let seed = (this._seed ?? DEFAULT_SEED) >>> 0
    if (seed === 0) seed = DEFAULT_SEED
    this._write32(REG.RNG, seed)
    this._write32(REG.FRAME, 0)
    ram.set(save.subarray(0, 4 * SAVE_SLOTS), REG.SAVE)
    ram[REG.MUSIC_SONG] = 0xff // "no music"; the tests never compare the sound registers

    const cpu = this.cpu
    cpu.pc = 0
    cpu.sp = 0
    cpu.fp = 0
    cpu.cycles = 0
    cpu.callDepth = 0
    cpu.stack.fill(0)
    this._calls = []
    this.traceLog.length = 0
    this.state = 'running'
    this.fault = null
    this.paused = false
    this._inEntry = false
    this._next = 'init'
    this._skipBreakAt = -1
    this._buttons = [0, 0]
  }

  // --- memory helpers -------------------------------------------------------

  _read32(addr) {
    const r = this.ram
    const b = (i) => r[(addr + i) & 0xffff]
    return (b(0) | (b(1) << 8) | (b(2) << 16) | (b(3) << 24)) | 0
  }

  _write32(addr, v) {
    for (let i = 0; i < 4; i++) this.ram[(addr + i) & 0xffff] = (v >>> (8 * i)) & 0xff
  }

  _string(addr) {
    if (addr === 0) return ''
    let text = ''
    for (let i = 0; i < 65536; i++) {
      const c = this.ram[(addr + i) & 0xffff]
      if (c === 0) break
      text += String.fromCharCode(c)
    }
    return text
  }

  pixel(x, y) {
    if (!Number.isInteger(x) || !Number.isInteger(y)) return 0
    if (x < 0 || x >= SCREEN_W || y < 0 || y >= SCREEN_H) return 0
    const byte = this.ram[MEM.VRAM + y * VRAM_STRIDE + (x >> 1)]
    return x & 1 ? byte >> 4 : byte & 15
  }

  // --- the frame loop (01-machine.md §3) ------------------------------------

  tick(buttons0 = 0, buttons1 = 0) {
    let presented = false
    if (this.state === 'running' && !this.paused) {
      this._buttons = [buttons0, buttons1] // step() latches with these (settled: see step)
      presented = this._cpuWork(buttons0, buttons1)
    }
    // step 4, the sound chip, is not modelled
    return { presented }
  }

  // 01-machine.md §3 step 2: "An instruction starts only while fewer than 500,000
  // cycles have been used this tick"; the overrun of a costly syscall is not carried.
  _cpuWork(b0, b1) {
    let used = 0
    while (used < CYCLES_PER_TICK) {
      if (!this._inEntry) {
        if (this._firmware(b0, b1)) return true
        continue
      }
      const pc = this.cpu.pc
      if (this.breakpoints.has(pc) && this._skipBreakAt !== pc) {
        this.paused = true
        return false
      }
      this._skipBreakAt = -1
      used += this._execute()
      if (this.state !== 'running') return false
    }
    return false
  }

  /** One step of the firmware sequence. Returns true when a frame was presented. */
  _firmware(b0, b1) {
    const { ram } = this
    const entries = this.rom.entries
    switch (this._next) {
      case 'init':
        this._next = 'latch'
        this._start(entries.init)
        return false
      case 'latch':
        ram[REG.BTN0_PREV] = ram[REG.BTN0]
        ram[REG.BTN1_PREV] = ram[REG.BTN1]
        ram[REG.BTN0] = b0 & 0x7f
        ram[REG.BTN1] = b1 & 0x7f
        this._next = 'update'
        return false
      case 'update':
        this._next = 'draw'
        this._start(entries.update)
        return false
      case 'draw':
        this._next = 'present'
        this._start(entries.draw)
        return false
      default: {
        for (let y = 0; y < SCREEN_H; y++) {
          for (let x = 0; x < SCREEN_W; x++) this.front[y * SCREEN_W + x] = this.pixel(x, y)
        }
        this.frontPalette.set(ram.subarray(REG.PALETTE, REG.PALETTE + 48))
        this._write32(REG.FRAME, (this._read32(REG.FRAME) + 1) | 0)
        this._next = 'latch'
        return true
      }
    }
  }

  _start(addr) {
    if (addr === NO_ENTRY || addr === undefined) return
    const cpu = this.cpu
    cpu.sp = 0
    cpu.fp = 0
    cpu.callDepth = 0
    cpu.pc = addr
    this._calls = []
    this._inEntry = true
  }

  // --- debugger -------------------------------------------------------------

  // 07-interfaces.md §1: "step() — execute exactly one instruction (debugger); returns
  // false if not running". Settled (the interface says nothing about the firmware work
  // around that instruction):
  //   - work that is due before the instruction is done first: a pending present, the
  //     input latch — with the buttons of the last tick() that did CPU work, since
  //     step() takes none — and the start of the next entry;
  //   - the frame is presented by the step that executes its last instruction (the RET
  //     of draw, or of update when draw is absent), so a debugger sees it at once;
  //   - a ROM with neither update nor draw has nothing to execute after init: each
  //     step then presents exactly one frame and returns true.
  step() {
    if (this.state !== 'running') return false
    const [b0, b1] = this._buttons
    const absent = (addr) => addr === NO_ENTRY || addr === undefined
    const { update, draw } = this.rom.entries
    while (!this._inEntry) {
      const presented = this._firmware(b0, b1)
      if (presented && absent(update) && absent(draw)) return true
    }
    this._skipBreakAt = -1
    this._execute()
    if (this.state === 'running' && !this._inEntry) {
      if (this._next === 'draw' && absent(draw)) this._next = 'present'
      if (this._next === 'present') this._firmware(b0, b1)
    }
    return true
  }

  // 07-interfaces.md §1: "paused — true after tick() hit a breakpoint; cleared by
  // resume()". Settled: resume() without a pause does nothing, and the instruction that
  // is not stopped on again is the one the machine is suspended at — if stepping has
  // already finished the entry there is no such instruction (a breakpoint on the first
  // instruction of the next entry still stops).
  resume() {
    if (!this.paused) return
    this.paused = false
    this._skipBreakAt = this._inEntry ? this.cpu.pc : -1
  }

  callStack() {
    return this._calls.map((c) => ({ pc: c.pc, fp: c.fp }))
  }

  // --- the CPU (01-machine.md §2) -------------------------------------------

  /** Execute one instruction; returns the cycles it used (0 when it faulted). */
  _execute() {
    const cpu = this.cpu
    const at = cpu.pc
    const cyclesBefore = cpu.cycles
    this._extra = 0
    try {
      this._instruction(at)
      // "The extra cycles are added to `cycles` when the SYS instruction completes."
      cpu.cycles += this._extra
      return 1 + this._extra
    } catch (e) {
      if (!(e instanceof Trap)) throw e
      // 01-machine.md §2: "cycles (instructions executed since boot)" and "The PC
      // reported is the address of the faulting instruction." Settled: an instruction
      // that faults has not executed — it is not counted, it leaves its operands on the
      // stack (every check below comes before any change) and PC stays on it.
      cpu.cycles = cyclesBefore
      cpu.pc = at
      this.state = 'fault'
      this.fault = { code: FAULTS[e.faultName], name: e.faultName, pc: at, message: e.message }
      return 0 // "A syscall that faults costs nothing."
    }
  }

  _instruction(at) {
    const cpu = this.cpu
    const code = this.rom.code
    const s = cpu.stack
    if (at < 0 || at >= code.length) throw new Trap('BAD_PC', `pc ${at} is outside the code ROM`)
    const def = OP_BY_CODE.get(code[at])
    if (!def) throw new Trap('BAD_OPCODE', `byte ${code[at]} at ${at} is not an instruction`)

    const args = []
    let p = at + 1
    for (const type of def.operands) {
      const size = type === 'i32' ? 4 : type === 'i16' || type === 'u16' ? 2 : 1
      if (p + size > code.length) throw new Trap('BAD_PC', `instruction at ${at} runs off the code ROM`)
      let v = 0
      for (let i = 0; i < size; i++) v += code[p + i] * 2 ** (8 * i)
      if (type === 'i8' && v >= 0x80) v -= 0x100
      if (type === 'i16' && v >= 0x8000) v -= 0x10000
      if (type === 'i32' && v >= 0x80000000) v -= 0x100000000
      args.push(v)
      p += size
    }
    cpu.cycles += 1
    cpu.pc = p

    // every check happens before any state changes, so a fault leaves no half-done work
    const need = (n) => {
      if (cpu.sp < n) throw new Trap('STACK_UNDERFLOW', `${def.name} at ${at} needs ${n} cell(s)`)
    }
    const room = (n) => {
      if (cpu.sp + n > STACK_CELLS) throw new Trap('STACK_OVERFLOW', `${def.name} at ${at} overflows the data stack`)
    }
    const pop = () => s[--cpu.sp]
    const push = (v) => {
      s[cpu.sp++] = v // Int32Array stores the low 32 bits
    }
    const binary = (fn) => {
      need(2)
      const b = pop()
      const a = pop()
      push(fn(a, b))
    }
    const nonZeroDivisor = () => {
      need(2)
      if (s[cpu.sp - 1] === 0) throw new Trap('DIV_ZERO', `${def.name} at ${at} divides by zero`)
    }
    const ram = this.ram

    switch (def.name) {
      case 'HALT':
        this.state = 'halted'
        return
      case 'NOP':
        return
      case 'PUSH8':
      case 'PUSH16':
      case 'PUSH32':
        room(1)
        push(args[0])
        return
      case 'DUP':
        need(1)
        room(1)
        push(s[cpu.sp - 1])
        return
      case 'DROP':
        need(1)
        pop()
        return
      case 'SWAP': {
        need(2)
        const b = pop()
        const a = pop()
        push(b)
        push(a)
        return
      }
      case 'OVER':
        need(2)
        room(1)
        push(s[cpu.sp - 2])
        return
      case 'LOAD': {
        const index = cpu.fp + args[0]
        if (index >= STACK_CELLS) throw new Trap('STACK_OVERFLOW', `LOAD at ${at} reads beyond the data stack`)
        room(1)
        push(s[index])
        return
      }
      case 'STORE': {
        need(1)
        const index = cpu.fp + args[0]
        if (index >= STACK_CELLS) throw new Trap('STACK_OVERFLOW', `STORE at ${at} writes beyond the data stack`)
        s[index] = pop()
        return
      }
      case 'LDG8':
        room(1)
        push(ram[args[0]])
        return
      case 'LDG32':
        room(1)
        push(this._read32(args[0]))
        return
      case 'STG8':
        need(1)
        ram[args[0]] = pop() & 0xff
        return
      case 'STG32':
        need(1)
        this._write32(args[0], pop())
        return
      case 'LD8':
        need(1)
        push(ram[pop() & 0xffff])
        return
      case 'LD32':
        need(1)
        push(this._read32(pop() & 0xffff))
        return
      case 'ST8': {
        need(2)
        const v = pop()
        const addr = pop()
        ram[addr & 0xffff] = v & 0xff
        return
      }
      case 'ST32': {
        need(2)
        const v = pop()
        const addr = pop()
        this._write32(addr & 0xffff, v)
        return
      }
      case 'ADD':
        return binary((a, b) => s32(BigInt(a) + BigInt(b)))
      case 'SUB':
        return binary((a, b) => s32(BigInt(a) - BigInt(b)))
      case 'MUL':
        return binary((a, b) => s32(BigInt(a) * BigInt(b)))
      case 'DIV':
        nonZeroDivisor()
        return binary((a, b) => s32(BigInt(a) / BigInt(b)))
      case 'MOD':
        nonZeroDivisor()
        return binary((a, b) => s32(BigInt(a) % BigInt(b)))
      case 'NEG':
        need(1)
        push(s32(-BigInt(pop())))
        return
      case 'MULF':
        return binary(mulf)
      case 'DIVF':
        nonZeroDivisor()
        return binary(divf)
      case 'AND':
        return binary((a, b) => a & b)
      case 'OR':
        return binary((a, b) => a | b)
      case 'XOR':
        return binary((a, b) => a ^ b)
      case 'NOT':
        need(1)
        push(~pop())
        return
      case 'SHL':
        return binary((a, n) => a << (n & 31))
      case 'SHR':
        return binary((a, n) => a >>> (n & 31))
      case 'SAR':
        return binary((a, n) => a >> (n & 31))
      case 'EQ':
        return binary((a, b) => (a === b ? 1 : 0))
      case 'NE':
        return binary((a, b) => (a !== b ? 1 : 0))
      case 'LT':
        return binary((a, b) => (a < b ? 1 : 0))
      case 'LE':
        return binary((a, b) => (a <= b ? 1 : 0))
      case 'GT':
        return binary((a, b) => (a > b ? 1 : 0))
      case 'GE':
        return binary((a, b) => (a >= b ? 1 : 0))
      case 'LNOT':
        need(1)
        push(pop() === 0 ? 1 : 0)
        return
      case 'JMP':
        cpu.pc = args[0]
        return
      case 'JZ':
        need(1)
        if (pop() === 0) cpu.pc = args[0]
        return
      case 'JNZ':
        need(1)
        if (pop() !== 0) cpu.pc = args[0]
        return
      case 'CALL': {
        const [addr, nargs] = args
        if (this._calls.length >= CALL_DEPTH) throw new Trap('CALL_OVERFLOW', `CALL at ${at} nests too deeply`)
        // Settled: "FP = SP - nargs" must not go below the stack, so nargs > SP is
        // STACK_UNDERFLOW (the arguments are not there).
        need(nargs)
        this._calls.push({ pc: cpu.pc, fp: cpu.fp })
        cpu.callDepth = this._calls.length
        cpu.fp = cpu.sp - nargs
        cpu.pc = addr
        return
      }
      case 'ENTER':
        room(args[0])
        for (let i = 0; i < args[0]; i++) push(0)
        return
      case 'RET': {
        // Settled: "RET ( v -- )" needs its value even at entry level, so RET with
        // SP = 0 is STACK_UNDERFLOW ("Pop with SP = 0") whether or not the call stack
        // is empty.
        need(1)
        // "set SP = FP; … push v" with FP = 4096 (a zero-argument call made on a full
        // stack) has no cell for v: "Data stack would exceed 4,096 cells".
        if (this._calls.length > 0 && cpu.fp >= STACK_CELLS) {
          throw new Trap('STACK_OVERFLOW', `RET at ${at} has no room for the return value`)
        }
        const v = pop()
        if (this._calls.length === 0) {
          cpu.sp = 0
          this._inEntry = false
          return
        }
        cpu.sp = cpu.fp
        const frame = this._calls.pop()
        cpu.callDepth = this._calls.length
        cpu.pc = frame.pc
        cpu.fp = frame.fp
        push(v)
        return
      }
      case 'SYS': {
        const sys = SYS_BY_ID.get(args[0])
        if (!sys) throw new Trap('BAD_SYSCALL', `SYS ${args[0]} at ${at} is not a system call`)
        const n = sys.params.length
        need(n)
        if (n === 0) room(1)
        const a = new Array(n)
        for (let i = n - 1; i >= 0; i--) a[i] = pop()
        push(this._syscall(sys.name, a))
        return
      }
      case 'BOUND': {
        need(1)
        const i = s[cpu.sp - 1]
        if (!(i >= 0 && i < args[0])) throw new Trap('BOUNDS', `index ${i} is outside 0..${args[0] - 1} at ${at}`)
        return
      }
      default:
        throw new Error(`refmachine: opcode ${def.name} not handled`)
    }
  }

  // --- system calls (05-syscalls.md) ----------------------------------------

  // 05-syscalls.md: "The trace log keeps at most 10,000 entries; further traces are
  // discarded." 07 §1: "onTrace — called for each trace". Settled: the limit is on
  // traceLog only; onTrace still hears every trace.
  _trace(text) {
    if (this.traceLog.length < TRACE_LIMIT) this.traceLog.push(text)
    if (typeof this.onTrace === 'function') this.onTrace(text)
  }

  _rngAdvance() {
    const M = 0xffffffffn
    let x = BigInt(this._read32(REG.RNG) >>> 0)
    x ^= (x << 13n) & M
    x ^= x >> 17n
    x ^= (x << 5n) & M
    const next = Number(x)
    this._write32(REG.RNG, next)
    return next
  }

  _button(kind, b, p) {
    if (b < 0 || b > 6 || p < 0 || p > 1) return 0
    const now = (this.ram[REG.BTN0 + p] >> b) & 1
    const before = (this.ram[REG.BTN0_PREV + p] >> b) & 1
    if (kind === 'held') return now
    if (kind === 'pressed') return now & (before ^ 1)
    return (now ^ 1) & before
  }

  /** A graphics call on the graphics model, over a copy of RAM; registers are copied back. */
  _gfxCall(name, a) {
    const gfx = this._gfx
    gfx.mem.set(this.ram)
    const result = gfx[GFX_METHODS[name]](...a)
    // the model draws into its own screen, never into mem, so this copies back only the
    // registers, map and flags the call wrote
    this.ram.set(gfx.mem)
    return result
  }

  _syscall(name, a) {
    const ram = this.ram
    if (name in GFX_METHODS) {
      const gfx = this._gfx
      gfx.cost = 0
      const result = this._gfxCall(name, a)
      this._extra = gfx.cost
      return RETURNS_VALUE.has(name) ? result : 0
    }
    switch (name) {
      case 'clear': // the one drawing call that is modelled: every pixel, no clip
        ram.fill((a[0] & 15) * 0x11, MEM.VRAM, MEM.VRAM + MEM.VRAM_SIZE)
        this._extra = 768
        return 0
      case 'print_str':
        this._extra = 16 * this._string(a[0]).length
        return 0
      case 'print_int':
        this._extra = 16 * String(a[0]).length
        return 0
      case 'print_fix':
        this._extra = 16 * formatFix(a[0], 2).length // 02-graphics.md §5: two digits
        return 0
      case 'held':
      case 'pressed':
      case 'released':
        return this._button(name, a[0], a[1])
      case 'sin':
        return sinRaw(a[0])
      case 'cos':
        return sinRaw((a[0] + 16384) | 0)
      case 'atan2':
        return Math.round((Math.atan2(a[0], a[1]) / (2 * Math.PI)) * 65536) & 0xffff
      case 'sqrt':
        return a[0] <= 0 ? 0 : Number(isqrt(BigInt(a[0]) << 16n))
      case 'abs':
        return a[0] < 0 ? s32(-BigInt(a[0])) : a[0]
      case 'min':
        return a[0] < a[1] ? a[0] : a[1]
      case 'max':
        return a[0] > a[1] ? a[0] : a[1]
      case 'clamp': {
        const inner = a[0] < a[2] ? a[0] : a[2] // min(x, hi)
        return a[1] > inner ? a[1] : inner // max(lo, …)
      }
      case 'sgn':
        return a[0] < 0 ? -1 : a[0] > 0 ? 1 : 0
      case 'floor':
        return a[0] >> 16
      // Settled: "(raw + 65535) >> 16" and "(raw + 32768) >> 16" are 32-bit sums like
      // ADD, so they wrap: ceil(32767.5) is -32768.
      case 'ceil':
        return ((a[0] + 65535) | 0) >> 16
      case 'round':
        return ((a[0] + 32768) | 0) >> 16
      case 'rnd': {
        const x = this._rngAdvance()
        return a[0] <= 0 ? 0 : x % a[0]
      }
      case 'rndf':
        return this._rngAdvance() >>> 16
      case 'srand': {
        const seed = a[0] >>> 0
        this._write32(REG.RNG, seed === 0 ? DEFAULT_SEED : seed)
        return 0
      }
      case 'lerp':
        return s32(BigInt(a[0]) + BigInt(mulf(s32(BigInt(a[1]) - BigInt(a[0])), a[2])))
      case 'peek':
        return ram[a[0] & 0xffff]
      case 'poke':
        ram[a[0] & 0xffff] = a[1] & 0xff
        return 0
      case 'peek32':
        return this._read32(a[0] & 0xffff)
      case 'poke32':
        this._write32(a[0] & 0xffff, a[1])
        return 0
      case 'memcpy': {
        const [dst, src] = a
        const n = Math.min(a[2], 65536)
        if (n <= 0) return 0
        this._extra = perByteCost(n)
        const temp = new Uint8Array(n)
        for (let i = 0; i < n; i++) temp[i] = ram[(src + i) & 0xffff]
        for (let i = 0; i < n; i++) ram[(dst + i) & 0xffff] = temp[i]
        return 0
      }
      case 'memset': {
        const n = Math.min(a[2], 65536)
        if (n > 0) this._extra = perByteCost(n)
        for (let i = 0; i < n; i++) ram[(a[0] + i) & 0xffff] = a[1] & 0xff
        return 0
      }
      case 'frame':
        return this._read32(REG.FRAME)
      case 'trace_int':
        this._trace(String(a[0]))
        return 0
      case 'trace_fix':
        this._trace(formatFix(a[0], 4))
        return 0
      case 'trace_str': {
        const text = this._string(a[0])
        this._extra = perByteCost(text.length)
        this._trace(text)
        return 0
      }
      case 'len': {
        const n = this._string(a[0]).length
        this._extra = perByteCost(n)
        return n
      }
      case 'char_at':
        return a[0] === 0 ? 0 : ram[(a[0] + a[1]) & 0xffff]
      case 'save':
        if (a[0] >= 0 && a[0] < SAVE_SLOTS) this._write32(REG.SAVE + 4 * a[0], a[1])
        return 0
      case 'load':
        return a[0] >= 0 && a[0] < SAVE_SLOTS ? this._read32(REG.SAVE + 4 * a[0]) : 0
      default:
        return 0 // graphics and sound: not modelled
    }
  }
}
