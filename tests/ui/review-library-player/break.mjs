// Review: try to break the player and library.
//   node tests/ui/libplay/make-root.mjs out/ui/review-library-player/root20 --count 20 --broken
//   node scripts/browser.js run tests/ui/review-library-player/break.mjs --root out/ui/review-library-player/root20
import { expect, finish, focused, shot } from './kit.mjs'

const state = (page) => page.eval(() => document.querySelector('main .play')?.dataset.state ?? null)
const frameHash = (page) =>
  page.eval(() => {
    const c = document.querySelector('canvas.lt-screen__canvas')
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
    let h = 0
    for (let i = 0; i < data.length; i += 4) h = (h * 31 + data[i] + data[i + 1] * 3 + data[i + 2] * 7) | 0
    return h
  })
const mainText = (page) => page.eval(() => document.querySelector('main')?.innerText.replace(/\s+/g, ' ').slice(0, 260))

export default async (page) => {
  page.allowErrors()
  // Broken carts in the player.
  for (const slug of ['does-not-compile', 'early-fault', 'gone-missing']) {
    await page.goto(`#play-${slug}`)
    await page.wait(900)
    await page.key('Enter')
    await page.wait(900)
    console.log(slug, 'state', await state(page), '::', await mainText(page))
    await shot(page, `b-${slug}`)
  }

  // Fast switching between games: the last one wins, one runtime only.
  await page.eval(() => {
    window.__raf = 0
    const raf = window.requestAnimationFrame
    window.requestAnimationFrame = (fn) => raf((t) => { window.__raf++; fn(t) })
  })
  const slugs = ['bark', 'clay', 'tide', 'moth', 'glow-worm', 'ice-road']
  for (const s of slugs) {
    await page.eval((s) => { location.hash = '#play-' + s }, s)
    await page.wait(30)
  }
  await page.wait(1200)
  const title = await page.eval(() => document.querySelector('.play-title__name')?.getAttribute('aria-label'))
  expect(title === 'Ice Road', `after fast switching the last game shows (got ${title})`)
  await page.key('Enter')
  await page.wait(500)
  expect((await state(page)) === 'running', 'the last game runs')
  const r0 = await page.eval(() => window.__raf)
  await page.wait(1000)
  const perSecond = (await page.eval(() => window.__raf)) - r0
  console.log('rAF callbacks in one second', perSecond)
  expect(perSecond < 130, 'only one animation loop is running after fast switching')
  const posterOnScreen = await page.eval(() => {
    const c = document.querySelector('canvas.lt-screen__canvas')
    const d = c.getContext('2d').getImageData(10, 10, 1, 1).data
    return [...d].slice(0, 3).join()
  })
  console.log('background pixel of running game', posterOnScreen)
  await shot(page, 'b-fast-switch')

  // Hidden tab pauses itself.
  await page.eval(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.wait(200)
  const hashA = await frameHash(page)
  await page.wait(500)
  const hashB = await frameHash(page)
  console.log('state shown when hidden', await state(page))
  expect(hashA === hashB, 'hiding the tab stops the game (the picture holds)')
  await page.eval(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.wait(200)
  console.log('state when visible again', await state(page))
  const hashC = await frameHash(page)
  await page.wait(300)
  expect(hashC !== (await frameHash(page)), 'showing the tab again resumes the game')
  await shot(page, 'b-after-hidden')

  // Shortcuts P, M, F with the screen focused.
  await page.eval(() => document.querySelector('canvas.lt-screen__canvas').focus())
  const before = await state(page)
  await page.key('p')
  await page.frames(3)
  const afterP = await state(page)
  console.log('P:', before, '->', afterP)
  expect(before !== afterP, 'P toggles pause')
  await page.key('p')
  await page.frames(3)
  const muted0 = await page.eval(() => document.querySelector('[aria-label=Mute]').getAttribute('aria-pressed'))
  await page.key('m')
  await page.frames(2)
  const muted1 = await page.eval(() => document.querySelector('[aria-label=Mute]').getAttribute('aria-pressed'))
  expect(muted0 !== muted1, 'M toggles mute')
  await page.key('m')

  // Keys typed while focus is outside the screen do not reach the game, and do not trigger shortcuts.
  await page.eval(() => document.querySelector('main input[type=range]').focus())
  const v0 = await page.eval(() => document.querySelector('main input[type=range]').value)
  await page.key('ArrowLeft')
  const v1 = await page.eval(() => document.querySelector('main input[type=range]').value)
  expect(v0 !== v1, 'arrow keys on the volume slider change the volume, not the game')
  await page.key('p')
  await page.frames(2)
  console.log('state after P on the slider', await state(page))

  // Keyboard-only: library → play → start → studio link.
  await page.goto('#library')
  await page.wait(800)
  let found = false
  for (let i = 0; i < 20 && !found; i++) {
    await page.key('Tab')
    found = /library-cart__play/.test(await focused(page))
  }
  expect(found, 'Tab reaches a Play button')
  await page.key('Enter')
  await page.wait(800)
  console.log('after Enter on Play:', await page.eval(() => location.hash), 'focus', await focused(page))
  await page.key('Enter')
  await page.wait(500)
  expect((await state(page)) === 'running', 'Enter on the player page starts the game (keyboard only)')
  console.log('focus after start', await focused(page))

  // A workspace draft that does not compile, then #play.
  await page.eval(() => localStorage.setItem('lantern.draft', JSON.stringify({ v: 1, text: 'lantern cart v1\ntitle: Broken Draft\n\n== code ==\nfn update() {\n  var x = \n}\n', slug: null, dirty: true })))
  await page.goto('#library')
  await page.reload()
  await page.wait(800)
  await page.goto('#play')
  await page.wait(900)
  console.log('#play with a broken draft ::', await mainText(page))
  await shot(page, 'b-play-broken-draft')

  // Empty workspace cart text.
  await page.eval(() => localStorage.setItem('lantern.draft', JSON.stringify({ v: 1, text: '', slug: null, dirty: true })))
  await page.reload()
  await page.wait(900)
  console.log('#play with an empty draft ::', await mainText(page))
  await shot(page, 'b-play-empty-draft')
  console.log('errors', JSON.stringify(page.errors()))
  finish()
}
