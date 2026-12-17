// Bounded histories: the per-frame CPU graph and the trace log. No DOM.

/**
 * A fixed-size ring of numbers (cycles per frame for the CPU graph).
 */
export class Ring {
  /** @param {number} capacity */
  constructor(capacity) {
    this.capacity = capacity
    this.values = new Float64Array(capacity)
    this.flags = new Uint8Array(capacity)
    this.start = 0
    this.length = 0
  }

  /**
   * @param {number} value
   * @param {number} [flag]  a small mark kept with the value (1 = the frame was late)
   */
  push(value, flag = 0) {
    const at = (this.start + this.length) % this.capacity
    this.values[at] = value
    this.flags[at] = flag
    if (this.length < this.capacity) this.length++
    else this.start = (this.start + 1) % this.capacity
  }

  /** The i-th oldest value. @param {number} i */
  at(i) {
    return this.values[(this.start + i) % this.capacity]
  }

  /** @param {number} i */
  flagAt(i) {
    return this.flags[(this.start + i) % this.capacity]
  }

  /** The newest value, or 0. */
  last() {
    return this.length === 0 ? 0 : this.at(this.length - 1)
  }

  /** Largest and mean of what is kept. */
  summary() {
    let max = 0
    let sum = 0
    for (let i = 0; i < this.length; i++) {
      const v = this.at(i)
      if (v > max) max = v
      sum += v
    }
    return { max, mean: this.length ? sum / this.length : 0, count: this.length }
  }

  clear() {
    this.start = 0
    this.length = 0
  }
}

/**
 * The trace log: the most recent `limit` lines, with a count of what fell off the top.
 */
export class TraceLog {
  /** @param {number} [limit] */
  constructor(limit = 2000) {
    this.limit = limit
    /** @type {{ text: string, kind: 'trace' | 'note', n: number }[]} */
    this.lines = []
    /** Lines dropped because the log was full. */
    this.dropped = 0
    /** Running number of the next line (stable across drops, for keys). */
    this.next = 1
    /** Changes since the view last drew (cheap "is it dirty"). */
    this.version = 0
  }

  /**
   * @param {string} text
   * @param {'trace' | 'note'} [kind]  'note' is the debugger's own line (a boot, a clear)
   */
  add(text, kind = 'trace') {
    this.lines.push({ text: String(text), kind, n: this.next++ })
    if (this.lines.length > this.limit) {
      // Drop in chunks so a flood costs one splice per chunk, not one per line.
      const extra = this.lines.length - this.limit + Math.max(1, this.limit >> 4)
      this.lines.splice(0, extra)
      this.dropped += extra
    }
    this.version++
  }

  clear() {
    this.lines = []
    this.dropped = 0
    this.version++
  }

  /** Everything kept, as text (for copying). */
  text() {
    return this.lines.map((l) => (l.kind === 'note' ? `-- ${l.text} --` : l.text)).join('\n')
  }
}
