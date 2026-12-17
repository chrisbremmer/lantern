// Probe: the two tools staying in sync with the workspace and each other.
import { openSprites, pickSprite, strokeCells, clickCell, cellPoint, pickColor, spriteRows, history, modKey } from '../tool-sprites/helpers.mjs'
import { openMap, canvasColour, cells } from '../tool-map/helpers.mjs'

const OUT = 'out/ui/review-sprites-map'
const log = (...a) => console.log('[probe]', ...a)

export default async (page) => {
  page.allowErrors()
  await page.size(1280, 800)
  await openSprites(page, '#studio')
  const mod = await modKey(page)

  // Map first so it has drawn, then edit sprite 2 (the wall) in Sprites.
  await openMap(page)
  log('wall colour before', await canvasColour(page, 0, 0, 0.3, 0.3))
  await page.click('.lt-tab[data-id=sprites]')
  await page.frames(3)
  await pickSprite(page, 2)
  await page.click('.lt-seg__item[aria-label="Flood fill"]')
  await pickColor(page, 8)
  await clickCell(page, 1, 1)
  await page.frames(2)
  log('sprite 2 rows', JSON.stringify(await spriteRows(page, 2)))
  await page.click('.lt-tab[data-id=map]')
  await page.frames(3)
  log('wall colour after sprite edit', await canvasColour(page, 0, 0, 0.3, 0.3))
  // Undo with the top bar button while on the map.
  await page.click('[data-action=undo]')
  await page.frames(3)
  log('wall colour after top-bar undo', await canvasColour(page, 0, 0, 0.3, 0.3))
  await page.click('[data-action=redo]')
  await page.frames(3)

  // Floating selection, then top-bar undo.
  await page.click('.lt-tab[data-id=sprites]')
  await page.frames(3)
  await pickSprite(page, 1)
  await page.click('.lt-seg__item[aria-label="Select and move"]')
  let p = await cellPoint(page, 0, 0)
  let q = await cellPoint(page, 3, 3)
  await page.drag(p.x, p.y, q.x, q.y, { steps: 3 })
  p = await cellPoint(page, 1, 1)
  q = await cellPoint(page, 5, 5)
  await page.drag(p.x, p.y, q.x, q.y, { steps: 3 })
  await page.frames(2)
  log('floating?', await page.eval(() => document.querySelector('.sprites-editor__status, .sprites-status')?.textContent))
  log('history before top-bar undo', JSON.stringify(await history(page)))
  await page.click('[data-action=undo]')
  await page.frames(3)
  log('after top-bar undo while floating: rows 1', JSON.stringify(await spriteRows(page, 1)), JSON.stringify(await history(page)))
  await page.screenshot(`${OUT}/60-undo-while-floating.png`)

  // Floating then Run with mod+Enter: does the build include what is on screen?
  p = await cellPoint(page, 0, 0)
  q = await cellPoint(page, 3, 3)
  await page.drag(p.x, p.y, q.x, q.y, { steps: 3 })
  p = await cellPoint(page, 1, 1)
  q = await cellPoint(page, 5, 5)
  await page.drag(p.x, p.y, q.x, q.y, { steps: 3 })
  await page.frames(2)
  await page.key('Enter', { mods: [mod] })
  await page.frames(10)
  log('after mod+Enter while floating: runtime', await page.eval(() => document.querySelector('.studio-preview')?.dataset.state), 'rows 1', JSON.stringify(await spriteRows(page, 1)), JSON.stringify(await history(page)))
  await page.screenshot(`${OUT}/61-run-while-floating.png`)
  await page.key('Escape')

  // Floating then switch to Map tab and back.
  p = await cellPoint(page, 0, 0)
  q = await cellPoint(page, 2, 2)
  await page.drag(p.x, p.y, q.x, q.y, { steps: 3 })
  p = await cellPoint(page, 1, 1)
  q = await cellPoint(page, 6, 1)
  await page.drag(p.x, p.y, q.x, q.y, { steps: 3 })
  await page.click('.lt-tab[data-id=map]')
  await page.frames(3)
  log('history after floating + switch tab', JSON.stringify(await history(page)))
  await page.click('.lt-tab[data-id=sprites]')
  await page.frames(3)
  await page.screenshot(`${OUT}/62-floating-after-tab.png`)
  log('status', await page.eval(() => document.querySelector('.studio-tool[data-tool=sprites]')?.innerText.split('\n').slice(-6).join(' | ')))

  // Import an empty cart while on Sprites (load event).
  await page.eval(() => window.lantern.workspace.load('lantern cart v1\ntitle: Empty\n\n== code ==\nfn draw() { clear(0) }\n'))
  await page.frames(4)
  await page.screenshot(`${OUT}/63-empty-cart-sprites.png`)
  log('after load: history', JSON.stringify(await history(page)), 'title', await page.eval(() => document.querySelector('.sprites-flags__title')?.textContent))
  await page.click('.lt-tab[data-id=map]')
  await page.frames(4)
  await page.screenshot(`${OUT}/64-empty-cart-map.png`)

  // Right-click draws with secondary? context menu blocked?
  await page.click('.lt-tab[data-id=sprites]')
  await page.frames(3)
  await page.click('.lt-seg__item[aria-label="Pencil"]')
  await pickColor(page, 12, 'secondary')
  await clickCell(page, 2, 2, { button: 'right' })
  await page.frames(2)
  log('right-click pixel', JSON.stringify((await spriteRows(page, Number((await page.eval(() => document.querySelector('.sprites-flags__title')?.textContent)).split(' ')[1])))[2]))
  log('errors', JSON.stringify(page.errors()))
};
