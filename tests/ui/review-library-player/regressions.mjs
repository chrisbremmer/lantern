// Regression checks for the defects found in the library/player review
// (notes/review/web-library-player.md). Needs a shelf of many games, with broken ones:
//
//   node tests/ui/libplay/make-root.mjs out/ui/review-library-player/root20 --count 20 --broken
//   node scripts/browser.js run tests/ui/review-library-player/regressions.mjs --root out/ui/review-library-player/root20
import { expect, finish, focused, shot } from './kit.mjs'

export default async (page) => {
  // A missing file is a 404 the page reports; that one is expected.
  page.allowErrors('error', /404|gone-missing/)

  // ── R1: Back from a game keeps the shelf's place and focus ──────────────────────
  await page.size(1280, 800)
  await page.goto('#library')
  await page.waitFor(() => document.querySelectorAll('.library-cart').length > 1, 5000)
  const games = await page.eval(() => document.querySelectorAll('.library-cart').length)
  if (games < 12) throw new Error(`regressions.mjs needs a long shelf (found ${games} cards); see the header for --root`)
  await page.eval(() => { document.querySelector('main').scrollTop = 1400 })
  await page.wait(500)
  const target = await page.eval(() => {
    const main = document.querySelector('main').getBoundingClientRect()
    const card = [...document.querySelectorAll('.library-cart')].find((c) => c.getBoundingClientRect().top > main.top + 20 && c.dataset.state !== 'new')
    return card.dataset.slug
  })
  // Put the card in view first, so that the click itself does not scroll.
  await page.eval((slug) => document.querySelector(`.library-cart[data-slug="${slug}"] .library-cart__play`).scrollIntoView({ block: 'center' }), target)
  await page.wait(300)
  const before = await page.eval(() => document.querySelector('main').scrollTop)
  await page.click(`.library-cart[data-slug="${target}"] .library-cart__play`)
  await page.waitFor((slug) => location.hash === `#play-${slug}`, 3000, target).catch(() => {})
  await page.waitFor(() => document.querySelector('main .play')?.dataset.state === 'ready', 3000)
  await page.key('Enter')
  await page.wait(300)
  await page.eval(() => history.back())
  await page.waitFor(() => document.querySelector('.library')?.dataset.state === 'ready', 3000)
  await page.wait(300)
  const after = await page.eval(() => document.querySelector('main').scrollTop)
  expect(Math.abs(after - before) < 2, `R1 Back keeps the shelf scroll position (${before} → ${after})`)
  const f = await focused(page)
  expect(f.includes('library-cart__play') && (await page.eval((slug) => document.activeElement.closest('.library-cart')?.dataset.slug === slug, target)), `R1 Back puts the focus on the Play button of ${target} (focus: ${f})`)
  // The nav tab from elsewhere (no card opened) still finds the same place.
  await page.goto('#manual')
  await page.wait(300)
  await page.goto('#library')
  await page.waitFor(() => document.querySelector('.library')?.dataset.state === 'ready', 3000)
  const again = await page.eval(() => document.querySelector('main').scrollTop)
  expect(Math.abs(again - before) < 2, `R1 the Library tab finds the same place (${again})`)
  await shot(page, 'r1-back')

  // ── R3: a game that is not there offers no "Open in studio" ─────────────────────
  for (const slug of ['no-such-game', 'gone-missing']) {
    await page.goto(`#play-${slug}`)
    await page.waitFor(() => document.querySelector('main .play')?.dataset.state === 'error', 3000)
    const links = await page.eval(() => [...document.querySelectorAll('main a[href^="#studio"]')].filter((a) => a.getClientRects().length > 0).map((a) => a.getAttribute('href')))
    expect(links.length === 0, `R3 #play-${slug} shows no studio link (${JSON.stringify(links)})`)
  }
  await shot(page, 'r3-missing')
  // …and the links come back for a game that is there, and for a cart with errors.
  for (const [slug, want] of [['bark', '#studio-bark'], ['does-not-compile', '#studio-does-not-compile']]) {
    await page.goto(`#play-${slug}`)
    await page.waitFor(() => ['ready', 'error'].includes(document.querySelector('main .play')?.dataset.state), 3000)
    const links = await page.eval(() => [...document.querySelectorAll('.play-controls a[href^="#studio"]')].filter((a) => a.getClientRects().length > 0).map((a) => a.getAttribute('href')))
    expect(links.length === 1 && links[0] === want, `R3 #play-${slug} links to ${want} (${JSON.stringify(links)})`)
  }

  // ── R2: the on-screen pad and the controls fit narrow phones ────────────────────
  for (const [w, h] of [[320, 568], [360, 640], [375, 667], [390, 844]]) {
    await page.size(w, h, { mobile: true, scale: 2 })
    await page.goto('#library')
    await page.goto('#play-bark')
    await page.reload()
    await page.waitFor(() => document.querySelector('main .play')?.dataset.state === 'ready', 3000)
    const m = await page.eval(() => {
      const r = (sel) => document.querySelector(sel).getBoundingClientRect()
      const dpad = r('.play-pad__dpad')
      const b = r('.play-pad [data-btn=B]')
      const a = r('.play-pad [data-btn=A]')
      const controls = [...document.querySelectorAll('.play-controls > *')].filter((e) => e.getClientRects().length > 0).map((e) => e.getBoundingClientRect())
      return { vw: innerWidth, gap: b.left - dpad.right, aRight: a.right, cLeft: Math.min(...controls.map((c) => c.left)), cRight: Math.max(...controls.map((c) => c.right)) }
    })
    expect(m.aRight <= m.vw, `R2 ${w}px: A is on the screen (right edge ${Math.round(m.aRight)})`)
    expect(m.gap >= 24, `R2 ${w}px: a thumb's gap between the d-pad and B (${Math.round(m.gap)} px)`)
    expect(m.cLeft >= 0 && m.cRight <= m.vw, `R2 ${w}px: every control is on the screen (${Math.round(m.cLeft)}–${Math.round(m.cRight)})`)
    await shot(page, `r2-${w}x${h}`)
  }
  // A small phone on its side.
  await page.size(568, 320, { mobile: true, scale: 2 })
  await page.goto('#library')
  await page.goto('#play-bark')
  await page.reload()
  await page.waitFor(() => document.querySelector('main .play')?.dataset.state === 'ready', 3000)
  const side = await page.eval(() => {
    const c = document.querySelector('canvas.lt-screen__canvas').getBoundingClientRect()
    const parts = ['.play-pad__dpad', '.play-pad [data-btn=A]', '.play-pad [data-btn=B]', '.play-pad__start'].map((s) => document.querySelector(s).getBoundingClientRect())
    // Grown by 8 px: touching the screen's frame counts as in the way.
    const overlaps = parts.some((p) => p.right + 8 > c.left && p.left - 8 < c.right && p.bottom > c.top && p.top < c.bottom)
    return { overlaps, inside: parts.every((p) => p.left >= 0 && p.right <= innerWidth && p.top >= 0 && p.bottom <= innerHeight), screen: [c.width, c.height] }
  })
  expect(!side.overlaps && side.inside, `R2 568x320 landscape: the pad is beside the screen and on it (${JSON.stringify(side)})`)
  await shot(page, 'r2-568x320')
  finish()
}
