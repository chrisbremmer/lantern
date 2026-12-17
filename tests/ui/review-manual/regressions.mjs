// Regression checks for the defects found in the manual review (notes/review/web-manual.md).
//
//   node scripts/browser.js run tests/ui/review-manual/regressions.mjs --size 1280x800
//   node scripts/browser.js run tests/ui/review-manual/regressions.mjs --size 390x844 --mobile -- phone

const OUT = 'out/ui/review-manual'
const check = (ok, message) => { if (!ok) throw new Error(message) }

const ready = (page, id) =>
  page.waitFor(`document.querySelector('#view')?.dataset.view === 'manual' && document.querySelector('.manual')?.dataset.state === 'ready'${id ? ` && document.querySelector('.manual').dataset.page === '${id}'` : ''}`, 8000)
/** Contrast ratio between the text and the background of the first element matching selector. */
const contrast = (page, selector) =>
  page.eval((sel) => {
    const el = document.querySelector(sel)
    if (!el) throw new Error(`nothing matches ${sel}`)
    const style = getComputedStyle(el)
    const parse = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number)
    const lum = ([r, g, b]) => {
      const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
    }
    const a = lum(parse(style.color))
    const b = lum(parse(style.backgroundColor))
    return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100
  }, selector)
const scrollTop = (page) => page.eval(() => document.querySelector('.manual-main').scrollTop)

export default async (page, args = []) => {
  const phone = args.includes('phone')
  const tag = phone ? 'phone' : 'desk'
  const view = phone ? 'play' : 'studio'

  // ── 1. "No such page" with nothing near it printed the word "null" ─────────
  await page.goto('#manual-zzqqxx')
  await ready(page, 'missing')
  const text = await page.eval(() => document.querySelector('.manual-article').textContent)
  check(!/\bnull\b|\bundefined\b/.test(text), `the missing-page view shows stray text: ${JSON.stringify(text)}`)
  const missingButton = await contrast(page, '.manual-article .lt-btn--primary')
  check(missingButton >= 4.5, `the "Open the contents" button is readable (contrast ${missingButton})`)
  await page.screenshot(`${OUT}/${tag}-r-missing.png`)

  // ── 2. Back from "Try it" returns to the place in the tutorial ────────────
  await page.goto('#manual-tutorial')
  await ready(page, 'tutorial')
  await page.eval(() => document.querySelector('.manual-code--step[data-step="5"]').scrollIntoView({ block: 'start' }))
  await page.frames(10)
  await page.wait(500) // the place is written to storage a moment after scrolling stops
  const before = await scrollTop(page)
  check(before > 1000, `scrolled down the tutorial (${before})`)
  // (A script click, so that the harness does not scroll the button into the middle first.)
  await page.eval(() => document.querySelector('.manual-code--step[data-step="5"] .manual-try').click())
  await page.waitFor(`document.querySelector('#view')?.dataset.view === '${view}'`, 8000)
  await page.frames(10)
  await page.eval(() => history.back())
  await ready(page, 'tutorial')
  await page.frames(5)
  const after = await scrollTop(page)
  check(Math.abs(after - before) < 4, `Back from Try it returns to the same place (${before} → ${after})`)
  await page.screenshot(`${OUT}/${tag}-r-back.png`)

  // ── 3. …and so does a reload ──────────────────────────────────────────────
  await page.wait(500)
  await page.reload()
  await ready(page, 'tutorial')
  await page.frames(5)
  const reloaded = await scrollTop(page)
  check(Math.abs(reloaded - before) < 4, `a reload keeps the place (${before} → ${reloaded})`)

  // ── 4. The contents offer "Continue reading" ──────────────────────────────
  await page.eval(() => [...document.querySelectorAll('.shell-nav__link')].find((a) => a.textContent.trim() === 'Manual' || a.getAttribute('href') === '#manual').click())
  await ready(page, 'contents')
  await page.frames(3)
  const resume = await page.eval(() => document.querySelector('.manual-resume__link')?.textContent ?? null)
  check(resume && resume.startsWith('Tutorial: Firefly Jar'), `the contents say where to continue: ${resume}`)
  check(resume.includes('Catching it'), `…naming the step being read: ${resume}`)
  // The primary button on the contents is a link: it must keep the button's dark label.
  const startButton = await contrast(page, '.manual-start .lt-btn--primary')
  check(startButton >= 4.5, `"Start here" is readable (contrast ${startButton})`)
  await page.screenshot(`${OUT}/${tag}-r-contents-resume.png`)
  await page.click('.manual-resume__link')
  await ready(page, 'tutorial')
  await page.frames(5)
  const resumed = await scrollTop(page)
  check(Math.abs(resumed - before) < 4, `Continue reading returns to the place (${before} → ${resumed})`)

  // ── 5. Following a link inside the manual still opens a page at its top ───
  await page.eval(() => document.querySelector('.manual-crumb a').click())
  await ready(page, 'contents')
  await page.eval(() => document.querySelector('.manual-card[href="#manual-tutorial"]').click())
  await ready(page, 'tutorial')
  await page.frames(3)
  check((await scrollTop(page)) === 0, 'a contents card opens the tutorial at its top')

  // ── 5b. A change of width keeps the reader on the same text ──────────────
  if (!phone) {
    await page.eval(() => document.querySelector('.manual-code--step[data-step="6"]').scrollIntoView({ block: 'start' }))
    await page.frames(6)
    const at = () => page.eval(() => Math.round(document.querySelector('.manual-code--step[data-step="6"]').getBoundingClientRect().top - document.querySelector('.manual-main').getBoundingClientRect().top))
    const was = await at()
    for (const [w, h] of [[800, 800], [1100, 700], [1280, 800]]) {
      await page.size(w, h)
      await page.wait(400) // past the re-render of the headings
      const now = await at()
      check(Math.abs(now - was) <= 4, `at ${w} × ${h} step 6 moved from ${was} to ${now} px below the top of the column`)
      const current = await page.eval(() => document.querySelector('.manual-outline__link.is-current')?.textContent ?? null)
      check(w < 1000 || current === '6. A whole swarm', `at ${w} × ${h} the outline marks the section being read (${current})`)
    }
    await page.screenshot(`${OUT}/${tag}-r-after-resize.png`)
  }

  // ── 6. A very long search does not push the page sideways ─────────────────
  if (!phone) {
    await page.eval(() => document.querySelector('.manual-search__field input').focus())
    await page.type(null, 'x'.repeat(240))
    await page.frames(3)
    const wide = await page.eval(() => {
      const main = document.querySelector('.manual-main')
      return { scroll: main.scrollWidth, client: main.clientWidth, doc: document.documentElement.scrollWidth, win: innerWidth }
    })
    check(wide.scroll <= wide.client && wide.doc <= wide.win, `a long search scrolls sideways: ${JSON.stringify(wide)}`)
    await page.screenshot(`${OUT}/${tag}-r-long-search.png`)
    await page.key('Escape')
  }

  // ── 7. Leaving while "Replace your cart?" is open does not pull you back ───
  await page.eval(() => window.lantern.workspace.edit('code', 'Type', (cart) => { cart.code = '// mine\nfn draw() { clear(9) }\n' }))
  await page.goto('#manual-start')
  await ready(page, 'start')
  await page.click('.manual-code[data-try] .manual-try')
  await page.waitFor(`document.querySelector('.lt-dialog') !== null`)
  await page.eval(() => { location.hash = '#library' })
  await page.waitFor(`document.querySelector('#view')?.dataset.view === 'library'`, 8000)
  await page.frames(5)
  const open = await page.eval(() => [...document.querySelectorAll('.lt-dialog button')].find((b) => b.textContent.trim() === 'Open the example'))
  const survived = await page.exists('.lt-dialog')
  console.log(`the question ${survived ? 'stays open' : 'closes'} when the reader leaves the manual`)
  if (open !== null && survived) {
    await page.eval(() => [...document.querySelectorAll('.lt-dialog button')].find((b) => b.textContent.trim() === 'Open the example').click())
    await page.frames(10)
  }
  const state = await page.eval(() => ({ hash: location.hash, code: window.lantern.workspace.cart.code }))
  check(state.hash === '#library', `the reader stays where they went (${state.hash})`)
  check(state.code.startsWith('// mine'), 'and their cart is not replaced behind their back')
}
