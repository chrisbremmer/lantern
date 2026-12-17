// Screenshots of the three areas of the sound tool, at 1280 × 800 and at the narrowest
// studio width (900 px), on the hello-lantern cart.
//
//   node scripts/browser.js run tests/ui/tool-sound/shots.mjs
//
// Screenshots go to out/ui/tool-sound/shot-*.png. Look at them.

import { check, openSound, showArea, OUT } from './helpers.mjs'

export default async (page) => {
  for (const [w, hgt] of [[1280, 800], [900, 700]]) {
    await page.size(w, hgt)
    await openSound(page, '#studio-hello-lantern')
    for (const area of ['instruments', 'patterns', 'songs']) {
      await showArea(page, area)
      await page.screenshot(`${OUT}/shot-${area}-${w}.png`)
      const overflow = await page.eval(() => {
        const root = document.querySelector('.sound')
        return root.scrollWidth - root.clientWidth
      })
      check(overflow <= 0, `${area} at ${w}px overflows sideways by ${overflow}px`)
      // The panes scroll inside the tool; the tool's own box never scrolls.
      const panes = await page.eval((name) => {
        const area = document.querySelector(`.sound-area[data-area=${name}]`)
        const tool = document.querySelector('.studio-tool[data-tool=sound]')
        const box = area.getBoundingClientRect()
        const scrollers = [...area.querySelectorAll('.lt-scroll, [class*=scroll]')].filter((e) => getComputedStyle(e).overflowY !== 'visible')
        return {
          fits: box.bottom <= tool.getBoundingClientRect().bottom + 1,
          scrolls: scrollers.some((e) => e.scrollHeight > e.clientHeight + 4),
          toolScroll: tool.scrollTop,
        }
      }, area)
      check(panes.fits, `${area} at ${w}px is taller than the tool`)
      check(panes.toolScroll === 0, `${area}: the tool element itself was scrolled`)
      if (area !== 'instruments' || hgt < 800) check(panes.scrolls, `${area} at ${w}px: the long list scrolls inside its pane`)
    }
  }
}
