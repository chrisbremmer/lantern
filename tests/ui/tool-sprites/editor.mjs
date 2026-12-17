// The Sprites tool in the real studio: drawing with synthetic mouse events and reading
// the cart bytes back, every tool, selection and floating pixels, copy and paste,
// flags, undo and redo through the frame, tab switches, and the edit showing up when
// the cart runs.
//
//   node scripts/browser.js run tests/ui/tool-sprites/editor.mjs
//
// Screenshots: out/ui/tool-sprites/editor-*.png

import {
  OUT,
  check,
  equal,
  openSprites,
  modKey,
  spriteRows,
  editorBox,
  cellEdges,
  pickSprite,
  clickCell,
  strokeCells,
  history,
  canvasCell,
  pickColor,
  focusEditor,
  clearSprites,
} from './helpers.mjs'

const EMPTY = '........'

/** Click near all four edges of many cells and check that exactly those pixels change. */
async function exactness(page, label, sprite, size) {
  await focusEditor(page)
  await page.key(String(size))
  await pickSprite(page, sprite)
  const box = await editorBox(page)
  equal(box.cells, 8 * size, `${label}: the editor shows ${size} × ${size} sprites`)
  check(Math.abs(box.width * box.dpr - box.backing) < 0.01, `${label}: canvas CSS size × ratio is its backing size (${box.width} × ${box.dpr} vs ${box.backing})`)
  await page.key('b')
  await pickColor(page, 7)
  const n = box.cells
  const targets = []
  for (let i = 0; i < n; i += Math.max(1, n / 8)) targets.push([i, (i * 5 + 3) % n])
  targets.push([n - 1, n - 1], [0, n - 1], [n - 1, 0])
  const expected = Array.from({ length: n }, () => Array(n).fill('.'))
  let k = 0
  for (const [x, y] of targets) {
    const { xs, ys } = await cellEdges(page, x, y)
    // alternate between the four corners of the cell, one device pixel from its edges
    const px = k & 1 ? xs[1] : xs[0]
    const py = k & 2 ? ys[1] : ys[0]
    k++
    await page.mouse(px, py, { type: 'move' })
    await page.mouse(px, py, { type: 'down' })
    await page.mouse(px, py, { type: 'up' })
    expected[y][x] = '7'
  }
  await page.frames(1)
  const rows = await spriteRows(page, (await page.eval(() => window.__spritesBlockFirst?.() ?? null)) ?? sprite, size)
  equal(rows, expected.map((r) => r.join('')), `${label}: each click lands on the pixel under the pointer`)
}

export default async (page) => {
  await page.size(1280, 800)
  const shot = (name) => page.screenshot(`${OUT}/editor-${name}.png`)

  // ── 1. mount on a library cart ─────────────────────────────────────────────
  await openSprites(page, '#studio-hello-lantern')
  const mod = await modKey(page)
  equal(await page.eval(() => document.querySelector('.studio').dataset.tool), 'sprites', 'the Sprites tab is active')
  equal(await page.text('.sprites-flags__title'), 'Sprite 1', 'it starts on sprite 1')
  await shot('hello')
  const lantern = await spriteRows(page, 1)
  check(lantern[0] === '..6666..', `sprite 1 is the lantern (got ${lantern[0]})`)

  // Expose the block's first sprite for the exactness checks (sprites near the edges move the block).
  await page.eval(() => {
    window.__spritesBlockFirst = () => {
      const t = document.querySelector('.sprites-status__text').textContent
      const m = t.match(/Sprites? (\d+)/)
      return m ? Number(m[1]) : null
    }
  })

  // ── 2. pointer exactness at 1× ────────────────────────────────────────────
  await clearSprites(page, [100, 101, 102, 103, 136, 137, 152, 153, 200, 201, 202, 203, 216, 217, 218, 219, 232, 233, 234, 235, 248, 249, 250, 251])
  await exactness(page, '1×1 at 1x', 100, 1)
  await exactness(page, '2×2 at 1x', 136, 2)
  await exactness(page, '4×4 at 1x', 200, 4)
  await shot('exact-4x4')

  // ── 3. one stroke = one undo step, joined up even with big jumps ───────────
  await page.key('1')
  await pickSprite(page, 101)
  await page.key('b')
  await pickColor(page, 6)
  await strokeCells(page, [[0, 0], [7, 7], [7, 0]])
  const strokeRows = await spriteRows(page, 101)
  // the diagonal and the right edge are solid
  for (let i = 0; i < 8; i++) {
    check(strokeRows[i][i] === '6', `stroke: diagonal pixel ${i} is drawn (${strokeRows.join('/')})`)
    check(strokeRows[i][7] === '6', `stroke: right edge pixel ${i} is drawn (${strokeRows.join('/')})`)
  }
  let hist = await history(page)
  equal(hist.undo, 'Draw on sprite 101', 'the stroke is one step')
  await page.click('[data-action=undo]')
  await page.frames(1)
  equal(await spriteRows(page, 101), Array(8).fill(EMPTY), 'one undo takes back the whole stroke')
  equal(await canvasCell(page, 7, 7) !== '255,216,102', true, 'and the canvas shows it')
  await page.click('[data-action=redo]')
  await page.frames(1)
  equal(await spriteRows(page, 101), strokeRows, 'redo puts it back')
  equal(await canvasCell(page, 7, 7), '255,216,102', 'the canvas follows redo')

  // ── 4. right button draws the secondary colour; alt-click picks ───────────
  await pickColor(page, 12, 'secondary')
  await clickCell(page, 1, 0, { button: 'right' })
  equal((await spriteRows(page, 101))[0].slice(0, 2), '6c', 'the right button paints the secondary colour (12)')
  await pickColor(page, 3)
  await clickCell(page, 1, 0, { mods: ['Alt'] })
  equal(await page.eval(() => document.querySelector('.sprites-toolbox .lt-swatch[data-primary]').dataset.index), '12', 'alt-click picks the colour into the primary')
  equal((await spriteRows(page, 101))[0].slice(0, 2), '6c', 'and draws nothing')

  // ── 5. each tool by its shortcut ──────────────────────────────────────────
  await pickSprite(page, 102)
  await focusEditor(page)
  await pickColor(page, 9)
  await focusEditor(page)
  await page.key('r')
  await strokeCells(page, [[1, 1], [4, 4], [6, 5]])
  equal(await spriteRows(page, 102), [EMPTY, '.999999.', '.9....9.', '.9....9.', '.9....9.', '.999999.', EMPTY, EMPTY], 'r: rectangle outline, no trail from the drag')
  equal((await history(page)).undo, 'Draw a rectangle on sprite 102', 'labelled')
  await page.key('f')
  await pickColor(page, 14)
  await focusEditor(page)
  await clickCell(page, 3, 3)
  equal((await spriteRows(page, 102))[3], '.9eeee9.', 'f: flood fill inside the box')
  equal((await spriteRows(page, 102))[0], EMPTY, 'and not outside it')
  await page.key('e')
  await strokeCells(page, [[2, 3], [5, 3]])
  equal((await spriteRows(page, 102))[3], '.9....9.', 'e: the eraser paints the transparent colour')
  await page.key('l')
  await pickColor(page, 5)
  await focusEditor(page)
  await strokeCells(page, [[0, 7], [7, 6]])
  equal((await spriteRows(page, 102)).slice(6), ['....5555', '5555....'], 'l: a line, as line() draws it')
  await page.key('o')
  await pickSprite(page, 103)
  await focusEditor(page)
  await strokeCells(page, [[0, 0], [7, 7]])
  equal(await spriteRows(page, 103), ['..5555..', '.5....5.', '5......5', '5......5', '5......5', '5......5', '.5....5.', '..5555..'], 'o: an ellipse that fits the box')
  await page.key('o', { mods: ['Shift'] })
  equal(await page.eval(() => document.querySelector('.sprites').dataset.tool), 'ellipse-fill', 'shift+o: filled ellipse')
  await page.key('r', { mods: ['Shift'] })
  equal(await page.eval(() => document.querySelector('.sprites').dataset.tool), 'rect-fill', 'shift+r: filled rectangle')
  await strokeCells(page, [[2, 2], [5, 5]])
  equal((await spriteRows(page, 103))[3], '5.5555.5', 'filled rectangle')
  await page.key('i')
  await clickCell(page, 1, 1, { button: 'right' })
  equal(await page.eval(() => document.querySelector('.sprites-toolbox .lt-swatch[data-secondary]').dataset.index), '5', 'i: the picker with the right button sets the secondary colour')

  // shift constrains a line to 45°
  await page.key('l')
  await pickColor(page, 8)
  await focusEditor(page)
  await page.key('Delete')
  equal(await spriteRows(page, 103), Array(8).fill(EMPTY), 'delete without a selection clears the block')
  equal((await history(page)).undo, 'Clear on sprite 103', 'one step')
  await strokeCells(page, [[0, 0], [7, 5]], { mods: ['Shift'] })
  equal(await spriteRows(page, 103), ['8.......', '.8......', '..8.....', '...8....', '....8...', '.....8..', '......8.', '.......8'], 'shift: a 7 × 5 drag snaps to the 45° diagonal')

  // ── 6. flip, rotate, shift with wrap ──────────────────────────────────────
  const before = await spriteRows(page, 103)
  await page.key('h')
  equal(await spriteRows(page, 103), before.map((r) => [...r].reverse().join('')), 'h flips horizontally')
  await page.key('h')
  await page.key('v')
  equal(await spriteRows(page, 103), [...before].reverse(), 'v flips vertically')
  await page.key('v')
  await page.key('t')
  equal((await spriteRows(page, 103))[0], '.......8', 't rotates clockwise: the top-left pixel goes top-right')
  await page.key('t', { mods: ['Shift'] })
  equal(await spriteRows(page, 103), before, 'shift+t rotates back')
  await page.key('ArrowLeft', { mods: ['Shift'] })
  equal((await spriteRows(page, 103))[0], '.......8', 'shift+left shifts with wrap')
  await page.key('ArrowRight', { mods: ['Shift'] })
  equal(await spriteRows(page, 103), before, 'shift+right shifts back')
  equal((await history(page)).undo, 'Shift pixels on sprite 103', 'each transform is one step')

  // ── 7. select, float, move, drop ──────────────────────────────────────────
  await pickSprite(page, 102)
  const r102 = await spriteRows(page, 102)
  await page.key('s')
  await strokeCells(page, [[1, 1], [6, 5]])
  check(await page.eval(() => document.querySelector('.sprites-status__hint').textContent.startsWith('Selected 6 × 5')), 'a marquee is drawn')
  await strokeCells(page, [[3, 3], [5, 3], [4, 4]])
  equal(await page.eval(() => document.querySelector('.sprites').dataset.floating), 'true', 'dragging inside the selection floats it')
  equal(await spriteRows(page, 102), r102, 'floating pixels do not touch the cart')
  await shot('floating')
  await page.key('Enter')
  await page.frames(1)
  const moved = await spriteRows(page, 102)
  equal(moved[1], '........', 'the hole left behind is the transparent colour')
  equal(moved[2].slice(2), r102[1].slice(1, 7), 'the selection landed one pixel right and down')
  equal((await history(page)).undo, 'Move selection on sprite 102', 'the move is one step')
  await page.key('Escape')
  equal(await page.eval(() => document.querySelector('.sprites-status__hint').textContent), '', 'Escape selects nothing')
  // mod+z while pixels float cancels the float, not the step before
  await page.key('a', { mods: [mod] })
  await page.key('h')
  equal(await page.eval(() => document.querySelector('.sprites').dataset.floating), 'true', 'a flip with a selection floats')
  await page.key('z', { mods: [mod] })
  equal(await page.eval(() => document.querySelector('.sprites').dataset.floating), 'false', 'mod+z cancels the floating pixels')
  equal(await spriteRows(page, 102), moved, '…and leaves the cart as it was')
  equal((await history(page)).undo, 'Move selection on sprite 102', 'without undoing the step before')

  // ── 8. copy and paste between sprites ─────────────────────────────────────
  await pickSprite(page, 1)
  await focusEditor(page)
  await page.key('c', { mods: [mod] })
  await pickSprite(page, 100)
  await focusEditor(page)
  await page.key('v', { mods: [mod] })
  await page.waitFor(`document.querySelector('.sprites').dataset.floating === 'true'`)
  await page.key('Enter')
  await page.frames(1)
  equal(await spriteRows(page, 100), lantern, 'sprite 1 pasted into sprite 100')
  equal((await history(page)).undo, 'Paste on sprite 100', 'the paste is one step')
  // the Copy button also puts the cart text on the system clipboard
  await page.eval(() => {
    window.copied = []
    navigator.clipboard.writeText = async (t) => void window.copied.push(t)
  })
  await page.click('.sprites-bar [aria-label="Copy"]')
  await page.waitFor('window.copied.length === 1')
  equal((await page.eval(() => window.copied[0])).split('\n').slice(0, 2), ['# 100', '..6666..'], 'Copy writes the sprite as cart text')
  // a native paste event with sprite text
  await pickSprite(page, 101)
  await focusEditor(page)
  await page.eval(() => {
    const data = new DataTransfer()
    data.setData('text/plain', '# 7\n12\n34\n')
    document.querySelector('.sprites-editor__canvas').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await page.key('Enter')
  equal((await spriteRows(page, 101)).slice(0, 2).map((r) => r.slice(0, 2)), ['12', '34'], 'pasted text lands as pixels')

  // ── 9. flags ──────────────────────────────────────────────────────────────
  await pickSprite(page, 102)
  await page.click('.sprites-flag:nth-child(4)')
  equal(await page.eval(() => window.lantern.workspace.cart.flags[102]), 8, 'flag button 3 sets bit 3')
  equal(await page.eval(() => document.querySelector('.sprites-flag:nth-child(4)').getAttribute('aria-pressed')), 'true', 'and shows pressed')
  equal((await history(page)).undo, 'Set flag 3 of sprite 102', 'one step')
  await page.key('z', { mods: [mod] })
  equal(await page.eval(() => window.lantern.workspace.cart.flags[102]), 0, 'mod+z (the frame) takes it back')
  equal(await page.eval(() => document.querySelector('.sprites-flag:nth-child(4)').getAttribute('aria-pressed')), 'false', 'and the button follows')

  // ── 10. switch tabs away and back; undo while hidden ──────────────────────
  await pickSprite(page, 103)
  await page.key('b')
  await pickColor(page, 11)
  await focusEditor(page)
  await clickCell(page, 4, 4)
  equal(await canvasCell(page, 4, 4), '168,112,74', 'drawn in clay')
  await page.click('.lt-tab[data-id=code]')
  await page.waitFor(`document.querySelector('.studio').dataset.tool === 'code'`)
  await page.click('[data-action=undo]')
  await page.click('.lt-tab[data-id=sprites]')
  await page.waitFor(`document.querySelector('.studio').dataset.tool === 'sprites'`)
  await page.frames(2)
  check((await canvasCell(page, 4, 4)) !== '168,112,74', 'an undo made while the tab was hidden shows when it comes back')
  equal(await page.text('.sprites-flags__title'), 'Sprite 103', 'the selection survived the tab switch')
  equal(await page.eval(() => document.querySelector('.sprites').dataset.tool), 'pencil', 'and so did the tool')

  // ── 11. run the cart: the edit is on the preview console ──────────────────
  const wine = () =>
    page.eval(() => {
      const c = document.querySelector('.studio-preview__canvas')
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      let n = 0
      for (let i = 0; i < d.length; i += 4) if (d[i] === 0x9c && d[i + 1] === 0x2f && d[i + 2] === 0x4a) n++
      return n
    })
  await page.click('[data-action=run]')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.state === 'running'`, 5000)
  await page.frames(5)
  equal(await wine(), 0, 'before the edit no wine-coloured pixels are on screen')
  await page.click('[data-action=stop]')
  await pickSprite(page, 1)
  await page.key('r', { mods: ['Shift'] })
  await pickColor(page, 9)
  await focusEditor(page)
  await strokeCells(page, [[0, 0], [7, 7]])
  equal(await spriteRows(page, 1), Array(8).fill('99999999'), 'sprite 1 is solid wine')
  await page.click('[data-action=run]')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.state === 'running'`, 5000)
  await page.frames(5)
  equal(await wine(), 64, 'after Run the lantern is an 8 × 8 wine square on the preview')
  await shot('run')
  await page.click('[data-action=stop]')

  // ── 12. the keys dialog ───────────────────────────────────────────────────
  await page.click('.sprites-status [aria-label="Keyboard shortcuts"]')
  await page.waitFor(`document.querySelector('.lt-dialog .sprites-keys')`)
  await page.wait(250)
  await shot('keys')
  await page.key('Escape')
  await page.waitFor(`!document.querySelector('.lt-backdrop')`, 3000)

  // ── 13. 2× and 1.5× displays ──────────────────────────────────────────────
  // Emulated ratio changes fire no events in the page (a real zoom or display change
  // does), so the width moves by a pixel too and the layout observers see a change.
  for (const [i, scale] of [2, 1.5, 1.25].entries()) {
    await page.size(1280 - i - 1, 800, { scale })
    await page.waitFor(`devicePixelRatio === ${scale}`)
    await page.frames(4)
    await clearSprites(page, [100, 136, 137, 152, 153, 200, 201, 202, 203, 216, 217, 218, 219, 232, 233, 234, 235, 248, 249, 250, 251])
    await exactness(page, `1×1 at ${scale}x`, 100, 1)
    await exactness(page, `2×2 at ${scale}x`, 136, 2)
    await exactness(page, `4×4 at ${scale}x`, 200, 4)
    if (scale === 2) await shot('scale2')
  }
  await page.size(1280, 800, { scale: 1 })
  await page.frames(2)

  // a narrow window: the tool still lays out
  await page.size(900, 700)
  await page.frames(4)
  await exactness(page, '1×1 at 900px', 100, 1)
  await shot('narrow')

}
