// Opens the contents and several pages of the manual, checks their structure and takes
// screenshots. Run at both sizes:
//
//   node scripts/browser.js run tests/ui/manual/pages.mjs --size 1280x800
//   node scripts/browser.js run tests/ui/manual/pages.mjs --size 390x844 --mobile -- phone

import { check, equal, open, picturesDrawn, noSidewaysOverflow, scrollTo, OUT } from './helpers.mjs'

export default async function run(page, args = []) {
  const phone = args.includes('phone')
  const tag = phone ? 'phone' : 'desk'
  const shot = (name) => page.screenshot(`${OUT}/${tag}-${name}.png`)

  // ── contents ──────────────────────────────────────────────────────────────
  await open(page, '#manual', 'contents')
  equal(await page.eval(() => document.title), 'Manual — Lantern', 'the tab title on the contents')
  const cards = await page.eval(() => [...document.querySelectorAll('.manual-card')].map((a) => a.getAttribute('href')))
  check(cards.length === 19, `the contents lists 19 pages, found ${cards.length}`)
  for (const href of ['#manual-start', '#manual-tutorial', '#manual-wick', '#manual-reference', '#manual-memory', '#manual-screen', '#manual-sound', '#manual-cart', '#manual-cheatsheet']) {
    check(cards.includes(href), `the contents links to ${href}`)
  }
  check(await page.eval(() => document.querySelector('.manual-article h1')?.getAttribute('aria-label') === 'The Lantern manual'), 'the contents has a heading')
  const navShown = await page.eval(() => getComputedStyle(document.querySelector('.manual-nav')).display !== 'none')
  equal(navShown, !phone, 'the column of page links is shown only when there is room')
  await noSidewaysOverflow(page, 'contents')
  await shot('contents')

  // ── quick start ───────────────────────────────────────────────────────────
  await page.click('.manual-card[href="#manual-start"]')
  await page.waitFor(`document.querySelector('.manual').dataset.page === 'start'`)
  await page.frames(3)
  equal(await page.eval(() => location.hash), '#manual-start', 'the address after choosing a page')
  equal(await page.eval(() => document.title), 'Quick start · Manual — Lantern', 'the tab title on a page')
  if (!phone) equal(await page.eval(() => document.querySelector('.manual-nav [aria-current="page"]')?.textContent), 'Quick start', 'the current page is marked in the contents column')
  check(await page.eval(() => document.querySelectorAll('.manual-article .manual-try').length >= 3), 'the quick start has Try it buttons')
  await picturesDrawn(page)
  await noSidewaysOverflow(page, 'quick start')
  await shot('start-top')
  await scrollTo(page, '.manual-code')
  await picturesDrawn(page)
  await shot('start-code')

  // A picture really is the example's screen: more than one colour in it.
  const colours = await page.eval(() => {
    const canvas = document.querySelector('.manual-shot[data-state="ready"] canvas')
    const { data } = canvas.getContext('2d').getImageData(0, 0, 192, 128)
    const seen = new Set()
    for (let i = 0; i < data.length; i += 4) seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2])
    return seen.size
  })
  check(colours >= 2, `the first example picture shows ${colours} colour(s)`)

  // ── tutorial ──────────────────────────────────────────────────────────────
  await open(page, '#manual-tutorial', 'tutorial')
  equal(await page.eval(() => document.querySelectorAll('.manual-code--step').length), 9, 'tutorial steps on the page')
  equal(await page.eval(() => document.querySelectorAll('.manual-code--step .manual-try').length), 9, 'every step has Try it')
  check(await page.eval(() => document.querySelectorAll('.manual-code--step[data-step="5"] .manual-code__line.is-new').length > 3), 'step 5 marks its new lines')
  equal(await page.eval(() => document.querySelectorAll('.manual-code--step[data-step="1"] .manual-code__line.is-new').length), 0, 'step 1 marks nothing')
  await noSidewaysOverflow(page, 'tutorial')
  await shot('tutorial-top')
  await scrollTo(page, '.manual-code--step[data-step="5"]')
  await picturesDrawn(page)
  await shot('tutorial-step5')
  await scrollTo(page, '.manual-code--step[data-step="9"]')
  await picturesDrawn(page)
  await shot('tutorial-step9')

  // ── the language guide and a section address ──────────────────────────────
  await open(page, '#manual-wick-loops', 'wick')
  const loops = await page.eval(() => {
    const heading = document.getElementById('manual-s-loops')
    const main = document.querySelector('.manual-main').getBoundingClientRect()
    return heading ? Math.round(heading.getBoundingClientRect().top - main.top) : null
  })
  check(loops !== null && loops >= 0 && loops < 120, `#manual-wick-loops scrolls to the Loops heading (it is ${loops} px from the top)`)
  await noSidewaysOverflow(page, 'language guide')
  await shot('wick-loops')
  if (!phone) {
    const outline = await page.eval(() => ({
      shown: getComputedStyle(document.querySelector('.manual-outline')).display !== 'none',
      current: document.querySelector('.manual-outline__link.is-current')?.textContent,
      count: document.querySelectorAll('.manual-outline__link').length,
    }))
    check(outline.shown && outline.count > 5, 'the outline of the page is shown on a wide window')
    equal(outline.current, 'Loops', 'the outline marks the section being read')
  } else {
    check(await page.eval(() => getComputedStyle(document.querySelector('.manual-toc')).display !== 'none'), 'a phone gets "On this page" at the top of the page')
  }

  // ── reference: a built-in by its own address ──────────────────────────────
  await open(page, '#manual-fn-sprite', 'ref-graphics')
  const entry = await page.eval(() => {
    const heading = document.getElementById('manual-s-fn-sprite')
    const main = document.querySelector('.manual-main').getBoundingClientRect()
    const sig = heading?.nextElementSibling
    return { top: heading ? Math.round(heading.getBoundingClientRect().top - main.top) : null, text: heading?.textContent, sig: sig?.querySelector('.manual-sig__call')?.textContent }
  })
  check(entry.top !== null && entry.top >= 0 && entry.top < 120, `#manual-fn-sprite scrolls to the entry (it is ${entry.top} px from the top)`)
  equal(entry.text, 'sprite', 'the entry heading')
  equal(entry.sig, 'sprite(n, x, y, flip = 0, w = 1, h = 1)', 'the signature comes from the table')
  await picturesDrawn(page)
  await noSidewaysOverflow(page, 'graphics reference')
  await shot('ref-sprite')

  // Every built-in of the group has a heading, a signature, text and a runnable example.
  const entries = await page.eval(() =>
    [...document.querySelectorAll('.manual-entry')].map((heading) => {
      let node = heading.nextElementSibling
      let sig = false
      let text = 0
      let tryIt = false
      while (node && !node.classList.contains('manual-entry') && !node.classList.contains('manual-pager')) {
        if (node.classList.contains('manual-sig')) sig = true
        if (node.tagName === 'P') text += node.textContent.length
        if (node.querySelector?.('.manual-try')) tryIt = true
        node = node.nextElementSibling
      }
      return { name: heading.textContent, sig, text, tryIt }
    })
  )
  check(entries.length >= 20, `the graphics page has ${entries.length} entries`)
  for (const item of entries) check(item.sig && item.text > 40 && item.tryIt, `the entry ${item.name} lacks a signature, a description or Try it: ${JSON.stringify(item)}`)

  await open(page, '#manual-reference', 'reference')
  await noSidewaysOverflow(page, 'all built-ins')
  await scrollTo(page, '.manual-table--wide')
  await shot('reference-table')

  // ── hardware ──────────────────────────────────────────────────────────────
  await open(page, '#manual-screen-the-palette', 'screen')
  const swatches = await page.eval(() =>
    [...document.querySelectorAll('.manual-swatch')].map((li) => ({
      index: li.querySelector('.manual-swatch__index').textContent,
      name: li.querySelector('.manual-swatch__name').textContent,
      hex: li.querySelector('.manual-swatch__hex').textContent,
      shown: getComputedStyle(li.querySelector('.manual-swatch__chip')).backgroundColor,
    }))
  )
  equal(swatches.length, 16, 'palette swatches')
  equal(swatches[6], { index: '6', name: 'lantern', hex: '#ffd866', shown: 'rgb(255, 216, 102)' }, 'the lantern swatch')
  equal(swatches[0].shown, 'rgb(13, 11, 26)', 'the night swatch')
  await noSidewaysOverflow(page, 'screen')
  await shot('screen-palette')

  await open(page, '#manual-memory', 'memory')
  check(await page.eval(() => document.querySelector('.manual-article').textContent.includes('0x7190')), 'the memory page shows the save register address')
  await noSidewaysOverflow(page, 'memory')
  await scrollTo(page, '.manual-table')
  await shot('memory-map')

  await open(page, '#manual-sound', 'sound')
  await noSidewaysOverflow(page, 'sound')
  await shot('sound')

  await open(page, '#manual-cart', 'cart')
  await noSidewaysOverflow(page, 'cart')
  await scrollTo(page, '.manual-code')
  await picturesDrawn(page)
  await shot('cart')

  await open(page, '#manual-errors', 'errors')
  check(await page.eval(() => document.querySelectorAll('.manual-code--bad').length >= 8), 'the errors page marks examples that do not compile')
  equal(await page.eval(() => document.querySelectorAll('.manual-code--bad .manual-try').length), 0, 'an example that does not compile has no Try it')
  await noSidewaysOverflow(page, 'errors')
  await scrollTo(page, '.manual-code--bad')
  await shot('errors')

  await open(page, '#manual-cheatsheet', 'cheatsheet')
  await noSidewaysOverflow(page, 'cheat sheet')
  await shot('cheatsheet-top')
  await scrollTo(page, '#manual-s-built-in-functions')
  await shot('cheatsheet-builtins')
  await page.screenshot(`${OUT}/${tag}-cheatsheet-full.png`, { selector: '.manual-article' }).catch(() => {})

  // ── moving between pages keeps the view mounted ───────────────────────────
  await open(page, '#manual-start', 'start')
  await page.eval(() => {
    window.manualRoot = document.querySelector('.manual')
  })
  await page.click('.manual-pager__link--next')
  await page.waitFor(`document.querySelector('.manual').dataset.page === 'tutorial'`)
  check(await page.eval(() => window.manualRoot === document.querySelector('.manual')), 'going to another page updates the view instead of mounting it again')
  equal(await page.eval(() => document.querySelector('.manual-main').scrollTop), 0, 'a new page starts at its top')

  // ── a page that does not exist ────────────────────────────────────────────
  await open(page, '#manual-no-such-sprite-page', 'missing')
  check(await page.eval(() => document.querySelector('.manual-article .lt-empty') !== null), 'an unknown address shows an empty state')
  check(await page.eval(() => document.querySelectorAll('.manual-near .manual-result').length > 0), 'and suggests pages that match its words')
  await shot('missing')
  await page.click('.manual-article .lt-empty a')
  await page.waitFor(`document.querySelector('.manual').dataset.page === 'contents'`)

  // ── leaving cleans up ─────────────────────────────────────────────────────
  await page.goto('#library')
  await page.waitFor(`document.querySelector('#view')?.dataset.view === 'library'`)
  check(await page.eval(() => document.querySelector('.manual') === null), 'the manual is removed when another view opens')
  equal(await page.eval(() => document.title.includes('Manual')), false, 'the tab title is given back')
}
