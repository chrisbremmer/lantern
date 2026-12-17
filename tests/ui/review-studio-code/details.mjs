// Review: close-up screenshots of the studio's strips at 2x, for alignment checks.
import { openStudio } from '../studio/helpers.mjs'

const OUT = 'out/ui/review-studio-code'

export default async (page) => {
  await page.size(1280, 800, { scale: 2 })
  await openStudio(page, '#studio-hello-lantern')
  await page.wait(400)
  const top = await page.eval(() => { const r = document.querySelector('#view').getBoundingClientRect(); return r.top })
  for (const [name, sel] of [['bar', 'header, .shell-bar, .shell-top'], ['code-bar', '.code-bar'], ['controls', '.studio-preview__controls'], ['meters', '.studio-meters'], ['code-status', '.code-status'], ['tabs', '.studio-work__tabs']]) {
    const exists = await page.eval((s) => !!document.querySelector(s), sel)
    if (exists) await page.screenshot(`${OUT}/90-${name}.png`, { selector: sel.split(',')[0].trim() === 'header' && !(await page.eval(() => !!document.querySelector('header'))) ? sel.split(',')[1].trim() : sel.split(',')[0].trim() })
  }
  console.log('view top', top)
}
