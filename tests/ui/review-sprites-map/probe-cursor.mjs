// Probe: is the editor's keyboard cursor visible? And the map's selection move.
import { openSprites, pickSprite } from '../tool-sprites/helpers.mjs'
import { openMap, dragCells, cells, mapState } from '../tool-map/helpers.mjs'

const OUT = 'out/ui/review-sprites-map'
const log = (...a) => console.log('[probe]', ...a)

export default async (page) => {
  await page.size(1280, 800)
  await openSprites(page, '#studio')
  await pickSprite(page, 40)
  await page.eval(() => document.querySelector('.sprites-editor__canvas').focus())
  await page.key('ArrowRight')
  await page.key('ArrowRight')
  await page.key('ArrowDown')
  await page.mouse(1000, 600, { type: 'move' })
  await page.frames(3)
  await page.screenshot(`${OUT}/70-cursor-empty.png`, { selector: '.sprites-editor__canvas' })
  await pickSprite(page, 1)
  await page.eval(() => document.querySelector('.sprites-editor__canvas').focus())
  for (let i = 0; i < 3; i++) await page.key('ArrowRight')
  for (let i = 0; i < 3; i++) await page.key('ArrowDown')
  await page.mouse(1000, 600, { type: 'move' })
  await page.frames(3)
  await page.screenshot(`${OUT}/71-cursor-on-paint.png`, { selector: '.sprites-editor__canvas' })

  await openMap(page)
  await page.click('.map-tool .lt-seg__item[aria-label="Select"]')
  await dragCells(page, [[4, 5], [5, 5]])
  await dragCells(page, [[4, 5], [9, 8]])
  log('after move', JSON.stringify(await mapState(page)), JSON.stringify(await cells(page, [[4, 5], [5, 5], [9, 8], [10, 8]])))
  await page.click('[data-action=undo]')
  await page.frames(2)
  log('after top-bar undo', JSON.stringify(await mapState(page)), JSON.stringify(await cells(page, [[4, 5], [5, 5], [9, 8], [10, 8]])))
  await page.screenshot(`${OUT}/72-map-move-undo.png`)
};
