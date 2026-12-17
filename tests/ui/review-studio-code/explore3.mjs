// Review: run a typed game, jump from problems, undo/redo around runs, reload (draft), export/import.
import { openStudio, studioState, modKey, reloadStudio, litPixels, dialogOpen, dialogButton, dialogsGone, clearToasts, paste } from '../studio/helpers.mjs'

const OUT = 'out/ui/review-studio-code'
const log = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))))

const GAME = `var x = 90
fn update() {
if held(BTN_RIGHT) { x += 1 }
if held(BTN_LEFT) { x -= 1 }
}
fn draw() {
clear(1)
fill(x, 60, 8, 8, 10)
print("HI", 4, 4, 7)
}`

export default async (page) => {
  page.allowErrors()
  await page.size(1280, 800)
  await openStudio(page, '#studio')
  const mod = await modKey(page)
  await page.click('textarea')
  await page.key('a', { mods: [mod] })
  await page.key('Backspace')
  await page.type('textarea', GAME)
  await page.wait(800)
  log('typed', await studioState(page))
  await page.click('.studio-run, [data-action=run]').catch((e) => log('no run selector', e.message))
  await page.wait(800)
  log('after run', await studioState(page), await litPixels(page))
  await page.screenshot(`${OUT}/10-running.png`)

  // break it while running
  await page.click('textarea')
  await page.key('End', { mods: [mod] })
  await page.type('textarea', '\nfn bad() -> int { return "s" }')
  await page.wait(900)
  log('broken while running', await studioState(page))
  await page.screenshot(`${OUT}/11-broken-while-running.png`)

  // click studio problem row
  await page.click('.studio-problem')
  await page.wait(400)
  log('after clicking studio problem', await page.eval(() => ({ focus: document.activeElement?.tagName + '.' + document.activeElement?.className, sel: [document.querySelector('textarea').selectionStart, document.querySelector('textarea').selectionEnd], status: document.querySelector('.code-status, [class*=code-status]')?.textContent })))
  await page.screenshot(`${OUT}/12-jump.png`)

  // undo everything until clean, fast
  for (let i = 0; i < 40; i++) await page.key('z', { mods: [mod] })
  await page.wait(700)
  log('after many undo', await studioState(page))
  log('text head', (await page.eval(() => document.querySelector('textarea').value)).slice(0, 60))
  await page.screenshot(`${OUT}/13-undo-all.png`)
  // redo all
  for (let i = 0; i < 40; i++) await page.key('z', { mods: [mod, 'Shift'] })
  await page.wait(700)
  log('after many redo', await studioState(page))
  log('text', (await page.eval(() => document.querySelector('textarea').value)))

  // Reload: draft should survive
  await reloadStudio(page)
  await page.wait(500)
  log('after reload', await studioState(page))
  log('text after reload', (await page.eval(() => document.querySelector('textarea').value)).slice(-60))
  await page.screenshot(`${OUT}/14-after-reload.png`)

  // Export dialog
  await page.click('[data-action=export]').catch(async () => { log('no data-action=export'); })
  await page.wait(400)
  await page.screenshot(`${OUT}/15-export.png`)
  log('dialogs', await page.eval(() => [...document.querySelectorAll('.lt-dialog')].map((d) => d.textContent.slice(0, 200))))
  await page.key('Escape')
  await dialogsGone(page).catch((e) => log('dialog stays', e.message))
  // Import dialog
  await page.click('[data-action=import]').catch(async () => { log('no data-action=import'); })
  await page.wait(400)
  await page.screenshot(`${OUT}/16-import.png`)
  log('dialogs', await page.eval(() => [...document.querySelectorAll('.lt-dialog')].map((d) => d.innerHTML.length + ' ' + d.textContent.slice(0, 300))))
}
