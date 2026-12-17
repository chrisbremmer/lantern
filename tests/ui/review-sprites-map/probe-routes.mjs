// Probe: leaving the studio in the middle of a gesture, resizing with a float, fast tab flipping.
import { openSprites, pickSprite, cellPoint, spriteRows, history } from '../tool-sprites/helpers.mjs'
import { openMap, cellPoint as mapCell, cells } from '../tool-map/helpers.mjs'
import { mounted } from '../shell/helpers.mjs'

const OUT = 'out/ui/review-sprites-map'
const log = (...a) => console.log('[probe]', ...a)

export default async (page) => {
  await page.size(1280, 800)
  await openSprites(page, '#studio')
  await pickSprite(page, 20)
  // Mid-stroke route change.
  let a = await cellPoint(page, 0, 0)
  let b = await cellPoint(page, 7, 0)
  await page.mouse(a.x, a.y, { type: 'down' })
  await page.mouse(b.x, b.y, { type: 'move' })
  await page.eval(() => (location.hash = '#library'))
  await mounted(page, 'library')
  await page.mouse(600, 400, { type: 'move' })
  await page.mouse(600, 400, { type: 'up' })
  log('after leaving mid-stroke: rows 20', JSON.stringify(await spriteRows(page, 20)), JSON.stringify(await history(page)))
  await page.eval(() => (location.hash = '#studio'))
  await mounted(page, 'studio')
  await page.waitFor(`document.querySelector('.sprites-editor__canvas')?.dataset.cells`, 8000)
  await page.frames(3)
  log('back: tool', await page.eval(() => document.querySelector('.studio')?.dataset.tool), 'sprite', await page.eval(() => document.querySelector('.sprites-flags__title')?.textContent))

  // Float then resize the window.
  await page.click('.lt-seg__item[aria-label="Select and move"]')
  await pickSprite(page, 1)
  a = await cellPoint(page, 0, 0)
  b = await cellPoint(page, 3, 3)
  await page.drag(a.x, a.y, b.x, b.y, { steps: 3 })
  a = await cellPoint(page, 1, 1)
  b = await cellPoint(page, 3, 2)
  await page.drag(a.x, a.y, b.x, b.y, { steps: 3 })
  await page.size(1000, 700)
  await page.frames(6)
  await page.screenshot(`${OUT}/90-float-after-resize.png`)
  log('float after resize', await page.eval(() => document.querySelector('.studio-tool[data-tool=sprites] [data-floating], .sprites-tool')?.dataset.floating))
  await page.size(1280, 800)
  await page.frames(6)
  await page.key('Escape')

  // Fast tab flipping while the animation preview runs.
  for (let i = 0; i < 20; i++) {
    await page.eval(() => document.querySelector('.lt-tab[data-id=map]').click())
    await page.eval(() => document.querySelector('.lt-tab[data-id=sprites]').click())
  }
  await page.frames(5)
  log('after flipping: tool', await page.eval(() => document.querySelector('.studio')?.dataset.tool), 'visible tools', await page.eval(() => [...document.querySelectorAll('.studio-tool')].filter((e) => !e.hidden).map((e) => e.dataset.tool).join(',')))
  await page.screenshot(`${OUT}/91-after-flipping.png`)

  // Map: mid-drag route change.
  await openMap(page)
  a = await mapCell(page, 3, 3)
  b = await mapCell(page, 8, 3)
  await page.mouse(a.x, a.y, { type: 'down' })
  await page.mouse(b.x, b.y, { type: 'move' })
  await page.eval(() => (location.hash = '#manual'))
  await mounted(page, 'manual')
  await page.mouse(600, 400, { type: 'up' })
  log('map after leaving mid-drag', JSON.stringify(await cells(page, [[3, 3], [8, 3]])), JSON.stringify(await history(page)))
  await page.eval(() => (location.hash = '#studio'))
  await mounted(page, 'studio')
  await page.frames(5)
  await page.screenshot(`${OUT}/92-map-back.png`)
  log('errors', JSON.stringify(page.errors()))
};
