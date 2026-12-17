// Small helpers shared by the shell's run-scripts.

import fs from 'node:fs'

/** Throw unless `condition` holds. */
export function check(condition, message) {
  if (!condition) throw new Error(message)
}

/** Throw unless the two values are the same JSON. */
export function equal(actual, expected, what) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${what}: expected ${e}, got ${a}`)
}

/** Wait until the shell has mounted the view for `view` (the route's view name). */
export async function mounted(page, view) {
  await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted' && document.querySelector('#view').dataset.view === '${view}'`, 8000)
  await page.frames(2)
}

/** A slug from the library index, so tests of #play-<slug> use a game that exists. */
export function librarySlug() {
  try {
    const index = JSON.parse(fs.readFileSync(new URL('../../../games/index.json', import.meta.url), 'utf8'))
    if (Array.isArray(index) && typeof index[0]?.slug === 'string') return index[0].slug
  } catch {
    // No library yet: any valid slug will do for the shell.
  }
  return 'glow-worm'
}

/** What has keyboard focus, described for an error message. */
export function activeElement(page) {
  return page.eval(() => {
    const el = document.activeElement
    if (!el) return 'nothing'
    return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ').join('.') : ''} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`
  })
}

/** The focus ring of the focused element: { style, width, color }. */
export function focusRing(page) {
  return page.eval(() => {
    const style = getComputedStyle(document.activeElement)
    return { style: style.outlineStyle, width: style.outlineWidth, color: style.outlineColor }
  })
}

/** Lantern yellow as getComputedStyle reports it. */
export const LANTERN_RGB = 'rgb(255, 216, 102)'
