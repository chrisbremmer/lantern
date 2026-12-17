// Review journey: draw a new sprite, give it a flag, paint it into the map, change the
// code to show both, run the cart and check the preview really shows them.
import { check, equal, openSprites, pickSprite, strokeCells, clickCell, pickColor, spriteRows, history, modKey } from '../tool-sprites/helpers.mjs'
import { openMap, cellPoint as mapCell, sheetPoint, dragCells, cells, previewColour } from '../tool-map/helpers.mjs'

const OUT = 'out/ui/review-sprites-map'

export default async (page) => {
  await page.size(1280, 800)
  await openSprites(page, '#studio')
  const mod = await modKey(page)

  // 1. Pick an empty sprite (3) and draw a diamond outline with the pencil in sky (14).
  await pickSprite(page, 3)
  await pickColor(page, 14)
  await strokeCells(page, [[3, 0], [0, 3], [3, 7], [7, 3], [4, 0]])
  // Filled rectangle tool for a centre block in lantern (6).
  await page.click('.lt-seg__item[aria-label="Filled rectangle"]')
  await pickColor(page, 6)
  await strokeCells(page, [[3, 3], [4, 4]])
  const rows = await spriteRows(page, 3)
  console.log('sprite 3 rows\n' + rows.join('\n'))
  check(rows.join('').replace(/\./g, '').length > 6, 'drawing put pixels into sprite 3')
  // Flag bit 0 on sprite 3.
  const flagBtn = await page.eval(() => [...document.querySelectorAll('.sprites-flag')].findIndex((b) => b.textContent.trim() === '0'))
  check(flagBtn >= 0, 'flag 0 button exists')
  await page.eval(() => [...document.querySelectorAll('.sprites-flag')][0].click())
  await page.frames(2)
  const flag3 = await page.eval(() => window.lantern.workspace.cart.flags[3])
  equal(flag3, 1, 'flag byte of sprite 3 after toggling bit 0')
  await page.screenshot(`${OUT}/10-sprite-drawn.png`)
  console.log('history', JSON.stringify(await history(page)))

  // 2. Map: pick sprite 3 and stamp a short row inside the room.
  await openMap(page)
  const sp = await sheetPoint(page, 3)
  await page.mouse(sp.x, sp.y, { type: 'click' })
  await page.frames(2)
  const brush = await page.eval(() => document.querySelector('.map-tool')?.dataset.brush)
  console.log('brush', brush)
  await dragCells(page, [[4, 3], [5, 3], [6, 3], [7, 3]])
  const placed = await cells(page, [[4, 3], [5, 3], [6, 3], [7, 3], [8, 3]])
  equal(placed, [3, 3, 3, 3, 0], 'map cells after the stamp stroke')
  await page.screenshot(`${OUT}/11-map-stamped.png`)

  // 3. Run and look at the preview: map cell (5,3) is screen pixels (40..47, 24..31).
  await page.click('[data-action=run]')
  await page.waitFor(`document.querySelector('.studio-preview')?.dataset.state === 'running'`, 5000)
  await page.frames(20)
  const centre = await previewColour(page, 5 * 8 + 3, 3 * 8 + 3)
  const outline = await previewColour(page, 5 * 8 + 3, 3 * 8 + 0)
  console.log('preview centre', centre, 'outline', outline)
  equal(centre, '255,216,102', 'preview: centre of the stamped tile is lantern yellow')
  equal(outline, '59,143,217', 'preview: top edge of the stamped tile is sky')
  await page.screenshot(`${OUT}/12-running.png`)

  // 4. Undo from the map tab with mod+z: the stamp goes, the preview should rebuild on Run.
  await page.eval(() => document.querySelector('.map-canvas').focus())
  await page.key('z', { mods: [mod] })
  await page.frames(3)
  const afterUndo = await cells(page, [[4, 3], [7, 3]])
  console.log('after undo', JSON.stringify(afterUndo), JSON.stringify(await history(page)))
};
