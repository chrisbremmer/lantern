// Entries of games/index.json (docs/spec/08-web.md §7): how one is made from a cart's
// header, how one read from the index is checked, and how the index is ordered and
// written. Shared by scripts/build-library.js (which writes the index) and
// web/lib/library.js (which reads it), so the two cannot disagree. No DOM, no Node.

/** The poster tick of a game that does not name one (08-web.md §6). */
export const DEFAULT_POSTER_TICK = 120

/**
 * The latest tick a poster may name: one minute of play. The library (and
 * build-library) runs every tick up to the poster before it can show the card, so
 * this is also what bounds that work.
 */
export const MAX_POSTER_TICK = 3600

/** The cart header keys that go into the index, besides `title`, `author`, `desc`. */
export const EXTRA_KEYS = Object.freeze(['genre', 'poster', 'demo'])

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const CART_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.lantern$/

/**
 * @typedef {object} LibraryEntry
 * @property {string} slug    lower-case letters, digits and hyphens; names the game in routes
 * @property {string} file    file name inside games/
 * @property {string} title
 * @property {string} author
 * @property {string} desc
 * @property {string} genre   '' when the cart names none
 * @property {number} poster  tick whose frame is the card's picture, 0 … MAX_POSTER_TICK
 * @property {string} demo    input script (07-interfaces.md §8); '' when the cart has none
 */

/**
 * Is `text` a slug: lower-case letters and digits in groups joined by single hyphens?
 * @param {unknown} text
 * @returns {boolean}
 */
export function isSlug(text) {
  return typeof text === 'string' && text.length <= 64 && SLUG.test(text)
}

/**
 * The slug a cart file name gives: "glow-worm.lantern" → "glow-worm". Null when the
 * name (without its extension) is not a slug.
 * @param {string} file
 * @returns {string | null}
 */
export function slugFromFile(file) {
  if (typeof file !== 'string' || !file.endsWith('.lantern')) return null
  const stem = file.slice(0, -'.lantern'.length)
  return isSlug(stem) ? stem : null
}

/**
 * Read a poster tick as written in a cart header: a whole number of ticks ≥ 0.
 * @param {string} text
 * @returns {number | null} null when it is not one
 */
export function parsePosterTick(text) {
  if (typeof text !== 'string' || !/^\d{1,7}$/.test(text.trim())) return null
  return Number(text.trim())
}

/**
 * Make the index entry for a cart from its file name and parsed header.
 *
 * `errors` are things that keep the game out of the library; `warnings` are things
 * worth fixing. Both are sentences for a person. `entry` is null when there are errors.
 * The demo script is not parsed here: scripts/build-library.js checks it with the
 * input-script reader and by playing the game to its poster tick.
 *
 * @param {string} file  file name inside games/, e.g. "glow-worm.lantern"
 * @param {Record<string, string>} meta  `cart.meta` from parseCart
 * @returns {{ entry: LibraryEntry | null, errors: string[], warnings: string[] }}
 */
export function entryFromCart(file, meta) {
  const errors = []
  const warnings = []
  const slug = slugFromFile(file)
  if (slug === null) {
    errors.push(
      `the file name "${file}" cannot be used as a slug; name it with lower-case letters, digits and single hyphens, ` +
        'ending in .lantern (for example "glow-worm.lantern")'
    )
  }

  const text = (key) => (typeof meta?.[key] === 'string' ? meta[key].trim() : '')
  const title = text('title')
  if (title === '') errors.push('the header has no title; add a line like "title: Glow Worm"')
  if (text('author') === '') warnings.push('the header has no author; add a line like "author: Your Name"')
  if (text('desc') === '') warnings.push('the header has no desc; add one sentence that makes someone want to play')
  if (text('genre') === '') warnings.push('the header has no genre; add a line like "genre: Arcade"')

  let poster = DEFAULT_POSTER_TICK
  if (text('poster') !== '') {
    const tick = parsePosterTick(text('poster'))
    if (tick === null) {
      errors.push(`poster is "${text('poster')}", but it must be a whole number of ticks, for example "poster: 240"`)
    } else if (tick > MAX_POSTER_TICK) {
      errors.push(
        `poster is tick ${tick}, but the latest allowed is ${MAX_POSTER_TICK} (one minute): the library runs every tick ` +
          'up to the poster before it can show the card'
      )
    } else {
      poster = tick
    }
  }

  if (errors.length > 0) return { entry: null, errors, warnings }
  /** @type {LibraryEntry} */
  const entry = {
    slug: /** @type {string} */ (slug),
    file,
    title,
    author: text('author'),
    desc: text('desc'),
    genre: text('genre'),
    poster,
    demo: text('demo'),
  }
  return { entry, errors, warnings }
}

/**
 * Check one raw entry read from games/index.json and fill in what it leaves out.
 * @param {unknown} raw
 * @returns {{ entry: LibraryEntry, problem: null } | { entry: null, problem: string }}
 */
export function normalizeEntry(raw) {
  const fail = (problem) => ({ entry: null, problem })
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return fail('an entry is not an object')
  const r = /** @type {Record<string, unknown>} */ (raw)
  if (!isSlug(r.slug)) return fail(`an entry has the slug ${JSON.stringify(r.slug) ?? 'undefined'}, which is not lower-case letters, digits and hyphens`)
  const slug = /** @type {string} */ (r.slug)
  const file = r.file === undefined ? `${slug}.lantern` : r.file
  if (typeof file !== 'string' || !CART_FILE.test(file)) {
    return fail(`the entry "${slug}" names the file ${JSON.stringify(file)}, which is not a plain .lantern file name`)
  }
  const text = (key, fallback = '') => (typeof r[key] === 'string' ? /** @type {string} */ (r[key]) : fallback)
  const given = /** @type {number} */ (r.poster)
  const poster = Number.isInteger(given) && given >= 0 && given <= MAX_POSTER_TICK ? given : DEFAULT_POSTER_TICK
  return {
    entry: {
      slug,
      file,
      title: text('title') || slug,
      author: text('author'),
      desc: text('desc'),
      genre: text('genre'),
      poster,
      demo: text('demo'),
    },
    problem: null,
  }
}

/**
 * Order entries for the index: by title, ignoring case, then by slug. The comparison
 * does not depend on the machine's locale, so everyone generates the same file.
 * @param {LibraryEntry[]} entries
 * @returns {LibraryEntry[]} a new array
 */
export function sortEntries(entries) {
  const key = (e) => e.title.toLowerCase()
  return entries.slice().sort((a, b) => {
    const ka = key(a)
    const kb = key(b)
    if (ka !== kb) return ka < kb ? -1 : 1
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0
  })
}

/**
 * The text of games/index.json for a list of entries (sorted here). `demo` is written
 * only for games that have one; every other key is always present.
 * @param {LibraryEntry[]} entries
 * @returns {string} JSON ending in a newline
 */
export function formatIndex(entries) {
  const rows = sortEntries(entries).map((e) => {
    /** @type {Record<string, unknown>} */
    const row = { slug: e.slug, file: e.file, title: e.title, author: e.author, desc: e.desc, genre: e.genre, poster: e.poster }
    if (e.demo !== '') row.demo = e.demo
    return row
  })
  return JSON.stringify(rows, null, 2) + '\n'
}
