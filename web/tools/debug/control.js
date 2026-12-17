// Run control over the studio's preview console: continue, pause and the five kinds of
// step, with the person's breakpoints installed in the machine. No DOM: it drives a
// ConsoleRuntime (web/lib/runtime.js) through its public API and events, so it is
// tested under Node with the real runtime and machine.
//
// How the steps work (notes/issues/machine.md 19–20, web-runtime.md B):
// - step instruction: runtime.stepInstruction(), one instruction, into calls.
// - step over:  on a CALL, run until it returns (a temporary breakpoint on the return
//   address, at the same call depth); anything else is one instruction.
// - step out:   run until the current function returns to its caller; in an entry
//   (init, update, draw) run until the next entry starts.
// - step line:  run until the next source line of this function (or the caller, or
//   the next entry), stepping over calls.
// - step frame: runtime.stepFrame().
// A run stops early at any of the person's breakpoints, a fault or a halt; Pause
// cancels it. Temporary breakpoints never outlive the run that set them.

/**
 * @typedef {'breakpoint' | 'step' | 'pause' | 'frame' | 'fault' | 'halted'} StopReason
 * @typedef {{ kind: string, temps: number[], done: (m: any) => boolean, startCycles: number }} Run
 */

export class Control extends EventTarget {
  /**
   * @param {import('../../lib/runtime.js').ConsoleRuntime} runtime
   */
  constructor(runtime) {
    super()
    this.runtime = runtime
    /** @type {import('./program.js').Program | null} */
    this.program = null
    /** The person's breakpoints, as code addresses. @type {Set<number>} */
    this.userPcs = new Set()
    /** @type {Run | null} */
    this.run = null
    this._quiet = false
    this._resumeQueued = false
    this._onState = (e) => this.#stateChanged(e.detail)
    this._onFrame = () => this.#frame()
    runtime.addEventListener('state', this._onState)
    runtime.addEventListener('frame', this._onFrame)
  }

  get machine() {
    return this.runtime.machine
  }

  /** True while a step runs the console until something. */
  get busy() {
    return this.run !== null
  }

  /** @param {import('./program.js').Program | null} program */
  setProgram(program) {
    if (program !== this.program) this.#cancel()
    this.program = program
  }

  /**
   * Install the person's breakpoints in the machine.
   * @param {Iterable<number>} pcs
   */
  setBreakpoints(pcs) {
    this.userPcs = new Set(pcs)
    this.#install()
  }

  /** Stop and forget: listeners off, breakpoints out of the machine. */
  dispose() {
    this.runtime.removeEventListener('state', this._onState)
    this.runtime.removeEventListener('frame', this._onFrame)
    this.run = null
    this.userPcs = new Set()
    this.machine.breakpoints.clear()
  }

  // -------------------------------------------------------------------------
  // Commands. Each returns false when it cannot be done in the console's state.

  /** Carry on from a pause or a breakpoint. */
  continue() {
    if (this.runtime.state !== 'paused') return false
    this.#cancel()
    return this.runtime.resume()
  }

  /** Freeze the console where it is (also ends a running step). */
  pause() {
    if (this.runtime.state !== 'running') return false
    this.#cancel()
    return this.runtime.pause()
  }

  /** One instruction, into calls. */
  stepInstruction() {
    if (!this.#ready()) return false
    this.#quietly(() => this.runtime.stepInstruction())
    this.#stopped('step')
    return true
  }

  /** One instruction; a CALL runs until it returns. */
  stepOver() {
    if (!this.#ready()) return false
    const m = this.machine
    const pc = m.cpu.pc
    const ins = this.program?.instrAt(pc)
    if (!ins || ins.name !== 'CALL') return this.stepInstruction()
    const target = pc + ins.size
    const depth = m.cpu.callDepth
    return this.#runUntil('over', [target], (mm) => mm.cpu.pc === target && mm.cpu.callDepth <= depth)
  }

  /** Run until this function returns; in an entry, until the next entry starts. */
  stepOut() {
    if (!this.#ready()) return false
    const m = this.machine
    const depth = m.cpu.callDepth
    if (depth === 0) {
      const entries = this.program?.entryPcs() ?? []
      if (entries.length === 0) return false
      return this.#runUntil('out', entries, (mm) => mm.cpu.callDepth === 0 && entries.includes(mm.cpu.pc))
    }
    const calls = m.callStack()
    const target = calls[depth - 1].pc
    return this.#runUntil('out', [target], (mm) => mm.cpu.pc === target && mm.cpu.callDepth < depth)
  }

  /** Run to the next source line, over calls. */
  stepLine() {
    if (!this.#ready()) return false
    const program = this.program
    const m = this.machine
    const pc = m.cpu.pc
    const fn = program?.functionAt(pc)
    const at = program?.lineAt(pc)
    if (!program || !fn || !at) return this.stepInstruction()
    const depth = m.cpu.callDepth
    const line = at.line
    const stops = new Set()
    for (const s of program.statementsOf(fn)) if (s.line !== line) stops.add(s.pc)
    let returnTo = -1
    if (depth > 0) {
      returnTo = m.callStack()[depth - 1].pc
      stops.add(returnTo)
    }
    const entries = program.entryPcs()
    for (const e of entries) stops.add(e)
    const inFn = (p) => p >= fn.addr && p < fn.end
    return this.#runUntil('line', [...stops], (mm) => {
      const d = mm.cpu.callDepth
      const p = mm.cpu.pc
      if (d < depth) return p === returnTo || d === 0
      if (d > depth) return false
      // Same depth: a new line of this function, or (after an entry ended) the next entry.
      if (inFn(p)) return program.lineAt(p)?.line !== line || p === fn.addr
      return entries.includes(p)
    })
  }

  /** Run until the next frame is presented. */
  stepFrame() {
    if (!this.#ready()) return false
    let presented = false
    this.#quietly(() => {
      presented = this.runtime.stepFrame()
    })
    this.#stopped(this.machine.paused ? 'breakpoint' : presented ? 'frame' : 'step')
    return true
  }

  // -------------------------------------------------------------------------

  #ready() {
    return this.runtime.state === 'paused' && this.run === null && this.machine.rom !== null
  }

  /** Run a runtime call whose own state events are not stops of ours. */
  #quietly(fn) {
    this._quiet = true
    try {
      fn()
    } finally {
      this._quiet = false
    }
  }

  #runUntil(kind, temps, done) {
    this.run = { kind, temps: temps.filter((pc) => Number.isInteger(pc) && pc >= 0), done, startCycles: this.machine.cpu.cycles }
    this.#install()
    this.dispatchEvent(new CustomEvent('busy', { detail: { busy: true, kind } }))
    if (!this.runtime.resume()) {
      this.#cancel()
      return false
    }
    return true
  }

  #install() {
    const set = this.machine.breakpoints
    set.clear()
    for (const pc of this.userPcs) set.add(pc)
    if (this.run) for (const pc of this.run.temps) set.add(pc)
  }

  #cancel() {
    if (!this.run) return
    this.run = null
    this.#install()
    this.dispatchEvent(new CustomEvent('busy', { detail: { busy: false, kind: null } }))
  }

  /** @param {StopReason} reason */
  #stopped(reason) {
    const state = this.runtime.state
    const why = state === 'fault' ? 'fault' : state === 'halted' ? 'halted' : reason
    this.dispatchEvent(new CustomEvent('stop', { detail: { reason: why, pc: this.machine.cpu.pc } }))
  }

  /** @param {{ state: string, reason: string | null }} detail */
  #stateChanged(detail) {
    if (this._quiet) return
    const { state, reason } = detail
    if (state === 'paused' && reason === 'breakpoint') {
      const m = this.machine
      const run = this.run
      if (run) {
        if (run.done(m)) {
          this.#cancel()
          this.#stopped('step')
        } else if (this.userPcs.has(m.cpu.pc)) {
          this.#cancel()
          this.#stopped('breakpoint')
        } else {
          // A temporary stop that does not count (a deeper call of the same function):
          // carry on once the runtime has finished reporting this one.
          this.#resumeLater()
        }
        return
      }
      this.#stopped('breakpoint')
    } else if (state === 'paused' && reason === 'user') {
      this.#cancel()
      this.#stopped('pause')
    } else if (state === 'fault' || state === 'halted') {
      this.#cancel()
      this.#stopped(state)
    } else if (state === 'off') {
      this.#cancel()
    }
  }

  #resumeLater() {
    if (this._resumeQueued) return
    this._resumeQueued = true
    queueMicrotask(() => {
      this._resumeQueued = false
      if (this.run && this.runtime.state === 'paused' && this.runtime.pauseReason === 'breakpoint') this.runtime.resume()
    })
  }

  #frame() {
    // A reset while a step runs (the preview's Reset button) starts the program over:
    // the step no longer means anything.
    if (this.run && this.machine.cpu.cycles < this.run.startCycles) this.#cancel()
  }
}
