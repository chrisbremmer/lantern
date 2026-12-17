// Helpers for the map tool's run-scripts.

export { check, equal } from '../shell/helpers.mjs'
export { openStudio, modKey, litPixels } from '../studio/helpers.mjs'

export const OUT = 'out/ui/tool-map'

/** Switch to the Map tab and wait until the tool has drawn. */
export async function openMap(page) {
  await page.click('.lt-tab[data-id=map]')
  await page.waitFor(`document.querySelector('.studio-tool[data-tool=map]')?.dataset.state === 'ready' && document.querySelector('.map-canvas')?.dataset.tile`, 8000)
  await page.frames(3)
}

/** The viewport point at the middle of map cell (x, y), from what the tool publishes on its canvas. */
export async function cellPoint(page, x, y) {
  return page.eval(
    (cx, cy) => {
      const canvas = document.querySelector('.map-canvas')
      const r = canvas.getBoundingClientRect()
      const tile = Number(canvas.dataset.tile)
      return { x: r.left + Number(canvas.dataset.originX) + (cx + 0.5) * tile, y: r.top + Number(canvas.dataset.originY) + (cy + 0.5) * tile }
    },
    x,
    y
  )
}

/** The viewport point at the middle of sprite n in the picker. */
export async function sheetPoint(page, n) {
  return page.eval((sprite) => {
    const r = document.querySelector('.map-sheet').getBoundingClientRect()
    return { x: r.left + ((sprite % 16) + 0.5) * (r.width / 16), y: r.top + (Math.floor(sprite / 16) + 0.5) * (r.height / 16) }
  }, n)
}

/** Press, move through the cells, release: a real mouse drag over the map. */
export async function dragCells(page, cells, { button = 'left', mods } = {}) {
  const points = []
  for (const [x, y] of cells) points.push(await cellPoint(page, x, y))
  await page.mouse(points[0].x, points[0].y, { type: 'move', mods })
  await page.mouse(points[0].x, points[0].y, { type: 'down', button, mods })
  for (const p of points.slice(1)) await page.mouse(p.x, p.y, { type: 'move', mods })
  const last = points[points.length - 1]
  await page.mouse(last.x, last.y, { type: 'up', button, mods })
  await page.frames(2)
}

/** Cart map bytes at some cells. */
export function cells(page, list) {
  return page.eval((l) => l.map(([x, y]) => window.lantern.workspace.cart.map[y * 128 + x]), list)
}

/** The colour of the map canvas at the middle of a cell, as 'r,g,b'. */
export function canvasColour(page, x, y, dx = 0.5, dy = 0.5) {
  return page.eval(
    (cx, cy, fx, fy) => {
      const canvas = document.querySelector('.map-canvas')
      const ratio = canvas.width / canvas.getBoundingClientRect().width
      const tile = Number(canvas.dataset.tile)
      const px = Math.floor((Number(canvas.dataset.originX) + (cx + fx) * tile) * ratio)
      const py = Math.floor((Number(canvas.dataset.originY) + (cy + fy) * tile) * ratio)
      return [...canvas.getContext('2d').getImageData(px, py, 1, 1).data].slice(0, 3).join(',')
    },
    x,
    y,
    dx,
    dy
  )
}

/** What the tool shows, in one object. */
export function mapState(page) {
  return page.eval(() => {
    const root = document.querySelector('.map-tool')
    const ws = window.lantern.workspace
    return {
      tool: root?.dataset.tool,
      zoom: Number(root?.dataset.zoom),
      brush: root?.dataset.brush,
      selection: root?.dataset.selection,
      status: document.querySelector('.map-status__cell')?.textContent,
      statusSel: document.querySelector('.map-status__sel')?.textContent,
      origin: [Number(document.querySelector('.map-canvas')?.dataset.originX), Number(document.querySelector('.map-canvas')?.dataset.originY)],
      tile: Number(document.querySelector('.map-canvas')?.dataset.tile),
      undoLabel: ws.undoLabel,
      canUndo: ws.canUndo,
      canRedo: ws.canRedo,
    }
  })
}

/** A colour of the preview screen's backing store at (x, y), as 'r,g,b'. */
export function previewColour(page, x, y) {
  return page.eval(
    (px, py) => [...document.querySelector('.studio-preview__canvas').getContext('2d').getImageData(px, py, 1, 1).data].slice(0, 3).join(','),
    x,
    y
  )
}
