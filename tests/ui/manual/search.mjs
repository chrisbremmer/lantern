// The manual's search box: typing, results, opening one, keys, the empty state.
//
//   node scripts/browser.js run tests/ui/manual/search.mjs --size 1280x800
//   node scripts/browser.js run tests/ui/manual/search.mjs --size 390x844 --mobile -- phone

import { check, equal, open, noSidewaysOverflow, OUT } from './helpers.mjs'

const INPUT = '.manual-search input'

export default async function run(page, args = []) {
  const phone = args.includes('phone')
  const tag = phone ? 'phone' : 'desk'
  const results = () => page.eval(() => [...document.querySelectorAll('.manual-results .manual-result')].map((a) => ({ href: a.getAttribute('href'), title: a.querySelector('.manual-result__title').textContent, where: a.querySelector('.manual-result__where').textContent })))

  await open(page, '#manual-wick', 'wick')
  check(await page.exists(INPUT), 'the manual has a search box')
  equal(await page.eval((sel) => document.querySelector(sel).labels?.[0]?.textContent ?? document.querySelector(sel).getAttribute('aria-label'), INPUT), 'Search the manual', 'the search box is labelled')

  // "/" puts the cursor in the box (not on a phone, which has no keyboard to press).
  if (!phone) {
    await page.eval(() => document.querySelector('.manual-main').focus())
    await page.key('/')
    await page.frames(2)
    check(await page.eval((sel) => document.activeElement === document.querySelector(sel), INPUT), 'pressing / focuses the search box')
    equal(await page.text(INPUT), '', 'the / itself is not typed into the box')
    const ring = await page.eval(() => {
      const box = document.querySelector('.manual-search .lt-text')
      const style = getComputedStyle(box)
      return `${style.outlineStyle} ${style.outlineColor}`
    })
    equal(ring, 'solid rgb(255, 216, 102)', 'the focused search box has the lantern focus ring')
    await page.screenshot(`${OUT}/${tag}-search-focus.png`)
  }

  // ── typing shows results in place of the page ─────────────────────────────
  await page.type(INPUT, 'sprite')
  await page.waitFor(`document.querySelectorAll('.manual-results .manual-result').length > 0`)
  let found = await results()
  equal(found[0].href, '#manual-fn-sprite', 'the first result for "sprite" is the function itself')
  equal(found[0].title, 'sprite', 'its title')
  equal(found[0].where, 'Graphics functions', 'it says which page it is on')
  check(found.length >= 5, `"sprite" finds several places (${found.length})`)
  check(await page.eval(() => document.querySelector('.manual-article').hidden && !document.querySelector('.manual-results').hidden), 'the results replace the page while searching')
  check(await page.eval(() => document.querySelectorAll('.manual-results mark').length > 0), 'the matching words are marked in the snippets')
  check(await page.eval(() => /matches for "sprite"/.test(document.querySelector('.manual-results__count').textContent)), 'the number of matches is announced')
  equal(await page.eval(() => location.hash), '#manual-wick', 'searching does not change the address')
  await noSidewaysOverflow(page, 'search results')
  await page.screenshot(`${OUT}/${tag}-search-results.png`)

  // ── several words narrow it down ──────────────────────────────────────────
  await page.type(INPUT, 'memory map', { clear: true })
  await page.waitFor(`document.querySelector('.manual-results__count')?.textContent.includes('memory map')`)
  found = await results()
  check(found.some((r) => r.href.startsWith('#manual-memory')), `"memory map" finds the memory page: ${found.map((r) => r.href).join(' ')}`)

  // ── nothing found ─────────────────────────────────────────────────────────
  await page.type(INPUT, 'zzzqqq', { clear: true })
  await page.waitFor(`document.querySelector('.manual-results .lt-empty') !== null`)
  equal((await results()).length, 0, 'no results for nonsense')
  check(await page.eval(() => document.querySelector('.manual-results__count').textContent.includes('Nothing in the manual matches "zzzqqq"')), 'the empty state says what was searched for')
  await page.screenshot(`${OUT}/${tag}-search-empty.png`)
  await page.click('.manual-results .lt-empty button')
  await page.frames(2)
  equal(await page.text(INPUT), '', '"Clear the search" empties the box')
  check(await page.eval(() => !document.querySelector('.manual-article').hidden && document.querySelector('.manual-results').hidden), 'and the page is back')

  // ── Enter opens the first result ──────────────────────────────────────────
  await page.type(INPUT, 'tile_set')
  await page.waitFor(`document.querySelector('.manual-results .manual-result')?.getAttribute('href') === '#manual-fn-tile-set'`)
  await page.key('Enter')
  await page.waitFor(`location.hash === '#manual-fn-tile-set' && document.querySelector('.manual').dataset.page === 'ref-graphics'`)
  await page.frames(3)
  equal(await page.text(INPUT), '', 'opening a result clears the search')
  const top = await page.eval(() => Math.round(document.getElementById('manual-s-fn-tile-set').getBoundingClientRect().top - document.querySelector('.manual-main').getBoundingClientRect().top))
  check(top >= 0 && top < 120, `the result's entry is scrolled to the top (${top} px)`)
  check(await page.eval(() => !document.querySelector('.manual-article').hidden), 'the page is shown again')
  await page.screenshot(`${OUT}/${tag}-search-opened.png`)

  // ── a result for the place that is already open still works ───────────────
  await page.eval(() => {
    document.querySelector('.manual-main').scrollTop = 0
  })
  await page.type(INPUT, 'tile_set')
  await page.waitFor(`document.querySelector('.manual-results .manual-result')?.getAttribute('href') === '#manual-fn-tile-set'`)
  await page.click('.manual-results .manual-result')
  await page.frames(4)
  check(await page.eval(() => !document.querySelector('.manual-article').hidden), 'clicking a result for the current address shows the page')
  check(await page.eval(() => document.querySelector('.manual-main').scrollTop > 200), 'and scrolls to it again')

  // ── arrow keys walk the results; Escape gives up ──────────────────────────
  if (!phone) {
    await page.type(INPUT, 'palette')
    await page.waitFor(`document.querySelectorAll('.manual-results .manual-result').length > 1`)
    await page.key('ArrowDown')
    await page.frames(2)
    check(await page.eval(() => document.activeElement === document.querySelectorAll('.manual-results .manual-result')[0]), 'ArrowDown moves from the box to the first result')
    const ring = await page.eval(() => getComputedStyle(document.activeElement).outlineStyle)
    equal(ring, 'solid', 'the focused result has a focus ring')
    await page.screenshot(`${OUT}/${tag}-search-keys.png`)
    await page.key('ArrowDown')
    await page.frames(2)
    check(await page.eval(() => document.activeElement === document.querySelectorAll('.manual-results .manual-result')[1]), 'ArrowDown again moves to the second')
    await page.key('ArrowUp')
    await page.key('ArrowUp')
    await page.frames(2)
    check(await page.eval((sel) => document.activeElement === document.querySelector(sel), INPUT), 'ArrowUp from the first result goes back to the box')
    await page.key('Escape')
    await page.frames(2)
    equal(await page.text(INPUT), '', 'Escape clears the search')
    check(await page.eval(() => !document.querySelector('.manual-article').hidden && document.querySelector('.manual-results').hidden), 'and shows the page')
  }

  // ── every page and built-in can be found from the contents ────────────────
  await open(page, '#manual', 'contents')
  for (const [words, href] of [
    ['cheat', '#manual-cheatsheet'],
    ['firefly', '#manual-tutorial'],
    ['btn_a', '#manual-const-btn-a'],
    ['rnd', '#manual-fn-rnd'],
  ]) {
    await page.type(INPUT, words, { clear: true })
    await page.waitFor(`document.querySelector('.manual-results__count')?.textContent.includes('"${words}"')`)
    const list = await results()
    check(list.slice(0, 4).some((r) => r.href === href || r.href.startsWith(href + '-')), `"${words}" finds ${href} near the top: ${list.slice(0, 4).map((r) => r.href).join(' ')}`)
  }
}
