// A JSON value under one storage key, safe when storage is missing, full, or throws
// (docs/spec/08-web.md §1: "localStorage may be missing or throw"). No DOM: the backend
// is passed in, so this runs and is tested in Node.
//
// When the backend cannot be used, values are kept in memory for the life of the page,
// so code that saves and reads back still works; it just does not survive a reload.

/** Values kept when the real storage refuses, shared by every handle of this page. */
const memory = new Map()

/**
 * @typedef {object} StorageBackend  the part of the Web Storage API that is used
 * @property {(key: string) => string | null} getItem
 * @property {(key: string, value: string) => void} setItem
 * @property {(key: string) => void} removeItem
 */

/**
 * @typedef {object} StorageHandle
 * @property {string} key
 * @property {(fallback?: any) => any} get      the stored value, or `fallback` (default undefined) when
 *                                              nothing is stored or it cannot be read
 * @property {(value: any) => boolean} set      true when it reached persistent storage
 * @property {() => void} remove
 */

/**
 * @param {string} key
 * @param {() => (StorageBackend | null | undefined)} getBackend called on every access;
 *   may itself throw (reading `window.localStorage` does in some sandboxes)
 * @returns {StorageHandle}
 */
export function createStorage(key, getBackend) {
  if (typeof key !== 'string' || key === '') {
    throw new Error(`storage(key) needs a non-empty string key, got ${JSON.stringify(key)}.`)
  }

  const backend = () => {
    try {
      return getBackend() ?? null
    } catch {
      return null
    }
  }

  return {
    key,

    get(fallback = undefined) {
      let text = null
      try {
        text = backend()?.getItem(key) ?? null
      } catch {
        text = null
      }
      if (text === null) text = memory.has(key) ? memory.get(key) : null
      if (text === null) return fallback
      try {
        const value = JSON.parse(text)
        return value === undefined ? fallback : value
      } catch {
        return fallback
      }
    },

    set(value) {
      let text
      try {
        text = JSON.stringify(value)
      } catch {
        return false
      }
      if (text === undefined) {
        this.remove()
        return false
      }
      try {
        const store = backend()
        if (store) {
          store.setItem(key, text)
          memory.delete(key)
          return true
        }
      } catch {
        // Fall through to memory: quota exceeded, storage disabled, sandboxed page.
      }
      memory.set(key, text)
      return false
    },

    remove() {
      memory.delete(key)
      try {
        backend()?.removeItem(key)
      } catch {
        // Nothing to do: it was not stored there, or cannot be reached.
      }
    },
  }
}

/** Forget the in-memory fallback values (for tests). */
export function clearMemoryStorage() {
  memory.clear()
}
