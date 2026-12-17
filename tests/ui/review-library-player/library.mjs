// Review: the library, driven as a user would.
//   node tests/ui/libplay/make-root.mjs out/ui/review-library-player/root20 --count 20 --broken
//   node scripts/browser.js run tests/ui/review-library-player/library.mjs --root out/ui/review-library-player/root20
//   node scripts/browser.js run tests/ui/review-library-player/library.mjs            (the real one-game shelf)
import { controls, expect, finish, focused, shot } from './kit.mjs'

const posterHash = (page, i) =>
  page.eval((i) => {
    const c = document.querySelectorAll('canvas.library-cart__poster')[i]
    if (!c) return null
    const ctx = c.getContext('2d')
    if (!ctx) return 'no-2d'
    const { data } = ctx.getImageData(0, 0, c.width, c.height)
    let h = 0
    for (let k = 0; k < data.length; k += 4) h = (h * 31 + data[k] + data[k + 1] * 3 + data[k + 2] * 7) | 0
    return h
  }, i)

export default async (page) => {
  page.allowErrors()
  await page.goto('#library')
  await page.wait(2500)
  const info = await page.eval(() => {
    const cards = [...document.querySelectorAll('.library-cart')]
    return {
      count: cards.length,
      states: cards.map((c) => c.dataset.state || c.getAttribute('aria-busy') || '').slice(0, 30),
      titles: cards.map((c) => { const t = c.querySelector('.library-cart__title'); return t ? (t.getAttribute('aria-label') || t.textContent.trim() || t.querySelector('[aria-label]')?.getAttribute('aria-label') || t.querySelector('canvas')?.textContent || '') : '(none)' }).slice(0, 30),
      docH: document.documentElement.scrollHeight,
      mainH: document.querySelector('main').scrollHeight,
    }
  })
  console.log(JSON.stringify(info))
  expect(info.titles.filter((t) => t !== '(none)').every((t) => t.length > 0), 'every card title has a readable name')
  await shot(page, 'l-top')
  await shot(page, 'l-full', { fullPage: true })

  // Hover animates the poster for a few seconds.
  const h0 = await posterHash(page, 0)
  const r = await page.rect('.library-cart')
  await page.mouse(r.x + r.width / 2, r.y + 80)
  await page.wait(700)
  const h1 = await posterHash(page, 0)
  expect(h0 !== h1, 'hovering a card animates its poster')
  await page.mouse(5, 790)
  await page.wait(5000)
  const h2 = await posterHash(page, 0)
  await page.wait(500)
  const h3 = await posterHash(page, 0)
  console.log('poster after leaving', h2, h3)

  // Keyboard focus animates too.
  await page.eval(() => document.querySelector('.library-cart a, .library-cart button').focus())
  const f0 = await posterHash(page, 0)
  // Some games stand still for a moment in their demo (a turn-based one waits between
  // moves), so look for a change over a couple of seconds rather than at one instant.
  let moved = false
  for (let i = 0; i < 10 && !moved; i++) {
    await page.wait(250)
    moved = f0 !== (await posterHash(page, 0))
  }
  expect(moved, 'focusing a card animates its poster')
  await shot(page, 'l-focus')

  // Scroll to the bottom: lazily built cards appear.
  await page.eval(() => {
    const m = document.querySelector('main')
    m.scrollTop = m.scrollHeight
    scrollTo(0, document.documentElement.scrollHeight)
  })
  await page.wait(3000)
  await shot(page, 'l-bottom')
  const states = await page.eval(() => [...document.querySelectorAll('.library-cart')].map((c) => (c.dataset.state || '') + ':' + (c.textContent.match(/(could not|fault|missing|broken|error)[^.]*\./i)?.[0] ?? '')))
  console.log('card states', states)

  // Rapid double/triple click on Play.
  await page.eval(() => {
    const m = document.querySelector('main')
    m.scrollTop = 0
    scrollTo(0, 0)
  })
  await page.wait(200)
  await page.click('.library-cart__play', { count: 3 })
  await page.wait(1000)
  console.log('after triple click Play: hash', await page.eval(() => location.hash), 'history', await page.eval(() => history.length))
  await page.key('Enter')
  await page.frames(20)
  await page.goto('#library') // via the address bar
  await page.wait(800)
  console.log('focus on return to library', await focused(page))

  // A dirty draft in storage, then "New cart" and "Open in studio".
  await page.eval(async () => {
    const text = await (await fetch('./games/hello-lantern.lantern').then((r) => (r.ok ? r : fetch('./games/glow-worm.lantern')))).text()
    localStorage.setItem('lantern.draft', JSON.stringify({ v: 1, text: text.replace(/title\s*[:=].*\n/, 'title: My Precious Work\n'), slug: null, dirty: true }))
  })
  await page.reload()
  await page.wait(1500)
  console.log('draft title in storage', await page.eval(() => JSON.parse(localStorage.getItem('lantern.draft') || 'null')?.text?.match(/title.*/)?.[0]))
  const newCart = await page.eval(() => [...document.querySelectorAll('button')].find((b) => /new cart/i.test(b.textContent))?.textContent)
  console.log('new cart button', newCart)
  await page.eval(() => [...document.querySelectorAll('button')].find((b) => /^\s*new cart\s*$/i.test(b.textContent)).click())
  await page.wait(1200)
  await shot(page, 'l-newcart-dirty')
  const afterNew = await page.eval(() => ({
    hash: location.hash,
    dialog: document.querySelector('dialog[open], [role=dialog], [role=alertdialog]')?.innerText.replace(/\s+/g, ' ').slice(0, 300) ?? null,
    draft: JSON.parse(localStorage.getItem('lantern.draft') || 'null')?.text?.match(/title.*/)?.[0],
  }))
  console.log('after New cart with a dirty draft', afterNew)
  expect(!!afterNew.dialog || /Precious/.test(afterNew.draft || ''), 'New cart does not silently throw away unsaved work')
  console.log(await controls(page, '[role=dialog], dialog'))
  console.log('errors', JSON.stringify(page.errors()))
  finish()
}
