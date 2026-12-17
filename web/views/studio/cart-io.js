// Getting carts in and out of the studio as text: tidying what was pasted or dropped
// before it is parsed, saying what is wrong with it, naming the exported file, and
// deciding when replacing the workspace cart needs a question first. No DOM.

import { parseCart } from '../../../src/cart/text.js'
import { slugify } from '../../lib/router.js'

/** The first line of every cart (docs/spec/06-cart.md §1). */
export const CART_MAGIC = 'lantern cart v1'

/** Larger than any cart can be; a bigger paste is something else. */
export const MAX_IMPORT_CHARS = 2_000_000

/** How many problems of a cart that does not parse are spelled out. */
const SHOWN_PROBLEMS = 4

/**
 * Tidy text that is meant to be a cart: drop a byte-order mark, blank lines and spaces
 * before the first line, and the Markdown code fence a cart copied out of a chat or a
 * document often arrives in.
 *
 * @param {unknown} raw
 * @returns {string}
 */
export function tidyCartText(raw) {
  let text = typeof raw === 'string' ? raw : ''
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  text = text.replace(/^\s+/, '')
  const fence = /^(```+|~~~+)[^\n]*\n/.exec(text)
  if (fence) {
    text = text.slice(fence[0].length)
    const close = text.lastIndexOf('\n' + fence[1])
    if (close >= 0 && text.slice(close + 1 + fence[1].length).trim() === '') text = text.slice(0, close + 1)
    text = text.replace(/^\s+/, '')
  }
  return text
}

/**
 * Read text as a cart.
 *
 * @param {unknown} raw  what was pasted, or the contents of a file
 * @param {{ source?: string }} [options]  `source`: a file name, for the messages
 * @returns {{ ok: true, text: string, cart: any, warnings: { line: number, section: string, message: string }[] }
 *          | { ok: false, message: string, errors: { line: number, section: string, message: string }[] }}
 *   `text` is what to hand to `workspace.load`; `message` is for a person and says
 *   what is wrong, where, and what to do.
 */
export function readCartText(raw, { source } = {}) {
  const what = source ? `"${source}"` : 'That'
  const fail = (message, errors = []) => ({ ok: /** @type {false} */ (false), message, errors })
  if (typeof raw !== 'string' || raw.trim() === '') {
    return fail(source ? `"${source}" is empty.` : `There is nothing to load yet. Paste the text of a cart: it starts with the line "${CART_MAGIC}".`)
  }
  if (raw.length > MAX_IMPORT_CHARS) {
    return fail(`${what} is ${Math.round(raw.length / 1000).toLocaleString('en')} thousand characters long, far more than a cart can hold. A cart is a text file that starts with "${CART_MAGIC}".`)
  }
  if (raw.startsWith('LNTN')) {
    return fail(`${what} is a built ROM (.rom), which holds no source to edit. Load the .lantern cart it was built from instead.`)
  }
  // Control characters other than tab and line ends mean a binary file, not text.
  if (/[\u0000-\u0008\u000e-\u001f]/.test(raw.slice(0, 2000))) {
    return fail(`${what} is not text. A cart is a text file (.lantern) that starts with the line "${CART_MAGIC}".`)
  }
  const text = tidyCartText(raw)
  const parsed = parseCart(text)
  if (parsed.ok) return { ok: true, text, cart: parsed.cart, warnings: parsed.warnings ?? [] }

  const errors = parsed.errors ?? []
  const first = text.split('\n', 1)[0].trim()
  if (first !== CART_MAGIC) {
    const shown = first.length > 40 ? first.slice(0, 40) + '…' : first
    return fail(`${what} does not look like a cart: its first line is "${shown}", but a cart starts with the line "${CART_MAGIC}".`, errors)
  }
  const lines = errors.slice(0, SHOWN_PROBLEMS).map((e) => (e.line > 0 ? `Line ${e.line}: ${e.message}` : e.message))
  const more = errors.length > lines.length ? `\n…and ${errors.length - lines.length} more.` : ''
  const head = errors.length === 1 ? `${what === 'That' ? 'This cart' : what} has a problem, so it was not loaded.` : `${what === 'That' ? 'This cart' : what} has ${errors.length} problems, so it was not loaded.`
  return fail(`${head}\n${lines.join('\n')}${more}`, errors)
}

/**
 * The file name an exported cart is offered under: a slug of its title, else the
 * library slug it came from, else "cart".
 * @param {{ meta?: { title?: unknown } } | null | undefined} cart
 * @param {string | null | undefined} [slug]
 * @returns {string} always ends in '.lantern'
 */
export function exportFilename(cart, slug) {
  const fromTitle = slugify(typeof cart?.meta?.title === 'string' ? cart.meta.title : '')
  const stem = fromTitle || (typeof slug === 'string' && slug) || 'cart'
  return `${stem}.lantern`
}

/**
 * Does replacing or leaving the workspace cart need a question first? Only when it has
 * edits (`dirty`) that have not been exported as they are now.
 *
 * @param {{ dirty: boolean, textOrNull?: () => string | null }} workspace
 * @param {string | null} exportedText  the cart text the user last exported, or null
 * @returns {boolean}
 */
export function hasUnexportedWork(workspace, exportedText) {
  if (!workspace || !workspace.dirty) return false
  if (typeof exportedText !== 'string') return true
  const text = typeof workspace.textOrNull === 'function' ? workspace.textOrNull() : null
  return text === null || text !== exportedText
}

/**
 * Why a cart cannot be written as text right now, as a message for a person.
 * @param {{ section: string, message: string }[]} problems  `workspace.problems()`
 * @returns {string}
 */
export function describeUnwritable(problems) {
  const list = (problems ?? []).slice(0, SHOWN_PROBLEMS).map((p) => `[${p.section}] ${p.message}`)
  const more = (problems ?? []).length > list.length ? `\n…and ${problems.length - list.length} more.` : ''
  return `The cart cannot be written as text until this is fixed:\n${list.join('\n')}${more}`
}
