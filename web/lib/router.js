// Hash routes (docs/spec/08-web.md §3). No DOM: parsing and formatting only, so it is
// tested in Node. web/app.js listens to `hashchange` and feeds the hash through here.
//
// A route is always a plain `#name`: ASCII letters, digits and hyphens. Anything else,
// and any name this table does not know, falls back to the library, with one exception:
// a hash that starts with `#play-` always opens the player, so that a link to a game
// that is not on the shelf says so (the player's "No cart in the slot" card) instead of
// quietly showing the library. 08-web.md §3 is silent on wrong slugs; see
// notes/issues/web-shell.md.
//
//   (none), #about        → { view: 'about' }                       the landing page
//   #library              → { view: 'library' }
//   #play                 → { view: 'play',   slug: null }          the workspace cart
//   #play-glow-worm       → { view: 'play',   slug: 'glow-worm' }   a library game
//   #play-Glow-Worm       → the same: slugs are lower case, so the case is folded
//   #play-, #play-a_b     → { view: 'play',   slug: '-' / 'a_b', missing: true }
//                           no such game: the player shows its missing-cart card
//   #studio               → { view: 'studio', slug: null }
//   #studio-glow-worm     → { view: 'studio', slug: 'glow-worm' }   load it, then edit
//                           (#studio-Glow-Worm too; a malformed slug falls back)
//   #manual               → { view: 'manual', page: null }
//   #manual-wick          → { view: 'manual', page: 'wick' }
//   #kit                  → { view: 'kit' }                         hidden component gallery

/**
 * @typedef {'about' | 'library' | 'play' | 'studio' | 'manual' | 'kit'} ViewName
 */

/**
 * @typedef {object} Route
 * @property {ViewName} view
 * @property {string | null} slug   library game for `play` and `studio`, else null
 * @property {string | null} page   manual page for `manual`, else null
 * @property {string} hash          the canonical hash for this route, e.g. '#play-glow-worm'
 * @property {boolean} fallback     true when the input was not a valid route and the
 *                                  library was chosen instead
 * @property {boolean} missing      true for `#play-<x>` when x cannot be the name of a
 *                                  game; `slug` is then x as typed ('-' when x is empty),
 *                                  which is never in the library, so the player says that
 *                                  there is no such cart
 */

/** The views that have a route, in navigation order. */
export const VIEWS = Object.freeze(['about', 'library', 'play', 'studio', 'manual', 'kit'])

/** Views that take a `-<argument>` suffix, and what the argument is called. */
const ARGUMENT = Object.freeze({ play: 'slug', studio: 'slug', manual: 'page' })

/**
 * Hash names the hosting page keeps for itself (08-web.md §1). No route may be one of
 * these, or start with `comment-`.
 */
export const RESERVED_NAMES = Object.freeze(['settings', 'sidebar', 'customize', 'upgrade', 'downloads'])

const HASH_NAME = /^[A-Za-z0-9-]*$/
const SLUG = /^[a-z0-9][a-z0-9-]*$/

/**
 * Is this a valid slug: lower-case letters, digits and hyphens, not starting with a hyphen?
 * @param {unknown} text
 * @returns {boolean}
 */
export function isSlug(text) {
  return typeof text === 'string' && text.length <= 64 && SLUG.test(text)
}

/**
 * True for a hash name the hosting page reserves.
 * @param {string} name hash without the '#'
 * @returns {boolean}
 */
export function isReservedName(name) {
  return RESERVED_NAMES.includes(name) || name.startsWith('comment-')
}

/**
 * Turn any text into a slug, or '' when nothing usable is left:
 * slugify('Glow Worm!') → 'glow-worm'.
 * @param {string} text
 * @returns {string}
 */
export function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/, '')
}

/** @returns {Route} */
function makeRoute(view, argument = null, fallback = false) {
  const slug = ARGUMENT[view] === 'slug' ? argument : null
  const page = ARGUMENT[view] === 'page' ? argument : null
  const hash = '#' + view + (argument ? '-' + argument : '')
  return Object.freeze({ view, slug, page, hash, fallback, missing: false })
}

/**
 * The player on a game that cannot exist: `#play-` or `#play-<not a slug>`.
 * @param {string} name the hash name, without '#'
 * @param {string} argument what follows 'play-'
 * @returns {Route}
 */
function missingGame(name, argument) {
  let typed = argument
  try {
    typed = decodeURIComponent(argument)
  } catch {
    // Keep it as it came.
  }
  const slug = typed === '' ? '-' : typed.slice(0, 80)
  return Object.freeze({ view: 'play', slug, page: null, hash: '#' + name, fallback: false, missing: true })
}

/**
 * Parse a location hash. Never throws: an unknown, malformed or reserved hash gives the
 * library route with `fallback: true`. The slug of `#play-` and `#studio-` is
 * looked up in lower case (`#play-Glow-Worm` is `#play-glow-worm`; compare `hash` with
 * the address to tidy it). Any other `#play-<x>` is the player on a game that is not
 * there (`missing: true`).
 * @param {string | null | undefined} hash with or without the leading '#'
 * @returns {Route}
 */
export function parseRoute(hash) {
  let name = typeof hash === 'string' ? hash : ''
  if (name.startsWith('#')) name = name.slice(1)
  if (name === '') return makeRoute('about')
  if (name.startsWith('play-')) {
    const argument = name.slice('play-'.length)
    const slug = argument.toLowerCase()
    return isSlug(slug) ? makeRoute('play', slug) : missingGame(name, argument)
  }
  if (!HASH_NAME.test(name) || isReservedName(name)) return makeRoute('library', null, true)

  if (VIEWS.includes(name)) return makeRoute(/** @type {ViewName} */ (name))

  const dash = name.indexOf('-')
  if (dash > 0) {
    const view = name.slice(0, dash)
    const argument = ARGUMENT[view] === 'slug' ? name.slice(dash + 1).toLowerCase() : name.slice(dash + 1)
    if (view in ARGUMENT && isSlug(argument)) return makeRoute(/** @type {ViewName} */ (view), argument)
  }
  return makeRoute('library', null, true)
}

/**
 * The hash for a route: formatRoute({ view: 'play', slug: 'glow-worm' }) → '#play-glow-worm'.
 * Throws for a view that does not exist or an argument that is not a slug, because that
 * is a mistake in the calling code, not in a URL.
 * @param {{ view: string, slug?: string | null, page?: string | null }} route
 * @returns {string}
 */
export function formatRoute({ view, slug = null, page = null }) {
  if (!VIEWS.includes(view)) {
    throw new Error(`formatRoute: there is no view called ${JSON.stringify(view)}; the views are ${VIEWS.join(', ')}.`)
  }
  const argument = ARGUMENT[view] === 'slug' ? slug : ARGUMENT[view] === 'page' ? page : null
  if (argument === null || argument === undefined || argument === '') return '#' + view
  if (!isSlug(argument)) {
    throw new Error(
      `formatRoute: ${JSON.stringify(argument)} cannot be part of a route; use lower-case letters, digits and hyphens.`
    )
  }
  return '#' + view + '-' + argument
}

/**
 * Do two routes show the same thing?
 * @param {Route | null} a
 * @param {Route | null} b
 * @returns {boolean}
 */
export function sameRoute(a, b) {
  return Boolean(a && b) && a.hash === b.hash
}

/**
 * A short page title for a route (the app appends " — Lantern").
 * @param {Route} route
 * @returns {string}
 */
export function routeTitle(route) {
  const words = (text) => text.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
  switch (route.view) {
    case 'play':
      if (route.missing) return 'No such game'
      return route.slug ? `Play ${words(route.slug)}` : 'Play'
    case 'studio':
      return route.slug ? `Studio: ${words(route.slug)}` : 'Studio'
    case 'manual':
      return route.page ? `Manual: ${words(route.page)}` : 'Manual'
    case 'kit':
      return 'Component kit'
    default:
      return 'Library'
  }
}
