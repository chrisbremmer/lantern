// Helpers for the sound/debug review run-scripts.
// The studio's tool loader hook (window.lanternStudioTools) is used only to keep the ctx
// each tool is given on window.__ctx.<tool>, so a script can reach the preview console.

export { check, equal } from '../shell/helpers.mjs'
import { openStudio } from '../studio/helpers.mjs'
export { openStudio, modKey } from '../studio/helpers.mjs'

export const OUT = 'out/ui/review-sound-debug'

/** Install the ctx-capturing loader hook, then open the studio at `hash`. */
export async function openStudioHooked(page, hash = '#studio') {
  await page.goto('#library')
  await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted'`, 8000)
  await page.eval(() => {
    window.__ctx = {}
    const hook = (name) => async () => {
      const real = await import(`./web/tools/${name}.js`)
      return {
        mount(el, ctx) {
          window.__ctx[name] = ctx
          return real.mount(el, ctx)
        },
      }
    }
    window.lanternStudioTools = { sound: hook('sound'), debug: hook('debug') }
  })
  await openStudio(page, hash)
}

/** Click a studio tab ('code' | 'sprites' | 'map' | 'sound' | 'debug') and wait for it. */
export async function tool(page, id) {
  await page.click(`.studio .lt-tab[data-id=${id}]`)
  await page.waitFor(`document.querySelector('.studio-tool[data-tool=${id}]')?.dataset.state === 'ready'`, 8000)
  await page.frames(2)
}

/** Switch the sound tool to an area ('instruments' | 'patterns' | 'songs'). */
export async function area(page, name) {
  await page.click(`.sound-tabs .lt-tab[data-id=${name}]`)
  await page.waitFor(`document.querySelector('.sound')?.dataset.area === '${name}'`, 3000)
  await page.frames(2)
}

/** Replace the whole Wick source through the Code tool's textarea, as a paste would. */
export async function setSource(page, text) {
  await page.eval((t) => {
    const ta = document.querySelector('.studio-tool[data-tool=code] textarea')
    ta.focus()
    ta.select()
    document.execCommand('insertText', false, t)
  }, text)
  await page.frames(2)
}

/** The preview runtime's state and the APU status mirror of each channel. */
export function preview(page) {
  return page.eval(() => {
    const ctx = window.__ctx.sound ?? window.__ctx.debug
    const rt = ctx.runtime
    const ram = rt.machine?.ram
    const ch = []
    if (ram) for (let c = 0; c < 4; c++) { const b = 0x7160 + 8 * c; ch.push({ wave: ram[b], level: ram[b + 1], pattern: ram[b + 4], row: ram[b + 5], inst: ram[b + 6], flags: ram[b + 7] }) }
    return { state: rt.state, ch }
  })
}

/** Instrument bytes from the workspace cart. */
export function instrumentBytes(page, n) {
  return page.eval((i) => [...window.lantern.workspace.cart.audio.slice(i * 8, i * 8 + 8)], n)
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
