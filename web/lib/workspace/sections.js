// The six sections of a cart as the workspace sees them, and the small patches its
// undo history is made of. Pure functions over cart objects (docs/spec/06-cart.md §2);
// no DOM, no storage.
//
// A section's *value* is a string (code), a Uint8Array (sprites, flags, map, audio) or
// a list of [key, value] pairs in header order (meta). A *patch* records how one
// section changed, storing only the part that differs:
//
//   code   { section, at, removed: string, inserted: string }
//   bytes  { section, at, removed: Uint8Array, inserted: Uint8Array }   (same length)
//   meta   { section, removed: [key, value][], inserted: [key, value][] } (whole header)

/** Every section name, in the order the spec lists them (08-web.md §5). */
export const SECTIONS = Object.freeze(['code', 'sprites', 'flags', 'map', 'audio', 'meta'])

/** The sections that are byte arrays, with their sizes. */
export const BYTE_SECTIONS = Object.freeze({ sprites: 8192, flags: 256, map: 8192, audio: 3584 })

/**
 * @typedef {'code' | 'sprites' | 'flags' | 'map' | 'audio' | 'meta'} Section
 * @typedef {string | Uint8Array | [string, any][]} SectionValue
 * @typedef {{ section: Section, at?: number, removed: any, inserted: any }} Patch
 */

/**
 * @param {unknown} name
 * @returns {name is Section}
 */
export function isSection(name) {
  return typeof name === 'string' && SECTIONS.includes(name)
}

/** @param {Section} section */
export function isByteSection(section) {
  return Object.hasOwn(BYTE_SECTIONS, section)
}

/**
 * A private copy of one section of a cart.
 * @param {object} cart
 * @param {Section} section
 * @returns {SectionValue}
 */
export function readSection(cart, section) {
  if (section === 'code') return cart.code
  if (section === 'meta') return Object.entries(cart.meta)
  return cart[section].slice()
}

/**
 * Put a value back into a cart. Byte arrays and the meta object are written in place,
 * so references to `cart.sprites`, `cart.meta`, … stay valid.
 * @param {object} cart
 * @param {Section} section
 * @param {SectionValue} value
 */
export function writeSection(cart, section, value) {
  if (section === 'code') {
    cart.code = /** @type {string} */ (value)
  } else if (section === 'meta') {
    const meta = cart.meta
    for (const key of Object.keys(meta)) delete meta[key]
    for (const [key, v] of /** @type {[string, any][]} */ (value)) meta[key] = v
  } else {
    cart[section].set(/** @type {Uint8Array} */ (value))
  }
}

/**
 * The patch that turns `before` into `after`, or null when they are equal.
 * The patch owns its data: it shares no memory with either value.
 *
 * @param {Section} section
 * @param {SectionValue} before
 * @param {SectionValue} after
 * @returns {Patch | null}
 */
export function diffSection(section, before, after) {
  if (section === 'code') return diffText(/** @type {string} */ (before), /** @type {string} */ (after))
  if (section === 'meta') return diffEntries(/** @type {[string, any][]} */ (before), /** @type {[string, any][]} */ (after))
  return diffBytes(section, /** @type {Uint8Array} */ (before), /** @type {Uint8Array} */ (after))
}

function diffText(before, after) {
  if (before === after) return null
  const shorter = Math.min(before.length, after.length)
  let head = 0
  while (head < shorter && before.charCodeAt(head) === after.charCodeAt(head)) head++
  let tail = 0
  while (
    tail < shorter - head &&
    before.charCodeAt(before.length - 1 - tail) === after.charCodeAt(after.length - 1 - tail)
  ) {
    tail++
  }
  return {
    section: 'code',
    at: head,
    removed: before.slice(head, before.length - tail),
    inserted: after.slice(head, after.length - tail),
  }
}

function diffBytes(section, before, after) {
  const n = before.length
  let first = 0
  while (first < n && before[first] === after[first]) first++
  if (first === n) return null
  let last = n - 1
  while (before[last] === after[last]) last--
  return { section, at: first, removed: before.slice(first, last + 1), inserted: after.slice(first, last + 1) }
}

function diffEntries(before, after) {
  let same = before.length === after.length
  for (let i = 0; same && i < before.length; i++) {
    same = before[i][0] === after[i][0] && before[i][1] === after[i][1]
  }
  if (same) return null
  return { section: 'meta', removed: before.map((e) => [e[0], e[1]]), inserted: after.map((e) => [e[0], e[1]]) }
}

/**
 * Apply a patch to a section value (`forward` true) or take it back out (false).
 * Strings and entry lists are returned new; a byte array is changed in place and
 * returned.
 *
 * @param {SectionValue} value
 * @param {Patch} patch
 * @param {boolean} forward
 * @returns {SectionValue}
 */
export function patchValue(value, patch, forward) {
  const from = forward ? patch.removed : patch.inserted
  const to = forward ? patch.inserted : patch.removed
  if (patch.section === 'code') {
    const text = /** @type {string} */ (value)
    return text.slice(0, patch.at) + to + text.slice(patch.at + from.length)
  }
  if (patch.section === 'meta') return to.map((e) => [e[0], e[1]])
  const bytes = /** @type {Uint8Array} */ (value)
  bytes.set(to, patch.at)
  return bytes
}

/**
 * Apply a patch to a cart, or take it back out.
 * @param {object} cart
 * @param {Patch} patch
 * @param {boolean} forward
 */
export function patchCart(cart, patch, forward) {
  const section = patch.section
  if (isByteSection(section)) {
    cart[section].set(forward ? patch.inserted : patch.removed, patch.at)
  } else if (section === 'code') {
    cart.code = /** @type {string} */ (patchValue(cart.code, patch, forward))
  } else {
    writeSection(cart, 'meta', forward ? patch.inserted : patch.removed)
  }
}

/**
 * A deep copy of a cart object. `title`, `author` and `desc` always exist and come
 * first, as they do in a parsed cart.
 * @param {object} cart
 * @returns {object}
 */
export function cloneCart(cart) {
  return {
    meta: { title: '', author: '', desc: '', ...cart.meta },
    code: cart.code,
    sprites: Uint8Array.from(cart.sprites),
    flags: Uint8Array.from(cart.flags),
    map: Uint8Array.from(cart.map),
    audio: Uint8Array.from(cart.audio),
  }
}
