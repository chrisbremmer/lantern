// Helpers shared by the sound tool's run-scripts.

export { check, equal } from '../shell/helpers.mjs'
import { openStudio } from '../studio/helpers.mjs'
export { openStudio, modKey } from '../studio/helpers.mjs'

export const OUT = 'out/ui/tool-sound'

/**
 * Open a studio route and switch to the Sound tab; waits until the tool is ready.
 * The real tool is loaded through the studio's loader hook (docs/studio-tools.md §10)
 * only to keep the ctx it is given on window.__soundCtx, so a script can reach the
 * preview console.
 */
export async function openSound(page, hash = '#studio') {
  await page.goto('#library')
  await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted'`, 8000)
  await page.eval(() => {
    window.lanternStudioTools = {
      sound: async () => {
        const real = await import('./web/tools/sound.js')
        return {
          mount(el, ctx) {
            window.__soundCtx = ctx
            return real.mount(el, ctx)
          },
        }
      },
    }
  })
  await openStudio(page, hash)
  await page.click('.lt-tab[data-id=sound]')
  await page.waitFor(`document.querySelector('.studio-tool[data-tool=sound]')?.dataset.state === 'ready' && document.querySelector('.sound')`, 8000)
  await page.frames(2)
}

/** Switch the sound tool to an area ('instruments' | 'patterns' | 'songs'). */
export async function showArea(page, area) {
  await page.click(`.sound-tabs .lt-tab[data-id=${area}]`)
  await page.waitFor(`document.querySelector('.sound')?.dataset.area === '${area}'`, 3000)
  await page.frames(2)
}

/** Bytes of a pattern from the workspace cart: { speed, length, rows: [[note, byte], …] }. */
export function patternBytes(page, p) {
  return page.eval((n) => {
    const a = window.lantern.workspace.cart.audio
    const at = 0x80 + n * 66
    const rows = []
    for (let r = 0; r < 32; r++) rows.push([a[at + 2 + r * 2], a[at + 3 + r * 2]])
    return { speed: a[at], length: a[at + 1], rows }
  }, p)
}

/** The tracker's visible state. */
export function trackerState(page) {
  return page.eval(() => {
    const grid = document.querySelector('.sound-tracker')
    const rows = [...grid.querySelectorAll('.sound-trow[data-row]')]
    return {
      focused: document.activeElement === grid,
      cursor: grid.getAttribute('aria-activedescendant'),
      title: document.querySelector('.sound-pat-title')?.textContent,
      cells: rows.slice(0, 8).map((r) => [...r.querySelectorAll('.sound-tcell[data-col]')].map((c) => c.textContent).join(' ')),
      selected: rows.filter((r) => r.classList.contains('is-selected')).map((r) => Number(r.dataset.row)),
      playing: rows.filter((r) => r.classList.contains('is-playing')).map((r) => Number(r.dataset.row)),
      status: document.querySelector('.sound-patterns .sound-status')?.textContent,
    }
  })
}
