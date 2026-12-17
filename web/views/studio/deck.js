// The tool deck: which studio tools exist, and the lifecycle each one is given.
// Contract: docs/spec/08-web.md §5 ("Tools") and docs/studio-tools.md.
//
// No DOM here. The deck is told how to load a tool's module and is handed a small
// `view` object that makes, shows and fills the elements, so the whole lifecycle —
// lazy loading, activate/deactivate on tab changes, unmount on leaving, and a tool
// that throws at any point — is tested in Node (tests/unit/web/studio/deck.test.js).
//
//   const deck = new ToolDeck({ tools: TOOLS, load: (id) => import(`../tools/${id}.js`), ctx, view })
//   await deck.show('sprites')              // load + mount on first use, then activate
//   await deck.reveal('code', { line: 12 }) // show it, then handle.reveal(target)
//   deck.destroy()                          // deactivate the current tool, unmount all

/**
 * The five tools, in tab order. `sections` are the workspace sections a tool edits:
 * the studio uses them to send a cart error to the tool that can fix it.
 */
export const TOOLS = Object.freeze([
  Object.freeze({ id: 'code', label: 'Code', icon: 'code', sections: Object.freeze(['code']) }),
  Object.freeze({ id: 'sprites', label: 'Sprites', icon: 'sprites', sections: Object.freeze(['sprites', 'flags']) }),
  Object.freeze({ id: 'map', label: 'Map', icon: 'map', sections: Object.freeze(['map']) }),
  Object.freeze({ id: 'sound', label: 'Sound', icon: 'sound', sections: Object.freeze(['audio']) }),
  Object.freeze({ id: 'debug', label: 'Debug', icon: 'debug', sections: Object.freeze([]) }),
])

/** The tool the studio opens on when nothing else is remembered. */
export const DEFAULT_TOOL = 'code'

/**
 * Is this the id of a studio tool?
 * @param {unknown} id
 * @returns {boolean}
 */
export function isToolId(id) {
  return TOOLS.some((tool) => tool.id === id)
}

/**
 * The tool that edits a part of the cart, by workspace section ('sprites', 'audio' …)
 * or by the section names of the cart text ('instruments', 'patterns', 'order',
 * 'songs'). Null for the header and for anything unknown.
 * @param {string | null | undefined} section
 * @returns {string | null}
 */
export function toolForSection(section) {
  if (typeof section !== 'string') return null
  if (['instruments', 'patterns', 'order', 'songs'].includes(section)) return 'sound'
  return TOOLS.find((tool) => tool.sections.includes(section))?.id ?? null
}

/**
 * @typedef {{ unmount?: () => void, activate?: () => void, deactivate?: () => void, reveal?: (target: any) => any }} ToolHandle
 *
 * @typedef {'idle' | 'loading' | 'ready' | 'failed'} ToolState
 *   idle: never shown; loading: its module is being fetched or `mount` is running;
 *   ready: mounted; failed: loading or mounting threw (the tool area shows the error)
 *
 * @typedef {'load' | 'mount' | 'activate' | 'deactivate' | 'reveal' | 'unmount'} ToolPhase
 *
 * @typedef {object} ToolFailure
 * @property {string} id
 * @property {string} label
 * @property {ToolPhase} phase  where it went wrong
 * @property {unknown} error
 * @property {string} message  one sentence for a person
 *
 * @typedef {object} DeckView  the DOM side of the deck (fakes in tests)
 * @property {(tool: { id: string, label: string, icon: string }) => any} createHost  make the
 *   element a tool is mounted in; it starts hidden
 * @property {(host: any, visible: boolean) => void} setVisible
 * @property {(host: any, tool: { id: string, label: string }) => void} showLoading  fill the host
 *   with a "loading" indicator
 * @property {(host: any) => void} clear  empty the host (before mount, and after a failure)
 * @property {(host: any, failure: ToolFailure) => void} showFailure  fill the host with the
 *   error and a way to try again
 */

/** Text of an error, whatever was thrown. */
function reason(error) {
  if (error instanceof Error) return error.message || error.name
  return typeof error === 'string' ? error : String(error)
}

const PHASE_TEXT = {
  load: 'could not be loaded',
  mount: 'did not start',
  activate: 'had a problem when it was shown',
  deactivate: 'had a problem when it was put away',
  reveal: 'could not go to that place',
  unmount: 'had a problem while closing',
}

export class ToolDeck {
  #tools
  #load
  #ctx
  #view
  #onFailure
  #onState
  /** @type {Map<string, { tool: any, host: any, state: ToolState, module: any, loading: Promise<any> | null, handle: ToolHandle | null, shown: boolean, failure: ToolFailure | null, mounting: Promise<ToolHandle | null> | null }>} */
  #slots = new Map()
  /** @type {string | null} */
  #active = null
  #destroyed = false

  /**
   * @param {object} o
   * @param {readonly { id: string, label: string, icon: string }[]} [o.tools]  default: TOOLS
   * @param {(id: string) => Promise<{ mount: Function }>} o.load  fetch a tool's module
   * @param {object} o.ctx  what every tool's `mount` receives as its second argument
   * @param {DeckView} o.view
   * @param {(failure: ToolFailure) => void} [o.onFailure]  told about every failure, also
   *   the ones the tool area cannot show (activate, deactivate, reveal, unmount)
   * @param {(id: string, state: ToolState) => void} [o.onState]
   */
  constructor({ tools = TOOLS, load, ctx, view, onFailure, onState }) {
    if (typeof load !== 'function') throw new TypeError('ToolDeck: load must be a function (id) => Promise<module>')
    this.#tools = tools
    this.#load = load
    this.#ctx = ctx
    this.#view = view
    this.#onFailure = onFailure ?? (() => {})
    this.#onState = onState ?? (() => {})
  }

  /** The id of the tool being shown, or null before the first `show`. */
  get active() {
    return this.#active
  }

  /**
   * @param {string} id
   * @returns {ToolState}
   */
  state(id) {
    return this.#slots.get(id)?.state ?? 'idle'
  }

  /**
   * The handle a mounted tool returned from `mount`, or null.
   * @param {string} id
   * @returns {ToolHandle | null}
   */
  handle(id) {
    return this.#slots.get(id)?.handle ?? null
  }

  /**
   * The element a tool is (or will be) mounted in, or null before it was first shown.
   * @param {string} id
   */
  host(id) {
    return this.#slots.get(id)?.host ?? null
  }

  /** What went wrong with a tool that is `failed`, or null. */
  failure(id) {
    return this.#slots.get(id)?.failure ?? null
  }

  /**
   * Show a tool: the tool shown before is deactivated and hidden; this one is loaded
   * and mounted if it never was, made visible, and activated.
   *
   * Resolves with the tool's handle, or null when the tool failed, the deck was
   * destroyed meanwhile, or another tool was shown before this one was ready (it is
   * then mounted the next time it is shown). Never rejects.
   *
   * @param {string} id
   * @returns {Promise<ToolHandle | null>}
   */
  async show(id) {
    const tool = this.#tools.find((t) => t.id === id)
    if (!tool || this.#destroyed) return null
    const slot = this.#slot(tool)

    if (this.#active !== id) {
      const previous = this.#active ? this.#slots.get(this.#active) : null
      this.#active = id
      if (previous) {
        this.#deactivate(previous)
        this.#view.setVisible(previous.host, false)
      }
    }
    this.#view.setVisible(slot.host, true)

    if (slot.state === 'ready') {
      this.#activate(slot)
      return slot.handle
    }
    if (slot.state === 'failed') return null

    // Not mounted yet: fetch the module (once), then mount while the tab is still shown.
    if (slot.module === null) {
      this.#setState(slot, 'loading')
      this.#view.showLoading(slot.host, tool)
      if (slot.loading === null) {
        slot.loading = Promise.resolve()
          .then(() => this.#load(id))
          .then((module) => {
            if (!module || typeof module.mount !== 'function') {
              throw new Error(`web/tools/${id}.js does not export mount(el, ctx).`)
            }
            return module
          })
      }
      try {
        slot.module = await slot.loading
      } catch (error) {
        slot.loading = null
        if (!this.#destroyed) this.#fail(slot, 'load', error)
        return null
      }
      if (this.#destroyed) return null
      // Another call got here first and is mounting (or has mounted) the tool.
      if (slot.state === 'ready') return this.#active === id ? slot.handle : null
      if (slot.state === 'failed') return null
    }
    if (this.#active !== id) {
      // The user moved on while the module was loading. Mount it when it is next shown:
      // a tool is always mounted into a visible, laid-out element.
      this.#setState(slot, 'idle')
      return null
    }
    return this.#mounting(slot)
  }

  /**
   * Show a tool and ask it to go to a place: `handle.reveal(target)` is called after
   * `activate()`. What `target` holds is between the caller and the tool
   * (docs/studio-tools.md lists the shapes in use). A tool without `reveal` is just shown.
   *
   * @param {string} id
   * @param {any} target
   * @returns {Promise<boolean>} true when the tool has a `reveal` and it did not throw
   */
  async reveal(id, target) {
    const handle = await this.show(id)
    const slot = this.#slots.get(id)
    if (!handle || !slot || this.#active !== id || typeof handle.reveal !== 'function') return false
    try {
      await handle.reveal(target)
      return true
    } catch (error) {
      this.#report(slot, 'reveal', error)
      return false
    }
  }

  /**
   * Try again with a tool that failed to load or to start.
   * @param {string} id
   * @returns {Promise<ToolHandle | null>}
   */
  retry(id) {
    const slot = this.#slots.get(id)
    if (slot && slot.state === 'failed') {
      slot.failure = null
      slot.state = 'idle'
      this.#view.clear(slot.host)
      this.#onState(id, 'idle')
    }
    return this.show(id)
  }

  /**
   * Leave the studio: the tool being shown is deactivated, then every mounted tool is
   * unmounted. A tool whose `mount` is still running is unmounted as soon as it returns.
   */
  destroy() {
    if (this.#destroyed) return
    this.#destroyed = true
    const active = this.#active ? this.#slots.get(this.#active) : null
    if (active) this.#deactivate(active)
    this.#active = null
    for (const slot of this.#slots.values()) this.#unmount(slot)
  }

  // --- internals -----------------------------------------------------------

  #slot(tool) {
    let slot = this.#slots.get(tool.id)
    if (!slot) {
      slot = { tool, host: this.#view.createHost(tool), state: 'idle', module: null, loading: null, handle: null, shown: false, failure: null, mounting: null }
      this.#slots.set(tool.id, slot)
    }
    return slot
  }

  /** Mount once, however many `show` calls are waiting for it. */
  #mounting(slot) {
    if (slot.mounting === null) {
      slot.mounting = this.#mount(slot).finally(() => {
        slot.mounting = null
      })
    }
    return slot.mounting
  }

  async #mount(slot) {
    const { tool } = slot
    this.#setState(slot, 'loading')
    this.#view.clear(slot.host)
    let handle
    try {
      handle = await slot.module.mount(slot.host, this.#ctx)
    } catch (error) {
      if (!this.#destroyed) this.#fail(slot, 'mount', error)
      return null
    }
    if (handle === null || handle === undefined) handle = {}
    if (typeof handle !== 'object') {
      if (!this.#destroyed) {
        this.#fail(slot, 'mount', new Error(`mount() of web/tools/${tool.id}.js must return { unmount(), activate?(), deactivate?() }, but it returned a ${typeof handle}.`))
      }
      return null
    }
    slot.handle = handle
    if (this.#destroyed) {
      // The studio was left while an async mount was running.
      this.#unmount(slot)
      return null
    }
    this.#setState(slot, 'ready')
    if (this.#active !== tool.id) return null
    this.#activate(slot)
    return handle
  }

  #activate(slot) {
    if (slot.shown || !slot.handle) return
    slot.shown = true
    if (typeof slot.handle.activate !== 'function') return
    try {
      slot.handle.activate()
    } catch (error) {
      this.#report(slot, 'activate', error)
    }
  }

  #deactivate(slot) {
    if (!slot.shown || !slot.handle) return
    slot.shown = false
    if (typeof slot.handle.deactivate !== 'function') return
    try {
      slot.handle.deactivate()
    } catch (error) {
      this.#report(slot, 'deactivate', error)
    }
  }

  #unmount(slot) {
    const handle = slot.handle
    slot.handle = null
    slot.shown = false
    if (!handle) return
    slot.state = 'idle'
    if (typeof handle.unmount !== 'function') return
    try {
      handle.unmount()
    } catch (error) {
      this.#report(slot, 'unmount', error)
    }
  }

  #setState(slot, state) {
    if (slot.state === state) return
    slot.state = state
    this.#onState(slot.tool.id, state)
  }

  /** A failure the tool area shows in place of the tool. */
  #fail(slot, phase, error) {
    const failure = this.#failure(slot, phase, error)
    slot.failure = failure
    slot.handle = null
    slot.shown = false
    this.#view.clear(slot.host)
    this.#view.showFailure(slot.host, failure)
    this.#setState(slot, 'failed')
    try {
      this.#onFailure(failure)
    } catch {
      // Reporting must never be the thing that breaks the studio.
    }
  }

  /** A failure of a tool that stays mounted. */
  #report(slot, phase, error) {
    try {
      this.#onFailure(this.#failure(slot, phase, error))
    } catch {
      // Reporting must never be the thing that breaks the studio.
    }
  }

  /** @returns {ToolFailure} */
  #failure(slot, phase, error) {
    const { id, label } = slot.tool
    return { id, label, phase, error, message: `The ${label} tool ${PHASE_TEXT[phase]}: ${reason(error)}` }
  }
}
