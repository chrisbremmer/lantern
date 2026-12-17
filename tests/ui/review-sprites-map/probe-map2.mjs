// Probe: eyedropper block brush from the map, pan and zoom gestures.
import { openStudio } from '../studio/helpers.mjs'
import { openMap, cellPoint, dragCells, cells, mapState } from '../tool-map/helpers.mjs'

const OUT = 'out/ui/review-sprites-map'
const log = (...a) => console.log('[probe]', ...a)

export default async (page) => {
  page.allowErrors()
  await page.size(1280, 800)
  await openStudio(page, '#studio')
  await openMap(page)
  await page.click('.map-tool .lt-seg__item[aria-label="Eyedropper"]')
  await dragCells(page, [[0, 0], [2, 1]])
  log('eyedropper block', JSON.stringify(await mapState(page)))
  await page.screenshot(`${OUT}/80-eyedropper-block.png`)
  const p = await cellPoint(page, 10, 20)
  await page.mouse(p.x, p.y, { type: 'click' })
  await page.frames(2)
  log('stamped block', JSON.stringify(await cells(page, [[10, 20], [11, 20], [12, 20], [10, 21], [13, 20]])))
  // ctrl+wheel zoom
  const before = await mapState(page)
  await page.mouse(p.x, p.y, { type: 'move' })
  await page.eval((x, y) => {
    const c = document.querySelector('.map-canvas')
    c.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, clientX: x, clientY: y, bubbles: true, cancelable: true }))
  }, p.x, p.y)
  await page.frames(2)
  log('ctrl+wheel zoom', before.zoom, '->', (await mapState(page)).zoom)
  // keyboard zoom + and -
  await page.eval(() => document.querySelector('.map-canvas').focus())
  await page.key('=')
  await page.key('+')
  await page.frames(2)
  log('after = and +', (await mapState(page)).zoom)
  await page.key('-')
  await page.frames(2)
  log('after -', (await mapState(page)).zoom)
  // Space + drag pans
  const o0 = (await mapState(page)).origin
  await page.keyDown(' ')
  await page.drag(p.x, p.y, p.x - 100, p.y - 80, { steps: 5 })
  await page.keyUp(' ')
  await page.frames(2)
  log('space-drag origin', JSON.stringify(o0), '->', JSON.stringify((await mapState(page)).origin), 'cells unchanged?', JSON.stringify(await cells(page, [[10, 20]])))
  // middle-button drag
  await page.drag(p.x, p.y, p.x + 60, p.y + 60, { steps: 5, button: 'middle' })
  await page.frames(2)
  log('middle-drag origin', JSON.stringify((await mapState(page)).origin))
  await page.screenshot(`${OUT}/81-after-pan.png`)
  // Minimap click
  const mini = await page.rect('.map-mini')
  await page.mouse(mini.x + mini.width - 5, mini.y + mini.height - 5, { type: 'click' })
  await page.frames(2)
  log('minimap click → origin', JSON.stringify((await mapState(page)).origin))
  await page.screenshot(`${OUT}/82-after-minimap.png`)
  // Bottom-right corner stamp (127, 63) with a 3x2 brush: clipped, not wrapped?
  const corner = await cellPoint(page, 127, 63)
  await page.click('.map-tool .lt-seg__item[aria-label="Stamp"]')
  await page.mouse(corner.x, corner.y, { type: 'click' })
  await page.frames(2)
  log('corner cells', JSON.stringify(await cells(page, [[127, 63], [0, 0], [126, 63]])), 'map[0..2]', JSON.stringify(await page.eval(() => [...window.lantern.workspace.cart.map.slice(0, 3)])))
  await page.screenshot(`${OUT}/83-corner.png`)
  const { canvasColour } = await import('../tool-map/helpers.mjs')
  for (const [x, y] of [[125, 62], [126, 62], [127, 62], [125, 63], [126, 63], [127, 63]]) log('cell', x, y, 'cart', JSON.stringify(await cells(page, [[x, y]])), 'canvas', await canvasColour(page, x, y, 0.3, 0.3), JSON.stringify(await cellPoint(page, x, y)))
  log('canvas rect', JSON.stringify(await page.rect('.map-canvas')), await page.eval(() => JSON.stringify(document.querySelector('.map-canvas').dataset)))
  log('errors', JSON.stringify(page.errors()))
};
