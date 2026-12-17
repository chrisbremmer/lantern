// Drafts: keeping the workspace's cart across a reload.
//
// A draft is a small JSON-safe object, `{ v: 1, text, slug, dirty }`, where `text` is
// the cart as canonical text. The same object serves both places the app keeps one
// (docs/spec/08-web.md §1): the hot-reload snapshot and localStorage.
//
// Nothing here touches `localStorage` or the DOM. The caller passes a *store*:
//   - what `storage(key)` in web/lib/ui.js returns: `{ get(), set(value), remove() }`
//     holding JSON values, or
//   - a Web Storage object (`localStorage`, or anything with getItem/setItem/removeItem),
//     which is then used under DRAFT_KEY.
// Storage that is missing or throws never breaks the app: every function reports the
// failure in its return value instead.

/** The storage key drafts are kept under when a Web Storage object is passed. */
export const DRAFT_KEY = 'lantern.draft'

const DRAFT_VERSION = 1

/**
 * @typedef {{ v: number, text: string, slug: string | null, dirty: boolean }} Draft
 * @typedef {{ get(): any, set(value: any): any, remove(): any }} DraftStore
 * @typedef {{ ok: true, slug: string | null, warnings: object[] }
 *         | { ok: false, reason: 'none' | 'unreadable' | 'invalid' | 'storage', message: string, errors?: object[] }} RestoreResult
 */

/**
 * Normalise a store. A Web Storage object is wrapped so that values are JSON under
 * `key`; a `{ get, set, remove }` object is used as it is. Returns null for anything
 * else (for example `undefined` when localStorage does not exist).
 *
 * @param {any} storage
 * @param {string} [key]
 * @returns {DraftStore | null}
 */
export function draftStore(storage, key = DRAFT_KEY) {
  if (storage === null || (typeof storage !== 'object' && typeof storage !== 'function')) return null
  if (typeof storage.getItem === 'function' && typeof storage.setItem === 'function') {
    return {
      get() {
        const raw = storage.getItem(key)
        return raw === null || raw === undefined ? null : JSON.parse(raw)
      },
      set(value) {
        storage.setItem(key, JSON.stringify(value))
      },
      remove() {
        storage.removeItem(key)
      },
    }
  }
  if (typeof storage.get === 'function' && typeof storage.set === 'function') return storage
  return null
}

/**
 * The workspace's cart as a draft, or null when the cart cannot be written as text
 * right now (see `Workspace.problems()`). Safe to call from a hot-reload snapshot.
 *
 * @param {import('../workspace.js').Workspace} workspace
 * @returns {Draft | null}
 */
export function draftOf(workspace) {
  const text = workspace.textOrNull()
  if (text === null) return null
  return { v: DRAFT_VERSION, text, slug: workspace.slug, dirty: workspace.dirty }
}

/**
 * Load a draft into the workspace. Accepts a draft object or bare cart text. The
 * workspace is left untouched unless the result is `ok`.
 *
 * @param {import('../workspace.js').Workspace} workspace
 * @param {unknown} draft  what `draftOf` returned (possibly after a JSON round trip), or cart text
 * @returns {RestoreResult}
 */
export function applyDraft(workspace, draft) {
  if (draft === null || draft === undefined) {
    return { ok: false, reason: 'none', message: 'There is no draft to restore.' }
  }
  const text = typeof draft === 'string' ? draft : /** @type {any} */ (draft).text
  if (typeof text !== 'string' || (typeof draft === 'object' && /** @type {any} */ (draft).v > DRAFT_VERSION)) {
    return { ok: false, reason: 'unreadable', message: 'The saved draft is not in a form this version of Lantern understands.' }
  }
  const slug = typeof draft === 'object' && typeof (/** @type {any} */ (draft).slug) === 'string' ? /** @type {any} */ (draft).slug : null
  // A draft that does not say whether it was edited is treated as edited: that is the
  // answer that makes the app ask before replacing it.
  const dirty = typeof draft === 'object' && /** @type {any} */ (draft).dirty === false ? false : true
  try {
    const { warnings } = workspace.load(text, { slug, dirty })
    return { ok: true, slug, warnings }
  } catch (error) {
    if (error && /** @type {any} */ (error).name === 'CartLoadError') {
      return { ok: false, reason: 'invalid', message: /** @type {Error} */ (error).message, errors: /** @type {any} */ (error).errors }
    }
    throw error
  }
}

/**
 * Save the workspace's cart as a draft.
 *
 * @param {import('../workspace.js').Workspace} workspace
 * @param {any} storage  a store (see the top of this file)
 * @returns {{ ok: true, size: number } | { ok: false, reason: 'invalid' | 'storage', message: string }}
 *   `size` is the length of the saved cart text in characters.
 */
export function saveDraft(workspace, storage) {
  const draft = draftOf(workspace)
  if (draft === null) {
    const why = workspace.problems().map((p) => p.message).join('; ')
    return { ok: false, reason: 'invalid', message: `The cart cannot be saved as it is: ${why}` }
  }
  const store = draftStore(storage)
  if (store === null) return { ok: false, reason: 'storage', message: NO_STORAGE }
  try {
    if (store.set(draft) === false) return { ok: false, reason: 'storage', message: STORAGE_REFUSED }
    // A safe store swallows its own errors, so the only proof of a save is reading it back.
    const kept = store.get()
    if (kept === null || typeof kept !== 'object' || kept.text !== draft.text) {
      return { ok: false, reason: 'storage', message: STORAGE_REFUSED }
    }
  } catch {
    return { ok: false, reason: 'storage', message: STORAGE_REFUSED }
  }
  return { ok: true, size: draft.text.length }
}

/**
 * Load the saved draft, if there is one, into the workspace.
 *
 * @param {import('../workspace.js').Workspace} workspace
 * @param {any} storage  a store (see the top of this file)
 * @returns {RestoreResult}
 */
export function restoreDraft(workspace, storage) {
  const store = draftStore(storage)
  if (store === null) return { ok: false, reason: 'storage', message: NO_STORAGE }
  let draft
  try {
    draft = store.get()
  } catch {
    return { ok: false, reason: 'unreadable', message: 'The saved draft could not be read.' }
  }
  return applyDraft(workspace, draft)
}

/**
 * Is there a saved draft that looks loadable? (It is not parsed.)
 * @param {any} storage
 * @returns {boolean}
 */
export function hasDraft(storage) {
  const store = draftStore(storage)
  if (store === null) return false
  try {
    const draft = store.get()
    return typeof draft === 'string' || (draft !== null && typeof draft === 'object' && typeof draft.text === 'string')
  } catch {
    return false
  }
}

/**
 * Forget the saved draft.
 * @param {any} storage
 * @returns {boolean} false when storage is missing or refused
 */
export function clearDraft(storage) {
  const store = draftStore(storage)
  if (store === null || typeof store.remove !== 'function') return false
  try {
    return store.remove() !== false
  } catch {
    return false
  }
}

const NO_STORAGE = 'This browser is not letting Lantern keep drafts. Use Export to copy the cart instead.'
const STORAGE_REFUSED = 'The browser refused to save the draft (storage may be full or switched off). Use Export to copy the cart instead.'
