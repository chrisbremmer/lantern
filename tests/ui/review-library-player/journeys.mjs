// Review: whole journeys across library and player.
//   node scripts/browser.js run tests/ui/review-library-player/journeys.mjs --root out/ui/review-library-player/root20
import { expect, finish, focused, shot } from './kit.mjs'

const toasts = (page) => page.eval(() => [...document.querySelectorAll('.lt-toast')].map((t) => t.textContent.trim()).filter(Boolean))

export default async (page) => {
  page.allowErrors()
  // 1. Scroll down the shelf, play a game, come back with the browser's Back: same place, focus on that card.
  await page.goto('#library')
  await page.wait(1200)
  await page.eval(() => { document.querySelector('main').scrollTop = 1400 })
  await page.wait(800)
  const target = await page.eval(() => {
    const cards = [...document.querySelectorAll('.library-cart')]
    const main = document.querySelector('main').getBoundingClientRect()
    const card = cards.find((c) => c.getBoundingClientRect().top > main.top + 20 && c.dataset.state !== 'new')
    return card.querySelector('.library-cart__title').getAttribute('aria-label')
  })
  console.log('playing', target)
  await page.eval((t) => [...document.querySelectorAll('.library-cart')].find((c) => c.querySelector('.library-cart__title').getAttribute('aria-label') === t).querySelector('.library-cart__play').click(), target)
  await page.wait(800)
  await page.key('Enter')
  await page.wait(500)
  await page.eval(() => history.back())
  await page.wait(1200)
  const back = await page.eval(() => ({ hash: location.hash, scroll: document.querySelector('main').scrollTop }))
  console.log('after Back', back, 'focus', await focused(page))
  expect(back.hash === '#library' || back.hash === '', 'Back returns to the library')
  expect(back.scroll > 600, `Back keeps the shelf scroll position (scrollTop ${back.scroll})`)
  const f = await focused(page)
  expect(f.includes(target) || f.includes('library-cart'), `Back puts the focus on the card just played (focus: ${f})`)
  await shot(page, 'j-back')

  // 2. Screenshot: Copy image with the clipboard refused, and with it allowed; Save file.
  await page.goto('#play-bark')
  await page.wait(700)
  await page.key('Enter')
  await page.wait(500)
  await page.click('button[aria-label="Screenshot"]')
  await page.wait(300)
  const copyBtn = await page.eval(() => !![...document.querySelectorAll('[role=dialog] button, dialog button')].find((b) => /copy/i.test(b.textContent)))
  expect(copyBtn, 'the screenshot dialog has a Copy button')
  await page.eval(() => [...document.querySelectorAll('[role=dialog] button, dialog button')].find((b) => /copy/i.test(b.textContent)).click())
  await page.wait(500)
  console.log('copy with clipboard refused ->', await toasts(page), 'dialog open', await page.eval(() => !!document.querySelector('[role=dialog]')))
  await shot(page, 'j-copy-refused')
  await page.eval(() => [...document.querySelectorAll('[role=dialog] button, dialog button')].find((b) => /save/i.test(b.textContent))?.click())
  await page.wait(500)
  console.log('save ->', await toasts(page))
  await page.key('Escape')
  await page.wait(300)

  // 3. F for full screen (refused in headless): fails quietly with a note, no error.
  await page.eval(() => document.querySelector('canvas.lt-screen__canvas').focus())
  await page.key('f')
  await page.wait(400)
  console.log('F ->', await toasts(page), 'fullscreen', await page.eval(() => !!document.fullscreenElement))
  await page.eval(() => document.fullscreenElement && document.exitFullscreen())
  await page.wait(300)

  // 4. Unsaved work in the studio, then "Open in studio" from a card and from the player.
  await page.eval(async () => {
    const text = await fetch('./games/bark.lantern').then((r) => r.text())
    localStorage.setItem('lantern.draft', JSON.stringify({ v: 1, text: text.replace(/^title: .*$/m, 'title: My Precious Work'), slug: null, dirty: true }))
  })
  await page.goto('#library')
  await page.reload()
  await page.wait(1200)
  await page.eval(() => document.querySelector('.library-cart__studio').click())
  await page.wait(1200)
  const fromCard = await page.eval(() => ({ hash: location.hash, dialog: document.querySelector('[role=dialog], [role=alertdialog]')?.innerText.replace(/\s+/g, ' ').slice(0, 200) ?? null }))
  console.log('Open in studio from a card with unsaved work:', fromCard)
  expect(!!fromCard.dialog, 'Open in studio from a card asks before replacing unsaved work')
  await shot(page, 'j-studio-from-card')
  await page.key('Escape')
  await page.wait(300)
  console.log('draft after', await page.eval(() => JSON.parse(localStorage.getItem('lantern.draft'))?.text.match(/^title: .*$/m)?.[0]))

  await page.goto('#play-clay')
  await page.wait(800)
  await page.click('.play-controls__studio')
  await page.wait(1200)
  const fromPlayer = await page.eval(() => ({ hash: location.hash, dialog: document.querySelector('[role=dialog], [role=alertdialog]')?.innerText.replace(/\s+/g, ' ').slice(0, 200) ?? null }))
  console.log('Open in studio from the player with unsaved work:', fromPlayer)
  expect(!!fromPlayer.dialog, 'Open in studio from the player asks before replacing unsaved work')
  await shot(page, 'j-studio-from-player')
  finish()
}
