// Helpers for the Sprites tool's run-scripts.

export { check, equal } from '../shell/helpers.mjs'
export { openStudio, modKey, clearToasts } from '../studio/helpers.mjs'
import { openStudio, clearToasts } from '../studio/helpers.mjs'

export const OUT = 'out/ui/tool-sprites'

/** Open a studio route and switch to the Sprites tab. */
export async function openSprites(page, hash = '#studio') {
  await openStudio(page, hash)
  await page.click('.lt-tab[data-id=sprites]')
  await page.waitFor(`document.querySelector('.studio-tool[data-tool=sprites]')?.dataset.state === 'ready'`, 8000)
  await page.waitFor(`document.querySelector('.sprites-editor__canvas')?.dataset.cells`)
  await page.frames(3)
}

/** The cart's pixels of a block of sprites as rows of hex digits ('.' for 0). */
export function spriteRows(page, n, size = 1) {
  return page.eval(
    (n, size) => {
      const s = window.lantern.workspace.cart.sprites
      const x0 = (n % 16) * 8
      const y0 = (n >> 4) * 8
      const rows = []
      for (let y = 0; y < 8 * size; y++) {
        let r = ''
        for (let x = 0; x < 8 * size; x++) {
          const sx = x0 + x
          const sy = y0 + y
          const b = s[sy * 64 + (sx >> 1)]
          const c = sx & 1 ? b >> 4 : b & 15
          r += c ? c.toString(16) : '.'
        }
        rows.push(r)
      }
      return rows
    },
    n,
    size
  )
}

/** Geometry of the editing canvas: its box in CSS px and how many cells it shows. */
export function editorBox(page) {
  return page.eval(() => {
    const c = document.querySelector('.sprites-editor__canvas')
    const b = c.getBoundingClientRect()
    return { left: b.left, top: b.top, width: b.width, height: b.height, cells: Number(c.dataset.cells), backing: c.width, dpr: devicePixelRatio }
  })
}

/** Viewport point inside a cell of the editing canvas; fx, fy in 0…1 across the cell. */
export async function cellPoint(page, x, y, fx = 0.5, fy = 0.5) {
  const b = await editorBox(page)
  const cw = b.width / b.cells
  return { x: b.left + (x + fx) * cw, y: b.top + (y + fy) * cw }
}

/** Integer viewport coordinates just inside the edges of a cell: [first, last] on each axis. */
export async function cellEdges(page, x, y) {
  const b = await editorBox(page)
  const cw = b.width / b.cells
  const span = (start) => {
    const lo = Math.ceil(start + 0.01)
    const hi = Math.ceil(start + cw) - 1
    return [lo, hi]
  }
  return { xs: span(b.left + x * cw), ys: span(b.top + y * cw), cw }
}

/** Click a sprite on the sheet navigator (by its number). */
export async function pickSprite(page, n) {
  await clearToasts(page)
  await page.eval(() => document.querySelector('.sprites-sheet__canvas').scrollIntoView({ block: 'nearest' }))
  const r = await page.rect('.sprites-sheet__canvas')
  const cw = r.width / 16
  await page.mouse(r.x + ((n % 16) + 0.5) * cw, r.y + ((n >> 4) + 0.5) * cw, { type: 'click' })
  try {
    await page.waitFor(`document.querySelector('.sprites-flags__title')?.textContent === 'Sprite ${n}'`, 2000)
  } catch (error) {
    await page.screenshot(`${OUT}/failed-pick.png`)
    const at = await page.eval((x, y) => document.elementFromPoint(x, y)?.className ?? null, r.x + ((n % 16) + 0.5) * cw, r.y + ((n >> 4) + 0.5) * cw)
    throw new Error(`${error.message} (the click at sprite ${n} hit ${JSON.stringify(at)}; see ${OUT}/failed-pick.png)`)
  }
  await page.frames(1)
}

/** Press and release on a cell with a button. */
export async function clickCell(page, x, y, { button = 'left', mods } = {}) {
  const p = await cellPoint(page, x, y)
  await page.mouse(p.x, p.y, { type: 'move', mods })
  await page.mouse(p.x, p.y, { type: 'down', button, mods })
  await page.mouse(p.x, p.y, { type: 'up', button, mods })
}

/** Drag from one cell to another through the given cells (at their centres). */
export async function strokeCells(page, cells, { button = 'left', mods } = {}) {
  const pts = []
  for (const [x, y] of cells) pts.push(await cellPoint(page, x, y))
  await page.mouse(pts[0].x, pts[0].y, { type: 'move', mods })
  await page.mouse(pts[0].x, pts[0].y, { type: 'down', button, mods })
  for (const p of pts.slice(1)) await page.mouse(p.x, p.y, { type: 'move', mods })
  const last = pts[pts.length - 1]
  await page.mouse(last.x, last.y, { type: 'up', button, mods })
  await page.frames(1)
}

/** What the workspace's history says. */
export function history(page) {
  return page.eval(() => {
    const ws = window.lantern.workspace
    return { canUndo: ws.canUndo, canRedo: ws.canRedo, undo: ws.undoLabel, redo: ws.redoLabel }
  })
}

/** The colour of the editing canvas at the centre of a cell, as 'r,g,b'. */
export function canvasCell(page, x, y) {
  return page.eval(
    (x, y) => {
      const c = document.querySelector('.sprites-editor__canvas')
      const cell = c.width / Number(c.dataset.cells)
      const d = c.getContext('2d').getImageData(Math.floor((x + 0.5) * cell), Math.floor((y + 0.5) * cell), 1, 1).data
      return `${d[0]},${d[1]},${d[2]}`
    },
    x,
    y
  )
}

/** Set the primary (left) or secondary (right) colour by clicking the palette. */
export async function pickColor(page, index, which = 'primary') {
  await page.click(`.sprites-toolbox .lt-swatch[data-index="${index}"]`, which === 'secondary' ? { button: 'right' } : {})
}

/** Give the editing canvas the keyboard without drawing (focus, no click). */
export function focusEditor(page) {
  return page.eval(() => document.querySelector('.sprites-editor__canvas').focus())
}

/** Clear a block of sprites in the cart directly (test set-up, one undo step). */
export function clearSprites(page, list) {
  return page.eval((list) => {
    window.lantern.workspace.edit('sprites', 'Test set-up', (cart) => {
      for (const n of list) {
        const x0 = (n % 16) * 4
        const y0 = (n >> 4) * 8
        for (let y = 0; y < 8; y++) cart.sprites.fill(0, (y0 + y) * 64 + x0, (y0 + y) * 64 + x0 + 4)
      }
    })
  }, list)
}
