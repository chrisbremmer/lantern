// Regression checks for the defects found in the review of the studio frame and the
// Code tool (notes/review/web-studio-code.md). Each block names the defect it guards.
//
//   node scripts/browser.js run tests/ui/review-studio-code/regressions.mjs

import { openStudio, studioState, modKey, dialogOpen, dialogButton, dialogsGone, clearToasts, paste, check, equal } from '../studio/helpers.mjs'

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
  await page.eval(() => document.querySelector('[data-action=run]').focus())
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
  for (let i = 0; i < 5; i++) await page.click('[data-action=run]')
  await page.wait(300)
  const notes = (await toastTexts(page)).filter((t) => t.includes('was not run'))
  equal(notes.length, 1, 'R4: "not run" notes on screen after five presses of Run')
  await page.screenshot(`${OUT}/R4-one-note.png`)
  await clearToasts(page)

  // R6. The preview never squeezes the tool tabs: a remembered wide preview, then a narrow window.
  await page.eval(() => {
    const divider = document.querySelector('.studio-split > .lt-split__divider')
    divider.focus()
  })
  await page.key('End') // the widest preview the divider allows
  await page.wait(200)
  for (const width of [1280, 1000, 900]) {
    await page.size(width, 760)
    await page.wait(400)
    const tabs = await page.eval(() => {
      const strip = document.querySelector('.studio-work').getBoundingClientRect()
      return [...document.querySelectorAll('.studio .lt-tab')].map((t) => {
        const r = t.getBoundingClientRect()
        return { id: t.dataset.id, inside: r.right <= strip.right + 0.5 && r.left >= strip.left - 0.5 }
      })
    })
    const clipped = tabs.filter((t) => !t.inside).map((t) => t.id)
    check(clipped.length === 0, `R6: at ${width} px wide the tabs ${clipped.join(', ')} are cut off by the preview`)
    await page.screenshot(`${OUT}/R6-wide-preview-${width}.png`)
  }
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

  // R8. The indent buttons say what they do (they were a bare pair of chevrons).
  const barLabels = await page.eval(() => [...document.querySelectorAll('.code-bar button')].map((b) => b.textContent.trim()))
  check(barLabels.includes('Indent') && barLabels.includes('Outdent'), `R8: the code toolbar shows ${JSON.stringify(barLabels)}`)

  // R9. Starting from an empty editor: the cart builds, runs to a dark screen, and the
  //     status says why, until there is a draw().
  await page.click('textarea.code-input')
  await page.key('a', { mods: [mod] })
  await page.key('Backspace')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.build === 'ok'`, 4000)
  await page.waitFor(`!document.querySelector('.studio-status__note').hidden`, 2000)
  check(/no draw\(\)/.test(await page.text('.studio-status__note')), 'R9: the note names the missing draw()')
  await page.click('[data-action=run]')
  await page.wait(300)
  await page.screenshot(`${OUT}/R9-no-draw.png`)
  await page.click('textarea.code-input')
  await page.type(null, 'fn draw() {\nclear(2)')
  await page.waitFor(`document.querySelector('.studio-status__note').hidden`, 3000)
  await page.screenshot(`${OUT}/R9-with-draw.png`)
}
