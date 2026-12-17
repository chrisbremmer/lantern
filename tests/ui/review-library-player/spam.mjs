// Review: fast repeated input on the library and player.
//   node scripts/browser.js run tests/ui/review-library-player/spam.mjs
import { expect, finish, shot } from './kit.mjs'

const state = (page) => page.eval(() => document.querySelector('main .play')?.dataset.state ?? null)

export default async (page) => {
  // New cart, double-clicked, with unsaved work: one question, not two.
  await page.goto('#library')
  await page.eval(async () => {
    const text = await fetch('./games/hello-lantern.lantern').then((r) => r.text())
    localStorage.setItem('lantern.draft', JSON.stringify({ v: 1, text: text.replace(/^title: .*$/m, 'title: Mine'), slug: null, dirty: true }))
  })
  await page.reload()
  await page.waitFor(() => document.querySelector('.library')?.dataset.state === 'ready', 5000)
  const nb = await page.eval(() => { const b = [...document.querySelectorAll('.library-cart button')].find((x) => /new cart/i.test(x.textContent)); b.scrollIntoView(); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })
  await page.mouse(nb.x, nb.y, { type: 'click' })
  await page.mouse(nb.x, nb.y, { type: 'click' }).catch(() => {})
  await page.mouse(nb.x, nb.y, { type: 'click' }).catch(() => {})
  await page.wait(500)
  // The later clicks land on the question's backdrop, which says "keep": nothing is lost.
  const outcome = await page.eval(() => ({ hash: location.hash, dialogs: document.querySelectorAll('[role=dialog], [role=alertdialog]').length, title: JSON.parse(localStorage.getItem('lantern.draft'))?.text.match(/^title: .*$/m)?.[0] }))
  expect(outcome.dialogs <= 1 && outcome.hash === '#library' && outcome.title === 'title: Mine', `three fast clicks on New cart never replace the work (${JSON.stringify(outcome)})`)
  await shot(page, 's-newcart-spam')
  await page.key('Escape')
  await page.wait(300)
  await page.mouse(nb.x, nb.y, { type: 'click' })
  await page.wait(400)
  const once = await page.eval(() => document.querySelectorAll('[role=dialog], [role=alertdialog]').length)
  expect(once === 1, `one click on New cart asks once (${once})`)
  await page.key('Escape')
  await page.wait(300)
  expect((await page.eval(() => document.querySelectorAll('[role=dialog], [role=alertdialog]').length)) === 0, 'Escape closes the question')

  // Power on: Enter many times, then reset many times.
  await page.goto('#play-hello-lantern')
  await page.waitFor(() => document.querySelector('main .play')?.dataset.state === 'ready', 3000)
  for (let i = 0; i < 6; i++) await page.key('Enter')
  await page.wait(300)
  expect((await state(page)) === 'running', 'six Enters: running')
  for (let i = 0; i < 12; i++) await page.eval(() => document.querySelector('[aria-label="Reset the game"]').click())
  await page.frames(10)
  expect((await state(page)) === 'running', 'twelve resets: running')
  // Undo/redo keys mean nothing here and must not break anything.
  await page.key('z', { mods: ['Meta'] })
  await page.key('z', { mods: ['Meta', 'Shift'] })
  await page.key('z', { mods: ['Control'] })
  await page.frames(5)
  expect((await state(page)) === 'running', 'mod+Z on the player: still running')
  // Pause then reload: comes back at the power-on cover, not stuck.
  await page.key('p')
  await page.reload()
  await page.waitFor(() => document.querySelector('main .play')?.dataset.state === 'ready', 3000).catch(() => {})
  expect((await state(page)) === 'ready', 'reload while paused: the power-on cover')
  // Click the power button many times.
  for (let i = 0; i < 5; i++) await page.eval(() => document.querySelector('.play-power')?.click())
  await page.wait(300)
  expect((await state(page)) === 'running', 'five clicks on Press to start: running')
  await shot(page, 's-after-spam')
  finish()
}
