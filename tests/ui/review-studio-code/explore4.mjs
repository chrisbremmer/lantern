// Review: import odd input, open library game over unsaved work, route switching, fast clicks.
import { openStudio, studioState, modKey, dialogOpen, dialogButton, dialogsGone, clearToasts, paste, tinyCart } from '../studio/helpers.mjs'

const OUT = 'out/ui/review-studio-code'
const log = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))))
const toasts = (page) => page.eval(() => [...document.querySelectorAll('.lt-toast')].map((t) => t.textContent))
const dialogText = (page) => page.eval(() => [...document.querySelectorAll('.lt-backdrop:not(.is-leaving) .lt-dialog')].map((d) => d.textContent.slice(0, 300)))

export default async (page) => {
  page.allowErrors()
  await page.size(1280, 800)
  await openStudio(page, '#studio')
  const mod = await modKey(page)

  // 1. Import: empty text, Load
  await page.click('[data-action=import]')
  await dialogOpen(page, 'Import a cart')
  await dialogButton(page, 'Load cart')
  await page.wait(400)
  log('import empty:', await dialogText(page), await toasts(page))
  await page.screenshot(`${OUT}/20-import-empty.png`)

  // 2. garbage
  await page.click('.lt-dialog textarea')
  await paste(page, 'hello world this is not a cart')
  await dialogButton(page, 'Load cart')
  await page.wait(400)
  log('import garbage:', await dialogText(page), await toasts(page))
  await page.screenshot(`${OUT}/21-import-garbage.png`)

  // 3. a cart with a code error
  await page.click('.lt-dialog textarea')
  await page.key('a', { mods: [mod] })
  await paste(page, 'lantern cart v1\ntitle: Broken\n\n== code ==\nfn draw() { clear(zzz) }\n')
  await dialogButton(page, 'Load cart')
  await page.wait(600)
  log('import broken:', await dialogText(page), await toasts(page), await studioState(page))
  await page.screenshot(`${OUT}/22-import-broken.png`)
  await dialogsGone(page).catch(() => {})
  // can we undo the import?
  await page.click('textarea.code-input')
  await page.key('z', { mods: [mod] })
  await page.wait(300)
  log('undo after import:', await studioState(page), await toasts(page))

  // 4. Now unsaved edits, then go to #studio-hello-lantern
  await clearToasts(page).catch(() => {})
  await page.type('textarea.code-input', '\n// my edit')
  await page.wait(300)
  await page.goto('#studio-hello-lantern')
  await page.wait(1200)
  log('goto hello over unsaved:', await dialogText(page), await studioState(page))
  await page.screenshot(`${OUT}/23-replace-ask.png`)
  // press escape: what happens?
  await page.key('Escape')
  await page.wait(500)
  log('after escape:', await dialogText(page), await studioState(page))

  // 5. title dialog
  await page.click('.studio-title').catch((e) => log('title click', e.message))
  await page.wait(400)
  log('title dialog:', await dialogText(page))
  await page.screenshot(`${OUT}/24-meta.png`)
  await page.key('Escape')
  await page.wait(400)

  // 6. Fast repeated Run / Stop / Reset clicks
  for (let i = 0; i < 6; i++) {
    await page.click('[data-action=run]').catch((e) => log('run', e.message))
  }
  await page.wait(200)
  for (let i = 0; i < 4; i++) {
    await page.click('[data-action=reset]').catch((e) => log('reset', e.message))
    await page.click('[data-action=stop]').catch((e) => log('stop', e.message))
    await page.click('[data-action=run]').catch((e) => log('run', e.message))
  }
  await page.wait(600)
  log('after hammering:', await studioState(page), await toasts(page))
  await page.screenshot(`${OUT}/25-hammer.png`)

  // 7. switch tabs mid-typing and back; undo from another tab
  await page.click('textarea.code-input')
  await page.type('textarea.code-input', 'abc')
  await page.click('.lt-tab[data-id=sprites]')
  await page.wait(600)
  await page.key('z', { mods: [mod] })
  await page.wait(300)
  log('undo on sprites tab:', await studioState(page), await toasts(page))
  await page.click('.lt-tab[data-id=code]')
  await page.wait(400)
  log('code after', (await page.eval(() => document.querySelector('textarea.code-input').value)).slice(-40))
  await page.screenshot(`${OUT}/26-back-to-code.png`)

  // 8. leave to library mid-typing and come back
  await page.type('textarea.code-input', 'xyz')
  await page.goto('#library')
  await page.wait(600)
  await page.goto('#studio')
  await page.wait(1200)
  log('after library and back', await studioState(page))
  log('code tail', (await page.eval(() => document.querySelector('textarea.code-input')?.value))?.slice(-40))
  // back button
  await page.click('[data-action=back]').catch((e) => log('back', e.message))
  await page.wait(500)
  log('after back button', await dialogText(page), await studioState(page))
  await page.screenshot(`${OUT}/27-back.png`)
  log('errors', page.errors())
}
