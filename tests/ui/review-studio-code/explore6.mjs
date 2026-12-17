// Review: undo at awkward moments (text fields, dialogs), import over unsaved work, huge code.
import { openStudio, studioState, modKey, dialogOpen, dialogButton, dialogsGone, clearToasts, paste } from '../studio/helpers.mjs'
import { activeElement } from '../shell/helpers.mjs'

const OUT = 'out/ui/review-studio-code'
const log = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))))
const code = (page) => page.eval(() => document.querySelector('textarea.code-input').value)

export default async (page) => {
  page.allowErrors()
  await page.size(1280, 800)
  await openStudio(page, '#studio-hello-lantern')
  const mod = await modKey(page)
  await page.click('textarea.code-input')
  await page.key('End', { mods: [mod] })
  await page.type(null, '\n// EDIT ONE')
  await page.wait(300)

  // A: undo in find field
  await page.key('f', { mods: [mod] })
  await page.wait(200)
  await page.type(null, 'glowx')
  await page.key('z', { mods: [mod] })
  await page.wait(300)
  log('A find field value', await page.eval(() => document.activeElement.value), 'code has edit:', (await code(page)).includes('EDIT ONE'), await activeElement(page))
  await page.key('Escape')

  // B: undo in the cart details title field
  await page.click('.studio-title')
  await dialogOpen(page, 'Cart details')
  await page.type(null, 'zz')
  await page.key('z', { mods: [mod] })
  await page.wait(300)
  log('B title field', await page.eval(() => document.activeElement.value), 'code has edit:', (await code(page)).includes('EDIT ONE'))
  // mod+Enter inside dialog
  await page.key('Enter', { mods: [mod] })
  await page.wait(400)
  log('B mod+enter in dialog', await studioState(page))
  await page.key('Escape')
  await dialogsGone(page).catch(() => log('dialog still open'))

  // restore edit
  await page.click('textarea.code-input')
  await page.key('End', { mods: [mod] })
  if (!(await code(page)).includes('EDIT ONE')) await page.type(null, '\n// EDIT ONE')
  await page.wait(300)

  // C: undo with export dialog open (focus on the dialog)
  await page.click('[data-action=export]')
  await dialogOpen(page, 'Export cart')
  await page.key('z', { mods: [mod] })
  await page.wait(300)
  log('C export dialog, code has edit:', (await code(page)).includes('EDIT ONE'), await studioState(page))
  await page.key('Escape')
  await dialogsGone(page).catch(() => {})
  await page.click('textarea.code-input')
  await page.key('End', { mods: [mod] })
  if (!(await code(page)).includes('EDIT ONE')) await page.type(null, '\n// EDIT ONE')
  await page.wait(300)

  // D: Import over unsaved work
  await page.click('[data-action=import]')
  await dialogOpen(page, 'Import a cart')
  await page.click('.lt-dialog textarea')
  await paste(page, 'lantern cart v1\ntitle: Other\n\n== code ==\nfn draw() { clear(3) }\n')
  await dialogButton(page, 'Load cart')
  await page.wait(500)
  log('D import over unsaved', await page.eval(() => [...document.querySelectorAll('.lt-backdrop:not(.is-leaving) .lt-dialog__title')].map((t) => t.getAttribute('aria-label'))))
  await page.screenshot(`${OUT}/40-import-over-unsaved.png`)
  await dialogButton(page, 'Keep my cart').catch((e) => log('D', e.message))
  await page.wait(400)
  log('D after keep', await page.eval(() => [...document.querySelectorAll('.lt-backdrop:not(.is-leaving) .lt-dialog__title')].map((t) => t.getAttribute('aria-label'))), (await studioState(page)).title)
  await page.key('Escape')
  await dialogsGone(page).catch(() => {})

  // E: huge code (over 64 KB of bytecode?) and a long line
  const many = Array.from({ length: 3000 }, (_, i) => `fn f${i}() -> int { return ${i} * 3 + ${i} }`).join('\n')
  await page.click('textarea.code-input')
  await page.key('a', { mods: [mod] })
  const t0 = Date.now()
  await paste(page, many + '\nfn draw() { clear(1) }\n')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.build !== 'none'`, 10000)
  await page.wait(1500)
  log('E big paste took ms', Date.now() - t0, await studioState(page))
  await page.screenshot(`${OUT}/41-huge.png`)
  await page.key('z', { mods: [mod] })
  await page.wait(1200)
  log('E undo big paste', (await studioState(page)).status, (await code(page)).length)
  const longLine = 'var s = "' + 'x'.repeat(500) + '"'
  await page.key('End', { mods: [mod] })
  await paste(page, '\n' + longLine)
  await page.wait(800)
  await page.screenshot(`${OUT}/42-long-line.png`)
  log('E long line', (await studioState(page)).problems)
}
