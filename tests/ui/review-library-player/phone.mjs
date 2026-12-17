// Review: library and player on a phone (390x844, touch), then landscape.
//   node scripts/browser.js run tests/ui/review-library-player/phone.mjs --size 390x844 --mobile --scale 2
import { controls, expect, finish, shot } from './kit.mjs'

const state = (page) => page.eval(() => document.querySelector('main [data-state]')?.dataset.state ?? null)

export default async (page) => {
  await page.size(390, 844, { mobile: true, scale: 2 })
  await page.goto('#library')
  await page.wait(1500)
  const lib = await page.eval(() => ({
    overflowX: document.documentElement.scrollWidth > innerWidth || document.querySelector('main').scrollWidth > document.querySelector('main').clientWidth,
    playStyle: getComputedStyle(document.querySelector('.library-cart__play')).backgroundColor,
    active: document.activeElement?.className,
    cardState: document.querySelector('.library-cart')?.dataset.state,
  }))
  console.log('phone library', JSON.stringify(lib))
  expect(!lib.overflowX, 'no sideways scroll on the phone library')
  await page.eval(() => { const m = document.querySelector('main'); m.scrollTop = m.scrollHeight })
  await page.wait(800)
  await shot(page, 'm-lib-bottom')
  await page.eval(() => { document.querySelector('main').scrollTop = 0 })

  // Hello Lantern's card (the shelf has many games now; it is not necessarily first).
  await page.eval(() => document.querySelector('.library-cart[data-slug="hello-lantern"] .library-cart__play').scrollIntoView({ block: 'center' }))
  await page.wait(300)
  const play = await page.rect('.library-cart[data-slug="hello-lantern"] .library-cart__play')
  await page.touch(play.x + play.width / 2, play.y + play.height / 2, 'tap')
  await page.waitFor(() => location.hash === '#play-hello-lantern', 3000)
  await page.wait(800)
  console.log(await controls(page, 'main'))
  const scr = await page.rect('canvas.lt-screen__canvas')
  await page.touch(scr.x + scr.width / 2, scr.y + scr.height / 2, 'tap')
  await page.waitFor(() => document.querySelector('main [data-state]')?.dataset.state === 'running', 3000).catch(() => {})
  expect((await state(page)) === 'running', 'tapping the screen powers on')
  await page.frames(30)
  await shot(page, 'm-play-running')

  // Pad buttons drive the runtime: hold A by touch and read the pad bits via the pad's own state.
  const padInfo = await page.eval(() => [...document.querySelectorAll('.play-pad [data-btn]')].map((b) => { const r = b.getBoundingClientRect(); return `${b.dataset.btn}@${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}` }))
  console.log('pad', padInfo)
  const a = await page.eval(() => {
    const r = document.querySelector('.play-pad [data-btn=A]').getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  await page.touch(a.x, a.y, 'start', { id: 1 })
  await page.frames(4)
  const held = await page.eval(() => [...document.querySelectorAll('.play-pad .is-held')].map((e) => e.dataset.btn).join(',') || null)
  console.log('pressed element', held)
  expect(held === 'A', 'holding A on the pad marks A held')
  await shot(page, 'm-play-hold-a')
  // Slide the finger off onto the screen (should release, or at least not stick after touchend).
  await page.touch(a.x - 150, a.y - 300, 'move', { id: 1 })
  await page.touch(a.x - 150, a.y - 300, 'end', { id: 1 })
  await page.frames(4)
  const stuck = await page.eval(() => [...document.querySelectorAll('.play-pad .is-held')].map((e) => e.dataset.btn).join(',') || null)
  expect(stuck === null, 'no pad button stays held after the finger lifts')

  // Two fingers: d-pad right + A at once.
  const right = await page.eval(() => {
    const el = document.querySelector('.play-pad [data-btn=RIGHT]')
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  await page.touch(right.x, right.y, 'start', { id: 2 })
  await page.touch(a.x, a.y, 'start', { id: 3 })
  await page.frames(3)
  const both = await page.eval(() => [...document.querySelectorAll('.play-pad .is-held')].map((e) => e.dataset.btn).sort().join(','))
  expect(both === 'A,RIGHT', `two fingers hold RIGHT and A (got ${both})`)
  // Leaving the route with fingers down must not leave buttons held in the next game.
  await page.touch(right.x, right.y, 'end', { id: 2 })
  await page.touch(a.x, a.y, 'end', { id: 3 })

  // Page must not scroll or zoom from pad touches: check scroll positions.
  const scroll = await page.eval(() => [scrollX, scrollY, document.querySelector('main').scrollTop])
  console.log('scroll after pad use', scroll)

  // Controls on a phone.
  await page.click('button[aria-label="Pause"]')
  await page.frames(3)
  expect((await state(page)) === 'paused', 'Pause works by tap on a phone')
  await shot(page, 'm-play-paused')
  await page.click('button[aria-label="Controls"]')
  await page.wait(300)
  await shot(page, 'm-legend')
  await page.key('Escape')
  await page.wait(200)
  await page.click('button[aria-label="Screenshot"]')
  await page.wait(400)
  await shot(page, 'm-screenshot')
  await page.key('Escape')
  await page.wait(200)

  // Landscape phone.
  await page.size(844, 390, { mobile: true, scale: 2 })
  await page.wait(500)
  const geo = await page.eval(() => {
    const c = document.querySelector('canvas.lt-screen__canvas').getBoundingClientRect()
    return { w: c.width, h: c.height, top: c.top, bottom: c.bottom, vh: innerHeight, docH: document.documentElement.scrollHeight, mainScroll: document.querySelector('main').scrollHeight - document.querySelector('main').clientHeight }
  })
  console.log('landscape', JSON.stringify(geo))
  expect(geo.bottom <= geo.vh, 'landscape: the whole screen is visible')
  await shot(page, 'm-landscape')

  // Narrowest phone.
  await page.size(320, 640, { mobile: true, scale: 2 })
  await page.wait(500)
  await shot(page, 'm-320')
  const ov = await page.eval(() => document.documentElement.scrollWidth > innerWidth)
  expect(!ov, 'no sideways scroll at 320 px')
  await page.goto('#library')
  await page.wait(800)
  await shot(page, 'm-320-lib')
  finish()
}
