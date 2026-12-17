// The studio's questions and side doors: replacing a cart that has unexported work,
// leaving for the library, dropping a file, choosing a file, the save-file fallback,
// carts that cannot be loaded, "#studio-<slug>" for a game that does not exist,
// and the split between tool and preview.
//
//   node scripts/browser.js run tests/ui/studio/flows.mjs
//
// Screenshots go to out/ui/studio/flows-*.png.

import { check, equal, mounted, openStudio, reloadStudio, modKey, studioState, dialogOpen, dialogButton, dialogsGone, paste, tinyCart, clearToasts } from './helpers.mjs'

const rename = (page, title) => page.eval((value) => window.lantern.workspace.edit('meta', 'Rename cart', (cart) => void (cart.meta.title = value)), title)

/** Drop files on the studio the way the browser does: real DataTransfer, real events. */
function dropFiles(page, files) {
  return page.eval((list) => {
    const transfer = new DataTransfer()
    for (const [name, text] of list) transfer.items.add(new File([text], name, { type: 'text/plain' }))
    const target = document.querySelector('.studio-stage')
    for (const type of ['dragenter', 'dragover', 'drop']) {
      target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }))
    }
  }, files)
}

export default async (page) => {
  await page.size(1280, 800)
  const shot = (name) => page.screenshot(`out/ui/studio/flows-${name}.png`)

  // ── 1. "#studio-<slug>" with unexported work asks first ────────────────────────
  await openStudio(page, '#studio')
  const mod = await modKey(page)
  let s = await studioState(page)
  equal([s.title, s.slug, s.dirty, s.hash], ['Untitled', null, false, '#studio'], 'a first visit opens the starter cart')
  await rename(page, 'My Own Game')
  await page.goto('#studio-hello-lantern')
  await dialogOpen(page, 'Replace your cart?')
  const question = await page.text('.lt-backdrop:not(.is-leaving) .lt-dialog__body')
  check(question.includes('My Own Game') && question.includes('Hello Lantern'), `the question names both carts: "${question}"`)
  equal((await studioState(page)).title, 'My Own Game', 'nothing is replaced before the answer')
  await shot('1-replace')

  // "Keep my cart": the cart stays and the address goes back to #studio.
  await dialogButton(page, 'Keep my cart')
  await dialogsGone(page)
  await page.waitFor(`location.hash === '#studio'`)
  s = await studioState(page)
  equal([s.title, s.dirty], ['My Own Game', true], 'the cart was kept')

  // Escape is the same as keeping.
  await page.goto('#studio-hello-lantern')
  await dialogOpen(page, 'Replace your cart?')
  await page.key('Escape')
  await dialogsGone(page)
  await page.waitFor(`location.hash === '#studio'`)
  equal((await studioState(page)).title, 'My Own Game', 'Escape keeps the cart')

  // "Export first…" shows the cart text, then asks again.
  await page.eval(() => {
    window.copied = []
    navigator.clipboard.writeText = async (text) => void window.copied.push(text)
  })
  await page.goto('#studio-hello-lantern')
  await dialogOpen(page, 'Replace your cart?')
  await dialogButton(page, 'Export first…')
  await dialogOpen(page, 'Export cart')
  await dialogButton(page, 'Copy to clipboard')
  await page.waitFor('window.copied.length === 1')
  check(await page.eval(() => window.copied[0].includes('title: My Own Game')), 'the cart that is about to go was copied')
  await dialogButton(page, 'Close')
  // Exported now, so there is nothing left to lose and the game is loaded without a second question.
  await page.waitFor(`window.lantern.workspace.slug === 'hello-lantern'`, 6000)
  await dialogsGone(page)
  s = await studioState(page)
  equal([s.title, s.slug, s.dirty, s.hash, s.barTitle], ['Hello Lantern', 'hello-lantern', false, '#studio-hello-lantern', 'Hello Lantern'], 'after exporting, the library game replaces the cart')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.build === 'ok'`)

  // "Replace it" does so at once.
  await page.goto('#studio')
  await page.eval((text) => window.lantern.workspace.load(text), tinyCart('Throwaway'))
  await rename(page, 'Throwaway Two')
  await page.goto('#studio-hello-lantern')
  await dialogOpen(page, 'Replace your cart?')
  await dialogButton(page, 'Replace it')
  await page.waitFor(`window.lantern.workspace.slug === 'hello-lantern'`, 6000)
  await dialogsGone(page)
  equal((await studioState(page)).title, 'Hello Lantern', '"Replace it" loads the game')

  // The same slug again does not reload it, so edits to a library game stay.
  await rename(page, 'Hello Tweaked')
  await page.goto('#studio')
  await page.goto('#studio-hello-lantern')
  await page.frames(5)
  s = await studioState(page)
  equal([s.title, s.dialogs.length], ['Hello Tweaked', 0], 'opening the game you are already editing asks nothing and keeps your edits')

  // A game that does not exist: a message, and the studio stays usable. (The 404 is the point.)
  page.allowErrors(/no-such-game|404|Failed to load resource/)
  await page.goto('#studio-no-such-game')
  await page.waitFor(`document.querySelector('.lt-toast[data-kind=error]') !== null`, 6000)
  const missing = await page.text('.lt-toast[data-kind=error] .lt-toast__text')
  check(/no-such-game/.test(missing), `a missing game is explained: "${missing}"`)
  await page.waitFor(`location.hash === '#studio-hello-lantern' || location.hash === '#studio'`)
  equal((await studioState(page)).title, 'Hello Tweaked', 'and the cart is untouched')
  await clearToasts(page)

  // ── 2. back to the library: the unsaved-changes dialog ─────────────────────────
  await page.click('[data-action=back]')
  await dialogOpen(page, 'Unsaved changes')
  const leaving = await page.text('.lt-backdrop:not(.is-leaving) .lt-dialog__body')
  check(/Hello Tweaked/.test(leaving) && /draft/i.test(leaving) && /export/i.test(leaving), `the dialog says what is at stake: "${leaving}"`)
  await shot('2-leave')
  await dialogButton(page, 'Keep editing')
  await dialogsGone(page)
  equal(await page.eval(() => window.lantern.route.view), 'studio', '"Keep editing" stays')
  await page.click('[data-action=back]')
  await dialogOpen(page, 'Unsaved changes')
  await dialogButton(page, 'Go to the library')
  await mounted(page, 'library')
  equal(await page.eval(() => [location.hash, window.lantern.workspace.cart.meta.title, window.lantern.workspace.dirty]), ['#library', 'Hello Tweaked', true], 'leaving keeps the cart in the workspace')
  equal(await page.eval(() => JSON.parse(localStorage.getItem('lantern.draft')).text.includes('title: Hello Tweaked')), true, 'and in the saved draft')
  await dialogsGone(page)

  // With nothing unexported, Back just goes.
  await openStudio(page, '#studio')
  await page.eval(() => window.lantern.workspace.markClean())
  await page.frames(2)
  await page.click('[data-action=back]')
  await mounted(page, 'library')
  equal(await page.eval(() => document.querySelectorAll('.lt-backdrop:not(.is-leaving)').length), 0, 'a clean cart leaves without a question')

  // Leaving by the shell's own navigation with a dialog open closes the dialog.
  await openStudio(page, '#studio')
  await page.click('[data-action=details]')
  await dialogOpen(page, 'Cart details')
  await page.goto('#manual')
  await mounted(page, 'manual')
  await dialogsGone(page)

  // Play: the top-bar button is a link to the full-screen player with this cart.
  await openStudio(page, '#studio')
  equal(await page.eval(() => document.querySelector('[data-action=play]').getAttribute('href')), '#play', 'Play is a link to "#play"')
  await page.click('[data-action=play]')
  await mounted(page, 'play')
  equal(await page.eval(() => window.lantern.workspace.cart.meta.title), 'Hello Tweaked', 'the player gets the workspace cart')
  await page.goto('#studio')
  await mounted(page, 'studio')

  // ── 3. dropping a .lantern file anywhere on the studio ─────────────────────────
  await openStudio(page, '#studio')
  await page.eval(() => window.lantern.workspace.markClean())
  await dropFiles(page, [['dropped.lantern', tinyCart('Dropped In', 9)]])
  await page.waitFor(`window.lantern.workspace.cart.meta.title === 'Dropped In'`, 4000)
  s = await studioState(page)
  equal([s.barTitle, s.slug, s.dirty], ['Dropped In', null, false], 'a dropped cart file is loaded')
  check((await page.text('.lt-toast:last-child .lt-toast__text')).includes('Loaded “Dropped In” from dropped.lantern'), 'and confirmed with its file name')
  await clearToasts(page)

  // A dropped file that is not a cart is refused with the reason, and nothing changes.
  await dropFiles(page, [['holiday.txt', 'Dear all,\nthe weather is fine.']])
  await dialogOpen(page, 'That file was not loaded')
  const refused = await page.text('.lt-backdrop:not(.is-leaving) .lt-dialog__body')
  check(/holiday\.txt/.test(refused) && /does not look like a cart/.test(refused), `the refusal names the file and the reason: "${refused}"`)
  await shot('3-drop-refused')
  await dialogButton(page, 'OK')
  await dialogsGone(page)
  equal((await studioState(page)).title, 'Dropped In', 'the cart is untouched')

  // A ROM file is recognised and explained.
  await dropFiles(page, [['game.rom', 'LNTN\u0001\u0000\u0000\u0000binary']])
  await dialogOpen(page, 'That file was not loaded')
  check(/ROM/.test(await page.text('.lt-backdrop:not(.is-leaving) .lt-dialog__body')), 'a ROM is called a ROM')
  await dialogButton(page, 'OK')
  await dialogsGone(page)

  // A drop onto unexported work asks before replacing.
  await rename(page, 'Dropped And Edited')
  await dropFiles(page, [['other.lantern', tinyCart('Second Drop', 8)]])
  await dialogOpen(page, 'Replace your cart?')
  await dialogButton(page, 'Keep my cart')
  await dialogsGone(page)
  equal((await studioState(page)).title, 'Dropped And Edited', 'the drop was called off')
  await dropFiles(page, [['other.lantern', tinyCart('Second Drop', 8)]])
  await dialogOpen(page, 'Replace your cart?')
  await dialogButton(page, 'Replace it')
  await page.waitFor(`window.lantern.workspace.cart.meta.title === 'Second Drop'`, 4000)
  await dialogsGone(page)
  await clearToasts(page)

  // While something is dragged over the studio, it shows where it will land.
  await page.eval(() => {
    const transfer = new DataTransfer()
    transfer.items.add(new File(['x'], 'a.lantern'))
    document.querySelector('.studio-stage').dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: transfer }))
  })
  await page.frames(2)
  check(await page.eval(() => document.querySelector('.studio').classList.contains('is-drop-target')), 'the studio is marked while a file is over it')
  await shot('3-dragover')
  await page.eval(() => document.querySelector('.studio-stage').dispatchEvent(new DragEvent('dragleave', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() })))

  // ── 4. the Import dialog's file button, and the replace question from inside it ─
  await rename(page, 'About To Go')
  await page.eval((text) => {
    // Stand in for the file chooser: the kit asks an <input type=file> it creates.
    const original = HTMLInputElement.prototype.click
    HTMLInputElement.prototype.click = function click() {
      if (this.type !== 'file') return original.call(this)
      const transfer = new DataTransfer()
      transfer.items.add(new File([text], 'picked.lantern', { type: 'text/plain' }))
      this.files = transfer.files
      this.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }, tinyCart('Picked File', 10))
  await page.click('[data-action=import]')
  await dialogOpen(page, 'Import a cart')
  await page.click('[data-action=choose-file]')
  await page.waitFor(`document.querySelector('[data-field=cart-text]').value.includes('title: Picked File')`, 3000)
  check((await page.text('.studio-import__file')).includes('picked.lantern'), 'the chosen file is named and its text shown for a look before loading')
  await dialogButton(page, 'Load cart')
  await dialogOpen(page, 'Replace your cart?')
  await shot('4-import-replace')
  await dialogButton(page, 'Keep my cart')
  await page.wait(250)
  check(await page.eval(() => [...document.querySelectorAll('.lt-backdrop:not(.is-leaving) .lt-dialog__title')].some((t) => t.getAttribute('aria-label') === 'Import a cart')), 'saying no returns to the Import dialog with the text still there')
  equal(await page.eval(() => document.querySelector('[data-field=cart-text]').value.includes('title: Picked File')), true, 'the text is kept')
  await dialogButton(page, 'Load cart')
  await dialogOpen(page, 'Replace your cart?')
  await dialogButton(page, 'Replace it')
  await page.waitFor(`window.lantern.workspace.cart.meta.title === 'Picked File'`, 4000)
  await dialogsGone(page)
  await clearToasts(page)

  // Cancel and Escape close the Import dialog without touching the cart.
  await page.click('[data-action=import]')
  await dialogOpen(page, 'Import a cart')
  await paste(page, tinyCart('Never Loaded'))
  await page.key('Escape')
  await dialogsGone(page)
  equal((await studioState(page)).title, 'Picked File', 'Escape loads nothing')
  check(await page.eval(() => document.activeElement?.dataset.action === 'import'), 'focus returns to the Import button')

  // A cart pasted inside a Markdown code fence, with Windows line ends, is accepted.
  await page.click('[data-action=import]')
  await dialogOpen(page, 'Import a cart')
  await paste(page, '```\n' + tinyCart('Fenced In').replace(/\n/g, '\r\n') + '```\n')
  await dialogButton(page, 'Load cart')
  await page.waitFor(`window.lantern.workspace.cart.meta.title === 'Fenced In'`, 4000)
  await dialogsGone(page)
  await clearToasts(page)

  // ── 5. export when the clipboard is refused; the save-file attempt fails quietly ─
  await page.eval(() => {
    navigator.clipboard.writeText = async () => {
      throw new DOMException('denied', 'NotAllowedError')
    }
    document.execCommand = () => false
    window.__clicks = []
    const original = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = function click() {
      if (this.download) throw new Error('downloads are blocked here')
      return original.call(this)
    }
  })
  await rename(page, 'Hard To Export')
  await page.click('[data-action=export]')
  await dialogOpen(page, 'Export cart')
  await dialogButton(page, 'Copy to clipboard')
  await page.frames(5)
  check(await page.eval(() => [...document.querySelectorAll('.lt-backdrop:not(.is-leaving) .lt-dialog__title')].some((t) => t.getAttribute('aria-label') === 'Export cart')), 'with the clipboard refused the dialog stays, with the text selected to copy by hand')
  const selected = await page.eval(() => {
    const area = document.querySelector('.lt-dialog textarea')
    return [document.activeElement === area, area.selectionStart, area.selectionEnd === area.value.length, area.value === window.lantern.workspace.toText()]
  })
  equal(selected, [true, 0, true, true], 'the whole cart text is selected in the text box')
  await dialogButton(page, 'Save file')
  await page.frames(5)
  await shot('5-export-fallback')
  await dialogButton(page, 'Close')
  await dialogsGone(page)
  equal(page.errors().filter((e) => !/no-such-game|404|Failed to load resource/.test(e.text)).length, 0, 'a refused clipboard and a blocked download raise no error')
  await clearToasts(page)

  // A cart that cannot be written as text says why instead of exporting nonsense.
  await page.eval(() => window.lantern.workspace.edit('code', 'Type', (cart) => void (cart.code = 'fn draw() {}\n== sprites ==\n')))
  await page.click('[data-action=export]')
  await dialogOpen(page, 'This cart cannot be exported yet')
  const why = await page.text('.lt-backdrop:not(.is-leaving) .lt-dialog__body')
  check(/==/.test(why), `the reason is given: "${why}"`)
  await shot('5-export-refused')
  await dialogButton(page, 'OK')
  await dialogsGone(page)
  await page.waitFor(`document.querySelector('.studio-preview').dataset.build === 'error'`, 4000)
  const cartProblem = (await studioState(page)).problems[0]
  check(/^2\b/.test(cartProblem.trim()) || /line 2/.test(cartProblem), `the build status points at the code line: "${cartProblem}"`)
  await page.key('z', { mods: [mod] })

  // ── 6. the split between tool and preview ──────────────────────────────────────
  const widths = () => page.eval(() => [Math.round(document.querySelector('.studio-work').getBoundingClientRect().width), Math.round(document.querySelector('.studio-preview').getBoundingClientRect().width)])
  const [toolWidth, previewWidth] = await widths()
  equal(previewWidth, 432, 'at 1280 the preview starts 432 px wide (a 2× screen)')
  equal(await page.eval(() => document.querySelector('.studio-preview').dataset.scale), '2', 'at 2× scale')
  check(toolWidth >= 600, `the tool area gets the rest: ${toolWidth}px`)
  const gutter = await page.rect('.studio-split > .lt-split__divider')
  await page.drag(gutter.x + gutter.width / 2, gutter.y + 200, gutter.x + gutter.width / 2 - 200, gutter.y + 200)
  await page.frames(3)
  const [, wider] = await widths()
  equal(wider, 632, 'dragging the gutter left by 200 px widens the preview by 200 px')
  equal(await page.eval(() => document.querySelector('.studio-preview').dataset.scale), '3', 'and the screen steps up to 3×')
  equal(await page.eval(() => {
    const canvas = document.querySelector('.studio-preview__canvas').getBoundingClientRect()
    return [Math.round(canvas.width), Math.round(canvas.height)]
  }), [576, 384], 'a whole-number scale: 576 × 384')
  await shot('6-split-wide')
  // The keyboard moves the gutter too, and the limits hold.
  await page.eval(() => document.querySelector('.studio-split > .lt-split__divider').focus())
  for (let i = 0; i < 40; i++) await page.key('ArrowRight')
  const [, narrow] = await widths()
  equal(narrow, 288, 'the preview never gets narrower than 288 px')
  equal(await page.eval(() => document.querySelector('.studio-preview').dataset.scale), '1', 'where the screen is 1×')
  await page.frames(3)
  await shot('6-split-narrow')
  check(await page.eval(() => {
    const pane = document.querySelector('.studio-preview').getBoundingClientRect()
    return [...document.querySelectorAll('.studio-preview__controls > *, .studio-meters > *, .studio-status')].every((el) => {
      const r = el.getBoundingClientRect()
      return r.left >= pane.left - 0.5 && r.right <= pane.right + 0.5
    })
  }), 'nothing in the narrowest preview sticks out of it')
  // The width is remembered.
  await page.key('ArrowLeft')
  const [, remembered] = await widths()
  await reloadStudio(page)
  equal((await widths())[1], remembered, 'the split is where it was after a reload')
}
