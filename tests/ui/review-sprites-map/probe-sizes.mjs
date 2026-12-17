// Probe: both tools at several window sizes; screenshots and overflow checks.
import { openStudio } from '../studio/helpers.mjs'

const OUT = 'out/ui/review-sprites-map'
const log = (...a) => console.log('[probe]', ...a)

/** Elements of the active tool whose content overflows them horizontally or that stick out of the tool. */
function overflow(page, sel) {
  return page.eval((sel) => {
    const root = document.querySelector(sel)
    const box = root.getBoundingClientRect()
    const out = []
    for (const el of root.querySelectorAll('*')) {
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height) continue
      const style = getComputedStyle(el)
      if (style.visibility === 'hidden') continue
      if (r.right > box.right + 1 || r.left < box.left - 1) {
        // inside a scroller that clips it is fine
        let p = el.parentElement, clipped = false
        while (p && p !== root) { const s = getComputedStyle(p); if (s.overflowX !== 'visible') { clipped = true; break } p = p.parentElement }
        if (!clipped) out.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} x ${Math.round(r.left)}..${Math.round(r.right)} (tool ${Math.round(box.left)}..${Math.round(box.right)})`)
      }
      if ((el.tagName === 'SPAN' || el.tagName === 'DIV' || el.tagName === 'BUTTON' || el.tagName === 'LABEL') && el.scrollWidth > el.clientWidth + 1 && style.overflowX === 'hidden' && style.textOverflow !== 'ellipsis') out.push(`clipped text: ${el.className} "${el.textContent.trim().slice(0, 30)}"`)
    }
    return out.slice(0, 12)
  }, sel)
}

export default async (page) => {
  for (const [w, h] of [[900, 700], [1024, 768], [1440, 900], [1920, 1080]]) {
    await page.size(w, h)
    await openStudio(page, '#studio')
    await page.click('.lt-tab[data-id=sprites]')
    await page.waitFor(`document.querySelector('.sprites-editor__canvas')?.dataset.cells`, 8000)
    await page.frames(4)
    await page.screenshot(`${OUT}/40-sprites-${w}x${h}.png`)
    log(w, h, 'sprites overflow', JSON.stringify(await overflow(page, '.studio-tool[data-tool=sprites]')))
    await page.click('.lt-tab[data-id=map]')
    await page.waitFor(`document.querySelector('.map-canvas')?.dataset.tile`, 8000)
    await page.frames(4)
    await page.screenshot(`${OUT}/41-map-${w}x${h}.png`)
    log(w, h, 'map overflow', JSON.stringify(await overflow(page, '.studio-tool[data-tool=map]')))
  }
};
