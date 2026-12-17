// Probe: undo in the middle of map gestures; redo after; Escape mid-gesture.
import { openStudio, modKey } from '../studio/helpers.mjs'
import { openMap, cellPoint, dragCells, cells, mapState } from '../tool-map/helpers.mjs'

const log = (...a) => console.log('[probe]', ...a)

export default async (page) => {
  await page.size(1280, 800)
  await openStudio(page, '#studio')
  await openMap(page)
  const mod = await modKey(page)
  await dragCells(page, [[3, 3], [4, 3]]) // a first step to undo
  log('after first stroke', JSON.stringify((await mapState(page)).undoLabel))
  await page.click('.map-tool .lt-seg__item[aria-label="Rectangle"]')
  const a = await cellPoint(page, 5, 8)
  const b = await cellPoint(page, 9, 12)
  await page.mouse(a.x, a.y, { type: 'down' })
  await page.mouse(b.x, b.y, { type: 'move' })
  await page.key('z', { mods: [mod] })
  await page.frames(2)
  log('mid-rect undo: state', JSON.stringify(await mapState(page)), 'first stroke cells', JSON.stringify(await cells(page, [[3, 3], [4, 3]])))
  await page.mouse(b.x, b.y, { type: 'up' })
  await page.frames(2)
  log('after release', JSON.stringify(await cells(page, [[5, 8], [9, 12], [3, 3]])), JSON.stringify(await mapState(page)))
  // Escape mid-gesture
  await page.mouse(a.x, a.y, { type: 'down' })
  await page.mouse(b.x, b.y, { type: 'move' })
  await page.key('Escape')
  await page.mouse(b.x, b.y, { type: 'up' })
  await page.frames(2)
  log('after escape mid-rect', JSON.stringify(await cells(page, [[6, 9]])), JSON.stringify((await mapState(page)).undoLabel))
};
