// Stand-ins for the parts of a page the runtime touches, for tests under Node.

/** A Web Audio context that records what is scheduled on it instead of playing it. */
export class FakeAudioContext {
  constructor({ sampleRate = 48000, state = 'running' } = {}) {
    this.sampleRate = sampleRate
    this.state = state
    this.currentTime = 0
    this.destination = { name: 'destination' }
    /** Every source.start(): { when, frames, end, samples, buffer, into }. */
    this.started = []
    this.buffersCreated = 0
    this.gains = []
    this.resumeCalls = 0
    /** Set to make the next calls fail. */
    this.failStart = false
    this.rejectResume = false
  }

  createGain() {
    const node = {
      gain: { value: 1 },
      connectedTo: null,
      connect(to) {
        node.connectedTo = to
      },
      disconnect() {
        node.connectedTo = null
      },
    }
    this.gains.push(node)
    return node
  }

  createBuffer(channels, frames, sampleRate) {
    this.buffersCreated++
    const data = new Float32Array(frames)
    return {
      numberOfChannels: channels,
      length: frames,
      sampleRate,
      data,
      copyToChannel(source, channel) {
        if (channel !== 0) throw new Error('fake: mono only')
        if (source.length !== frames) throw new Error(`fake: ${source.length} samples into a buffer of ${frames}`)
        data.set(source)
      },
    }
  }

  createBufferSource() {
    const ctx = this
    const source = {
      buffer: null,
      into: null,
      connect(node) {
        source.into = node
      },
      start(when) {
        if (ctx.failStart) throw new DOMException('fake failure', 'InvalidStateError')
        ctx.started.push({
          when,
          frames: source.buffer.length,
          end: when + source.buffer.length / ctx.sampleRate,
          samples: source.buffer.data.slice(),
          buffer: source.buffer,
          into: source.into,
          at: ctx.currentTime,
        })
      },
    }
    return source
  }

  resume() {
    this.resumeCalls++
    if (this.rejectResume) return Promise.reject(new DOMException('not allowed', 'NotAllowedError'))
    this.state = 'running'
    return Promise.resolve()
  }
}

/** A canvas that remembers the last image put on it. */
export function fakeCanvas() {
  const canvas = {
    width: 300,
    height: 150,
    tabIndex: -1,
    puts: 0,
    /** RGBA bytes of the last putImageData, or null. */
    shown: null,
    attributes: new Set(),
    hasAttribute: (name) => canvas.attributes.has(name),
    _target: new EventTarget(),
    addEventListener: (...a) => canvas._target.addEventListener(...a),
    removeEventListener: (...a) => canvas._target.removeEventListener(...a),
    dispatchEvent: (e) => canvas._target.dispatchEvent(e),
    getContext(kind) {
      if (kind !== '2d') return null
      return {
        createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
        putImageData(image) {
          canvas.puts++
          canvas.shown = image.data.slice()
        },
      }
    },
  }
  return canvas
}

/**
 * A page: a clock, an animation-frame queue, a document and a window. `frame(dt)`
 * moves the clock on and delivers one animation frame; `frames(n)` delivers n at 60 Hz.
 */
export function fakeHost() {
  const doc = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
    hidden: false,
    createElement: (tag) => {
      if (tag !== 'canvas') throw new Error(`fake document: no <${tag}>`)
      return fakeCanvas()
    },
  })
  const win = new EventTarget()
  let nextId = 1
  /** @type {Map<number, (t: number) => void>} */
  const pending = new Map()
  const host = {
    time: 1000,
    now: () => host.time,
    requestFrame(callback) {
      const id = nextId++
      pending.set(id, callback)
      return id
    },
    cancelFrame(id) {
      pending.delete(id)
    },
    document: doc,
    window: win,
    navigator: null,
    /** Animation frames waiting to be delivered. */
    get pending() {
      return pending.size
    },
    /** Audio contexts whose clocks run with this page's clock. */
    audioContexts: [],
    /** Deliver one animation frame `dt` ms after the previous one. */
    frame(dt = 1000 / 60) {
      host.time += dt
      for (const ctx of host.audioContexts) ctx.currentTime += dt / 1000
      const callbacks = [...pending.values()]
      pending.clear()
      for (const callback of callbacks) callback(host.time)
      return callbacks.length
    },
    frames(n, dt = 1000 / 60) {
      for (let i = 0; i < n; i++) host.frame(dt)
    },
    setHidden(hidden) {
      doc.hidden = hidden
      doc.visibilityState = hidden ? 'hidden' : 'visible'
      doc.dispatchEvent(new Event('visibilitychange'))
    },
  }
  return host
}

/** A Storage-like object backed by a Map, counting writes. */
export function fakeStore() {
  const map = new Map()
  const store = {
    map,
    writes: 0,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      store.writes++
      map.set(k, String(v))
    },
    removeItem: (k) => void map.delete(k),
  }
  return store
}

/** Cart text around a Wick program. */
export function cartText(code, title = 'Test') {
  return `lantern cart v1\ntitle: ${title}\n\n== code ==\n${code}\n`
}
