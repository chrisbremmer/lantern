// Battery saves in the browser: a storage wrapper that never throws, and the encoding
// of the machine's 64 SAVE bytes. See docs/spec/08-web.md §1 ("localStorage may be
// missing or throw") and §5 ("SAVE bytes are written to storage under
// lantern.save.<saveKey>"). No DOM beyond an optional look at `globalThis.localStorage`.

import { SAVE_SLOTS } from '../../../src/spec/memory.js'

/** Bytes of battery-backed memory: 16 slots of 32 bits. */
export const SAVE_BYTES = SAVE_SLOTS * 4

/** Storage keys are this prefix followed by the cart's save key. */
export const SAVE_PREFIX = 'lantern.save.'

/**
 * @typedef {object} SafeStorage
 * @property {(key: string) => string | null} get the stored text, or null
 * @property {(key: string, value: string) => boolean} set true if the value will
 *   still be there after a reload
 * @property {(key: string) => boolean} remove
 * @property {boolean} persistent false when only the in-memory fallback is in use
 */

function findLocalStorage() {
  try {
    // Merely reading the property throws in some sandboxes.
    const s = globalThis.localStorage
    return s && typeof s.getItem === 'function' ? s : null
  } catch {
    return null
  }
}

/**
 * Wrap a Storage-like object (default: `localStorage`) so that nothing it does can
 * throw. Whatever cannot be stored for real is remembered in memory instead, so a
 * save still survives a reset or a second run of the game on the same page.
 *
 * @param {{ getItem(key: string): string | null, setItem(key: string, value: string): void,
 *           removeItem(key: string): void } | null} [backend]
 * @returns {SafeStorage}
 */
export function safeStorage(backend) {
  const store = backend === undefined ? findLocalStorage() : backend
  /** Values kept for the life of the page when real storage is missing or refuses. */
  const memory = new Map()
  return {
    get persistent() {
      return store !== null
    },
    get(key) {
      if (memory.has(key)) return memory.get(key)
      if (store === null) return null
      try {
        const value = store.getItem(key)
        return typeof value === 'string' ? value : null
      } catch {
        return null
      }
    },
    set(key, value) {
      if (store !== null) {
        try {
          store.setItem(key, value)
          memory.delete(key)
          return true
        } catch {
          // Full, or refused: fall through to the page's memory.
        }
      }
      memory.set(key, value)
      return false
    },
    remove(key) {
      memory.delete(key)
      if (store === null) return false
      try {
        store.removeItem(key)
        return true
      } catch {
        return false
      }
    },
  }
}

let shared = null

/**
 * The page's one wrapper around `localStorage`. Every console on the page uses it, so
 * that saves which only fit in memory are still seen by the next console.
 * @returns {SafeStorage}
 */
export function sharedStorage() {
  if (shared === null) shared = safeStorage()
  return shared
}

const HEX = '0123456789abcdef'

/**
 * The stored form of the SAVE bytes: 128 hex digits inside JSON quotes, so the value
 * also reads back through any helper that expects JSON.
 *
 * @param {Uint8Array} bytes 64 bytes
 * @returns {string}
 */
export function encodeSave(bytes) {
  let text = '"'
  for (let i = 0; i < SAVE_BYTES; i++) {
    const b = bytes[i] & 0xff
    text += HEX[b >> 4] + HEX[b & 15]
  }
  return text + '"'
}

/**
 * Read back what `encodeSave` wrote. Anything else — damaged, truncated, written by
 * some other program — is not a save.
 *
 * @param {string | null | undefined} text
 * @returns {Uint8Array | null} 64 bytes, or null
 */
export function decodeSave(text) {
  if (typeof text !== 'string') return null
  const hex = text.replace(/^"|"$/g, '')
  if (hex.length !== SAVE_BYTES * 2 || !/^[0-9a-fA-F]+$/.test(hex)) return null
  const bytes = new Uint8Array(SAVE_BYTES)
  for (let i = 0; i < SAVE_BYTES; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return bytes
}

/**
 * The storage key of a cart's save, or null when the cart has no save key.
 * @param {string | null | undefined} saveKey
 * @returns {string | null}
 */
export function saveStorageKey(saveKey) {
  if (saveKey === null || saveKey === undefined || saveKey === '') return null
  return SAVE_PREFIX + String(saveKey)
}

/**
 * The saved bytes of a cart: zeros when there is no save (or no key, or no storage).
 *
 * @param {SafeStorage} storage
 * @param {string | null | undefined} saveKey
 * @returns {Uint8Array} 64 bytes
 */
export function readSave(storage, saveKey) {
  const key = saveStorageKey(saveKey)
  if (key === null) return new Uint8Array(SAVE_BYTES)
  return decodeSave(storage.get(key)) ?? new Uint8Array(SAVE_BYTES)
}

/**
 * Store a cart's SAVE bytes.
 *
 * @param {SafeStorage} storage
 * @param {string | null | undefined} saveKey
 * @param {Uint8Array} bytes 64 bytes
 * @returns {boolean} true if they reached persistent storage
 */
export function writeSave(storage, saveKey, bytes) {
  const key = saveStorageKey(saveKey)
  if (key === null) return false
  return storage.set(key, encodeSave(bytes))
}
