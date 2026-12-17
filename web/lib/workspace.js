// The workspace: the one cart being edited, with undo/redo, a cached build and the
// events the studio's tools use to stay in sync. Contract: docs/spec/08-web.md §5.
//
// No DOM: this module runs unchanged in Node (EventTarget and CustomEvent exist there),
// which is how tests/unit/web/workspace/ tests it.
//
//   const ws = new Workspace()                  // starts on the "New cart" starter
//   ws.load(text, { slug: 'glow-worm' })        // text or a cart object; throws CartLoadError
//   ws.edit('sprites', 'Pencil', (cart) => { cart.sprites[0] = 0x66 }, { merge: true })
//   ws.breakMerge()                             // on pointer-up: the next stroke is a new step
//   ws.undo(); ws.redo()
//   const result = ws.build()                   // buildCart's result, cached until the next change
//   ws.addEventListener('change', (e) => e.detail.section /* 'sprites' */)

import { parseCart, serializeCart, validateCart } from '../../src/cart/text.js'
import { buildCart } from '../../src/cart/build.js'
import {
  SECTIONS,
  BYTE_SECTIONS,
  isSection,
  isByteSection,
  writeSection,
  diffSection,
  patchValue,
  patchCart,
  cloneCart,
} from './workspace/sections.js'
import { newCartText } from './workspace/starter.js'

export { SECTIONS } from './workspace/sections.js'
export { newCartText, titleFromName, NEW_CART_TITLE } from './workspace/starter.js'
export {
  DRAFT_KEY,
  draftOf,
  applyDraft,
  saveDraft,
  restoreDraft,
  clearDraft,
  hasDraft,
  draftStore,
} from './workspace/draft.js'

/** How many undo steps a workspace keeps unless told otherwise. */
export const HISTORY_LIMIT = 200

/** How long (ms) after the previous merged edit a `{ merge: true }` edit still joins its step. */
export const MERGE_WINDOW_MS = 1000

/**
 * @typedef {import('./workspace/sections.js').Section} Section
 * @typedef {import('./workspace/sections.js').Patch} Patch
 * @typedef {{ line: number, section: string, message: string }} CartProblem
 * @typedef {{ label: string, patches: Patch[], time: number }} Step
 * @typedef {{ section: Section, label: string, kind: 'edit' | 'undo' | 'redo', sections: Section[] }} ChangeDetail
 */

/** Thrown by `Workspace.load` for text or an object that is not a loadable cart. */
export class CartLoadError extends Error {
  /** @param {CartProblem[]} errors what is wrong, in file order (06-cart.md) */
  constructor(errors) {
    const shown = errors.slice(0, 3).map((e) => (e.line > 0 ? `line ${e.line}: ${e.message}` : e.message))
    const more = errors.length > shown.length ? ` (and ${errors.length - shown.length} more)` : ''
    super(`This is not a cart Lantern can load. ${shown.join('; ')}${more}`)
    this.name = 'CartLoadError'
    /** @type {CartProblem[]} */
    this.errors = errors
  }
}

/** Thrown by `Workspace.edit` when an edit would leave the cart in a state that cannot be saved. */
export class WorkspaceEditError extends Error {
  /**
   * @param {string} label the edit's label
   * @param {{ section: string, message: string }[]} problems
   */
  constructor(label, problems) {
    super(
      `The edit "${label}" was undone because it left the cart in a state that cannot be saved: ` +
        problems.map((p) => `[${p.section}] ${p.message}`).join('; ')
    )
    this.name = 'WorkspaceEditError'
    this.problems = problems
  }
}

const GUARD_SIZE = Object.values(BYTE_SECTIONS).reduce((a, b) => a + b, 0)

export class Workspace extends EventTarget {
  /** @type {any} the cart object */
  #cart
  /** @type {string | null} */
  #slug = null
  /** @type {Step[]} */
  #undo = []
  /** @type {Step[]} */
  #redo = []
  /** Length of the undo stack at which the cart equals what was loaded; −1 when that state is gone. */
  #cleanAt = 0
  /** True while the top undo step still accepts `{ merge: true }` edits. */
  #mergeOpen = false
  #editing = false
  #revision = 0
  /** @type {string | null} */
  #text = null
  /** @type {{ revision: number, key: string, result: any } | null} */
  #built = null
  #historyLimit
  #mergeWindow
  #now
  // Scratch copy of the four byte sections, taken before each edit to find what changed.
  #guard = new Uint8Array(GUARD_SIZE)
  /** @type {Record<string, Uint8Array>} */
  #guardOf = {}

  /**
   * @param {object} [opts]
   * @param {string | object} [opts.cart]  cart text or cart object to start on; default: the starter cart
   * @param {string | null} [opts.slug]  library slug of `opts.cart`
   * @param {number} [opts.historyLimit]  undo steps kept (default 200); the oldest are dropped
   * @param {number} [opts.mergeWindow]  ms within which `{ merge: true }` edits join one step (default 1000)
   * @param {() => number} [opts.now]  clock in ms, for tests (default `Date.now`)
   */
  constructor(opts = {}) {
    super()
    const limit = opts.historyLimit ?? HISTORY_LIMIT
    if (!Number.isInteger(limit) || limit < 1) {
      throw new RangeError(`Workspace: historyLimit must be a whole number ≥ 1 (got ${limit})`)
    }
    this.#historyLimit = limit
    this.#mergeWindow = opts.mergeWindow ?? MERGE_WINDOW_MS
    this.#now = opts.now ?? (() => Date.now())
    let at = 0
    for (const [name, size] of Object.entries(BYTE_SECTIONS)) {
      this.#guardOf[name] = this.#guard.subarray(at, at + size)
      at += size
    }
    this.#cart = readCart(opts.cart ?? newCartText()).cart
    this.#slug = opts.slug ?? null
  }

  /**
   * The cart object (06-cart.md §2). Read it freely; change it only inside `edit()`.
   * The object and its `sprites`, `flags`, `map`, `audio` and `meta` members keep their
   * identity until the next `load()`, so a tool may hold on to them between events.
   */
  get cart() {
    return this.#cart
  }

  /** Library slug the cart came from, or null. */
  get slug() {
    return this.#slug
  }

  /** True when the cart differs from what was loaded (undoing back to it clears this). */
  get dirty() {
    return this.#cleanAt !== this.#undo.length
  }

  get canUndo() {
    return this.#undo.length > 0
  }

  get canRedo() {
    return this.#redo.length > 0
  }

  /** Label of the step `undo()` would take back, or null. */
  get undoLabel() {
    return this.#undo.length > 0 ? this.#undo[this.#undo.length - 1].label : null
  }

  /** Label of the step `redo()` would apply, or null. */
  get redoLabel() {
    return this.#redo.length > 0 ? this.#redo[this.#redo.length - 1].label : null
  }

  /** A counter that goes up on every load, edit, undo and redo; handy as a cache key. */
  get revision() {
    return this.#revision
  }

  /**
   * Replace the cart. Clears the undo history and emits 'load' (detail: `{ slug }`).
   * The workspace keeps its own copy, so the caller's object is never changed.
   *
   * @param {string | object} cartOrText  the text of a `.lantern` file, or a cart object
   * @param {{ slug?: string | null, dirty?: boolean }} [opts]  `dirty: true` marks the cart as
   *   already edited (used when restoring a draft)
   * @returns {{ warnings: CartProblem[] }}  things in the text that are allowed but look like mistakes
   * @throws {CartLoadError} when it does not parse; the workspace is left as it was
   */
  load(cartOrText, opts = {}) {
    this.#assertNotEditing('load')
    const { cart, warnings } = readCart(cartOrText)
    this.#cart = cart
    this.#slug = opts?.slug ?? null
    this.#undo = []
    this.#redo = []
    this.#cleanAt = opts?.dirty ? -1 : 0
    this.#mergeOpen = false
    this.#invalidate()
    this.dispatchEvent(new CustomEvent('load', { detail: { slug: this.#slug } }))
    return { warnings }
  }

  /**
   * Replace the cart with a fresh starter cart ("New cart").
   * @param {{ title?: string, author?: string }} [opts]
   */
  loadNew(opts = {}) {
    this.load(newCartText(opts))
  }

  /**
   * Change the cart and record one undo step.
   *
   * `fn(cart)` changes the cart synchronously. `section` says what it changes; the
   * step is labelled `label` (shown as "Undo <label>"). Afterwards 'change' is emitted
   * with detail `{ section, label, kind: 'edit', sections }`.
   *
   * - If `fn` changes nothing, no step is recorded and nothing is emitted.
   * - If `fn` throws, the cart is put back as it was and the error is rethrown.
   * - The history stores only the bytes or characters that changed. A change `fn`
   *   makes outside the named section is still caught and undone with the step, and
   *   'change' is emitted once per section that changed.
   * - An edit that makes the cart impossible to save (a non-string header value, sound
   *   bytes the cart text cannot hold, a member of the wrong type or size) is put back
   *   and a WorkspaceEditError is thrown.
   * - `{ merge: true }` joins this edit to the previous step when that step has the
   *   same label, was itself made with `merge`, nothing else happened in between, and
   *   it was touched less than the merge window (1 s) ago. Call `breakMerge()` at the
   *   end of a gesture (pointer-up, blur) so the next one starts a new step.
   *
   * @param {Section | Section[]} section
   * @param {string} label
   * @param {(cart: any) => void} fn
   * @param {{ merge?: boolean }} [opts]
   * @returns {boolean} true if the cart changed
   */
  edit(section, label, fn, opts = {}) {
    const named = sectionList(section)
    if (typeof label !== 'string') throw new TypeError(`Workspace.edit: label must be a string (got ${typeof label})`)
    if (typeof fn !== 'function') throw new TypeError('Workspace.edit: the third argument must be a function (cart) => { … }')
    this.#assertNotEditing('edit')

    const cart = this.#cart
    const before = this.#capture()
    this.#editing = true
    let returned
    try {
      returned = fn(cart)
    } catch (error) {
      this.#rollback(before)
      throw error
    } finally {
      this.#editing = false
    }
    if (returned !== null && typeof returned === 'object' && typeof returned.then === 'function') {
      this.#rollback(before)
      throw new TypeError(
        `Workspace.edit("${label}"): the edit function must be synchronous; it returned a promise. ` +
          'Do the waiting first, then call edit() with a plain function.'
      )
    }

    const shape = this.#settle(before)
    if (shape.length > 0) {
      this.#rollback(before)
      throw new WorkspaceEditError(label, shape)
    }

    /** @type {Patch[]} */
    const patches = []
    for (const name of [...named, ...SECTIONS.filter((s) => !named.includes(s))]) {
      const patch = diffSection(name, this.#beforeValue(before, name), this.#currentValue(name))
      if (patch) patches.push(patch)
    }
    if (patches.length === 0) return false

    if (patches.some((p) => p.section === 'meta' || p.section === 'audio')) {
      // A section line typed into the code is the author's to fix, and build() reports it.
      const problems = validateCart(cart).filter((p) => p.section !== 'code')
      if (problems.length > 0) {
        this.#rollback(before)
        throw new WorkspaceEditError(label, problems)
      }
    }

    const now = this.#now()
    const top = this.#undo[this.#undo.length - 1]
    const merge = opts?.merge === true
    if (merge && this.#mergeOpen && top && top.label === label && now - top.time <= this.#mergeWindow) {
      this.#mergeInto(top, patches, before, now)
    } else {
      this.#push({ label, patches, time: now })
      this.#mergeOpen = merge
    }
    this.#changed(patches.map((p) => p.section), label, 'edit')
    return true
  }

  /**
   * End the current run of merged edits: the next `{ merge: true }` edit starts a new
   * undo step even if it has the same label. Call it when a gesture ends.
   */
  breakMerge() {
    this.#mergeOpen = false
  }

  /**
   * Take back the latest step. Emits 'change' with `kind: 'undo'`.
   * @returns {boolean} false when there was nothing to undo
   */
  undo() {
    this.#assertNotEditing('undo')
    const step = this.#undo.pop()
    if (!step) return false
    this.#mergeOpen = false
    for (let i = step.patches.length - 1; i >= 0; i--) patchCart(this.#cart, step.patches[i], false)
    this.#redo.push(step)
    this.#changed(step.patches.map((p) => p.section), step.label, 'undo')
    return true
  }

  /**
   * Apply again the step most recently undone. Emits 'change' with `kind: 'redo'`.
   * @returns {boolean} false when there was nothing to redo
   */
  redo() {
    this.#assertNotEditing('redo')
    const step = this.#redo.pop()
    if (!step) return false
    this.#mergeOpen = false
    for (const patch of step.patches) patchCart(this.#cart, patch, true)
    this.#undo.push(step)
    this.#changed(step.patches.map((p) => p.section), step.label, 'redo')
    return true
  }

  /**
   * Treat the cart as it is now as the unedited one: `dirty` becomes false. The
   * history is kept. Use it after the work has been exported.
   */
  markClean() {
    this.#cleanAt = this.#undo.length
    this.#mergeOpen = false
  }

  /**
   * Build the cart: `buildCart`'s result (07-interfaces.md §7), cached until the cart
   * next changes. Emits 'build' (detail: the result) on every call; a cached result is
   * the same object as last time. Never throws for anything wrong with the cart: that
   * comes back as `{ ok: false, errors }`.
   *
   * @param {{ boundsChecks?: boolean }} [opts]  passed to the compiler
   * @returns {ReturnType<typeof buildCart>}
   */
  build(opts = {}) {
    const key = opts?.boundsChecks === false ? 'unchecked' : 'checked'
    let built = this.#built
    if (!built || built.revision !== this.#revision || built.key !== key) {
      // Building from the text shares the serialisation with toText(). A cart that
      // cannot be written goes in as an object, and buildCart explains what is wrong.
      const source = this.textOrNull() ?? this.#cart
      built = { revision: this.#revision, key, result: buildCart(source, key === 'checked' ? {} : { boundsChecks: false }) }
      this.#built = built
    }
    this.dispatchEvent(new CustomEvent('build', { detail: built.result }))
    return built.result
  }

  /** The result of the latest `build()` if the cart has not changed since, else null. */
  get lastBuild() {
    const built = this.#built
    return built && built.revision === this.#revision ? built.result : null
  }

  /**
   * The cart as canonical text (06-cart.md §2), cached until the next change.
   * @returns {string}
   * @throws {Error} only when the code contains a line that reads as a section line
   *   (`== name ==`); `problems()` lists the reasons and `textOrNull()` does not throw.
   */
  toText() {
    if (this.#text === null) this.#text = serializeCart(this.#cart)
    return this.#text
  }

  /** `toText()`, or null when the cart cannot be written as text right now. */
  textOrNull() {
    try {
      return this.toText()
    } catch {
      return null
    }
  }

  /**
   * What stops the cart from being written as text; empty when all is well.
   * @returns {{ section: string, message: string }[]}
   */
  problems() {
    return validateCart(this.#cart)
  }

  // --- internals -----------------------------------------------------------

  #assertNotEditing(what) {
    if (this.#editing) {
      throw new Error(
        `Workspace.${what}: an edit is in progress. Do not call ${what}() from inside an edit function; ` +
          'change the cart you were given and return.'
      )
    }
  }

  /** Remember the whole cart cheaply: bytes into the scratch buffer, the rest by reference. */
  #capture() {
    const cart = this.#cart
    for (const name of Object.keys(BYTE_SECTIONS)) this.#guardOf[name].set(cart[name])
    return {
      code: cart.code,
      meta: Object.entries(cart.meta),
      refs: { meta: cart.meta, sprites: cart.sprites, flags: cart.flags, map: cart.map, audio: cart.audio },
    }
  }

  #rollback(before) {
    const cart = this.#cart
    cart.code = before.code
    cart.meta = before.refs.meta
    writeSection(cart, 'meta', before.meta)
    for (const name of Object.keys(BYTE_SECTIONS)) {
      cart[name] = before.refs[name]
      cart[name].set(this.#guardOf[name])
    }
  }

  /**
   * After an edit function ran: if it replaced a member with a new object of the right
   * kind, copy that into the original so identities hold; report members that are wrong.
   * @returns {{ section: string, message: string }[]}
   */
  #settle(before) {
    const cart = this.#cart
    const wrong = []
    if (typeof cart.code !== 'string') {
      wrong.push({ section: 'code', message: `cart.code must be a string, but the edit left ${describe(cart.code)}` })
    }
    for (const [name, size] of Object.entries(BYTE_SECTIONS)) {
      const original = before.refs[name]
      const now = cart[name]
      if (now === original) continue
      if (now instanceof Uint8Array && now.length === size) {
        original.set(now)
        cart[name] = original
      } else {
        wrong.push({ section: name, message: `cart.${name} must be a Uint8Array of ${size} bytes, but the edit left ${describe(now)}` })
      }
    }
    if (cart.meta !== before.refs.meta) {
      const now = cart.meta
      if (now !== null && typeof now === 'object' && !Array.isArray(now)) {
        cart.meta = before.refs.meta
        writeSection(cart, 'meta', Object.entries(now))
      } else {
        wrong.push({ section: 'meta', message: `cart.meta must be an object { title, author, desc, … }, but the edit left ${describe(now)}` })
      }
    }
    return wrong
  }

  #beforeValue(before, name) {
    if (name === 'code') return before.code
    if (name === 'meta') return before.meta
    return this.#guardOf[name]
  }

  #currentValue(name) {
    if (name === 'code') return this.#cart.code
    if (name === 'meta') return Object.entries(this.#cart.meta)
    return this.#cart[name]
  }

  /** @param {Step} step */
  #push(step) {
    if (this.#cleanAt > this.#undo.length) this.#cleanAt = -1 // the clean state was only reachable by redo
    this.#redo = []
    this.#undo.push(step)
    if (this.#undo.length > this.#historyLimit) {
      this.#undo.shift()
      this.#cleanAt = this.#cleanAt > 0 ? this.#cleanAt - 1 : -1
    }
  }

  /**
   * Fold a new edit into the top step, so the step goes from the state before its
   * first edit to the state now. A step that ends up changing nothing is dropped.
   * @param {Step} top
   * @param {Patch[]} patches  the new edit
   * @param {object} before  the capture taken before the new edit
   * @param {number} now
   */
  #mergeInto(top, patches, before, now) {
    const sections = top.patches.map((p) => p.section)
    for (const p of patches) if (!sections.includes(p.section)) sections.push(p.section)
    const combined = []
    for (const name of sections) {
      const earlier = top.patches.find((p) => p.section === name)
      let original = this.#beforeValue(before, name)
      if (earlier) original = patchValue(original, earlier, false) // bytes: in the scratch buffer
      const patch = diffSection(name, original, this.#currentValue(name))
      if (patch) combined.push(patch)
    }
    if (combined.length === 0) {
      this.#undo.pop()
      this.#mergeOpen = false
    } else {
      top.patches = combined
      top.time = now
    }
  }

  #invalidate() {
    this.#revision++
    this.#text = null
  }

  /**
   * @param {Section[]} sections
   * @param {string} label
   * @param {'edit' | 'undo' | 'redo'} kind
   */
  #changed(sections, label, kind) {
    this.#invalidate()
    for (const section of sections) {
      /** @type {ChangeDetail} */
      const detail = { section, label, kind, sections: sections.slice() }
      this.dispatchEvent(new CustomEvent('change', { detail }))
    }
  }
}

/**
 * @param {unknown} section
 * @returns {Section[]}
 */
function sectionList(section) {
  const list = Array.isArray(section) ? section : [section]
  if (list.length === 0) throw new TypeError('Workspace.edit: name at least one section')
  for (const name of list) {
    if (!isSection(name)) {
      throw new TypeError(
        `Workspace.edit: unknown section ${JSON.stringify(name) ?? String(name)}; the sections are ${SECTIONS.join(', ')}`
      )
    }
  }
  return /** @type {Section[]} */ ([...new Set(list)])
}

/**
 * Turn cart text or a cart object into a private, valid cart object.
 * @param {unknown} cartOrText
 * @returns {{ cart: object, warnings: CartProblem[] }}
 * @throws {CartLoadError}
 */
function readCart(cartOrText) {
  if (typeof cartOrText === 'string') {
    const parsed = parseCart(cartOrText)
    if (!parsed.ok) throw new CartLoadError(parsed.errors)
    return { cart: parsed.cart, warnings: parsed.warnings ?? [] }
  }
  const problems = validateCart(/** @type {any} */ (cartOrText))
  if (problems.length > 0) throw new CartLoadError(problems.map((p) => ({ line: 0, ...p })))
  return { cart: cloneCart(cartOrText), warnings: [] }
}

function describe(value) {
  if (value === null) return 'null'
  if (value === undefined) return 'nothing'
  if (ArrayBuffer.isView(value)) return `a ${value.constructor.name} of ${/** @type {any} */ (value).length} items`
  if (Array.isArray(value)) return 'an array'
  return `a ${typeof value}`
}

// isByteSection is part of the helper module's surface; re-exported for tools that
// need to tell byte sections from the others.
export { isSection, isByteSection }
