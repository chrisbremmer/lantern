// Probe: try to break the Map tool. Logs what happens; screenshots for review.
import { openStudio, modKey } from '../studio/helpers.mjs'
import { openMap, cellPoint, sheetPoint, dragCells, cells, mapState, canvasColour } from '../tool-map/helpers.mjs'

const OUT = 'out/ui/review-sprites-map'
const log = (...a) => console.log('[probe]', ...a)
const tool = (page, label) => page.click(`.map-tool .lt-seg__item[aria-label="${label}"], .map-tool .lt-seg__item[title^="${label}"]`)

export default async (page) => {
  page.allowErrors()
  await page.size(1280, 800)
  await openStudio(page, '#studio')
  await openMap(page)
  const mod = await modKey(page)
  log('tool buttons', JSON.stringify(await page.eval(() => [...document.querySelectorAll('.map-tool .lt-seg__item')].map((b) => b.getAttribute('aria-label') + '|' + b.title))))

  // 1. Multi-tile brush from the sheet: drag from sprite 1 to sprite 2.
  const s1 = await sheetPoint(page, 1)
  const s2 = await sheetPoint(page, 2)
  await page.drag(s1.x, s1.y, s2.x, s2.y, { steps: 4 })
  await page.frames(2)
  log('brush after sheet drag', JSON.stringify(await mapState(page)))
  const p = await cellPoint(page, 3, 12)
  await page.mouse(p.x, p.y, { type: 'click' })
  await page.frames(2)
  log('cells (3..4,12)', JSON.stringify(await cells(page, [[3, 12], [4, 12], [5, 12]])))

  // 2. Rectangle fill dragging off the canvas edge and beyond the window.
  await tool(page, 'Rectangle')
  const a = await cellPoint(page, 10, 20)
  const r = await page.rect('.map-canvas')
  await page.mouse(a.x, a.y, { type: 'down' })
  await page.mouse(r.x + r.width + 40, r.y + r.height + 40, { type: 'move' })
  await page.mouse(1270, 790, { type: 'move' })
  await page.mouse(1270, 790, { type: 'up' })
  await page.frames(2)
  const filled = await page.eval(() => window.lantern.workspace.cart.map.reduce((n, v) => n + (v ? 1 : 0), 0))
  log('non-empty cells after off-canvas rect', filled, JSON.stringify(await mapState(page)))
  await page.screenshot(`${OUT}/30-map-rect-offcanvas.png`)
  await page.key('z', { mods: [mod] })
  await page.frames(2)

  // 3. Flood fill the whole empty map with sprite 3 (8192 cells), then time undo.
  await page.mouse(s2.x, s2.y, { type: 'click' }) // brush = sprite 2
  await tool(page, 'Flood fill')
  const far = await cellPoint(page, 30, 30)
  const t0 = Date.now()
  await page.mouse(far.x, far.y, { type: 'click' })
  await page.frames(2)
  log('flood fill ms', Date.now() - t0, 'filled', await page.eval(() => window.lantern.workspace.cart.map.reduce((n, v) => n + (v === 2 ? 1 : 0), 0)))
  await page.screenshot(`${OUT}/31-map-flood.png`)
  await page.key('z', { mods: [mod] })
  await page.frames(2)
  log('after undo flood', await page.eval(() => window.lantern.workspace.cart.map.reduce((n, v) => n + (v === 2 ? 1 : 0), 0)))

  // 4. Select, copy, paste; undo while a paste is floating.
  await tool(page, 'Select')
  await dragCells(page, [[0, 0], [5, 5]])
  log('selection', JSON.stringify(await mapState(page)))
  await page.key('c', { mods: [mod] })
  await page.frames(1)
  await page.key('v', { mods: [mod] })
  await page.frames(2)
  log('after paste key', JSON.stringify(await mapState(page)))
  await page.click('.map-tool .lt-btn[aria-label="Paste tiles"]')
  await page.frames(2)
  log('after paste button', JSON.stringify(await mapState(page)))
  await page.screenshot(`${OUT}/32-map-paste.png`)
  const tgt = await cellPoint(page, 30, 4)
  await page.mouse(tgt.x, tgt.y, { type: 'move' })
  await page.frames(2)
  await page.screenshot(`${OUT}/33-map-paste-hover.png`)
  await page.mouse(tgt.x, tgt.y, { type: 'click' })
  await page.frames(2)
  log('after paste click at 30,4', JSON.stringify(await cells(page, [[30, 4], [31, 4], [35, 9]])), JSON.stringify(await mapState(page)))
  await page.key('Escape')

  // 5. Paste at the far bottom-right corner (clipping).
  await page.eval(() => document.querySelector('.map-tool .lt-btn[aria-label="Zoom out to fit the map"]').click())
  await page.frames(3)
  await page.screenshot(`${OUT}/34-map-fit.png`)
  log('fit state', JSON.stringify(await mapState(page)))

  // 6. Wheel zoom in heavily at a point and out; check no NaN.
  const mid = await cellPoint(page, 64, 32)
  for (let i = 0; i < 15; i++) await page.wheel(mid.x, mid.y, 0, -120)
  await page.frames(3)
  log('after zoom in', JSON.stringify(await mapState(page)))
  await page.screenshot(`${OUT}/35-map-zoomed-in.png`)
  for (let i = 0; i < 30; i++) await page.wheel(mid.x, mid.y, 0, 120)
  await page.frames(3)
  log('after zoom out', JSON.stringify(await mapState(page)))

  // 7. Flag overlay
  await page.eval(() => {
    const s = document.querySelector('.map-tool select')
    s.value = s.options[1].value
    s.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.frames(3)
  await page.screenshot(`${OUT}/36-map-flags.png`)

  // 8. Keyboard: focus canvas, arrows, Enter stamps
  await tool(page, 'Stamp')
  await page.eval(() => document.querySelector('.map-canvas').focus())
  await page.key('ArrowRight')
  await page.key('ArrowDown')
  await page.key('Enter')
  await page.frames(2)
  log('keyboard stamp state', JSON.stringify(await mapState(page)))
  await page.screenshot(`${OUT}/37-map-keyboard.png`)

  // 9. Edit-this-sprite button
  await page.click('.map-tool .lt-btn[aria-label="Edit this sprite in the Sprites tool"]')
  await page.frames(4)
  log('after edit sprite: tool', await page.eval(() => document.querySelector('.studio')?.dataset.tool), 'sprite', await page.eval(() => document.querySelector('.sprites-flags__title')?.textContent))

  // 10. Edit sprite 2 in Sprites, back to map: does the map show the new pixels?
  log('errors', JSON.stringify(page.errors()))
};
