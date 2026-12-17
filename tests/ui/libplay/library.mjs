// The library with whatever shelf the served root has: one game (the repository as it
// is) or many (a scratch root).
//
//   node scripts/browser.js run tests/ui/libplay/library.mjs
//   node tests/ui/libplay/make-root.mjs out/ui/libplay/root17 --count 17
//   node scripts/browser.js run tests/ui/libplay/library.mjs --root out/ui/libplay/root17
//
// Screenshots: out/ui/libplay/library-<N>-*.png, where N is the number of games.

import { check, equal, note, report, shot, mounted, playState, centre, canvasHash, canvasColours, noDialog, PADS_CART } from './lib.mjs'

const card = (slug) => `.library-cart[data-slug="${slug}"]`
const poster = (slug) => `${card(slug)} canvas.lt-pixel-canvas`
const stateOf = (page, slug) => page.eval((s) => document.querySelector(`.library-cart[data-slug="${s}"]`).dataset.state, slug)
const states = (page) => page.eval(`[...document.querySelectorAll('.library-cart[data-slug]')].map((el) => el.dataset.state)`)
const litSlugs = (page) => page.eval(`[...document.querySelectorAll('.library-cart[data-slug][data-lit="true"]')].map((el) => el.dataset.slug)`)

/** Wait until every card near the viewport has its poster (or is known to be broken). */
async function settled(page, timeout = 20000) {
  await page.waitFor(
    `[...document.querySelectorAll('.library-cart[data-slug]')].every((el) => { const r = el.getBoundingClientRect(); const near = r.bottom > -200 && r.top < innerHeight + 200; return !near || el.dataset.state === 'ready' || el.dataset.state === 'broken' })`,
    timeout
  )
  await page.frames(2)
}

/** No card overlaps another, none is cut off, and the page does not scroll sideways. */
async function tidy(page, what) {
  const m = await page.eval(() => {
    const view = document.querySelector('#view')
    const rects = [...document.querySelectorAll('.library-cart')].map((el) => el.getBoundingClientRect())
    let overlaps = 0
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]
        const b = rects[j]
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps++
      }
    const clipped = [...document.querySelectorAll('.library-cart__title, .library-cart__desc, .library-cart__by, .library-cart__genre, .library-cart__note:not([hidden]), .library-cart__actions')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => `${el.className}: ${el.textContent.trim().slice(0, 30)}`)
    const outside = [...document.querySelectorAll('.library-cart .lt-btn, .library-cart canvas')].filter((el) => {
      const r = el.getBoundingClientRect()
      const c = el.closest('.library-cart').getBoundingClientRect()
      return r.width > 0 && (r.left < c.left - 1 || r.right > c.right + 1)
    }).length
    // A shelf of several rows reaches the right edge of the heading above it.
    const columns = Number(getComputedStyle(document.querySelector('.library-shelf')).getPropertyValue('--shelf-columns')) || 1
    const rows = rects.length > columns && columns > 1
    const rightmost = Math.max(...rects.map((r) => r.right))
    const edge = document.querySelector('.library-shelf__head').getBoundingClientRect().right
    const ragged = rows ? Math.round(edge - rightmost) : 0
    return { sw: view.scrollWidth, cw: view.clientWidth, dw: document.documentElement.scrollWidth, vw: innerWidth, overlaps, clipped, outside, ragged }
  })
  check(m.ragged >= 0 && m.ragged <= 3, `${what}: a shelf of several rows lines up with the heading's right edge (${m.ragged} px short)`)
  check(m.sw <= m.cw && m.dw <= m.vw, `${what}: no sideways scrolling (${m.sw} in ${m.cw})`)
  equal(m.overlaps, 0, `${what}: cartridges that overlap`)
  equal(m.clipped, [], `${what}: text cut off inside a cartridge`)
  equal(m.outside, 0, `${what}: buttons or posters sticking out of a cartridge`)
}

export default async (page) => {
  page.allowErrors(/favicon/)
  await page.size(1280, 800)

  // Record how long the page goes between frames while the shelf fills.
  await page.goto('#manual')
  await mounted(page, 'manual')
  await page.eval(() => {
    window.gaps = []
    let last = performance.now()
    const tick = (now) => {
      window.gaps.push(now - last)
      last = now
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })

  await page.goto('#library')
  await mounted(page, 'library')
  await page.waitFor(`document.querySelector('.library')?.dataset.state === 'ready'`, 8000)
  const early = await states(page)
  const index = await page.eval(`fetch('./games/index.json').then((r) => r.json())`)
  const games = index.games ?? index
  const n = games.length
  const tag = `library-${n}`
  check(n >= 1, 'this script wants a shelf with at least one game (see library-empty.mjs for none)')

  // ── the header ──────────────────────────────────────────────────────────────────
  equal(await page.eval(`document.querySelector('.library-hero__mark').getAttribute('aria-label')`), 'Lantern', 'the wordmark heads the page')
  check((await page.text('.library-hero')).includes('192 by 128 pixels'), 'one line says what Lantern is')
  equal(await page.eval(`[...document.querySelectorAll('.library-hero .lt-btn')].map((a) => a.getAttribute('href'))`), ['#studio', '#manual'], 'links to the studio and the manual')
  equal(await page.text('.library-shelf__count'), n === 1 ? '1 game' : `${n} games`, 'the count')
  equal(await page.eval(`document.querySelectorAll('.library-cart[data-slug]').length`), n, 'one cartridge per game')
  equal(await page.eval(`document.querySelectorAll('.library-cart--new').length`), 1, 'and the blank one')
  equal(await page.eval(`document.title`), 'Library — Lantern', 'the tab title')

  // ── lazy, and not in the way ───────────────────────────────────────────────────
  const columns = Number(await page.eval(`document.querySelector('.library-shelf').dataset.columns`))
  if (n >= 12) {
    check(early.filter((s) => s === 'idle').length >= n - 3 * columns, `far cartridges wait their turn: just after mounting the states are ${early.join(' ')}`)
  }
  await settled(page)
  const after = await states(page)
  if (n >= 12) {
    check(after.slice(-columns).every((s) => s === 'idle'), `cartridges below the fold are not built until they are scrolled to: ${after.join(' ')}`)
  }
  const gaps = await page.eval(`window.gaps.slice()`)
  const worst = Math.round(Math.max(...gaps))
  const built = after.filter((s) => s === 'ready').length
  check(worst < 250, `the page kept drawing while ${built} posters were built: the longest gap between frames was ${worst} ms`)
  note(`library (${n}): ${built} posters built on arrival, ${after.filter((s) => s === 'idle').length} left for later; longest gap between frames ${worst} ms`)

  // ── every poster near the top is a real picture ────────────────────────────────
  const first = games[0].slug
  equal(await stateOf(page, first), 'ready', 'the first game has its poster')
  check((await canvasColours(page, poster(first))) >= 4, 'the poster is a frame of the game, not a blank')
  const expected = n <= 2 ? { columns: 2, poster: [384, 256] } : n >= 8 ? { columns: 4, poster: [192, 128] } : null
  const rect = await page.rect(poster(first))
  if (expected) {
    equal(columns, expected.columns, `columns at 1280 px with ${n} games`)
    equal([rect.width, rect.height], expected.poster, 'poster size (a whole multiple of 192 × 128)')
  }
  check(rect.width % 192 === 0 && rect.height === (rect.width / 192) * 128, `whole-pixel posters (${rect.width} × ${rect.height})`)
  const text = await page.text(card(first))
  for (const field of ['title', 'author', 'genre', 'desc']) {
    const value = games[0][field]
    if (field === 'title') equal(await page.eval((s) => document.querySelector(`.library-cart[data-slug="${s}"] .library-cart__title`).getAttribute('aria-label'), first), value, 'the title')
    else if (value) check(text.toLowerCase().includes(String(value).toLowerCase()), `the ${field} is on the cartridge ("${value}")`)
  }
  equal(await page.eval((s) => [...document.querySelectorAll(`.library-cart[data-slug="${s}"] .library-cart__actions a`)].map((a) => a.getAttribute('href')), first), [`#play-${first}`, `#studio-${first}`], 'Play and Open in studio')
  await tidy(page, '1280 × 800')
  await page.mouse(5, 400)
  await page.frames(3)
  equal(await litSlugs(page), [], 'nothing is lit until the pointer or the keyboard arrives')
  equal(await page.eval(`document.querySelectorAll('.library .lt-btn--primary').length`), 0, 'and nothing is yellow')
  await shot(page, `${tag}-01-shelf`)

  // ── hover: the cartridge lights up and plays for a few seconds ─────────────────
  const still = await canvasHash(page, poster(first))
  await page.frames(10)
  equal(await canvasHash(page, poster(first)), still, 'an unlit poster is a still picture')
  const [hx, hy] = await centre(page, poster(first))
  await page.mouse(hx, hy)
  await page.waitFor(`document.querySelector('${card(first)}').dataset.playing === 'true'`, 4000)
  equal(await litSlugs(page), [first], 'the cartridge under the pointer is lit')
  const seen = new Set()
  for (let i = 0; i < 12; i++) {
    seen.add(await canvasHash(page, poster(first)))
    await page.frames(4)
  }
  check(seen.size >= 4, `the lit poster is animated (${seen.size} different frames in a second)`)
  equal(await page.eval(`[...document.querySelectorAll('.library .lt-btn--primary')].map((b) => b.getAttribute('href'))`), [`#play-${first}`], "only the lit cartridge's Play is yellow")
  await shot(page, `${tag}-02-hover`)
  const started = Date.now()
  await page.waitFor(`document.querySelector('${card(first)}').dataset.playing !== 'true'`, 12000)
  const played = (Date.now() - started) / 1000
  check(played > 2 && played < 9, `the preview runs for a few seconds, then rests (${played.toFixed(1)} s more after the checks)`)
  const rest = await canvasHash(page, poster(first))
  await page.frames(10)
  equal(await canvasHash(page, poster(first)), rest, 'after the preview the picture holds still')
  await page.mouse(5, 400)
  await page.waitFor(`document.querySelector('${card(first)}').dataset.lit === 'false'`, 3000)
  await page.frames(3)
  equal(await canvasHash(page, poster(first)), still, 'when the pointer leaves, the poster comes back')
  note(`library (${n}): hover lights the cartridge, plays it for about six seconds, and puts the poster back`)

  // ── the keyboard: Tab reaches Play, the focused cartridge is lit ───────────────
  await page.eval(`document.querySelector('.library-hero .lt-btn:last-child').focus()`)
  await page.key('Tab')
  equal(await page.eval(`document.activeElement.getAttribute('href')`), `#play-${first}`, 'Tab goes from the header straight to the first Play')
  await page.waitFor(`document.querySelector('${card(first)}').dataset.playing === 'true'`, 4000)
  equal(await litSlugs(page), [first], 'the focused cartridge is lit')
  const ring = await page.eval(`(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle + ' ' + parseFloat(s.outlineWidth) })()`)
  check(/^solid [1-9]/.test(ring), `the focused Play has a focus ring (outline: ${ring})`)
  await shot(page, `${tag}-03-focus`)
  await page.key('Tab')
  equal(await page.eval(`document.activeElement.getAttribute('href')`), `#studio-${first}`, 'then to Open in studio')
  equal(await litSlugs(page), [first], 'still the same cartridge')
  await page.key('Tab')
  const second = n > 1 ? games[1].slug : null
  if (second) {
    equal(await page.eval(`document.activeElement.getAttribute('href')`), `#play-${second}`, 'then to the next cartridge')
    equal(await litSlugs(page), [second], 'and the light moves with it')
    equal(await page.eval(`document.querySelectorAll('.library .lt-btn--primary').length`), 1, 'one yellow button at a time')
  } else {
    equal(await page.eval(`document.activeElement.textContent.trim()`), 'New cart', 'then to New cart')
  }

  // ── the far end of the shelf ───────────────────────────────────────────────────
  await page.eval(`document.activeElement.blur()`)
  await page.eval(`document.querySelector('#view').scrollTo(0, 1e6)`)
  await settled(page)
  const end = await states(page)
  if (n >= 12) check(end.slice(-columns).every((s) => s === 'ready'), `scrolling to the end builds the last posters: ${end.join(' ')}`)
  const last = games[n - 1].slug
  check((await canvasColours(page, poster(last))) >= 3, 'the last poster is a picture too')
  await tidy(page, 'end of the shelf')
  await page.wait(200)
  await shot(page, `${tag}-04-end`)
  if (n >= 12) {
    await shot(page, `${tag}-05-whole-shelf`, { fullPage: true })
  }

  // ── Play ────────────────────────────────────────────────────────────────────────
  await page.click(`${card(last)} .library-cart__actions a`)
  await mounted(page, 'play')
  equal(await page.eval(`location.hash`), `#play-${last}`, 'Play opens the player on that game')
  await playState(page, 'ready')
  await page.click('.play-power')
  await playState(page, 'running')
  const a = await canvasHash(page, '.play-stage canvas')
  await page.frames(20)
  check(a !== (await canvasHash(page, '.play-stage canvas')), 'and the game runs')
  await page.goto('#library')
  await mounted(page, 'library')
  await settled(page)
  // The poster itself is a way in as well.
  await page.click(`${card(first)} .library-cart__window`)
  await mounted(page, 'play')
  equal(await page.eval(`location.hash`), `#play-${first}`, 'clicking the poster plays the game too')
  await page.goto('#library')
  await mounted(page, 'library')
  await settled(page)
  note(`library (${n}): Play and the poster both open the player; the game starts and runs`)

  // ── New cart ───────────────────────────────────────────────────────────────────
  await page.eval(`document.querySelector('.library-cart--new').scrollIntoView({ block: 'center' })`)
  await page.frames(3)
  await page.eval((text) => window.lantern.workspace.load(text, { dirty: true }), PADS_CART)
  await page.click('.library-cart--new .library-cart__actions .lt-btn')
  await page.waitFor(`document.querySelector('.lt-dialog')`, 3000)
  check((await page.text('.lt-dialog')).includes('unsaved changes to Pads'), 'New cart asks before replacing unsaved work')
  await page.wait(400)
  await shot(page, `${tag}-06-new-cart-confirm`)
  await page.key('Escape')
  await noDialog(page)
  equal(await page.eval(`[location.hash, window.lantern.workspace.cart.meta.title]`), ['#library', 'Pads'], 'cancelling keeps the cart and the page')
  await page.eval(`window.lantern.workspace.markClean()`)
  await page.click('.library-cart--new .library-cart__actions .lt-btn')
  await mounted(page, 'studio')
  equal(await page.eval(`location.hash`), '#studio', 'New cart opens the studio')
  check((await page.eval(`window.lantern.workspace.cart.meta.title`)) !== 'Pads', 'with a new cart in it')
  note(`library (${n}): New cart asks before replacing unsaved work, then opens the studio with a fresh cart`)

  // ── a phone ─────────────────────────────────────────────────────────────────────
  await page.size(390, 844, { mobile: true, scale: 2 })
  await page.goto('#library')
  await mounted(page, 'library')
  await settled(page)
  equal(await page.eval(`document.querySelector('.library-shelf').dataset.columns`), '1', 'one column on a phone')
  await tidy(page, '390 × 844')
  const small = await page.rect(poster(first))
  check(small.width >= 288 && small.width <= 390 && (small.width * 2) % 192 === 0, `the poster is a whole number of device pixels per pixel on a phone (${small.width} × ${small.height})`)
  const taps = await page.eval(`[...document.querySelectorAll('.library .lt-btn')].filter((b) => b.getClientRects().length).map((b) => Math.round(b.getBoundingClientRect().height))`)
  check(taps.every((hgt) => hgt >= 44), `buttons are thumb-sized on a phone: ${[...new Set(taps)].join(', ')} px`)
  await shot(page, `${tag}-07-phone-top`)
  // No hover on a phone: the cartridge in the middle of the screen is the lit one.
  await page.eval((s) => document.querySelector(`.library-cart[data-slug="${s}"]`).scrollIntoView({ block: 'center' }), first)
  await page.waitFor(`document.querySelector('${card(first)}').dataset.lit === 'true'`, 5000)
  await page.waitFor(`document.querySelector('${card(first)}').dataset.playing === 'true'`, 5000)
  const p1 = await canvasHash(page, poster(first))
  await page.frames(12)
  check(p1 !== (await canvasHash(page, poster(first))), 'on a phone the cartridge in the middle of the screen plays')
  await shot(page, `${tag}-08-phone-lit`)
  if (n > 1) {
    await page.eval((s) => document.querySelector(`.library-cart[data-slug="${s}"]`).scrollIntoView({ block: 'center' }), games[1].slug)
    await page.waitFor(`document.querySelector('${card(games[1].slug)}').dataset.lit === 'true'`, 5000)
    equal(await litSlugs(page), [games[1].slug], 'scrolling moves the light to the next cartridge')
  }
  const [tx, ty] = await centre(page, `${card(n > 1 ? games[1].slug : first)} .library-cart__actions a`)
  await page.touch(tx, ty, 'tap')
  await mounted(page, 'play')
  await playState(page, 'ready')
  note(`library (${n}): on a 390 px phone the shelf is one column, the middle cartridge plays, and a tap on Play opens the player`)
  await page.goto('#library')
  await mounted(page, 'library')

  // ── a tablet-sized window ──────────────────────────────────────────────────────
  await page.size(820, 1000)
  await page.goto('#library')
  await mounted(page, 'library')
  await settled(page)
  await tidy(page, '820 × 1000')
  await shot(page, `${tag}-09-820`)
  await page.size(1280, 800)
  report(tag)
}
