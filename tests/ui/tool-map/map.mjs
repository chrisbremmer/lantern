// The Map tool in the real studio, driven with real mouse and key events: every tool
// paints and the cart bytes are read back; undo and redo through the top bar; the
// overlays, zoom, pan and minimap; staying current when sprites change; tab switches;
// running the cart and seeing the edit on the preview console; leaving and coming back.
//
//   node scripts/browser.js run tests/ui/tool-map/map.mjs
//
// Screenshots go to out/ui/tool-map/map-*.png. Look at them.

import { check, equal, openStudio, modKey, OUT, openMap, cellPoint, sheetPoint, dragCells, cells, canvasColour, mapState, previewColour } from './helpers.mjs'

const NIGHT = '13,11,26' // an empty cell: the cart's colour 0
const PLUM = '43,33,64' // hello-lantern clears the screen to colour 1

export default async (page) => {
  await page.size(1280, 800)
  const shot = (name) => page.screenshot(`${OUT}/map-${name}.png`)
  const mod = await (async () => {
    await page.goto('#library')
    await page.waitFor(`window.lantern?.ui`, 8000)
    return modKey(page)
  })()

  // ── 1. open on hello-lantern ───────────────────────────────────────────────────
  await openStudio(page, '#studio-hello-lantern')
  await openMap(page)
  let s = await mapState(page)
  equal([s.tool, s.zoom, s.brush, s.tile], ['stamp', 2, '01', 16], 'starts with the stamp, zoom 2, sprite 1, 16 px tiles')
  equal(await canvasColour(page, 4, 0), NIGHT, 'an empty cell is the cart colour 0')
  check((await canvasColour(page, 2, 0, 0.44, 0.44)) !== NIGHT, 'the star at (2, 0) is drawn from the sheet')
  check((await canvasColour(page, 3, 15, 0.5, 0.1)) !== NIGHT, 'the ground row is drawn')
  await shot('01-open')

  // Hover: the status line names the cell, the sprite, the flags and the screen.
  let p = await cellPoint(page, 3, 15)
  await page.mouse(p.x, p.y)
  await page.frames(2)
  s = await mapState(page)
  equal(s.status, 'x 3  y 15 · sprite 2 · flags 01 (bit 0) · screen 0,0 at 3,15', 'status line for the ground tile')
  p = await cellPoint(page, 30, 20)
  await page.mouse(p.x, p.y)
  await page.frames(2)
  equal((await mapState(page)).status, 'x 30  y 20 · sprite 0 (empty) · flags 00 · screen 1,1 at 6,4', 'status line for an empty cell on screen 1,1')

  // ── 2. stamp: one drag is one undo step; the cart is written on release ────────
  p = await sheetPoint(page, 1)
  await page.mouse(p.x, p.y, { type: 'click' })
  await page.frames(2)
  equal((await mapState(page)).brush, '01', 'sprite 1 picked from the sheet')

  const start = await cellPoint(page, 5, 20)
  const mid = await cellPoint(page, 8, 20)
  await page.mouse(start.x, start.y)
  await page.mouse(start.x, start.y, { type: 'down' })
  await page.mouse(mid.x, mid.y)
  await page.frames(2)
  equal(await cells(page, [[5, 20], [8, 20]]), [0, 0], 'while the button is down the cart is untouched')
  check((await canvasColour(page, 7, 20)) !== NIGHT, 'but the stroke is drawn as it goes (7, 20 was jumped over and still painted)')
  await page.mouse(mid.x, mid.y, { type: 'up' })
  await page.frames(2)
  equal(await cells(page, [[5, 20], [6, 20], [7, 20], [8, 20]]), [1, 1, 1, 1], 'released: the stroke is in the cart')
  s = await mapState(page)
  equal([s.undoLabel, s.canUndo], ['Paint tiles', true], 'one step labelled Paint tiles')

  await dragCells(page, [[5, 3], [7, 3], [9, 3]])
  equal(await cells(page, [[5, 3], [6, 3], [7, 3], [8, 3], [9, 3]]), [1, 1, 1, 1, 1], 'a second stroke, unbroken although the pointer jumped')

  // Undo from the top bar takes back exactly the last stroke, and the canvas follows.
  await page.click('[data-action=undo]')
  await page.frames(3)
  equal(await cells(page, [[5, 3], [9, 3], [5, 20]]), [0, 0, 1], 'undo: the last stroke only')
  equal(await canvasColour(page, 7, 3), NIGHT, 'the canvas shows the undo')
  await page.click('[data-action=redo]')
  await page.frames(3)
  equal(await cells(page, [[5, 3], [9, 3]]), [1, 1], 'redo')
  check((await canvasColour(page, 7, 3)) !== NIGHT, 'the canvas shows the redo')

  // mod+z with the focus in the map is the studio's undo too.
  await page.eval(() => document.querySelector('.map-canvas').focus())
  await page.key('z', { mods: [mod] })
  await page.frames(2)
  equal(await cells(page, [[5, 3]]), [0], 'mod+Z in the map undoes')
  await page.key('z', { mods: [mod, 'Shift'] })
  await page.frames(2)
  equal(await cells(page, [[5, 3]]), [1], 'mod+shift+Z redoes')

  // ── 3. rectangle fill and flood fill ──────────────────────────────────────────
  await page.key('r')
  await page.frames(1)
  equal((await mapState(page)).tool, 'rect', 'R picks the rectangle')
  await dragCells(page, [[2, 22], [4, 23], [5, 24]])
  equal(await page.eval(() => { const m = window.lantern.workspace.cart.map; let n = 0; for (let y = 22; y <= 24; y++) for (let x = 2; x <= 5; x++) n += m[y * 128 + x] === 1; return n }), 12, 'a 4 × 3 rectangle of sprite 1')
  equal((await mapState(page)).undoLabel, 'Fill rectangle', 'labelled')

  p = await sheetPoint(page, 3)
  await page.mouse(p.x, p.y, { type: 'click' })
  await page.click('.map-toolbar [data-id=fill]')
  await dragCells(page, [[3, 23]])
  equal(await page.eval(() => { const m = window.lantern.workspace.cart.map; let n = 0; for (let y = 22; y <= 24; y++) for (let x = 2; x <= 5; x++) n += m[y * 128 + x] === 3; return n }), 12, 'flood fill turns the 12 connected 1s into 3s')
  equal(await cells(page, [[1, 23], [6, 23]]), [0, 0], 'and nothing around them')
  equal((await mapState(page)).undoLabel, 'Flood fill', 'labelled')

  // ── 4. eyedropper and brushes ─────────────────────────────────────────────────
  await page.eval(() => document.querySelector('.map-canvas').focus())
  await page.key('i')
  await dragCells(page, [[3, 15]])
  s = await mapState(page)
  equal([s.brush, s.tool], ['02', 'fill'], 'the eyedropper picks the ground and goes back to the fill')
  await page.key('b')

  // A 2 × 1 brush dragged out of the sheet.
  const a = await sheetPoint(page, 1)
  const b = await sheetPoint(page, 2)
  await page.drag(a.x, a.y, b.x, b.y, { steps: 4 })
  await page.frames(2)
  equal((await mapState(page)).brush, '0102', 'dragging over the sheet makes a 2 × 1 brush')
  await dragCells(page, [[20, 5]])
  equal(await cells(page, [[20, 5], [21, 5], [22, 5]]), [1, 2, 0], 'it stamps as a block')

  // A block picked up from the map with the right button, whatever the tool.
  await dragCells(page, [[2, 22], [3, 23]], { button: 'right' })
  equal((await mapState(page)).brush, '0303\n0303', 'right-drag picks a 2 × 2 block of the map as the brush')
  await shot('02-painted')

  // ── 5. select, move, copy, paste, delete ──────────────────────────────────────
  await page.key('s')
  await dragCells(page, [[20, 5], [21, 5]])
  s = await mapState(page)
  equal([s.tool, s.selection], ['select', '20,5,2,1'], 'a 2 × 1 selection')
  check(s.statusSel === 'selection 2 × 1 at 20, 5', `status shows the selection (${s.statusSel})`)
  await dragCells(page, [[20, 5], [20, 6], [20, 8]])
  equal(await cells(page, [[20, 5], [21, 5], [20, 8], [21, 8]]), [0, 0, 1, 2], 'dragging the selection moves the tiles')
  equal([(await mapState(page)).selection, (await mapState(page)).undoLabel], ['20,8,2,1', 'Move tiles'], 'the selection follows; one step')
  // Undo takes the outline back with the tiles (it used to stay, dashed, over the empty
  // cells the tiles were moved to); redo moves both again.
  await page.click('[data-action=undo]')
  await page.frames(2)
  equal(await cells(page, [[20, 5], [21, 5], [20, 8], [21, 8]]), [1, 2, 0, 0], 'undo puts the tiles back')
  s = await mapState(page)
  equal([s.selection, s.statusSel], ['20,5,2,1', 'selection 2 × 1 at 20, 5'], 'and the selection with them')
  await shot('02b-move-undone')
  await page.click('[data-action=redo]')
  await page.frames(2)
  equal(await cells(page, [[20, 5], [20, 8], [21, 8]]), [0, 1, 2], 'redo moves the tiles again')
  equal((await mapState(page)).selection, '20,8,2,1', 'and the selection with them')
  await page.eval(() => document.querySelector('.map-canvas').focus())

  await page.key('c', { mods: [mod] })
  await page.key('Escape')
  await page.frames(1)
  equal((await mapState(page)).selection, '', 'Escape drops the selection')
  // With no selection and the pointer on the button, the paste goes to the top-left of the view.
  await page.click('.map-toolbar [aria-label="Paste tiles"]')
  await page.frames(2)
  equal(await cells(page, [[0, 0], [1, 0]]), [1, 2], 'the Paste button pastes at the top-left of the view')
  equal((await mapState(page)).undoLabel, 'Paste tiles', 'one step')
  await page.click('[data-action=undo]')
  await page.eval(() => document.querySelector('.map-canvas').focus())
  p = await cellPoint(page, 26, 2)
  await page.mouse(p.x, p.y)
  await page.key('v', { mods: [mod] })
  await page.frames(2)
  equal(await cells(page, [[26, 2], [27, 2]]), [1, 2], 'mod+V pastes where the pointer is')
  equal((await mapState(page)).selection, '26,2,2,1', 'and selects what was pasted')
  await page.key('Delete')
  await page.frames(2)
  equal(await cells(page, [[26, 2], [27, 2]]), [0, 0], 'Delete empties the selection')
  equal((await mapState(page)).undoLabel, 'Clear tiles', 'one step')
  await page.key('Escape')
  await page.key('b')

  // ── 6. overlays ───────────────────────────────────────────────────────────────
  const gridOn = await canvasColour(page, 10, 10, 0, 0.5)
  await page.click('.map-switches .lt-toggle')
  await page.frames(2)
  const gridOff = await canvasColour(page, 10, 10, 0, 0.5)
  check(gridOn !== gridOff && gridOff === NIGHT, `the grid toggles (${gridOn} → ${gridOff})`)
  await page.key('g')
  await page.frames(2)
  equal(await canvasColour(page, 10, 10, 0, 0.5), gridOn, 'G brings it back')

  const plainGround = await canvasColour(page, 3, 15, 0.5, 0.1)
  const plainStar = await canvasColour(page, 2, 0, 0.44, 0.44)
  await page.eval(() => {
    const select = document.querySelector('.map-flagpick select')
    select.value = '1' // "Flag 0"
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.frames(2)
  const tintGround = await canvasColour(page, 3, 15, 0.5, 0.1)
  const tintStar = await canvasColour(page, 2, 0, 0.44, 0.44)
  check(tintGround !== plainGround, 'the flag overlay tints the ground (flag bit 0 set)')
  check(tintStar !== plainStar, 'and dims the star (bit 0 clear)')
  const [tg, ts] = [tintGround, tintStar].map((c) => c.split(',').map(Number))
  check(tg[2] > tg[0], `the tint is blue-ish (${tintGround})`)
  check(ts[0] + ts[1] + ts[2] < plainStar.split(',').map(Number).reduce((x, y) => x + y), 'the dimmed star is darker')
  await shot('03-flag-overlay')
  await page.eval(() => {
    const select = document.querySelector('.map-flagpick select')
    select.value = '0'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })

  // ── 7. zoom, pan, minimap ─────────────────────────────────────────────────────
  const z0 = await mapState(page)
  p = await cellPoint(page, 10, 10)
  await page.keyDown('Control')
  await page.wheel(p.x, p.y, 0, -120)
  await page.keyUp('Control')
  await page.frames(2)
  let z1 = await mapState(page)
  equal(z1.zoom, 3, 'ctrl + wheel zooms in one level')
  const p2 = await cellPoint(page, 10, 10)
  check(Math.abs(p2.x - p.x) <= z1.tile / 2 + 1 && Math.abs(p2.y - p.y) <= z1.tile / 2 + 1, 'the cell under the pointer stays under it')
  for (let i = 0; i < 4; i++) {
    await page.click('.map-toolbar [aria-label="Zoom in"]')
    await page.frames(2)
  }
  z1 = await mapState(page)
  equal(z1.zoom, 8, 'zoom stops at 8')
  check(await page.eval(() => document.querySelector('.map-toolbar [aria-label="Zoom in"]').disabled), 'and Zoom in is disabled there')
  await shot('04-zoom-8')
  await page.click('.map-toolbar [aria-label="Zoom out"]')
  await page.frames(2)
  equal((await mapState(page)).zoom, 6, 'zoom out')

  // Middle-button drag pans by exactly the distance dragged.
  let before = (await mapState(page)).origin
  const r = await page.rect('.map-canvas')
  await page.drag(r.x + 300, r.y + 300, r.x + 200, r.y + 250, { button: 'middle', steps: 5 })
  await page.frames(2)
  let after = (await mapState(page)).origin
  equal([Math.round(after[0] - before[0]), Math.round(after[1] - before[1])], [-100, -50], 'middle-drag pans with the pointer')
  equal(await page.eval(() => window.lantern.workspace.undoLabel), 'Clear tiles', 'panning does not edit')

  // Space + drag pans too, and paints nothing.
  before = after
  await page.mouse(r.x + 200, r.y + 200)
  await page.keyDown(' ')
  await page.frames(1)
  check(await page.eval(() => document.querySelector('.map-tool').classList.contains('is-pan-ready')), 'holding Space shows the hand')
  await page.drag(r.x + 200, r.y + 200, r.x + 260, r.y + 230, { steps: 4 })
  await page.keyUp(' ')
  await page.frames(2)
  after = (await mapState(page)).origin
  equal([Math.round(after[0] - before[0]), Math.round(after[1] - before[1])], [60, 30], 'space-drag pans')
  equal(await page.eval(() => window.lantern.workspace.undoLabel), 'Clear tiles', 'and does not paint')

  // The wheel pans smoothly, by the pixels scrolled.
  before = after
  await page.wheel(r.x + 200, r.y + 200, 0, 40)
  await page.frames(2)
  after = (await mapState(page)).origin
  equal(Math.round(after[1] - before[1]), -40, 'the wheel scrolls the map by the pixels scrolled')

  // The minimap moves the view.
  const mini = await page.rect('.map-mini')
  await page.mouse(mini.x + mini.width * 0.75, mini.y + mini.height * 0.75, { type: 'click' })
  await page.frames(2)
  const vis = await page.eval(() => document.querySelector('.map-canvas').dataset.visible.split(',').map(Number))
  check(vis[0] <= 96 && vis[2] > 96 && vis[1] <= 48 && vis[3] > 48, `a click on the minimap brings cell 96, 48 into view (visible ${vis})`)
  await shot('05-minimap-jump')
  await page.key('0')
  await page.frames(2)
  s = await mapState(page)
  equal(s.zoom, 1, '0 shows as much of the map as fits')
  const fitted = await page.eval(() => document.querySelector('.map-canvas').dataset.visible.split(',').map(Number))
  equal([fitted[0], fitted[1], fitted[3]], [0, 0, 64], 'from the top-left corner, all 64 rows (the pane is too narrow for all 128 columns)')
  await shot('06-whole-map')
  await page.click('.map-toolbar [aria-label="Zoom in"]')
  await page.frames(2)
  await page.eval(() => document.querySelector('.map-canvas').focus())
  await page.mouse(0, 0)

  // Only the visible cells are drawn: at zoom 2 a pane of this size shows about 34 × 40.
  const visible = await page.eval(() => document.querySelector('.map-canvas').dataset.visible.split(',').map(Number))
  check((visible[2] - visible[0]) * (visible[3] - visible[1]) < 128 * 64, `the draw loop covers only the visible cells (${visible})`)

  // ── 8. staying current: a sprite edit, as the Sprites tool would make it ──────
  const g = await page.eval(() => window.lantern.workspace.cart.map[15 * 128 + 3])
  equal(g, 2, 'the ground is sprite 2')
  await page.eval(() => {
    // Back to a view of screen 0,0 at zoom 2.
    document.querySelector('.map-canvas').focus()
  })
  // Put the view back on the top-left corner with the minimap.
  await page.mouse(mini.x + 2, mini.y + 2, { type: 'click' })
  await page.frames(2)
  const groundBefore = await canvasColour(page, 3, 15, 0.5, 0.1)
  await page.eval(() => {
    window.lantern.workspace.edit('sprites', 'Draw on sprite 2', (cart) => {
      // Sprite 2 is at sheet x 16–23, y 0–7: fill its top row with colour 8 (ember).
      for (let b = 8; b < 12; b++) cart.sprites[b] = 0x88
    })
  })
  await page.frames(3)
  const groundAfter = await canvasColour(page, 3, 15, 0.5, 0.1)
  equal(groundAfter, '232,85,58', `the map redraws with the edited sprite (was ${groundBefore})`)
  await page.click('[data-action=undo]')
  await page.frames(3)
  equal(await canvasColour(page, 3, 15, 0.5, 0.1), groundBefore, 'and with the undo of it')

  // ── 9. tab switches: undo while away, come back current ───────────────────────
  p = await sheetPoint(page, 1)
  await page.mouse(p.x, p.y, { type: 'click' })
  await dragCells(page, [[12, 12]])
  equal(await cells(page, [[12, 12]]), [1], 'painted (12, 12)')
  await page.click('.lt-tab[data-id=code]')
  await page.frames(2)
  check(await page.eval(() => document.querySelector('.studio-tool[data-tool=map]').hidden), 'the map is hidden on the Code tab')
  await page.click('[data-action=undo]')
  await page.frames(2)
  equal(await cells(page, [[12, 12]]), [0], 'undo on another tab')
  await page.click('.lt-tab[data-id=map]')
  await page.frames(3)
  equal(await canvasColour(page, 12, 12), NIGHT, 'coming back, the map shows the undo')
  await page.click('[data-action=redo]')
  await page.frames(3)
  check((await canvasColour(page, 12, 12)) !== NIGHT, 'redo on the map tab redraws')
  await page.click('[data-action=undo]')

  // ── 10. run: the edit is on the preview console ───────────────────────────────
  await page.click('[data-action=run]')
  await page.waitFor(`document.querySelector('.studio-preview')?.dataset.state === 'running'`, 8000)
  await page.frames(10)
  equal(await previewColour(page, 19, 91), PLUM, 'before the edit, (19, 91) on the screen is the plum ground')
  p = await sheetPoint(page, 1)
  await page.mouse(p.x, p.y, { type: 'click' })
  await page.key('b')
  await dragCells(page, [[2, 11]])
  equal(await cells(page, [[2, 11]]), [1], 'the lantern sprite put at (2, 11)')
  await page.click('[data-action=run]')
  await page.waitFor(`document.querySelector('.studio-preview')?.dataset.state === 'running'`, 8000)
  await page.frames(10)
  equal(await previewColour(page, 19, 91), '255,248,231', 'after Run, tiles() draws the new tile: paper at (19, 91), the lantern\'s middle')
  await shot('07-run')

  // ── 11. keyboard: cursor, Enter, sprite picker keys ───────────────────────────
  await page.eval(() => document.querySelector('.map-sheet').focus())
  await page.key('ArrowRight')
  await page.key('ArrowRight', { mods: ['Shift'] })
  equal((await mapState(page)).brush, '0203', 'arrows in the picker move the brush, Shift+arrows grow it')
  await page.key('Enter')
  check(await page.eval(() => document.activeElement === document.querySelector('.map-canvas')), 'Enter in the picker goes to the map')
  await page.key('ArrowDown')
  await page.key('ArrowDown')
  await page.key('ArrowRight')
  await page.key('Enter')
  await page.frames(2)
  equal(await cells(page, [[1, 2], [2, 2]]), [2, 3], 'Enter stamps the brush at the keyboard cursor')
  check((await mapState(page)).status.startsWith('x 1  y 2'), 'the status line follows the cursor')
  await shot('08-keyboard-cursor')

  // ── 12. reveal from the studio, leave and come back ───────────────────────────
  await page.goto('#library')
  await page.waitFor(`document.querySelector('#view')?.dataset.view === 'library' && document.querySelector('#view')?.dataset.state === 'mounted'`, 8000)
  check(!(await page.exists('.map-tool')), 'leaving the studio unmounts the map tool')
  await page.goto('#studio')
  await page.waitFor(`document.querySelector('.studio')?.dataset.state === 'ready'`, 8000)
  await page.frames(2)
  if (!(await page.eval(() => document.querySelector('.studio')?.dataset.tool === 'map'))) await page.click('.lt-tab[data-id=map]')
  await page.waitFor(`document.querySelector('.map-canvas')?.dataset.tile`, 8000)
  await page.frames(3)
  s = await mapState(page)
  equal([s.zoom, s.brush], [2, '0203'], 'zoom and brush are remembered across a remount')
  equal(await cells(page, [[1, 2], [2, 2]]), [2, 3], 'the workspace cart survived')
  await shot('09-remounted')

  const errors = await page.errors()
  check(errors.length === 0, `no page errors: ${JSON.stringify(errors)}`)
}
