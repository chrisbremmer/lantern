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
    }
  }
}
