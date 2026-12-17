// Regression checks for the defects found in the review of the studio frame and the
// Code tool (notes/review/web-studio-code.md). Each block names the defect it guards.
//
//   node scripts/browser.js run tests/ui/review-studio-code/regressions.mjs

import { openStudio, studioState, modKey, dialogOpen, dialogButton, dialogsGone, clearToasts, paste, check, equal, reloadStudio } from '../studio/helpers.mjs'

const OUT = 'out/ui/review-studio-code'
const MARK = '// REVIEW EDIT'
const code = (page) => page.eval(() => document.querySelector('textarea.code-input').value)
const toastTexts = (page) => page.eval(() => [...document.querySelectorAll('.lt-toast:not(.is-leaving)')].map((t) => t.textContent))

/** Put the caret at the end of the code and type the mark, so there is one undo step to lose. */
async function addMark(page, mod) {
  await page.click('textarea.code-input')
  await page.eval(() => {
    const ta = document.querySelector('textarea.code-input')
    ta.setSelectionRange(ta.value.length, ta.value.length)
  })
  await page.type(null, `\n${MARK}`)
  await page.wait(250)
  check((await code(page)).includes(MARK), 'the mark was typed into the code')
}

export default async (page) => {
  await page.size(1280, 800)
  await openStudio(page, '#studio')
  const mod = await modKey(page)

  // R1. mod+Z in a dialog must not undo the cart behind it (the browser's page-wide
  //     undo stack reached the code editor's textarea).
  await addMark(page, mod)
  await page.click('[data-action=export]')
  await dialogOpen(page, 'Export cart')
  await page.key('z', { mods: [mod] })
  await page.wait(300)
  check((await code(page)).includes(MARK), 'R1: mod+Z in the Export dialog undid the code behind it')
  await page.key('Escape')
  await dialogsGone(page)

  await page.click('.studio-title')
  await dialogOpen(page, 'Cart details')
  await page.type(null, 'Renamed')
  await page.key('z', { mods: [mod] })
  await page.wait(300)
  check((await code(page)).includes(MARK), 'R1: mod+Z in the Cart details title field undid the code behind it')
  await page.key('Escape')
  await dialogsGone(page)

  // R2. mod+Z in the find box edits the find box, not the cart.
  await page.click('textarea.code-input')
  await page.key('f', { mods: [mod] })
  await page.wait(200)
  await page.type(null, 'glow')
  await page.key('z', { mods: [mod] })
  await page.wait(300)
  check((await code(page)).includes(MARK), 'R2: mod+Z in the find box undid the code')
  const findValue = await page.eval(() => document.activeElement.value)
  check(findValue !== 'glow', `R2: mod+Z in the find box did not undo its own typing (still "${findValue}")`)
  await page.key('Escape')
  await page.wait(200)

  // ...while mod+Z in the editor itself is still the cart's undo, and so is mod+Z with
  // focus on a plain button.
  check(await page.eval(() => document.activeElement?.classList.contains('code-input')), 'R2: Escape put the focus back in the editor')
  await page.key('z', { mods: [mod] })
  await page.wait(300)
  check(!(await code(page)).includes(MARK), 'R2: mod+Z in the editor no longer undoes the typing')
  await page.key('z', { mods: [mod, 'Shift'] })
  await page.wait(300)
  check((await code(page)).includes(MARK), 'R2: mod+shift+Z in the editor no longer redoes')
  await page.eval(() => document.querySelector('.studio-preview [data-action=run]').focus())
  await page.key('z', { mods: [mod] })
  await page.wait(300)
  check(!(await code(page)).includes(MARK), 'R2: mod+Z with focus on the Run button does not undo')
  await page.key('z', { mods: [mod, 'Shift'] })
  await page.wait(300)

  // R5. The document title keeps the cart's name after "Keep my cart" (#studio-<slug> → #studio).
  await page.goto('#studio-hello-lantern')
  await dialogOpen(page, 'Replace your cart?')
  await dialogButton(page, 'Keep my cart')
  await dialogsGone(page)
  await page.waitFor(`location.hash === '#studio'`, 3000)
  await page.wait(100)
  equal(await page.eval(() => document.title), 'Untitled · Studio — Lantern', 'R5: the document title after keeping the cart')

  // R3. The memory meters do not show the old cart's sizes after a cart that does not build is imported.
  const readMeters = () => page.eval(() => ({
    rom: document.querySelector('[data-meter=rom]').textContent,
    ram: document.querySelector('[data-meter=ram]').textContent,
    stale: document.querySelector('.studio-meters').dataset.stale,
  }))
  const before = await readMeters()
  check(before.stale === 'false' && !/\b0 B/.test(before.rom), `R3: the starter cart's sizes are shown first: ${JSON.stringify(before)}`)
  await page.click('[data-action=import]')
  await dialogOpen(page, 'Import a cart')
  await page.click('.lt-dialog textarea')
  await paste(page, 'lantern cart v1\ntitle: Broken Import\n\n== code ==\nfn draw() { clear(zzz) }\n')
  await dialogButton(page, 'Load cart')
  await dialogOpen(page, 'Replace your cart?')
  await dialogButton(page, 'Replace it')
  await dialogsGone(page)
  await page.waitFor(`document.querySelector('.studio-preview').dataset.build === 'error'`, 4000)
  const meters = await readMeters()
  check(meters.rom !== before.rom && meters.ram !== before.ram, `R3: the meters still show the previous cart's sizes: ${JSON.stringify(meters)}`)
  equal(meters.stale, 'true', 'R3: the meters are marked stale')
  await clearToasts(page)

  // R4. Pressing Run again and again on a cart that does not build shows one note, not a pile.
  for (let i = 0; i < 5; i++) await page.click('.studio-preview [data-action=run]')
  await page.wait(300)
  const notes = (await toastTexts(page)).filter((t) => t.includes('was not run'))
  equal(notes.length, 1, 'R4: "not run" notes on screen after five presses of Run')
  await page.screenshot(`${OUT}/R4-one-note.png`)
  await clearToasts(page)

  // R6. A preview dragged to its widest on a big window must not squeeze the tool area
  //     to nothing when the window is narrower (it left 28 px of editor at 900 px).
  //     The tools are laid out for 408 px and more (tests/ui/tool-code/contract.mjs).
  await page.eval(() => document.querySelector('.studio-split > .lt-split__divider').focus())
  await page.key('End')
  for (const width of [1280, 1000, 900]) {
    await page.size(width, 760)
    await page.wait(400)
    const tool = await page.eval(() => Math.round(document.querySelector('.studio-work').getBoundingClientRect().width))
    check(tool >= 407, `R6: at ${width} px the tool area is ${tool} px wide`)
    await page.screenshot(`${OUT}/R6-wide-preview-${width}.png`)
  }
  // Five tabs need about 500 px; in a narrower tool area the strip scrolls, and the
  // keyboard brings each tab into view.
  await page.eval(() => document.querySelector('.studio .lt-tab[aria-selected=true]').focus())
  for (let i = 0; i < 4; i++) {
    await page.key('ArrowRight')
    await page.wait(150)
    const seen = await page.eval(() => {
      const strip = document.querySelector('.studio-work__tabs').getBoundingClientRect()
      const r = document.activeElement.getBoundingClientRect()
      return { id: document.activeElement.dataset.id, inside: r.right <= strip.right + 0.5 && r.left >= strip.left - 0.5, tab: [Math.round(r.left), Math.round(r.right)], strip: [Math.round(strip.left), Math.round(strip.right)] }
    })
    check(seen.inside, `R6: the focused tab is out of view in a narrow tool area: ${JSON.stringify(seen)}`)
  }
  await page.screenshot(`${OUT}/R6-narrow-tabs.png`)
  for (let i = 0; i < 4; i++) await page.key('ArrowLeft')
  await page.key('Enter')
  await page.eval(() => document.querySelector('.studio-split > .lt-split__divider').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
  await page.size(1280, 800)
  await page.wait(300)

  // Gutter markers show the message on hover (spec §6 Code); not a defect, a check.
  await page.click('textarea.code-input')
  const hover = await page.eval(() => {
    const line = document.querySelector('.code-numbers > *:nth-child(1)')
    const r = line.getBoundingClientRect()
    return { x: r.x + 6, y: r.y + r.height / 2 }
  })
  await page.mouse(hover.x, hover.y)
  await page.wait(500)
  const hoverText = await page.eval(() => document.querySelector('.code-hover:not([hidden])')?.textContent ?? '')
  check(/zzz/.test(hoverText), `gutter hover on line 1 shows the error, got "${hoverText}"`)
  await page.screenshot(`${OUT}/R7-gutter-hover.png`)

  // R9. Starting from an empty editor: the cart builds, runs to a dark screen, and the
  //     status says why, until there is a draw().
  await page.click('textarea.code-input')
  await page.key('a', { mods: [mod] })
  await page.key('Backspace')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.build === 'ok'`, 4000)
  await page.waitFor(`!document.querySelector('.studio-status__note').hidden`, 2000)
  check(/no draw\(\)/.test(await page.text('.studio-status__note')), 'R9: the note names the missing draw()')
  await page.click('.studio-preview [data-action=run]')
  await page.wait(300)
  await page.screenshot(`${OUT}/R9-no-draw.png`)
  await page.click('textarea.code-input')
  await page.type(null, 'fn draw() {\nclear(2)\n}')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.build === 'ok'`, 3000)
  await page.waitFor(`document.querySelector('.studio-status__note').hidden`, 3000)
  await page.screenshot(`${OUT}/R9-with-draw.png`)

  // R10. An edited library game could never be had back as the library has it:
  //      #studio-<slug> keeps the edits (rightly, for a reload) and said nothing.
  await page.goto('#studio-hello-lantern')
  await dialogOpen(page, 'Replace your cart?')
  await dialogButton(page, 'Replace it')
  await dialogsGone(page)
  await page.waitFor(`window.lantern.workspace.slug === 'hello-lantern'`, 4000)
  const original = await code(page)
  await addMark(page, mod)
  await reloadStudio(page)
  await page.waitFor(`[...document.querySelectorAll('.lt-toast')].some((t) => t.textContent.includes('Start over'))`, 4000)
  check((await code(page)).includes(MARK), 'R10: the reload kept the edit')
  await page.wait(400) // the toast fades in
  await page.screenshot(`${OUT}/R10-start-over-offer.png`)
  await page.click('.lt-toast .lt-toast__action')
  await dialogOpen(page, 'Replace your cart?')
  await dialogButton(page, 'Replace it')
  await dialogsGone(page)
  await page.waitFor(`!window.lantern.workspace.dirty`, 4000)
  equal(await code(page), original, 'R10: Start over brings back the library\'s code')
  equal((await studioState(page)).slug, 'hello-lantern', 'R10: and it is still the library game')

  // R11. While the code does not build, a running preview is the cart from the last
  //      Run; the status says so, and stops saying it when the console stops.
  await clearToasts(page)
  await page.click('.studio-preview [data-action=run]')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.state === 'running'`, 3000)
  await page.click('textarea.code-input')
  await page.eval(() => {
    const ta = document.querySelector('textarea.code-input')
    ta.setSelectionRange(ta.value.length, ta.value.length)
  })
  await page.type(null, '\nzz')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.build === 'error'`, 4000)
  await page.waitFor(`/still runs/.test(document.querySelector('.studio-status__note').textContent) && !document.querySelector('.studio-status__note').hidden`, 2000)
  await page.screenshot(`${OUT}/R11-behind.png`)
  await page.click('.studio-preview [data-action=stop]')
  await page.waitFor(`document.querySelector('.studio-status__note').hidden`, 2000)
}
