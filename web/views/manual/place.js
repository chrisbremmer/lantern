// The reader's place in the manual: which page, how far down, and under which heading.
// Kept so that coming back (Back from the studio after "Try it", a reload, the Manual
// tab) does not throw a reader of the tutorial back to its first line. No DOM.

/**
 * @typedef {{ page: string, top: number, section: string, title: string }} Place
 *   page      the page id (web/manual/index.js)
 *   top       the scroll position of the reading column, in CSS pixels
 *   section   the route of the heading being read ('' when above the first heading)
 *   title     that heading's text, for "Continue reading"
 */

/**
 * Check a stored place: anything malformed, or for a page that no longer exists, is
 * dropped rather than trusted.
 * @param {unknown} value  what storage gave back
 * @param {(id: string) => boolean} pageExists
 * @returns {Place | null}
 */
export function readPlace(value, pageExists) {
  if (!value || typeof value !== 'object') return null
  const { page, top, section, title } = /** @type {Record<string, unknown>} */ (value)
  if (typeof page !== 'string' || page === '' || !pageExists(page)) return null
  if (typeof top !== 'number' || !Number.isFinite(top) || top < 0) return null
  return {
    page,
    top: Math.round(top),
    section: typeof section === 'string' ? section : '',
    title: typeof title === 'string' ? title.slice(0, 120) : '',
  }
}

/**
 * Where the reading column should scroll to when a page is shown.
 *
 * A link to a heading always wins, and following a link inside the manual opens a page
 * at its top. The remembered place is used only when the reader comes back to the page
 * they were reading: the first page shown after the manual opens (Back, a reload), or
 * the page "Continue reading" asked for.
 *
 * @param {object} o
 * @param {Place | null} o.place      the remembered place
 * @param {string | null} o.pageId    the page being shown ('' contents, null missing)
 * @param {boolean} o.hasAnchor       the address names a heading on the page
 * @param {boolean} o.returning       first show since the manual opened, or "Continue reading"
 * @returns {number | null}           a scroll position, or null for "the top or the anchor"
 */
export function restoreTop({ place, pageId, hasAnchor, returning }) {
  if (!returning || hasAnchor || !place || !pageId) return null
  return place.page === pageId ? place.top : null
}
