// "Try it": an example opens in the studio as the workspace cart; unsaved work is
// never thrown away without asking.
//
//   node scripts/browser.js run tests/ui/manual/tryit.mjs --size 1280x800
//   node scripts/browser.js run tests/ui/manual/tryit.mjs --size 390x844 --mobile -- phone

import { check, equal, open, OUT } from './helpers.mjs'

const workspace = (page) =>
  page.eval(() => {
    const ws = window.lantern.workspace
    return { title: ws.cart.meta.title, code: ws.cart.code, dirty: ws.dirty, slug: ws.slug }
  })

const mountedView = (page, view) => page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted' && document.querySelector('#view').dataset.view === '${view}'`, 8000)

export default async function run(page, args = []) {
  const phone = args.includes('phone')
  const tag = phone ? 'phone' : 'desk'
  const target = phone ? 'play' : 'studio'

  // ── a clean workspace: no question asked ──────────────────────────────────
  await open(page, '#manual-start', 'start')
  const before = await workspace(page)
  equal(before.dirty, false, 'the workspace starts clean')
  const first = await page.eval(() => {
    const figure = document.querySelector('.manual-code[data-try]')
    return { title: figure.querySelector('.manual-code__title').textContent, code: figure.querySelector('pre').textContent }
  })
  equal(first.title, 'Hello, Lantern', 'the first example of the quick start')
  await page.click('.manual-code[data-try] .manual-try')
  await mountedView(page, target)
  equal(await page.eval(() => location.hash), `#${target}`, `Try it opens the ${target}`)
  check(!(await page.exists('.lt-dialog')), 'no dialog when nothing would be lost')
  let now = await workspace(page)
  equal(now.title, 'Hello, Lantern', 'the workspace cart is the example')
  equal(now.code.trim(), first.code.trim(), 'its code is the snippet, character for character')
  equal(now.dirty, false, 'an example that was just opened is not unsaved work')
  await page.frames(20)
  await page.screenshot(`${OUT}/${tag}-tryit-opened.png`)

  // The example is a whole cart: it has the example sprites, so it builds and can run.
  const built = await page.eval(() => {
    const result = window.lantern.workspace.build()
    return { ok: result.ok, sprites: window.lantern.workspace.cart.sprites.some((b) => b !== 0) }
  })
  equal(built, { ok: true, sprites: true }, 'the opened example builds and carries the example art')

  // It survives a reload (the draft was saved).
  await page.reload()
  await mountedView(page, target)
  equal((await workspace(page)).title, 'Hello, Lantern', 'the example is still there after a reload')

  // ── unsaved work: ask first ───────────────────────────────────────────────
  await page.eval(() => {
    window.lantern.workspace.edit('code', 'Type', (cart) => {
      cart.code = '// my own game\nfn draw() { clear(9) }\n'
    })
  })
  equal((await workspace(page)).dirty, true, 'an edit makes the workspace dirty')
  await open(page, '#manual-tutorial', 'tutorial')
  await page.click('.manual-code--step[data-step="3"] .manual-try')
  await page.waitFor(`document.querySelector('.lt-dialog') !== null`)
  await page.frames(4)
  const dialog = await page.eval(() => {
    const el = document.querySelector('.lt-dialog')
    return { title: el.querySelector('.lt-dialog__title').getAttribute('aria-label'), body: el.querySelector('.lt-dialog__body').textContent, buttons: [...el.querySelectorAll('.lt-dialog__actions button')].map((b) => b.textContent.trim()) }
  })
  equal(dialog.title, 'Replace your cart?', 'the dialog asks before discarding')
  check(dialog.body.includes('Hello, Lantern') && dialog.body.includes('not saved'), `the dialog names the cart and says what is lost: ${dialog.body}`)
  equal(dialog.buttons, ['Keep my cart', 'Open the example'], 'the two answers')
  equal(await page.eval(() => location.hash), '#manual-tutorial', 'nothing has happened yet')
  await page.wait(450) // the dialog fades in
  const fits = await page.eval(() => {
    const r = document.querySelector('.lt-dialog').getBoundingClientRect()
    const title = document.querySelector('.lt-dialog__title canvas').getBoundingClientRect()
    return { inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, title: title.right <= r.right }
  })
  equal(fits, { inside: true, title: true }, 'the dialog and its title fit on the screen')
  await page.screenshot(`${OUT}/${tag}-tryit-ask.png`)

  // "Keep my cart": nothing changes.
  await page.eval(() => [...document.querySelectorAll('.lt-dialog__actions button')].find((b) => b.textContent.trim() === 'Keep my cart').click())
  await page.waitFor(`document.querySelector('.lt-dialog') === null`)
  now = await workspace(page)
  check(now.code.startsWith('// my own game'), 'keeping the cart keeps it')
  equal(now.dirty, true, 'and it is still unsaved work')
  equal(await page.eval(() => location.hash), '#manual-tutorial', 'and the manual stays open')

  // Escape is "no" as well.
  await page.click('.manual-code--step[data-step="3"] .manual-try')
  await page.waitFor(`document.querySelector('.lt-dialog') !== null`)
  await page.key('Escape')
  await page.waitFor(`document.querySelector('.lt-dialog') === null`)
  check((await workspace(page)).code.startsWith('// my own game'), 'Escape keeps the cart')

  // "Open the example": now it is replaced.
  await page.click('.manual-code--step[data-step="3"] .manual-try')
  await page.waitFor(`document.querySelector('.lt-dialog') !== null`)
  await page.eval(() => [...document.querySelectorAll('.lt-dialog__actions button')].find((b) => b.textContent.trim() === 'Open the example').click())
  await mountedView(page, target)
  now = await workspace(page)
  equal(now.title, 'Firefly Jar (step 3)', 'the tutorial step is in the workspace')
  check(now.code.includes('held(BTN_LEFT)') && !now.code.includes('my own game'), 'with the code of step 3')
  equal(now.dirty, false, 'and it is clean')
  const step = await page.eval(() => window.lantern.workspace.build().ok)
  equal(step, true, 'step 3 builds in the workspace')
  await page.frames(20)
  await page.screenshot(`${OUT}/${tag}-tryit-step3.png`)

  // ── a reference example opens with the example cart's art and sound ───────
  await open(page, '#manual-fn-tiles', 'ref-graphics')
  await page.eval(() => {
    const heading = document.getElementById('manual-s-fn-tiles')
    let node = heading.nextElementSibling
    while (node && !node.querySelector?.('.manual-try')) node = node.nextElementSibling
    node.querySelector('.manual-try').click()
  })
  await mountedView(page, target)
  now = await workspace(page)
  equal(now.title, 'tiles', 'the reference example is named after its function')
  check(now.code.includes('tiles('), 'and calls it')
  const assets = await page.eval(() => {
    const cart = window.lantern.workspace.cart
    return { map: cart.map.some((b) => b !== 0), audio: cart.audio.some((b) => b !== 0), flags: cart.flags[2] }
  })
  equal(assets, { map: true, audio: true, flags: 1 }, 'the example cart brings its map, sounds and flags')

  // ── copy ──────────────────────────────────────────────────────────────────
  await open(page, '#manual-start', 'start')
  await page.eval(() => {
    window.copied = []
    navigator.clipboard.writeText = async (text) => {
      window.copied.push(text)
    }
  })
  await page.click('.manual-code[data-try] button[aria-label="Copy this code"]')
  await page.waitFor(`window.copied.length === 1`)
  equal((await page.eval(() => window.copied[0])).trim(), first.code.trim(), 'Copy puts the code on the clipboard')
}
