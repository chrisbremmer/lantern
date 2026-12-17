// Probe: try to break the Sprites tool. Logs what happens; screenshots for review.
import { openSprites, pickSprite, strokeCells, cellPoint, pickColor, spriteRows, history, modKey, clearSprites } from '../tool-sprites/helpers.mjs'

const OUT = 'out/ui/review-sprites-map'
const log = (...a) => console.log('[probe]', ...a)

export default async (page) => {
  page.allowErrors()
  await page.size(1280, 800)
  await openSprites(page, '#studio')
  const mod = await modKey(page)

  // Shortcuts dialog
  await page.click('.lt-btn[aria-label="Keyboard shortcuts"], .lt-btn[title="Keyboard shortcuts"]')
  await page.wait(300)
  await page.screenshot(`${OUT}/20-shortcuts.png`)
  log('dialog text', await page.eval(() => document.querySelector('.lt-dialog, [role=dialog]')?.innerText.slice(0, 1500)))
  await page.key('Escape')
  await page.wait(300)

  // 1. Undo in the middle of a stroke.
  await pickSprite(page, 5)
  await pickColor(page, 8)
  let a = await cellPoint(page, 0, 0)
  let b = await cellPoint(page, 6, 0)
  await page.mouse(a.x, a.y, { type: 'down' })
  await page.mouse(b.x, b.y, { type: 'move' })
  await page.key('z', { mods: [mod] })
  const c = await cellPoint(page, 6, 6)
  await page.mouse(c.x, c.y, { type: 'move' })
  await page.mouse(c.x, c.y, { type: 'up' })
  await page.frames(2)
  log('undo mid-stroke rows', JSON.stringify(await spriteRows(page, 5)), JSON.stringify(await history(page)))
  await page.screenshot(`${OUT}/21-undo-mid-stroke.png`)

  // 2. Switch tab mid-stroke, release over the other tool, come back.
  await pickSprite(page, 6)
  a = await cellPoint(page, 1, 1)
  b = await cellPoint(page, 3, 3)
  await page.mouse(a.x, a.y, { type: 'down' })
  await page.mouse(b.x, b.y, { type: 'move' })
  await page.eval(() => document.querySelector('.lt-tab[data-id=map]').click())
  await page.frames(3)
  await page.mouse(400, 400, { type: 'move' })
  await page.mouse(400, 400, { type: 'up' })
  await page.frames(2)
  log('after tab switch mid-stroke: map cell (5,12)=', await page.eval(() => window.lantern.workspace.cart.map[12 * 128 + 5]), JSON.stringify(await history(page)))
  await page.eval(() => document.querySelector('.lt-tab[data-id=sprites]').click())
  await page.frames(3)
  // Move over the editor with no button: does it keep drawing?
  const d = await cellPoint(page, 7, 7)
  await page.mouse(d.x, d.y, { type: 'move' })
  await page.frames(2)
  log('sprite 6 rows after coming back', JSON.stringify(await spriteRows(page, 6)))

  // 3. Floating selection then switch sprite / tab / undo.
  await pickSprite(page, 1)
  await page.click('.lt-seg__item[aria-label="Select and move"]')
  await (async () => {
    const p = await cellPoint(page, 1, 1)
    const q = await cellPoint(page, 4, 4)
    await page.mouse(p.x, p.y, { type: 'down' })
    await page.mouse(q.x, q.y, { type: 'move' })
    await page.mouse(q.x, q.y, { type: 'up' })
    await page.frames(2)
    // drag the selection by 2 cells
    const r = await cellPoint(page, 2, 2)
    const s = await cellPoint(page, 4, 3)
    await page.mouse(r.x, r.y, { type: 'down' })
    await page.mouse(s.x, s.y, { type: 'move' })
    await page.mouse(s.x, s.y, { type: 'up' })
    await page.frames(2)
  })()
  await page.screenshot(`${OUT}/22-floating.png`)
  log('floating: rows of 1', JSON.stringify(await spriteRows(page, 1)), JSON.stringify(await history(page)))
  await pickSprite(page, 9)
  await page.frames(2)
  log('after picking 9 while floating: rows 1', JSON.stringify(await spriteRows(page, 1)), 'rows 9', JSON.stringify(await spriteRows(page, 9)), JSON.stringify(await history(page)))
  await page.screenshot(`${OUT}/23-after-pick-while-floating.png`)

  // 4. 4x4 at the bottom-right corner of the sheet.
  await page.click('.lt-seg__item[aria-label="Edit 4 × 4 sprites"]')
  await page.frames(2)
  await pickSprite(page, 255).catch((e) => log('pick 255 failed', e.message))
  await page.frames(2)
  log('4x4 at 255 title', await page.eval(() => document.querySelector('.sprites-flags__title')?.textContent), 'editor label', await page.eval(() => document.querySelector('.sprites-editor__canvas').getAttribute('aria-label')))
  await page.screenshot(`${OUT}/24-4x4-corner.png`)

  // 5. Rapid transform clicks then undo all.
  await page.click('.lt-seg__item[aria-label="Edit 1 × 1 sprite"]')
  await pickSprite(page, 1)
  const before = JSON.stringify(await spriteRows(page, 1))
  for (let i = 0; i < 7; i++) await page.click('.lt-btn[aria-label="Rotate clockwise"]')
  await page.click('.lt-btn[aria-label="Flip horizontally"]')
  await page.click('.lt-btn[aria-label="Shift pixels left"]')
  await page.frames(2)
  log('history after 9 transforms', JSON.stringify(await history(page)))
  for (let i = 0; i < 9; i++) await page.key('z', { mods: [mod] })
  await page.frames(2)
  log('restored after 9 undos', JSON.stringify(await spriteRows(page, 1)) === before, 'focus', await page.eval(() => document.activeElement?.className))

  // 6. Copy sprite 1, paste into 7 via buttons and keys.
  await page.click('.lt-btn[aria-label="Copy"]')
  await pickSprite(page, 7)
  await page.click('.lt-btn[aria-label="Paste"]')
  await page.frames(2)
  log('after paste into 7 (floating?)', JSON.stringify(await spriteRows(page, 7)), await page.eval(() => document.querySelector('.sprites-tool, .sprites')?.dataset.floating))
  await page.screenshot(`${OUT}/25-paste.png`)
  await page.key('Enter')
  await page.frames(2)
  log('after Enter', JSON.stringify(await spriteRows(page, 7)))

  // 7. Odd input: Frames / ticks steppers.
  await page.type('#' + (await page.eval(() => document.querySelectorAll('.lt-stepper__input')[0].id)), '9999', { clear: true })
  await page.key('Tab')
  await page.type('#' + (await page.eval(() => document.querySelectorAll('.lt-stepper__input')[1].id)), '-5', { clear: true })
  await page.key('Tab')
  await page.frames(2)
  log('steppers', JSON.stringify(await page.eval(() => [...document.querySelectorAll('.lt-stepper__input')].map((i) => i.value))))
  await page.eval(() => document.querySelector('.sprites-preview__canvas')?.scrollIntoView())
  await page.screenshot(`${OUT}/26-steppers.png`)

  // 8. Transparent select: choose None and colour 5
  log('transparent options', await page.eval(() => [...document.querySelector('.lt-select__input').options].map((o) => o.textContent).join('|')))

  // 9. Reload keeps the edits?
  const rows7 = JSON.stringify(await spriteRows(page, 7))
  await page.wait(600)
  await page.reload()
  await page.waitFor(`document.querySelector('.studio')?.dataset.state === 'ready'`, 8000)
  await page.frames(5)
  log('after reload tool=', await page.eval(() => document.querySelector('.studio')?.dataset.tool), 'hash', await page.eval(() => location.hash), 'rows7 kept', JSON.stringify(await spriteRows(page, 7)) === rows7, 'selected', await page.eval(() => document.querySelector('.sprites-flags__title')?.textContent))
  await page.screenshot(`${OUT}/27-after-reload.png`)
  log('errors', JSON.stringify(page.errors()))
};
