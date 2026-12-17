// Breakpoints as the person sets them — on a source line, or on one instruction — and
// the code addresses they stop at in a given build. No DOM.
//
// A source breakpoint is kept as a line of the code section and follows its line when
// the code is edited above it. An instruction breakpoint is kept as "function + offset",
// so it survives a rebuild as long as that function still has an instruction there.

/**
 * @typedef {{ id: number, kind: 'line', line: number, enabled: boolean }} LineBreakpoint
 * @typedef {{ id: number, kind: 'pc', fn: string | null, offset: number, pc: number, enabled: boolean }} PcBreakpoint
 * @typedef {LineBreakpoint | PcBreakpoint} Breakpoint
 */

export class BreakpointList {
  constructor() {
    /** @type {Breakpoint[]} */
    this.items = []
    this.nextId = 1
    /** Bumped on every change, so views know when to redraw. */
    this.version = 0
  }

  /** @param {number} line */
  lineBreakpoint(line) {
    return /** @type {LineBreakpoint | undefined} */ (this.items.find((b) => b.kind === 'line' && b.line === line))
  }

  /**
   * Set or clear a breakpoint on a source line. A line with no code moves to the next
   * line that has some (in the same function).
   * @param {number} line
   * @param {import('./program.js').Program | null} program  null: take the line as it is
   * @returns {{ ok: true, added: boolean, line: number } | { ok: false, error: string }}
   */
  toggleLine(line, program) {
    const existing = this.lineBreakpoint(line)
    if (existing) {
      this.remove(existing.id)
      return { ok: true, added: false, line }
    }
    let target = line
    if (program) {
      const found = program.breakableLine(line)
      if (found === null) return { ok: false, error: `Line ${line} has no code to stop on.` }
      target = found
      const there = this.lineBreakpoint(target)
      if (there) {
        this.remove(there.id)
        return { ok: true, added: false, line: target }
      }
    }
    this.items.push({ id: this.nextId++, kind: 'line', line: target, enabled: true })
    this.#sort()
    this.version++
    return { ok: true, added: true, line: target }
  }

  /**
   * Set or clear a breakpoint on one instruction.
   * @param {number} pc
   * @param {import('./program.js').Program} program
   * @returns {{ ok: true, added: boolean } | { ok: false, error: string }}
   */
  togglePc(pc, program) {
    const existing = this.items.find((b) => b.kind === 'pc' && b.pc === pc)
    if (existing) {
      this.remove(existing.id)
      return { ok: true, added: false }
    }
    if (!program.isInstructionStart(pc)) return { ok: false, error: `No instruction starts at ${pc}.` }
    const fn = program.functionAt(pc)
    this.items.push({ id: this.nextId++, kind: 'pc', fn: fn ? fn.name : null, offset: fn ? pc - fn.addr : pc, pc, enabled: true })
    this.#sort()
    this.version++
    return { ok: true, added: true }
  }

  /** @param {number} id */
  remove(id) {
    const before = this.items.length
    this.items = this.items.filter((b) => b.id !== id)
    if (this.items.length !== before) this.version++
  }

  /** @param {number} id @param {boolean} enabled */
  setEnabled(id, enabled) {
    const b = this.items.find((x) => x.id === id)
    if (b && b.enabled !== enabled) {
      b.enabled = enabled
      this.version++
    }
  }

  clear() {
    if (this.items.length === 0) return
    this.items = []
    this.version++
  }

  /**
   * The code addresses the breakpoints stop at in this build.
   * @param {import('./program.js').Program | null} program
   * @param {(line: number) => number | null} [mapLine]  the build's line for a line of the
   *   code as it is now (when the code was edited since that build); default: the same line
   * @returns {{ pcs: Set<number>, at: Map<number, Breakpoint[]>, places: Map<number, number[]>, lines: Map<number, Breakpoint> }}
   *   `pcs`: enabled addresses; `at`: every breakpoint by address (enabled or not);
   *   `places`: the addresses of each breakpoint (empty: it stops nowhere in this build);
   *   `lines`: line breakpoints by their line in the build
   */
  resolve(program, mapLine = (line) => line) {
    const pcs = new Set()
    const at = new Map()
    const places = new Map()
    const lines = new Map()
    for (const b of this.items) {
      let list = []
      if (b.kind === 'line') {
        const line = mapLine(b.line)
        if (line !== null) {
          lines.set(line, b)
          if (program) list = program.breakpointPcs(line)
        }
      } else if (program) {
        const fn = b.fn === null ? null : program.byName.get(b.fn)
        const pc = b.fn === null ? b.offset : fn ? fn.addr + b.offset : -1
        if (pc >= 0 && (!fn || pc < fn.end) && program.isInstructionStart(pc)) {
          list = [pc]
          b.pc = pc
        }
      }
      places.set(b.id, list)
      for (const pc of list) {
        if (b.enabled) pcs.add(pc)
        const here = at.get(pc) ?? []
        here.push(b)
        at.set(pc, here)
      }
    }
    return { pcs, at, places, lines }
  }

  /**
   * Move line breakpoints with an edit of the code: lines below the change shift with
   * it; a breakpoint on a line that was deleted goes away.
   * @param {string} before code text before the edit
   * @param {string} after  code text after it
   * @returns {boolean} true if anything moved or went away
   */
  followEdit(before, after) {
    const map = lineMapping(before, after)
    let changed = false
    const kept = []
    for (const b of this.items) {
      if (b.kind !== 'line') {
        kept.push(b)
        continue
      }
      const line = map(b.line)
      if (line === null) {
        changed = true
        continue
      }
      if (line !== b.line) changed = true
      b.line = line
      if (!kept.some((k) => k.kind === 'line' && k.line === line)) kept.push(b)
      else changed = true
    }
    if (changed) {
      this.items = kept
      this.#sort()
      this.version++
    }
    return changed
  }

  /** Plain data for storage. */
  toJSON() {
    return this.items.map((b) => (b.kind === 'line' ? { kind: 'line', line: b.line, enabled: b.enabled } : { kind: 'pc', fn: b.fn, offset: b.offset, enabled: b.enabled }))
  }

  /**
   * @param {any} data what toJSON gave
   * @returns {BreakpointList}
   */
  static fromJSON(data) {
    const list = new BreakpointList()
    if (!Array.isArray(data)) return list
    for (const d of data) {
      if (d?.kind === 'line' && Number.isInteger(d.line) && d.line >= 1 && !list.lineBreakpoint(d.line)) {
        list.items.push({ id: list.nextId++, kind: 'line', line: d.line, enabled: d.enabled !== false })
      } else if (d?.kind === 'pc' && Number.isInteger(d.offset) && d.offset >= 0 && (d.fn === null || typeof d.fn === 'string')) {
        list.items.push({ id: list.nextId++, kind: 'pc', fn: d.fn, offset: d.offset, pc: -1, enabled: d.enabled !== false })
      }
    }
    list.#sort()
    return list
  }

  #sort() {
    this.items.sort((a, b) => (a.kind === b.kind ? (a.kind === 'line' ? a.line - b.line : a.offset - b.offset) : a.kind === 'line' ? -1 : 1))
  }
}

/**
 * How the lines of a text moved in an edit: the lines before the first difference and
 * after the last stay with their text; lines inside the changed stretch keep their
 * place while the new stretch is long enough, and are gone otherwise.
 * @param {string} before
 * @param {string} after
 * @returns {(line: number) => number | null}  old 1-based line → new line, or null
 */
export function lineMapping(before, after) {
  if (before === after) return (line) => line
  const a = before.split('\n')
  const b = after.split('\n')
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  const newMid = b.length - head - tail
  return (line) => {
    if (line <= head) return line
    if (line > a.length - tail) return line + (b.length - a.length)
    const offset = line - head - 1
    return offset < newMid ? head + 1 + offset : null
  }
}
