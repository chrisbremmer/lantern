// Regression checks for the defects found in the review of the Sprites and Map tools
// (notes/review/web-sprites-map.md). Run: node scripts/browser.js run tests/ui/review-sprites-map/regressions.mjs
import { check, equal, openSprites, pickSprite, cellPoint, pickColor, clickCell, spriteRows, history, modKey } from '../tool-sprites/helpers.mjs'
import { openMap, cellPoint as mapCell, cells } from '../tool-map/helpers.mjs'

const OUT = 'out/ui/review-sprites-map'
const NIGHT = '13,11,26'

const floating = (page) => page.eval(() => document.querySelector('.sprites').dataset.floating)

/** Select a block of cells with the Select tool, then drag it by (dx, dy). */
async function floatMove(page, [x0, y0], [x1, y1], [dx, dy]) {
  let a = await cellPoint(page, x0, y0)
  let b = await cellPoint(page, x1, y1)
  await page.drag(a.x, a.y, b.x, b.y, { steps: 3 })
  a = await cellPoint(page, x0, y0)
  b = await cellPoint(page, x0 + dx, y0 + dy)
  await page.drag(a.x, a.y, b.x, b.y, { steps: 3 })
  await page.frames(2)
}

export default async (page) => {
  await page.size(1280, 800)
  await openSprites(page, '#studio')
  const mod = await modKey(page)
  const lantern = await spriteRows(page, 1)

  // ── R1: the top bar's Undo while pixels float takes back the move, not the step before ──
  await pickSprite(page, 2)
  await page.click('.sprites-toolbox .lt-seg__item[aria-label="Flood fill"]')
  await pickColor(page, 8)
  await clickCell(page, 1, 1)
  await page.frames(2)
  const filled = await spriteRows(page, 2)
  equal((await history(page)).undo, 'Fill on sprite 2', 'the fill is the last step')
  await pickSprite(page, 1)
  await page.click('.sprites-toolbox .lt-seg__item[aria-label="Select and move"]')
  await floatMove(page, [0, 0], [3, 3], [4, 4])
  equal(await floating(page), 'true', 'the selection floats after the drag')
  await page.click('[data-action=undo]')
  await page.frames(3)
  equal(await floating(page), 'false', 'nothing floats after Undo')
  equal(await spriteRows(page, 1), lantern, 'top-bar Undo put the lantern back as it was')
  equal(await spriteRows(page, 2), filled, 'top-bar Undo kept the fill on sprite 2 (the step before the move)')
  equal((await history(page)).undo, 'Fill on sprite 2', 'the fill is still the step to undo')
  equal((await history(page)).redo, 'Move selection on sprite 1', 'the move can be redone')

  // ── R2: Run while pixels float runs what the editor shows ──
  // Run button (a click outside the tool).
  await floatMove(page, [0, 0], [3, 3], [4, 4])
  await page.click('[data-action=run]')
  await page.waitFor(`document.querySelector('.studio-preview')?.dataset.state === 'running'`, 5000)
  await page.frames(4)
  equal(await floating(page), 'false', 'Run put the floating pixels down')
  const moved = await spriteRows(page, 1)
  equal(moved[4].slice(4), '..66', 'the cart has the moved pixels (top-left of the lantern now at 4, 4)')
  equal(moved[0], '....66..', 'the moved-from 4 × 4 corner is empty')
  // The preview draws sprite 1 with sprite(1, px, py + bob): find the moved pixels there.
  const shown = await page.eval(() => {
    const c = document.querySelector('.studio-preview__canvas').getContext('2d')
    const d = c.getImageData(0, 0, 192, 128).data
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (d[i] === 255 && d[i + 1] === 216 && d[i + 2] === 102) n++
    return n
  })
  check(shown > 0, 'the preview shows lantern-yellow pixels')
  await page.click('[data-action=undo]')
  await page.frames(2)
  equal(await spriteRows(page, 1), lantern, 'Undo takes the dropped move back')
  // mod+Enter from inside the editor.
  await floatMove(page, [0, 0], [3, 3], [4, 4])
  await page.eval(() => document.querySelector('.sprites-editor__canvas').focus())
  await page.key('Enter', { mods: [mod] })
  await page.waitFor(`document.querySelector('.studio-preview')?.dataset.state === 'running'`, 5000)
  await page.frames(2)
  equal(await floating(page), 'false', 'mod+Enter put the floating pixels down before running')
  equal((await history(page)).undo, 'Move selection on sprite 1', 'the move is one undo step')
  equal((await spriteRows(page, 1))[4].slice(4), '..66', 'mod+Enter ran with the moved pixels in the cart')
  await page.key('z', { mods: [mod] })
  await page.frames(2)
  equal(await spriteRows(page, 1), lantern, 'mod+Z takes the move back')
  // Keyboard: Tab out of the tool with pixels floating puts them down too.
  await floatMove(page, [0, 0], [3, 3], [4, 4])
  await page.eval(() => document.querySelector('.studio-tool[data-tool=sprites] .sprites-status .lt-btn[aria-label="Keyboard shortcuts"]').focus())
  await page.eval(() => document.querySelector('[data-action=run]').focus())
  await page.frames(2)
  equal(await floating(page), 'false', 'focus leaving the tool puts the floating pixels down')
  await page.click('[data-action=undo]')
  await page.frames(2)
  // A click inside the tool (the palette) leaves the float alone.
  await floatMove(page, [0, 0], [3, 3], [4, 4])
  await pickColor(page, 3)
  equal(await floating(page), 'true', 'a click on the palette keeps the selection floating')
  await page.key('Escape')
  await page.frames(2)
  equal(await spriteRows(page, 1), lantern, 'Escape cancels the float')

  // ── R3: the keyboard cursor shows on light pixels ──
  await page.click('.sprites-toolbox .lt-seg__item[aria-label="Pencil"]')
  await page.eval(() => document.querySelector('.sprites-editor__canvas').focus())
  for (let i = 0; i < 8; i++) await page.key('ArrowLeft')
  for (let i = 0; i < 8; i++) await page.key('ArrowUp')
  for (let i = 0; i < 4; i++) await page.key('ArrowRight')
  for (let i = 0; i < 4; i++) await page.key('ArrowDown') // (4, 4) is paper in the lantern
  await page.mouse(1000, 700)
  await page.frames(2)
  const ring = await page.eval(() => {
    const c = document.querySelector('.sprites-editor__canvas')
    const cell = c.width / Number(c.dataset.cells)
    const w = Math.max(1, Math.round(devicePixelRatio))
    const px = (x, y) => [...c.getContext('2d').getImageData(Math.floor(x), Math.floor(y), 1, 1).data].slice(0, 3).join(',')
    // Just inside the paper outline of cell (4, 4), and the cell's middle.
    return { inner: px(4 * cell + 1.5 * w, 4 * cell + cell / 2), middle: px(4.5 * cell, 4.5 * cell) }
  })
  equal(ring.middle, '255,248,231', 'cell (4, 4) of the lantern is paper')
  equal(ring.inner, NIGHT, 'the cursor has a dark inner ring that shows on paper')
  await page.screenshot(`${OUT}/r3-cursor-on-paper.png`, { selector: '.sprites-editor__canvas' })

  // ── R4: the sheet's numbers do not overlap when the sheet is small ──
  // A fresh studio at 900 × 700 (no remembered split sizes) stacks the sheet under the
  // editor at 1× (8 px a sprite).
  await page.size(900, 700)
  await page.eval(() => localStorage.clear())
  await page.reload()
  await openSprites(page, '#studio')
  const labels = await page.eval(() => {
    const shown = (sel) => [...document.querySelectorAll(sel)].filter((s) => getComputedStyle(s).visibility !== 'hidden')
    // Width of the digits as drawn, not of the grid cell.
    function measure(span) {
      const r = document.createRange()
      r.selectNodeContents(span)
      return r.getBoundingClientRect().width
    }
    const cols = shown('.sprites-sheet__cols > span')
    const rows = shown('.sprites-sheet__rows > span')
    const cell = parseFloat(getComputedStyle(document.querySelector('.sprites-sheet')).getPropertyValue('--sheet-cell'))
    return { cell, cols: cols.length, rows: rows.length, widest: Math.max(...cols.map(measure)), gap: cols.length > 1 ? cols[1].getBoundingClientRect().left - cols[0].getBoundingClientRect().left : 0 }
  })
  await page.screenshot(`${OUT}/r4-sheet-900.png`, { selector: '.sprites-sheet' })
  check(labels.cell < 14, `the sheet is small at 900 × 700 (cell ${labels.cell})`)
  equal([labels.cols, labels.rows], [8, 8], 'every other column and row is numbered when the sheet is small')
  check(labels.widest < labels.gap, `the column numbers fit their spacing (widest ${labels.widest}, spacing ${labels.gap})`)
  await page.size(1280, 800)
  await page.frames(8)
  const wide = await page.eval(() => [...document.querySelectorAll('.sprites-sheet__cols > span')].filter((s) => getComputedStyle(s).visibility !== 'hidden').length)
  equal(wide, 16, 'every column is numbered when the sheet is large')

  // ── R5: a map stroke under the button when the tool goes away is kept ──
  await openMap(page)
  const sheet = await page.eval(() => {
    const r = document.querySelector('.map-sheet').getBoundingClientRect()
    return { x: r.left + 1.5 * (r.width / 16), y: r.top + 0.5 * (r.height / 16) }
  })
  await page.mouse(sheet.x, sheet.y, { type: 'click' })
  await page.click('.map-tool .lt-seg__item[aria-label="Stamp"]')
  const a = await mapCell(page, 3, 3)
  const b = await mapCell(page, 6, 3)
  await page.mouse(a.x, a.y, { type: 'down' })
  await page.mouse(b.x, b.y, { type: 'move' })
  await page.frames(2)
  await page.eval(() => document.querySelector('.lt-tab[data-id=sprites]').click())
  await page.frames(3)
  await page.mouse(b.x, b.y, { type: 'up' })
  equal(await cells(page, [[3, 3], [4, 3], [5, 3], [6, 3]]), [1, 1, 1, 1], 'the stroke drawn before the tab switch is in the cart')
  equal((await history(page)).undo, 'Paint tiles', 'as one undo step')
  await page.click('[data-action=undo]')
  await page.frames(2)
  equal(await cells(page, [[3, 3], [6, 3]]), [0, 0], 'and Undo takes it back')

  // ── R6: mod+Z with the button down takes back only the stroke in progress ──
  // Map: a first stroke, then a rectangle drag with mod+Z in the middle.
  await openMap(page)
  const m1 = await mapCell(page, 3, 3)
  await page.mouse(m1.x, m1.y, { type: 'click' })
  await page.frames(2)
  equal(await cells(page, [[3, 3]]), [1], 'map: the first stroke is in')
  await page.click('.map-tool .lt-seg__item[aria-label="Rectangle"]')
  const r0 = await mapCell(page, 5, 8)
  const r1 = await mapCell(page, 9, 12)
  await page.mouse(r0.x, r0.y, { type: 'down' })
  await page.mouse(r1.x, r1.y, { type: 'move' })
  await page.key('z', { mods: [mod] })
  await page.mouse(r1.x, r1.y, { type: 'up' })
  await page.frames(2)
  equal(await cells(page, [[3, 3], [5, 8], [9, 12]]), [1, 0, 0], 'map: mod+Z mid-rectangle drops the rectangle and keeps the stroke before it')
  equal((await history(page)).undo, 'Paint tiles', 'map: the stroke before is still the step to undo')
  await page.key('z', { mods: [mod] })
  await page.frames(2)
  equal(await cells(page, [[3, 3]]), [0], 'map: the next mod+Z undoes that stroke')
  await page.click('.map-tool .lt-seg__item[aria-label="Stamp"]')

  // Sprites: a first stroke, then a second one with mod+Z in the middle.
  await page.click('.lt-tab[data-id=sprites]')
  await page.waitFor(`document.querySelector('.studio-tool[data-tool=sprites]')?.dataset.state === 'ready'`, 8000)
  await page.frames(3)
  await pickSprite(page, 30)
  await page.click('.sprites-toolbox .lt-seg__item[aria-label="Pencil"]')
  await pickColor(page, 12)
  await clickCell(page, 0, 0)
  await page.frames(2)
  equal((await spriteRows(page, 30))[0], 'c.......', 'sprites: the first stroke is in')
  const s0 = await cellPoint(page, 0, 4)
  const s1 = await cellPoint(page, 7, 4)
  const s2 = await cellPoint(page, 7, 7)
  await page.mouse(s0.x, s0.y, { type: 'down' })
  await page.mouse(s1.x, s1.y, { type: 'move' })
  await page.key('z', { mods: [mod] })
  await page.mouse(s2.x, s2.y, { type: 'move' })
  await page.mouse(s2.x, s2.y, { type: 'up' })
  await page.frames(2)
  const rows30 = await spriteRows(page, 30)
  equal([rows30[0], rows30[4], rows30[7]], ['c.......', '........', '........'], 'sprites: mod+Z mid-stroke drops that stroke and keeps the one before')
  equal((await history(page)).undo, 'Draw on sprite 30', 'sprites: the first stroke is still the step to undo')
};
