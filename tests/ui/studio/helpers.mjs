// Helpers shared by the studio's run-scripts.

export { check, equal, mounted } from '../shell/helpers.mjs'
import { mounted } from '../shell/helpers.mjs'

/** Open a studio route and wait until the frame is up and the first build is shown. */
export async function openStudio(page, hash = '#studio') {
  await page.goto(hash)
  await mounted(page, 'studio')
  await page.waitFor(`document.querySelector('.studio')?.dataset.state === 'ready' && document.querySelector('.studio-preview')?.dataset.build !== 'none'`, 8000)
  await page.frames(2)
}

/** Reload the page and wait for the studio to come back. */
export async function reloadStudio(page) {
  await page.eval(() => (window.__stale = true))
  await page.reload()
  await page.waitFor(`!window.__stale && document.querySelector('#view')?.dataset.state === 'mounted'`, 8000)
  await mounted(page, 'studio')
  await page.waitFor(`document.querySelector('.studio-preview')?.dataset.build !== 'none'`, 8000)
}

/** The modifier that `mod` means on this machine: 'Meta' on a Mac, else 'Control'. */
export async function modKey(page) {
  return (await page.eval(() => window.lantern.ui.keys.mac)) ? 'Meta' : 'Control'
}

/** What the studio shows, in one object. */
export function studioState(page) {
  return page.eval(() => {
    const ws = window.lantern.workspace
    const q = (selector) => document.querySelector(selector)
    return {
      hash: location.hash,
      title: ws.cart.meta.title,
      slug: ws.slug,
      dirty: ws.dirty,
      canUndo: ws.canUndo,
      canRedo: ws.canRedo,
      barTitle: q('.studio-title__text')?.textContent ?? null,
      edited: q('.studio-title__mark') ? !q('.studio-title__mark').hidden : null,
      undoDisabled: q('[data-action=undo]')?.disabled ?? null,
      redoDisabled: q('[data-action=redo]')?.disabled ?? null,
      tool: q('.studio')?.dataset.tool ?? null,
      activeTab: q('.lt-tab[aria-selected=true]')?.dataset.id ?? null,
      visibleTools: [...document.querySelectorAll('.studio-tool')].filter((el) => !el.hidden).map((el) => el.dataset.tool),
      runtime: q('.studio-preview')?.dataset.state ?? null,
      build: q('.studio-preview')?.dataset.build ?? null,
      status: q('.studio-status__text')?.textContent ?? null,
      lamp: q('.studio-lamp__text')?.textContent ?? null,
      problems: [...document.querySelectorAll('.studio-problem')].map((el) => el.textContent),
      dialogs: [...document.querySelectorAll('.lt-dialog')].filter((el) => !el.closest('.is-leaving')).map((el) => el.getAttribute('aria-labelledby') && el.querySelector('.lt-dialog__title')?.getAttribute('aria-label')),
      documentTitle: document.title,
    }
  })
}

/** Wait until no dialog is on screen (they fade out for a moment after closing). */
export async function dialogsGone(page) {
  await page.waitFor(`document.querySelectorAll('.lt-backdrop').length === 0`, 3000)
}

/** Wait for a dialog with this title and return nothing; throws with what is open instead. */
export async function dialogOpen(page, title) {
  try {
    await page.waitFor(`[...document.querySelectorAll('.lt-backdrop:not(.is-leaving) .lt-dialog__title')].some((el) => el.getAttribute('aria-label') === ${JSON.stringify(title)})`, 4000)
  } catch {
    const open = await page.eval(() => [...document.querySelectorAll('.lt-dialog__title')].map((el) => el.getAttribute('aria-label')))
    throw new Error(`expected the dialog "${title}"; open dialogs: ${JSON.stringify(open)}`)
  }
  await page.wait(220) // the dialog fades in
}

/** Click the button with this label in the dialog on top. */
export async function dialogButton(page, label) {
  const index = await page.eval((text) => {
    const backdrops = [...document.querySelectorAll('.lt-backdrop:not(.is-leaving)')]
    const top = backdrops[backdrops.length - 1]
    const buttons = [...(top?.querySelectorAll('.lt-dialog__actions .lt-btn') ?? [])]
    const at = buttons.findIndex((b) => b.textContent.trim() === text)
    for (const b of document.querySelectorAll('[data-test-target]')) b.removeAttribute('data-test-target')
    if (at >= 0) buttons[at].setAttribute('data-test-target', '')
    return at >= 0 ? at : buttons.map((b) => b.textContent.trim())
  }, label)
  if (typeof index !== 'number') throw new Error(`no button "${label}" in the top dialog; it has ${JSON.stringify(index)}`)
  await page.click('[data-test-target]')
}

/** Put text into the focused text box the way a paste does (one input event, undoable). */
export function paste(page, text) {
  return page.eval((value) => document.execCommand('insertText', false, value), text)
}

/** How many pixels of the preview canvas are not the dark of a console that is off. */
export function litPixels(page) {
  return page.eval(() => {
    const canvas = document.querySelector('.studio-preview__canvas')
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
    const first = [data[0], data[1], data[2]]
    let differing = 0
    const colours = new Set()
    for (let i = 0; i < data.length; i += 4) {
      colours.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2])
      if (data[i] !== first[0] || data[i + 1] !== first[1] || data[i + 2] !== first[2]) differing++
    }
    return { differing, colours: colours.size }
  })
}

/** A small cart that draws something recognisable; `title` and `colour` vary it. */
export function tinyCart(title = 'Tiny Cart', colour = 12) {
  return `lantern cart v1
title: ${title}
author: Studio Test
desc: A square on a plain ground.

== code ==
var t = 0
fn update() { t += 1 }
fn draw() {
  clear(1)
  fill(40, 30, 60, 40, ${colour})
  print("${title.toUpperCase()}", 8, 8, 5)
}
`
}

/** Dismiss every toast (they sit over the top of the page for a few seconds). */
export async function clearToasts(page) {
  await page.eval(() => {
    for (const close of document.querySelectorAll('.lt-toast__close')) close.click()
  })
  await page.waitFor(`document.querySelectorAll('.lt-toast').length === 0`, 2000)
}
