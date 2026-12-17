// A shelf where some cartridges are damaged, a shelf with nothing on it, and a shelf
// whose index cannot be read.
//
//   node tests/ui/libplay/make-root.mjs out/ui/libplay/root-broken --count 2 --broken
//   node scripts/browser.js run tests/ui/libplay/library-broken.mjs --root out/ui/libplay/root-broken
//   node tests/ui/libplay/make-root.mjs out/ui/libplay/root-empty --empty
//   node scripts/browser.js run tests/ui/libplay/library-broken.mjs --root out/ui/libplay/root-empty
//   node tests/ui/libplay/make-root.mjs out/ui/libplay/root-bad --bad-index
//   node scripts/browser.js run tests/ui/libplay/library-broken.mjs --root out/ui/libplay/root-bad
//
// Screenshots: out/ui/libplay/broken-*.png

import { check, equal, note, report, shot, mounted, playState, canvasColours } from './lib.mjs'

const card = (slug) => `.library-cart[data-slug="${slug}"]`
const info = (page, slug) =>
  page.eval((s) => {
    const el = document.querySelector(`.library-cart[data-slug="${s}"]`)
    return {
      state: el.dataset.state,
      status: el.querySelector('.library-cart__status').textContent.trim() || el.querySelector('.library-cart__status canvas')?.getAttribute('aria-label') || '',
      note: el.querySelector('.library-cart__note').hidden ? null : el.querySelector('.library-cart__note').textContent.trim(),
      actions: [...el.querySelectorAll('.library-cart__actions .lt-btn')].map((b) => (b.textContent.trim() || b.getAttribute('aria-label')) + (b.getAttribute('href') ? ` ${b.getAttribute('href')}` : '')),
    }
  }, slug)

export default async (page) => {
  page.allowErrors(/gone-missing|404|index\.json|Lantern library/)
  await page.size(1280, 800)
  await page.goto('#library')
  await mounted(page, 'library')
  await page.waitFor(`['ready', 'failed'].includes(document.querySelector('.library')?.dataset.state)`, 8000)
  const state = await page.eval(`document.querySelector('.library').dataset.state`)
  const cards = await page.eval(`document.querySelectorAll('.library-cart[data-slug]').length`)

  // ── the index itself cannot be read ────────────────────────────────────────────
  if (state === 'failed') {
    const text = await page.text('.library-games')
    check(/shelf|library|index/i.test(text) && text.length > 40, `the failure is explained: ${text.replace(/\s+/g, ' ').slice(0, 200)}`)
    check(await page.exists('.library-games .lt-btn'), 'there is a Try again button')
    check(await page.exists('.library-hero'), 'the header is still there')
    equal(await page.eval(`document.querySelectorAll('.library-cart--new').length`), 1, 'New cart still works without a shelf')
    await shot(page, 'broken-index')
    await page.size(390, 844, { mobile: true, scale: 2 })
    await page.frames(6)
    await shot(page, 'broken-index-phone')
    await page.size(1280, 800)
    note(`library: an unreadable index says so (${text.replace(/\s+/g, ' ').slice(0, 120)}…), offers Try again, and keeps New cart`)
    report('library-broken-index')
    return
  }

  // ── an empty shelf ─────────────────────────────────────────────────────────────
  if (cards === 0) {
    equal(await page.text('.library-shelf__count'), 'No games yet', 'the count says there are none')
    check((await page.text('.library-notice')).includes('no games on the shelf yet'), 'an empty shelf says what to do')
    equal(await page.eval(`document.querySelectorAll('.library-cart--new').length`), 1, 'the blank cartridge is there')
    await shot(page, 'broken-empty-shelf')
    await page.size(390, 844, { mobile: true, scale: 2 })
    await page.frames(6)
    await shot(page, 'broken-empty-shelf-phone')
    await page.size(1280, 800)
    note('library: an empty shelf shows the blank cartridge and a line about making the first game')
    report('library-empty')
    return
  }

  // ── damaged cartridges among good ones ─────────────────────────────────────────
  await page.waitFor(`[...document.querySelectorAll('.library-cart[data-slug]')].every((el) => el.dataset.state === 'ready' || el.dataset.state === 'broken')`, 20000)
  await page.frames(3)

  const compile = await info(page, 'does-not-compile')
  equal(compile.state, 'broken', 'a cart that does not compile is a broken cartridge')
  equal(compile.status, 'Broken cartridge: does not build', 'its window says so')
  check(/code line 18: unknown variable 'wobble'/.test(compile.note), `its label says what is wrong and where: ${compile.note}`)
  equal(compile.actions, ['Open in studio #studio-does-not-compile'], 'the way forward is the studio, not Play')

  const missing = await info(page, 'gone-missing')
  equal(missing.state, 'broken', 'a cart whose file is missing is a broken cartridge')
  equal(missing.status, 'Broken cartridge: not found', 'its window says so')
  check(/could not be loaded/.test(missing.note) && /404/.test(missing.note), `its label says why: ${missing.note}`)
  equal(missing.actions, ['Try again'], 'it can only be tried again')

  const fault = await info(page, 'early-fault')
  equal(fault.state, 'ready', 'a cart that faults before its poster still shows its last frame')
  check(/Stops with DIV_ZERO after 20 ticks/.test(fault.note), `and says that it stops: ${fault.note}`)
  check((await canvasColours(page, `${card('early-fault')} canvas.lt-pixel-canvas`)) >= 4, 'with a picture')
  check(fault.actions[0].startsWith('Play'), 'it can still be played (and will show the fault screen)')

  const good = await page.eval(`[...document.querySelectorAll('.library-cart[data-slug][data-state="ready"]')].length`)
  equal(good, 3, 'the other cartridges are fine')
  equal(await page.text('.library-shelf__count'), '5 games', 'the count includes the damaged ones')
  const heights = await page.eval(`[...document.querySelectorAll('.library-cart')].slice(0, 4).map((el) => Math.round(el.getBoundingClientRect().height))`)
  check(new Set(heights).size === 1, `cartridges in a row are the same height, broken or not: ${heights.join(', ')}`)
  const clipped = await page.eval(`[...document.querySelectorAll('.library-cart__note:not([hidden]), .library-cart__status')].filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1).length`)
  equal(clipped, 0, 'no message is cut off')
  await shot(page, 'broken-01-shelf')

  // Try again asks for the file again (it is still missing).
  await page.click(`${card('gone-missing')} .library-cart__actions .lt-btn`)
  await page.waitFor(`document.querySelector('${card('gone-missing')}').dataset.state === 'broken'`, 8000)
  equal((await info(page, 'gone-missing')).status, 'Broken cartridge: not found', 'Try again tries, and reports again')

  // Keyboard: a broken cartridge's button takes the focus and lights the card.
  await page.eval(`document.querySelector('${card('does-not-compile')} .lt-btn').focus()`)
  await page.frames(3)
  equal(await page.eval(`document.querySelector('${card('does-not-compile')}').dataset.lit`), 'true', 'a focused broken cartridge is lit too')
  await shot(page, 'broken-02-focus')

  // Playing the one that faults leads to the fault screen.
  await page.click(`${card('early-fault')} .library-cart__actions a`)
  await mounted(page, 'play')
  await playState(page, 'ready')
  await page.click('.play-power')
  await playState(page, 'fault', 6000)
  check((await page.text('.play-fault')).includes('divided a number by zero'), 'the faulting game shows the fault screen in the player')
  await page.wait(300)
  await shot(page, 'broken-03-played')

  // And the one that does not build says so in the player too.
  await page.goto('#play-does-not-compile')
  await playState(page, 'error')
  check((await page.text('.play-error')).includes("unknown variable 'wobble'"), 'the player lists the build errors of a library game')
  await shot(page, 'broken-04-player-errors')

  await page.size(390, 844, { mobile: true, scale: 2 })
  await page.goto('#library')
  await mounted(page, 'library')
  await page.waitFor(`document.querySelector('${card('does-not-compile')}').dataset.state === 'broken'`, 20000)
  await page.eval(`document.querySelector('${card('does-not-compile')}').scrollIntoView({ block: 'center' })`)
  await page.wait(500)
  await shot(page, 'broken-05-phone')
  await page.size(1280, 800)
  note('library: a cart that does not compile, one whose file is missing and one that faults early each get a readable cartridge; the good ones are unaffected')
  report('library-broken')
}
