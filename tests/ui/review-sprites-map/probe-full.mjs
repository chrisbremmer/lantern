// Probe: a full cart (every sprite drawn, every map cell used, every flag set).
import { openStudio } from '../studio/helpers.mjs'
import { openMap, cellPoint, cells } from '../tool-map/helpers.mjs'

const OUT = 'out/ui/review-sprites-map'
const log = (...a) => console.log('[probe]', ...a)

export default async (page) => {
  await page.size(1280, 800)
  await openStudio(page, '#studio')
  const t = await page.eval(() => {
    const ws = window.lantern.workspace
    const t0 = performance.now()
    ws.edit(['sprites', 'flags', 'map'], 'Fill everything', (cart) => {
      for (let i = 0; i < 8192; i++) cart.sprites[i] = ((i * 7) ^ (i >> 6)) & 255 || 0x11
      for (let i = 0; i < 256; i++) cart.flags[i] = i
      for (let i = 0; i < 8192; i++) cart.map[i] = (i * 13 + (i >> 7)) & 255 || 1
    })
    const t1 = performance.now()
    const text = ws.toText()
    const t2 = performance.now()
    return { edit: Math.round(t1 - t0), text: Math.round(t2 - t1), length: text.length }
  })
  log('full cart edit/text ms', JSON.stringify(t))
  await page.click('.lt-tab[data-id=sprites]')
  await page.waitFor(`document.querySelector('.sprites-editor__canvas')?.dataset.cells`, 8000)
  await page.frames(4)
  await page.click('.lt-seg__item[aria-label="Edit 4 × 4 sprites"]')
  await page.frames(3)
  await page.screenshot(`${OUT}/a0-full-sprites.png`)
  await openMap(page)
  await page.frames(4)
  await page.screenshot(`${OUT}/a1-full-map.png`)
  // Time a flood fill of a single cell region and a big rectangle
  await page.click('.map-tool .lt-seg__item[aria-label="Rectangle"]')
  const a = await cellPoint(page, 0, 0)
  const b = await cellPoint(page, 30, 35)
  const t0 = Date.now()
  await page.drag(a.x, a.y, b.x, b.y, { steps: 20 })
  await page.frames(2)
  log('rect drag ms', Date.now() - t0, JSON.stringify(await cells(page, [[0, 0], [30, 35]])))
  await page.click('[data-action=run]')
  await page.waitFor(`document.querySelector('.studio-preview')?.dataset.state === 'running'`, 5000)
  await page.frames(10)
  await page.screenshot(`${OUT}/a2-full-run.png`)
  log('build', await page.eval(() => document.querySelector('.studio-preview')?.dataset.build), await page.eval(() => document.querySelector('.studio-status__text')?.textContent))
};
