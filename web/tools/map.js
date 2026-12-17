// The Map tool (docs/spec/08-web.md §6): the 128 × 64 tile map drawn from the cart's
// sprite sheet, with pan and zoom, a sprite picker, stamp / rectangle / flood fill /
// eyedropper / select tools, a grid, the 24 × 16 screens, a flag overlay, a status
// line and a minimap.
//
// This file is the page glue. What the tools do to the map is web/tools/map/editor.js
// and ops.js; where things are on screen is view.js; pictures are pixels.js and
// render.js. Those modules have no DOM and are tested in Node
// (tests/unit/web/tool-map/). The contract with the studio is docs/studio-tools.md.

import { createEditor, TOOLS } from './map/editor.js'
import { MAP_W, MAP_H, SCREEN_TILES_W, SCREEN_TILES_H, singleBrush, brushFromSheet, sheetBlockOf, brushToText, brushFromText, usedBounds, clampPosition } from './map/ops.js'
import { createView, resizeView, withUnit, panBy, zoomAt, stepZoom, centerOn, scrollIntoView, tileAt, fitZoom, visibleTiles, ZOOM_LEVELS, TILE } from './map/view.js'
import { sheetToRgba, spriteColors, minimapRgba, parseColor } from './map/pixels.js'
import { drawMapView, drawSheet, drawBrush, drawMinimap } from './map/render.js'
import { describeCell, describeRect, describeBrush, hex2 } from './map/status.js'
import { PREFS_KEY, sanitizePrefs, prefsFrom } from './map/prefs.js'

const SAVE_DELAY_MS = 400
/** The side column's narrowest width: the sprite picker at one CSS pixel per sheet pixel, plus padding. */
const SIDE_MIN = 184

/**
 * @param {HTMLElement} el
 * @param {{ workspace: any, runtime: any, ui: any, app: any }} ctx
 */
export function mount(el, ctx) {
  const { workspace, ui } = ctx
  const { h } = ui
  const store = ui.storage(PREFS_KEY)
  const prefs = sanitizePrefs(store.get(null))

  /** @type {(() => void)[]} */
  const cleanups = []
  const listen = (target, type, fn, options) => {
    target.addEventListener(type, fn, options)
    cleanups.push(() => target.removeEventListener(type, fn, options))
  }
  const bind = (scope, chord, fn, options) => cleanups.push(ui.keys.bind(scope, chord, fn, options))

  // ── State ─────────────────────────────────────────────────────────────────────
  const overlays = { grid: prefs.grid, screens: prefs.screens, flagBit: prefs.flagBit }
  let active = false
  let committing = false
  let dpr = 1
  let view = createView({ zoom: prefs.zoom })
  /** The cell under the pointer, or null. @type {{ x: number, y: number, inside: boolean } | null} */
  let hover = null
  /** The keyboard cursor: where Enter applies the tool. */
  const cursor = { x: 0, y: 0, shown: false }
  let spaceHeld = false
  let overView = false
  /** @type {{ id: number, x: number, y: number, view: any } | null} */
  let pan = null
  /** @type {number | null} */
  let painting = null
  /** @type {{ col: number, row: number } | null} */
  let sheetHover = null
  /** @type {{ id: number, col: number, row: number } | null} */
  let sheetDrag = null
  let minimapDrag = null
  let saveTimer = 0
  let frame = 0
  const need = { view: true, sheet: true, brush: true, minimap: true, mini: true, status: true, chrome: true, pictures: true }

  const editor = createEditor({
    getMap: () => workspace.cart.map,
    commit: (label, map, { merge }) => {
      committing = true
      try {
        return workspace.edit('map', label, (cart) => cart.map.set(map), { merge })
      } catch (error) {
        console.error('Lantern map tool:', error)
        ui.toast(`The map could not be changed: ${error.message}`, 'error')
        return false
      } finally {
        committing = false
      }
    },
    onChange: (what) => {
      if (what === 'map') schedule('view', 'minimap', 'status', 'chrome')
      else if (what === 'selection') schedule('view', 'status', 'chrome')
      else if (what === 'tool') schedule('view', 'status', 'chrome')
      else if (what === 'brush') schedule('view', 'sheet', 'brush', 'status')
      else if (what === 'clipboard') schedule('chrome')
      saveSoon()
    },
  })
  const startBrush = brushFromText(prefs.brush)
  if (startBrush) editor.setBrush(startBrush)
  const startClip = prefs.clipboard ? brushFromText(prefs.clipboard) : null
  if (startClip) editor.setClipboard(startClip)
  editor.setTool(/** @type {any} */ (prefs.tool))

  // ── Pictures made from the cart ───────────────────────────────────────────────
  const palette = ui.PALETTE_HEX.map((hex) => parseColor(hex))
  const sheetImage = offscreen(128, 128) // transparent where the cart is (colour 0)
  const sheetSolid = offscreen(128, 128) // every pixel shown, for the picker
  const miniImage = offscreen(MAP_W, MAP_H)
  let colors = new Uint8Array(256 * 4)
  const sheetRgba = new Uint8ClampedArray(128 * 128 * 4)
  const miniRgba = new Uint8ClampedArray(MAP_W * MAP_H * 4)

  function rebuildPictures() {
    const sprites = workspace.cart.sprites
    sheetToRgba(sprites, palette, 0, sheetRgba)
    sheetImage.ctx.putImageData(new ImageData(sheetRgba, 128, 128), 0, 0)
    sheetToRgba(sprites, palette, -1, sheetRgba)
    sheetSolid.ctx.putImageData(new ImageData(sheetRgba, 128, 128), 0, 0)
    colors = spriteColors(sprites, palette, 0, colors)
  }

  // ── The page ──────────────────────────────────────────────────────────────────
  const toolSeg = ui.segmented({
    label: 'Map tool',
    hideLabel: true,
    iconOnly: true,
    size: 'sm',
    value: editor.tool,
    items: TOOLS.map((t) => ({ id: t.id, label: t.label, icon: t.icon, shortcut: t.shortcut })),
    onChange: (id) => editor.setTool(id),
  })
  const copyBtn = ui.iconButton({ icon: 'copy', label: 'Copy selection', shortcut: 'mod+c', size: 'sm', onClick: () => doCopy() })
  const cutBtn = ui.iconButton({ icon: 'move', label: 'Cut selection', shortcut: 'mod+x', size: 'sm', onClick: () => doCut() })
  const pasteBtn = ui.iconButton({ icon: 'paste', label: 'Paste tiles', shortcut: 'mod+v', size: 'sm', onClick: () => doPaste() })
  const clearBtn = ui.iconButton({ icon: 'trash', label: 'Empty selection', shortcut: 'delete', size: 'sm', onClick: () => editor.clearSelection() })
  const zoomOutBtn = ui.iconButton({ icon: 'zoom-out', label: 'Zoom out', shortcut: '-', size: 'sm', onClick: () => setZoom(stepZoom(view.zoom, -1)) })
  const zoomInBtn = ui.iconButton({ icon: 'zoom-in', label: 'Zoom in', shortcut: '=', size: 'sm', onClick: () => setZoom(stepZoom(view.zoom, 1)) })
  const zoomText = h('span.map-zoom.lt-mono', { 'aria-live': 'polite' })
  const fitBtn = ui.iconButton({ icon: 'map', label: 'Zoom out to fit the map', shortcut: '0', size: 'sm', onClick: () => fitAll() })
  const gridToggle = ui.toggle({ label: 'Grid', checked: overlays.grid, onChange: (on) => setOverlay('grid', on) })
  const screensToggle = ui.toggle({ label: 'Screens', checked: overlays.screens, onChange: (on) => setOverlay('screens', on) })
  const flagSelect = ui.select({
    label: 'Flag overlay',
    hideLabel: true,
    value: overlays.flagBit,
    options: [{ value: -1, label: 'Flags: off' }, ...Array.from({ length: 8 }, (_, bit) => ({ value: bit, label: `Flag ${bit}` }))],
    onChange: (bit) => setOverlay('flagBit', Number(bit)),
  })
  ui.tooltip(flagSelect.el, 'Tint the tiles whose sprite has this flag bit')

  const toolbar = ui.toolbar(
    { label: 'Map tools', wrap: true, strip: true, class: 'map-toolbar' },
    toolSeg.el,
    ui.separator(),
    copyBtn,
    cutBtn,
    pasteBtn,
    clearBtn,
    ui.separator(),
    zoomOutBtn,
    zoomText,
    zoomInBtn,
    fitBtn,
    ui.spacer(),
    h('span.map-switches', null, gridToggle.el, screensToggle.el),
    h('span.map-flagpick', null, ui.icon('flag', { scale: 1 }), flagSelect.el)
  )

  const mapCanvas = /** @type {HTMLCanvasElement} */ (
    h('canvas.map-canvas', {
      tabIndex: 0,
      role: 'application',
      'aria-roledescription': 'tile map',
      'aria-label': `Tile map, ${MAP_W} by ${MAP_H} cells. Arrow keys move the cursor, Enter uses the tool, Space and drag pans.`,
    })
  )
  const mapCtx = /** @type {CanvasRenderingContext2D} */ (mapCanvas.getContext('2d', { alpha: false }))
  const emptyHint = h('p.map-hint', { hidden: true }, 'This map is empty. Pick a sprite on the right, then paint here with the stamp.')
  const viewPane = h('div.map-view', null, mapCanvas, emptyHint)

  const sheetCanvas = /** @type {HTMLCanvasElement} */ (
    h('canvas.map-sheet', {
      tabIndex: 0,
      role: 'application',
      'aria-roledescription': 'sprite sheet',
      'aria-label': 'Sprite picker. Click a sprite to paint with it, drag for a bigger brush. Arrow keys move, Shift and arrows resize.',
    })
  )
  const sheetCtx = /** @type {CanvasRenderingContext2D} */ (sheetCanvas.getContext('2d', { alpha: false }))
  const sheetReadout = h('p.map-readout.lt-mono', null, ' ')
  const editSpriteBtn = ui.iconButton({ icon: 'sprites', label: 'Edit this sprite in the Sprites tool', size: 'sm', onClick: () => editSprite() })

  const brushCanvas = /** @type {HTMLCanvasElement} */ (h('canvas.map-brush', { role: 'img', 'aria-label': 'The brush' }))
  const brushCtx = /** @type {CanvasRenderingContext2D} */ (brushCanvas.getContext('2d', { alpha: false }))
  const brushText = h('p.map-brush-text')
  const eraseBtn = ui.iconButton({ icon: 'eraser', label: 'Erase: paint with the empty tile', shortcut: 'e', size: 'sm', onClick: () => editor.pickBrush(singleBrush(0)) })
  const brushRow = h('div.map-brush-row', null, h('div.map-brush-well', null, brushCanvas), h('div.map-brush-words', null, h('span.map-brush-label', null, 'Brush'), brushText), eraseBtn)
  const sheetPanel = ui.panel({
    title: 'Sprites',
    icon: 'sprites',
    actions: [editSpriteBtn],
    body: [h('div.map-sheet-host', null, sheetCanvas), sheetReadout],
    footer: brushRow,
    class: 'map-panel',
  })

  const miniCanvas = /** @type {HTMLCanvasElement} */ (
    h('canvas.map-mini', { tabIndex: 0, role: 'application', 'aria-roledescription': 'minimap', 'aria-label': 'Minimap. Click to go there; arrow keys move one screen.' })
  )
  const miniCtx = /** @type {CanvasRenderingContext2D} */ (miniCanvas.getContext('2d', { alpha: false }))
  const miniPanel = ui.panel({ title: 'Minimap', icon: 'map', body: h('div.map-mini-host', null, miniCanvas), class: 'map-panel' })

  const side = h('div.map-side.lt-scroll', null, sheetPanel.el, miniPanel.el)
  const body = ui.split({ first: viewPane, second: side, fixed: 'second', size: 300, min: SIDE_MIN, max: 440, storageKey: 'lantern.split.map.side', label: 'Resize the map and the side panels' })

  const statusCell = h('span.map-status__cell.lt-mono')
  const statusSel = h('span.map-status__sel.lt-mono')
  const statusHint = h('span.map-status__hint')
  const status = h('div.map-status', { role: 'status', 'aria-live': 'off' }, statusCell, statusSel, statusHint)

  const root = h('div.map-tool', { dataset: { tool: editor.tool } }, toolbar, body.el, status)
  el.append(root)

  const paints = readPaints(root, palette)

  // ── Drawing ───────────────────────────────────────────────────────────────────
  function schedule(...parts) {
    for (const part of parts) need[part] = true
    if (!frame && active) frame = requestAnimationFrame(render)
  }

  function render() {
    frame = 0
    if (!active) return
    if (need.pictures) {
      need.pictures = false
      rebuildPictures()
      need.view = need.sheet = need.brush = need.minimap = true
    }
    if (need.minimap) {
      need.minimap = false
      minimapRgba(editor.map, colors, palette[0], miniRgba)
      miniImage.ctx.putImageData(new ImageData(miniRgba, MAP_W, MAP_H), 0, 0)
      emptyHint.hidden = usedBounds(workspace.cart.map) !== null
      if (!emptyHint.hidden) {
        emptyHint.textContent = workspace.cart.sprites.some((b) => b !== 0)
          ? 'This map is empty. Pick a sprite on the right, then paint here with the stamp.'
          : 'This cart has no sprites yet. Draw some in the Sprites tab, then paint them here.'
      }
      need.mini = true
    }
    if (need.view) {
      need.view = false
      drawView()
      need.mini = true
    }
    if (need.mini) {
      need.mini = false
      if (miniCanvas.width > 0) drawMinimap(miniCtx, miniImage.canvas, miniScale, unitOf(), view, paints)
    }
    if (need.sheet) {
      need.sheet = false
      drawPicker()
    }
    if (need.brush) {
      need.brush = false
      drawBrushPanel()
    }
    if (need.status) {
      need.status = false
      drawStatus()
    }
    if (need.chrome) {
      need.chrome = false
      drawChrome()
    }
  }

  function drawView() {
    if (mapCanvas.width === 0) return
    const g = editor.gesture
    let ghost = null
    const keyboard = cursor.shown && !hover && document.activeElement === mapCanvas
    const aim = hover?.inside ? hover : keyboard ? cursor : null
    if (!g && aim && !pan && !spaceHeld) {
      const rect = editor.brushRectAt(aim.x, aim.y)
      if (rect) ghost = { rect, brush: editor.tool === 'fill' ? { w: 1, h: 1, tiles: editor.brush.tiles.subarray(0, 1) } : editor.brush }
    } else if (g?.kind === 'stamp' && hover?.inside) {
      const rect = editor.brushRectAt(hover.x, hover.y)
      if (rect) ghost = { rect, brush: editor.brush }
    }
    drawMapView(mapCtx, {
      view,
      map: editor.map,
      flags: workspace.cart.flags,
      sheet: sheetImage.canvas,
      paints,
      grid: overlays.grid,
      screens: overlays.screens,
      flagBit: overlays.flagBit,
      selection: g?.kind === 'pick' ? null : editor.selection,
      dragRect: g && (g.kind === 'rect' || g.kind === 'pick') ? g.rect : null,
      ghost,
      cursor: keyboard && !ghost ? cursor : null,
    })
    // Where the map is, for anyone who needs to point at a cell (the run-scripts do).
    const cssPer = mapCanvas.clientWidth / mapCanvas.width || 1
    mapCanvas.dataset.originX = String(-view.x * cssPer)
    mapCanvas.dataset.originY = String(-view.y * cssPer)
    mapCanvas.dataset.tile = String(TILE * view.scale * cssPer)
    const cells = visibleTiles(view)
    mapCanvas.dataset.visible = `${cells.x0},${cells.y0},${cells.x1},${cells.y1}`
  }

  let sheetScale = 2
  let miniScale = 2

  function drawPicker() {
    if (sheetCanvas.width === 0) return
    const block = sheetBlockOf(editor.brush)
    drawSheet(sheetCtx, { sheet: sheetSolid.canvas, scale: sheetScale, unit: unitOf(), paints, block, hover: sheetHover })
    if (sheetHover) {
      const n = sheetHover.row * 16 + sheetHover.col
      sheetReadout.textContent = `Sprite ${n} · flags ${hex2(workspace.cart.flags[n])}${n === 0 ? ' · the empty tile' : ''}`
    } else {
      sheetReadout.textContent = 'Click a sprite to paint with it; drag for a block'
    }
  }

  function drawBrushPanel() {
    const brush = editor.brush
    const box = 40 * dpr
    const size = Math.max(1, Math.floor(box / Math.max(brush.w, brush.h, 1)))
    const width = brush.w * size
    const height = brush.h * size
    if (brushCanvas.width !== width || brushCanvas.height !== height) {
      brushCanvas.width = width
      brushCanvas.height = height
    }
    brushCanvas.style.width = `${width / dpr}px`
    brushCanvas.style.height = `${height / dpr}px`
    drawBrush(brushCtx, brush, sheetImage.canvas, size, paints.mapBg)
    const words = describeBrush(brush)
    brushText.textContent = words
    brushCanvas.setAttribute('aria-label', `The brush: ${words}`)
    root.dataset.brush = brushToText(brush)
    ui.setPressed(eraseBtn, brush.w === 1 && brush.h === 1 && brush.tiles[0] === 0)
  }

  function drawStatus() {
    const at = hover ?? (cursor.shown && document.activeElement === mapCanvas ? { ...cursor, inside: true } : null)
    const cell = describeCell(editor.map, workspace.cart.flags, at ? at.x : null, at ? at.y : null)
    statusCell.textContent = cell.text
    statusCell.classList.toggle('is-idle', !cell.inside)
    const sel = editor.gesture?.rect ?? editor.selection
    statusSel.textContent = sel ? `${editor.gesture?.kind === 'pick' ? 'pick' : 'selection'} ${describeRect(sel)}` : ''
    statusSel.hidden = !sel
    const tool = TOOLS.find((t) => t.id === editor.tool)
    statusHint.textContent = tool ? tool.hint : ''
  }

  function drawChrome() {
    toolSeg.set(editor.tool)
    root.dataset.tool = editor.tool
    root.dataset.zoom = String(view.zoom)
    const sel = editor.selection
    root.dataset.selection = sel ? `${sel.x},${sel.y},${sel.w},${sel.h}` : ''
    copyBtn.disabled = !sel
    cutBtn.disabled = !sel
    clearBtn.disabled = !sel
    pasteBtn.disabled = !editor.clipboard
    zoomOutBtn.disabled = view.zoom === ZOOM_LEVELS[0]
    zoomInBtn.disabled = view.zoom === ZOOM_LEVELS[ZOOM_LEVELS.length - 1]
    zoomText.textContent = `${view.zoom}×`
    zoomText.setAttribute('aria-label', `Zoom ${view.zoom} times`)
    root.classList.toggle('is-pan-ready', spaceHeld || pan !== null)
    root.classList.toggle('is-panning', pan !== null)
  }

  // ── Sizes ─────────────────────────────────────────────────────────────────────
  const unitOf = () => Math.max(1, Math.round(dpr))

  function measure() {
    dpr = Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1
    // In a narrow tool area the side column gives way to the map (at most 42 % of the
    // width) without forgetting the size the user chose; see the report on split().
    const total = root.clientWidth
    if (total > 0) {
      const sidePx = Math.max(SIDE_MIN, Math.min(body.size, Math.round(total * 0.42)))
      if (body.el.style.getPropertyValue('--split-size') !== `${sidePx}px`) body.el.style.setProperty('--split-size', `${sidePx}px`)
    }
    const w = viewPane.clientWidth
    const hgt = viewPane.clientHeight
    if (w > 0 && hgt > 0) {
      const bw = Math.round(w * dpr)
      const bh = Math.round(hgt * dpr)
      if (mapCanvas.width !== bw || mapCanvas.height !== bh) {
        mapCanvas.width = bw
        mapCanvas.height = bh
        need.view = true
      }
      const firstSize = view.width === 0
      view = resizeView(withUnit(view, unitOf()), bw, bh)
      if (firstSize) view = createView({ width: bw, height: bh, zoom: view.zoom, unit: unitOf(), x: prefs.left * view.scale, y: prefs.top * view.scale })
    }
    const sideWidth = sheetPanel.body.clientWidth - 2 * parseFloat(getComputedStyle(sheetPanel.body).paddingLeft || '0')
    if (sideWidth > 0) {
      sheetScale = Math.max(1, Math.min(4 * unitOf(), Math.floor((sideWidth * dpr) / 128)))
      sizeCanvas(sheetCanvas, 128 * sheetScale, 128 * sheetScale)
      miniScale = Math.max(1, Math.min(3 * unitOf(), Math.floor((sideWidth * dpr) / MAP_W)))
      sizeCanvas(miniCanvas, MAP_W * miniScale, MAP_H * miniScale)
    }
    schedule('view', 'sheet', 'brush', 'minimap', 'chrome')
    if (active) render() // a resized canvas is blank until drawn: draw now, not next frame
  }

  function sizeCanvas(canvas, width, height) {
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    canvas.style.width = `${width / dpr}px`
    canvas.style.height = `${height / dpr}px`
  }

  const observer = new ResizeObserver(() => measure())
  observer.observe(viewPane)
  observer.observe(side)
  cleanups.push(() => observer.disconnect())

  // A move to a display of another density changes no CSS size, so the observer
  // stays quiet: watch the resolution itself, re-armed for each new density.
  let densityQuery = null
  const onDensity = () => {
    measure()
    watchDensity()
  }
  function watchDensity() {
    densityQuery?.removeEventListener('change', onDensity)
    densityQuery = window.matchMedia?.(`(resolution: ${window.devicePixelRatio || 1}dppx)`) ?? null
    densityQuery?.addEventListener('change', onDensity)
  }
  watchDensity()
  cleanups.push(() => densityQuery?.removeEventListener('change', onDensity))
  // Not every browser reports that query's change (headless Chrome's emulation does
  // not), so a window resize with a new density counts too.
  listen(window, 'resize', () => {
    if ((window.devicePixelRatio || 1) !== dpr) onDensity()
  })

  // ── View changes ──────────────────────────────────────────────────────────────
  function setView(next) {
    if (next === view) return
    view = next
    schedule('view', 'chrome')
    saveSoon()
  }

  function setZoom(level, vx, vy) {
    setView(zoomAt(view, level, vx, vy))
  }

  /** As much of the map as fits: all of it, centred, when it can; else from the top-left corner. */
  function fitAll() {
    const zoomed = zoomAt(view, fitZoom(view))
    setView(createView({ width: zoomed.width, height: zoomed.height, zoom: zoomed.zoom, unit: zoomed.unit, x: 0, y: 0 }))
  }

  function setOverlay(name, value) {
    overlays[name] = value
    schedule('view')
    saveSoon()
  }

  /** The view pixel under a pointer event. */
  function viewPoint(event) {
    const rect = mapCanvas.getBoundingClientRect()
    return { vx: ((event.clientX - rect.left) * mapCanvas.width) / (rect.width || 1), vy: ((event.clientY - rect.top) * mapCanvas.height) / (rect.height || 1) }
  }

  function cellOf(event) {
    const { vx, vy } = viewPoint(event)
    return tileAt(view, vx, vy)
  }

  // ── Map pointer ───────────────────────────────────────────────────────────────
  listen(mapCanvas, 'pointerdown', (event) => {
    mapCanvas.focus({ preventScroll: true })
    cursor.shown = false
    if (event.button === 1 || (event.button === 0 && spaceHeld)) {
      event.preventDefault()
      pan = { id: event.pointerId, x: event.clientX, y: event.clientY, view }
      mapCanvas.setPointerCapture(event.pointerId)
      schedule('view', 'chrome')
      return
    }
    if (event.button !== 0 && event.button !== 2) return
    if (painting !== null) return
    event.preventDefault()
    const cell = cellOf(event)
    hover = cell
    const kind = editor.pointerDown(cell.x, cell.y, { secondary: event.button === 2, alt: event.altKey })
    if (kind) {
      painting = event.pointerId
      mapCanvas.setPointerCapture(event.pointerId)
    }
    schedule('view', 'status')
  })

  listen(mapCanvas, 'pointermove', (event) => {
    if (pan && event.pointerId === pan.id) {
      // From where the drag began, so fractional pointer steps do not add up to drift.
      const ratio = mapCanvas.width / (mapCanvas.getBoundingClientRect().width || 1)
      setView(panBy(pan.view, -(event.clientX - pan.x) * ratio, -(event.clientY - pan.y) * ratio))
      return
    }
    const cell = cellOf(event)
    const moved = !hover || hover.x !== cell.x || hover.y !== cell.y
    hover = cell
    if (painting === event.pointerId) {
      editor.pointerMove(cell.x, cell.y)
      if (moved) schedule('view', 'status')
    } else if (moved) {
      schedule('view', 'status')
    }
  })

  const endPointer = (event, cancelled) => {
    if (pan && event.pointerId === pan.id) {
      pan = null
      schedule('view', 'chrome')
      saveSoon()
      return
    }
    if (painting !== event.pointerId) return
    painting = null
    if (cancelled) editor.cancel()
    else editor.pointerUp()
    schedule('view', 'status', 'chrome')
  }
  listen(mapCanvas, 'pointerup', (event) => endPointer(event, false))
  listen(mapCanvas, 'pointercancel', (event) => endPointer(event, true))
  listen(mapCanvas, 'pointerenter', () => {
    overView = true
  })
  listen(mapCanvas, 'pointerleave', () => {
    overView = false
    if (painting === null) {
      hover = null
      schedule('view', 'status')
    }
  })
  listen(mapCanvas, 'contextmenu', (event) => event.preventDefault())
  listen(mapCanvas, 'auxclick', (event) => event.preventDefault())

  let wheelZoom = 0
  listen(
    mapCanvas,
    'wheel',
    (event) => {
      event.preventDefault()
      const step = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1
      if (event.ctrlKey || event.metaKey) {
        // A pinch or Ctrl+wheel: one zoom level per notch, however fine the deltas come.
        wheelZoom += event.deltaY * step
        if (Math.abs(wheelZoom) >= 40) {
          const { vx, vy } = viewPoint(event)
          setZoom(stepZoom(view.zoom, wheelZoom < 0 ? 1 : -1), vx, vy)
          wheelZoom = 0
        }
        return
      }
      let dx = event.deltaX * step
      let dy = event.deltaY * step
      if (event.shiftKey && dx === 0) {
        dx = dy
        dy = 0
      }
      setView(panBy(view, dx * dpr, dy * dpr))
      const cell = cellOf(event)
      hover = cell
      if (painting !== null) editor.pointerMove(cell.x, cell.y)
      schedule('status')
    },
    { passive: false }
  )

  // Space held over the map: drag to pan.
  listen(root, 'keydown', (event) => {
    if (event.key !== ' ' || ui.isTypingTarget(event.target)) return
    if (!(overView || event.target === mapCanvas)) return
    event.preventDefault()
    if (!spaceHeld) {
      spaceHeld = true
      schedule('view', 'chrome')
    }
  })
  listen(root, 'keyup', (event) => {
    if (event.key !== ' ' || !spaceHeld) return
    event.preventDefault()
    spaceHeld = false
    schedule('view', 'chrome')
  })
  listen(window, 'blur', () => {
    spaceHeld = false
    schedule('chrome')
  })

  listen(mapCanvas, 'focus', () => {
    if (painting === null && !pan) {
      cursor.shown = true
      schedule('view', 'status')
    }
  })
  listen(mapCanvas, 'blur', () => schedule('view', 'status'))

  // Keys on the map itself: the cursor and the tool.
  const arrow = (dx, dy, fast) => () => {
    if (editor.tool === 'select' && editor.selection) {
      editor.nudge(dx, dy)
      const s = editor.selection
      if (s) setView(scrollIntoView(view, s.x, s.y, s.w, s.h))
      return
    }
    const by = fast ? 8 : 1
    cursor.x = Math.max(0, Math.min(MAP_W - 1, cursor.x + dx * by))
    cursor.y = Math.max(0, Math.min(MAP_H - 1, cursor.y + dy * by))
    cursor.shown = true
    hover = null
    setView(scrollIntoView(view, cursor.x, cursor.y))
    schedule('view', 'status')
  }
  for (const [key, dx, dy] of [['left', -1, 0], ['right', 1, 0], ['up', 0, -1], ['down', 0, 1]]) {
    bind(mapCanvas, key, arrow(dx, dy, false), { repeat: true })
    bind(mapCanvas, `shift+${key}`, arrow(dx, dy, true), { repeat: true })
  }
  bind(mapCanvas, 'enter', () => {
    cursor.shown = true
    if (editor.pointerDown(cursor.x, cursor.y)) editor.pointerUp()
    schedule('view', 'status', 'chrome')
  })

  // ── Keys anywhere in the tool ─────────────────────────────────────────────────
  for (const t of TOOLS) bind(root, t.shortcut, () => editor.setTool(t.id))
  bind(root, 'e', () => editor.pickBrush(singleBrush(0)))
  bind(root, 'g', () => {
    gridToggle.set(!overlays.grid)
    setOverlay('grid', !overlays.grid)
  })
  bind(root, '-', () => setZoom(stepZoom(view.zoom, -1)))
  bind(root, '=', () => setZoom(stepZoom(view.zoom, 1)))
  bind(root, 'plus', () => setZoom(stepZoom(view.zoom, 1)))
  bind(root, '0', () => fitAll())
  bind(root, 'mod+c', () => doCopy())
  bind(root, 'mod+x', () => doCut())
  bind(root, 'mod+v', () => doPaste())
  bind(root, 'mod+a', () => editor.selectAll())
  bind(root, 'delete', () => (editor.selection ? editor.clearSelection() : false))
  bind(root, 'backspace', () => (editor.selection ? editor.clearSelection() : false))
  bind(root, 'escape', () => {
    if (editor.busy) {
      painting = null
      return editor.cancel()
    }
    if (editor.selection) return editor.select(null)
    return false
  })
  // Undo with the button still down takes back the stroke in progress (nothing of it is
  // in the cart yet), not the step before it as well.
  bind(root, 'mod+z', () => {
    if (!editor.busy) return false
    painting = null
    editor.cancel()
  })
  bind(root, 'mod+shift+z', () => (editor.busy ? undefined : false))

  function doCopy() {
    const copied = editor.copy()
    if (!copied) {
      ui.toast('Select some tiles first (the select tool, S).')
      return
    }
    ui.toast(`Copied ${copied.w} × ${copied.h} tiles`)
    // Also offer them to other programs as map text; the clipboard may be refused.
    try {
      navigator.clipboard?.writeText(brushToText(copied)).catch(() => {})
    } catch {
      // ignore: the tool's own clipboard has them
    }
  }

  function doCut() {
    const cut = editor.cut()
    if (cut) ui.toast(`Cut ${cut.w} × ${cut.h} tiles`)
  }

  function doPaste() {
    if (!editor.clipboard) {
      ui.toast('Nothing to paste yet: copy a selection first.')
      return
    }
    // Where it goes: the cell under the pointer, else where the selection is, else
    // the keyboard cursor, else the top-left of what is in view.
    let where
    if (hover?.inside) where = hover
    else if (editor.selection) where = editor.selection
    else if (cursor.shown && document.activeElement === mapCanvas) where = cursor
    else {
      const cells = visibleTiles(view)
      where = clampPosition(cells.x0, cells.y0, editor.clipboard.w, editor.clipboard.h)
    }
    const at = editor.paste(where.x, where.y)
    if (at) setView(scrollIntoView(view, at.x, at.y, at.w, at.h))
  }

  function editSprite() {
    const sprite = editor.brush.tiles[0]
    Promise.resolve(ctx.app.reveal?.('sprites', { sprite })).then((shown) => {
      if (shown === false) ui.toast(`Open the Sprites tab to edit sprite ${sprite}.`)
    })
  }

  // ── Sprite picker ─────────────────────────────────────────────────────────────
  function sheetCell(event) {
    const rect = sheetCanvas.getBoundingClientRect()
    const col = Math.floor(((event.clientX - rect.left) / (rect.width || 1)) * 16)
    const row = Math.floor(((event.clientY - rect.top) / (rect.height || 1)) * 16)
    return { col: Math.max(0, Math.min(15, col)), row: Math.max(0, Math.min(15, row)) }
  }
  listen(sheetCanvas, 'pointerdown', (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    sheetCanvas.focus({ preventScroll: true })
    const c = sheetCell(event)
    sheetDrag = { id: event.pointerId, ...c }
    sheetCanvas.setPointerCapture(event.pointerId)
    editor.pickBrush(brushFromSheet(c.col, c.row))
  })
  listen(sheetCanvas, 'pointermove', (event) => {
    const c = sheetCell(event)
    if (sheetDrag && event.pointerId === sheetDrag.id) {
      const next = brushFromSheet(sheetDrag.col, sheetDrag.row, c.col, c.row)
      const now = sheetBlockOf(editor.brush)
      if (!now || now.col !== Math.min(sheetDrag.col, c.col) || now.row !== Math.min(sheetDrag.row, c.row) || now.w !== next.w || now.h !== next.h) editor.setBrush(next)
    }
    if (!sheetHover || sheetHover.col !== c.col || sheetHover.row !== c.row) {
      sheetHover = c
      schedule('sheet')
    }
  })
  const endSheet = (event) => {
    if (sheetDrag && event.pointerId === sheetDrag.id) sheetDrag = null
  }
  listen(sheetCanvas, 'pointerup', endSheet)
  listen(sheetCanvas, 'pointercancel', endSheet)
  listen(sheetCanvas, 'pointerleave', () => {
    sheetHover = null
    schedule('sheet')
  })
  listen(sheetCanvas, 'dblclick', () => editSprite())

  const sheetKey = (dx, dy, grow) => () => {
    const b = sheetBlockOf(editor.brush) ?? { col: editor.brush.tiles[0] & 15, row: editor.brush.tiles[0] >> 4, w: 1, h: 1 }
    if (grow) {
      const w = Math.max(1, Math.min(16 - b.col, b.w + dx))
      const hh = Math.max(1, Math.min(16 - b.row, b.h + dy))
      editor.pickBrush(brushFromSheet(b.col, b.row, b.col + w - 1, b.row + hh - 1))
    } else {
      const col = Math.max(0, Math.min(15, b.col + dx))
      const row = Math.max(0, Math.min(15, b.row + dy))
      editor.pickBrush(brushFromSheet(col, row))
    }
  }
  for (const [key, dx, dy] of [['left', -1, 0], ['right', 1, 0], ['up', 0, -1], ['down', 0, 1]]) {
    bind(sheetCanvas, key, sheetKey(dx, dy, false), { repeat: true })
    bind(sheetCanvas, `shift+${key}`, sheetKey(dx, dy, true), { repeat: true })
  }
  bind(sheetCanvas, 'enter', () => mapCanvas.focus())

  // ── Minimap ───────────────────────────────────────────────────────────────────
  const miniGo = (event) => {
    const rect = miniCanvas.getBoundingClientRect()
    const x = ((event.clientX - rect.left) / (rect.width || 1)) * MAP_W
    const y = ((event.clientY - rect.top) / (rect.height || 1)) * MAP_H
    setView(centerOn(view, x - 0.5, y - 0.5, 1, 1, { inside: true }))
  }
  listen(miniCanvas, 'pointerdown', (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    miniCanvas.focus({ preventScroll: true })
    minimapDrag = event.pointerId
    miniCanvas.setPointerCapture(event.pointerId)
    miniGo(event)
  })
  listen(miniCanvas, 'pointermove', (event) => {
    if (minimapDrag === event.pointerId) miniGo(event)
  })
  listen(miniCanvas, 'pointerup', () => {
    minimapDrag = null
  })
  listen(miniCanvas, 'pointercancel', () => {
    minimapDrag = null
  })
  for (const [key, dx, dy] of [['left', -1, 0], ['right', 1, 0], ['up', 0, -1], ['down', 0, 1]]) {
    bind(miniCanvas, key, () => setView(panBy(view, dx * SCREEN_TILES_W * TILE * view.scale, dy * SCREEN_TILES_H * TILE * view.scale)), { repeat: true })
  }

  // ── The workspace ─────────────────────────────────────────────────────────────
  listen(workspace, 'change', (event) => {
    const section = event.detail?.section
    if (section === 'map') {
      if (!committing) editor.mapChangedOutside({ kind: event.detail?.kind })
      schedule('view', 'minimap', 'status')
    } else if (section === 'sprites') {
      schedule('pictures', 'minimap', 'status')
    } else if (section === 'flags') {
      schedule('view', 'sheet', 'status')
    }
  })
  listen(workspace, 'load', () => {
    painting = null
    editor.mapChangedOutside({ newCart: true })
    schedule('pictures', 'status', 'chrome')
  })

  // ── Remembering settings ──────────────────────────────────────────────────────
  function saveSoon() {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(saveNow, SAVE_DELAY_MS)
  }
  function saveNow() {
    clearTimeout(saveTimer)
    saveTimer = 0
    if (view.width > 0) store.set(prefsFrom(editor, view, overlays))
  }

  measure()

  return {
    activate() {
      active = true
      measure()
      schedule('pictures', 'status', 'chrome')
      render()
    },
    deactivate() {
      // A stroke still under the button when the tool goes away is kept, as the
      // Sprites tool keeps its: what the user saw painted is what the cart gets.
      if (editor.busy) editor.pointerUp()
      painting = null
      pan = null
      spaceHeld = false
      hover = null
      active = false
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      saveNow()
    },
    /** @param {{ x?: number, y?: number }} [target] */
    reveal(target) {
      const x = Number(target?.x)
      const y = Number(target?.y)
      if (Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < MAP_W && y < MAP_H) {
        cursor.x = x
        cursor.y = y
        cursor.shown = true
        setView(centerOn(view, x, y))
      }
      mapCanvas.focus({ preventScroll: true })
      schedule('view', 'status')
    },
    unmount() {
      if (editor.busy) editor.pointerUp()
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      active = false
      if (saveTimer) saveNow()
      for (const off of cleanups.splice(0).reverse()) off()
      root.remove()
    },
  }
}

/** A canvas that is never shown, for pictures drawn once and copied many times. */
function offscreen(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'))
  return { canvas, ctx }
}

/**
 * The colours the canvases are painted with, from the design tokens.
 * @param {Element} root
 * @param {number[][]} palette  the cart's colours
 * @returns {import('./map/render.js').Paints}
 */
function readPaints(root, palette) {
  const style = getComputedStyle(root)
  const token = (name, fallback) => parseColor(style.getPropertyValue(name), fallback)
  const rgba = (rgb, alpha) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`
  const css = (rgb) => rgba(rgb, 1)
  const night = palette[0]
  return {
    offMap: css(token('--bg-well', [8, 7, 18])),
    mapBg: css(night),
    edge: css(token('--line-strong', palette[2])),
    grid: rgba(token('--c-dusk', palette[2]), 0.5),
    screen: rgba(token('--c-lavender', palette[3]), 0.9),
    label: css(token('--text', palette[5])),
    labelBg: rgba(night, 0.8),
    accent: css(token('--accent', palette[6])),
    ink: css(night),
    paper: css(token('--c-paper', palette[5])),
    flagOn: rgba(token('--c-sky', palette[14]), 0.5),
    flagOff: rgba(night, 0.6),
    font: style.getPropertyValue('--font-mono').trim() || 'monospace',
  }
}
