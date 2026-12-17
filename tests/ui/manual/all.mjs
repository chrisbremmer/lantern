// Walks every page of the manual: each opens without an error, nothing sticks out
// sideways, every example picture gets drawn, every link inside the manual leads to a
// page that exists, and the keyboard can reach things.
//
//   node scripts/browser.js run tests/ui/manual/all.mjs --size 1280x800
//   node scripts/browser.js run tests/ui/manual/all.mjs --size 390x844 --mobile -- phone

import { check, equal, open, noSidewaysOverflow, OUT } from './helpers.mjs'

export default async function run(page, args = []) {
  const phone = args.includes('phone')
  const tag = phone ? 'phone' : 'desk'

  await open(page, '#manual', 'contents')
  const pages = await page.eval(() => [...document.querySelectorAll('.manual-card')].map((a) => a.getAttribute('href').slice('#manual-'.length)))
  equal(pages.length, 19, 'pages in the contents')

  const hrefs = new Set()
  let pictures = 0
  let tryButtons = 0
  for (const id of pages) {
    await open(page, `#manual-${id}`, id)
    await noSidewaysOverflow(page, id)

    // Scroll through the page so that every picture comes into view and is drawn.
    const height = await page.eval(() => document.querySelector('.manual-main').scrollHeight)
    const step = await page.eval(() => document.querySelector('.manual-main').clientHeight)
    for (let y = 0; y < height; y += step) {
      await page.eval((top) => {
        document.querySelector('.manual-main').scrollTop = top
      }, y)
      await page.frames(1)
    }
    await page.waitFor(() => [...document.querySelectorAll('.manual-shot')].every((shot) => shot.dataset.state !== 'waiting'), 30000)
    const shots = await page.eval(() => {
      const all = [...document.querySelectorAll('.manual-shot')]
      const flat = all.filter((shot) => {
        const { data } = shot.querySelector('canvas').getContext('2d').getImageData(0, 0, 192, 128)
        for (let i = 4; i < data.length; i += 4) if (data[i] !== data[0] || data[i + 1] !== data[1] || data[i + 2] !== data[2]) return false
        return true
      })
      return { count: all.length, failed: all.filter((shot) => shot.dataset.state === 'failed').length, flat: flat.length }
    })
    equal(shots.failed, 0, `${id}: pictures that could not be drawn`)
    equal(shots.flat, 0, `${id}: pictures that are one flat colour`)
    pictures += shots.count

    const found = await page.eval(() => ({
      links: [...document.querySelectorAll('.manual-article a[href^="#"]')].map((a) => a.getAttribute('href')),
      tries: document.querySelectorAll('.manual-try').length,
      headings: [...document.querySelectorAll('.manual-article h1, .manual-article h2')].filter((el) => !el.getAttribute('aria-label') && !el.textContent.trim()).length,
      unlabelled: [...document.querySelectorAll('.manual button, .manual input')].filter((el) => !(el.getAttribute('aria-label') || el.textContent.trim() || el.labels?.length)).length,
      h1: document.querySelectorAll('.manual-article h1').length,
    }))
    for (const href of found.links) hrefs.add(href)
    tryButtons += found.tries
    equal(found.headings, 0, `${id}: headings without a name`)
    equal(found.unlabelled, 0, `${id}: controls without a label`)
    equal(found.h1, 1, `${id}: exactly one page heading`)
  }
  check(pictures >= 70, `the manual shows ${pictures} example pictures`)
  check(tryButtons >= 100, `the manual has ${tryButtons} Try it buttons`)

  // Every link: a manual address must open a page (not "No such page"), others must be views of the app.
  const targets = [...hrefs].sort()
  check(targets.length > 150, `the manual has ${targets.length} different link targets`)
  const broken = await page.eval(async (list) => {
    const bad = []
    for (const href of list) {
      if (!href.startsWith('#manual')) {
        if (!['#library', '#studio', '#play'].includes(href)) bad.push(`${href} (not a view)`)
        continue
      }
      location.hash = href
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const root = document.querySelector('.manual')
      if (!root || root.dataset.page === 'missing') bad.push(href)
      else if (href !== '#manual' && !/^#manual-[a-z0-9-]+$/.test(href)) bad.push(`${href} (not a plain address)`)
    }
    return bad
  }, targets)
  equal(broken, [], 'links that lead nowhere')

  // ── keyboard ──────────────────────────────────────────────────────────────
  if (!phone) {
    await open(page, '#manual-start', 'start')
    await page.eval(() => document.querySelector('.manual-search input').focus())
    await page.key('Tab')
    await page.frames(2)
    const first = await page.eval(() => ({ text: document.activeElement.textContent, ring: getComputedStyle(document.activeElement).outlineStyle, color: getComputedStyle(document.activeElement).outlineColor }))
    equal(first, { text: 'Quick start', ring: 'solid', color: 'rgb(255, 216, 102)' }, 'Tab from the search box reaches the first page link, with a focus ring')
    await page.key('Tab')
    await page.key('Enter')
    await page.waitFor(`document.querySelector('.manual').dataset.page === 'tutorial'`)
    await page.frames(2)
    check(await page.eval(() => document.activeElement === document.querySelector('.manual-main')), 'after choosing a page with the keyboard, focus is in the reading column')
    // The Try it button can be reached and shows its ring.
    await page.eval(() => document.querySelector('.manual-try').focus())
    await page.key('Tab', { mods: ['Shift'] })
    await page.key('Tab')
    await page.frames(2)
    const ring = await page.eval(() => ({ isTry: document.activeElement.classList.contains('manual-try'), ring: getComputedStyle(document.activeElement).outlineStyle }))
    equal(ring, { isTry: true, ring: 'solid' }, 'Try it takes keyboard focus and shows a ring')
    await page.screenshot(`${OUT}/${tag}-focus-tryit.png`)
  } else {
    // On a phone the Contents button leads back to the list of pages.
    await open(page, '#manual-wick', 'wick')
    await page.click('.manual-contents-link')
    await page.waitFor(`document.querySelector('.manual').dataset.page === 'contents'`)
    check(await page.eval(() => getComputedStyle(document.querySelector('.manual-contents-link')).display === 'none'), 'the Contents button hides on the contents page itself')
    // "On this page" opens and leads to a section.
    await open(page, '#manual-wick', 'wick')
    await page.click('.manual-toc summary')
    await page.frames(2)
    await page.screenshot(`${OUT}/${tag}-toc-open.png`)
    await page.click('.manual-toc a[href="#manual-wick-structs"]')
    await page.waitFor(`location.hash === '#manual-wick-structs'`)
    await page.frames(3)
    const top = await page.eval(() => Math.round(document.getElementById('manual-s-structs').getBoundingClientRect().top - document.querySelector('.manual-main').getBoundingClientRect().top))
    check(top >= 0 && top < 120, `"On this page" scrolls to the section (${top} px)`)
    // Tap targets a finger can hit.
    const small = await page.eval(() => [...document.querySelectorAll('.manual-try, .manual-contents-link')].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height < 24).length)
    equal(small, 0, 'buttons shorter than 24 px')
  }
}
