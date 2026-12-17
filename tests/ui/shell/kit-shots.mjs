// Screenshots of every section of the component gallery, for looking at.
//
//   node scripts/browser.js run tests/ui/shell/kit-shots.mjs            → out/ui/shell/kit-<section>.png (1280 wide)
//   node scripts/browser.js run tests/ui/shell/kit-shots.mjs -- phone   → out/ui/shell/kit-<section>-phone.png (390 wide, touch)
//   node scripts/browser.js run tests/ui/shell/kit-shots.mjs -- zoom    → …-zoom.png at 2× device pixels, to judge the pixel art
//
// It also fails if anything in the gallery is wider than the viewport.

const SECTIONS = ['colour', 'type', 'icons', 'buttons', 'choosing', 'values', 'readouts', 'layout', 'overlays', 'screen']

export default async (page, args = []) => {
  const mode = args[0] ?? ''
  const suffix = mode ? `-${mode}` : ''
  const width = mode === 'phone' ? 390 : 1280
  const height = mode === 'phone' ? 844 : 800
  const options = mode === 'phone' ? { mobile: true, scale: 2 } : mode === 'zoom' ? { scale: 2 } : {}

  await page.size(width, height, options)
  await page.goto('#kit')
  await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted'`)
  await page.waitFor(`document.querySelectorAll('.kit-section').length === ${SECTIONS.length}`)
  await page.screenshot(`out/ui/shell/kit-top${suffix}.png`)

  const overflow = await page.eval(() => {
    const view = document.querySelector('#view')
    return Math.max(document.documentElement.scrollWidth - document.documentElement.clientWidth, view.scrollWidth - view.clientWidth)
  })
  if (overflow > 0) {
    const culprits = await page.eval(() => {
      const limit = document.documentElement.clientWidth
      return [...document.querySelectorAll('.kit *')]
        .filter((el) => el.getBoundingClientRect().right > limit + 0.5 && !el.closest('.lt-tabs, .lt-scroll, .lt-toolbar, .lt-heading, .lt-sr'))
        .slice(0, 8)
        .map((el) => `${el.tagName.toLowerCase()}.${el.getAttribute('class')} right=${Math.round(el.getBoundingClientRect().right)}`)
    })
    throw new Error(`the kit is ${overflow}px wider than the viewport: ${culprits.join(' | ')}`)
  }

  // A viewport tall enough for the longest section, so each one fits in a single shot.
  await page.size(width, 2600, options)
  for (const id of SECTIONS) {
    await page.eval((sel) => document.querySelector(sel).scrollIntoView({ block: 'start' }), `#kit-${id}`)
    await page.frames(3)
    await page.screenshot(`out/ui/shell/kit-${id}${suffix}.png`, { selector: `#kit-${id}` })
  }
}
