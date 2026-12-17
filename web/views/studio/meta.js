// The cart's details: the header keys the studio lets you edit, how what was typed is
// checked, and how it is written back into `cart.meta`. No DOM.
//
// `title`, `author` and `desc` are the standard keys of docs/spec/06-cart.md §1;
// `genre`, `poster` and `demo` are the extra keys the library index is made from
// (docs/spec/08-web.md §7). Header values are single lines of text.

import { parseInputScript } from '../../../src/host/input.js'
import { DEFAULT_POSTER_TICK, MAX_POSTER_TICK, parsePosterTick } from '../../lib/library/entry.js'

/**
 * @typedef {object} MetaField
 * @property {'title' | 'author' | 'desc' | 'genre' | 'poster' | 'demo'} key
 * @property {string} label
 * @property {string} hint
 * @property {string} placeholder
 * @property {number} maxLength
 * @property {boolean} standard  always written to the header, even when empty
 * @property {boolean} mono      shown in the monospace font
 */

/** The fields of the cart details dialog, in order. @type {readonly MetaField[]} */
export const META_FIELDS = Object.freeze([
  { key: 'title', label: 'Title', hint: '', placeholder: 'Glow Worm', maxLength: 48, standard: true, mono: false },
  { key: 'author', label: 'Author', hint: '', placeholder: 'Your name', maxLength: 48, standard: true, mono: false },
  { key: 'desc', label: 'Description', hint: 'One sentence that makes someone want to play.', placeholder: 'Eat the fireflies, mind the walls.', maxLength: 140, standard: true, mono: false },
  { key: 'genre', label: 'Genre', hint: 'A word for the library card: Arcade, Puzzle, Demo…', placeholder: 'Arcade', maxLength: 24, standard: false, mono: false },
  {
    key: 'poster',
    label: 'Poster tick',
    hint: `The tick whose frame becomes the picture on the library card. Empty means ${DEFAULT_POSTER_TICK}.`,
    placeholder: String(DEFAULT_POSTER_TICK),
    maxLength: 4,
    standard: false,
    mono: true,
  },
  {
    key: 'demo',
    label: 'Demo input',
    hint: 'Buttons held while the poster is made: tick:BUTTONS, for example 0:- 30:RIGHT 90:RIGHT+A.',
    placeholder: '0:- 30:RIGHT 90:RIGHT+A',
    maxLength: 2000,
    standard: false,
    mono: true,
  },
].map((field) => Object.freeze(field)))

/** @typedef {Record<'title' | 'author' | 'desc' | 'genre' | 'poster' | 'demo', string>} MetaValues */

/**
 * One line of header text from whatever was typed or pasted: line breaks and tabs
 * become spaces, runs of spaces collapse, the ends are trimmed.
 * @param {unknown} text
 * @returns {string}
 */
export function cleanHeaderValue(text) {
  return String(text ?? '')
    .replace(/[\r\n\t\u2028\u2029]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
}

/**
 * The editable details of a cart, as strings for the form.
 * @param {{ meta?: Record<string, unknown> } | null | undefined} cart
 * @returns {MetaValues}
 */
export function readMeta(cart) {
  const meta = cart?.meta ?? {}
  const values = /** @type {MetaValues} */ ({})
  for (const field of META_FIELDS) values[field.key] = typeof meta[field.key] === 'string' ? /** @type {string} */ (meta[field.key]) : ''
  return values
}

/**
 * Check what was typed. Returns the cleaned values and, per field, what is wrong with
 * it (a sentence that says how to fix it).
 *
 * @param {Partial<MetaValues>} input
 * @returns {{ ok: boolean, values: MetaValues, errors: Partial<Record<keyof MetaValues, string>> }}
 */
export function validateMeta(input) {
  const values = /** @type {MetaValues} */ ({})
  /** @type {Partial<Record<keyof MetaValues, string>>} */
  const errors = {}
  for (const field of META_FIELDS) {
    const value = cleanHeaderValue(input?.[field.key])
    values[field.key] = value
    if (value.length > field.maxLength) {
      errors[field.key] = `${field.label} is ${value.length} characters long; keep it to ${field.maxLength} or fewer.`
    }
  }
  if (values.title === '') errors.title = 'A cart needs a title: it is the name on the library card.'

  if (values.poster !== '') {
    const tick = parsePosterTick(values.poster)
    if (tick === null) errors.poster = `Poster tick must be a whole number of ticks from 0 to ${MAX_POSTER_TICK}, for example 240 (four seconds in).`
    else if (tick > MAX_POSTER_TICK) errors.poster = `Poster tick can be at most ${MAX_POSTER_TICK} (one minute): the library runs every tick up to it to make the card.`
    else values.poster = String(tick)
  }

  if (values.demo !== '' && !errors.demo) {
    try {
      parseInputScript(values.demo)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      errors.demo = detail.replace(/^input script line \d+, /, '').replace(/^./, (c) => c.toUpperCase())
    }
  }
  return { ok: Object.keys(errors).length === 0, values, errors }
}

/**
 * Would writing these values change the cart's header?
 * @param {{ meta: Record<string, unknown> }} cart
 * @param {MetaValues} values  already validated
 * @returns {boolean}
 */
export function metaChanged(cart, values) {
  const now = readMeta(cart)
  return META_FIELDS.some((field) => {
    if (now[field.key] !== values[field.key]) return true
    // An empty extra key that is still written in the header would be removed.
    return !field.standard && values[field.key] === '' && Object.hasOwn(cart.meta, field.key)
  })
}

/**
 * Write validated values into `cart.meta`, in place. The standard keys are always
 * present; an extra key that is empty is removed from the header; keys the dialog
 * does not know are left alone, and existing keys keep their place.
 *
 * Call it inside `workspace.edit('meta', …)`.
 *
 * @param {{ meta: Record<string, string> }} cart
 * @param {MetaValues} values
 */
export function applyMeta(cart, values) {
  for (const field of META_FIELDS) {
    const value = cleanHeaderValue(values[field.key])
    if (field.standard || value !== '') cart.meta[field.key] = value
    else delete cart.meta[field.key]
  }
}

/**
 * The title to show for a cart: its own, or a stand-in while it has none.
 * @param {{ meta?: Record<string, unknown> } | null | undefined} cart
 * @returns {string}
 */
export function displayTitle(cart) {
  const title = typeof cart?.meta?.title === 'string' ? cart.meta.title.trim() : ''
  return title === '' ? 'Untitled cart' : title
}
