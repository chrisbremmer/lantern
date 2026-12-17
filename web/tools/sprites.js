// The Sprites tool (docs/spec/08-web.md §6): the 128 × 128 sheet, a zoomed editor for a
// 1×1, 2×2 or 4×4 block of sprites, drawing tools, flips and turns, copy and paste,
// the palette, the eight flag bits and live previews.
//
// Pixel logic lives in DOM-free modules under web/tools/sprites/ (sheet.js, raster.js,
// model.js, edits.js, fit.js) with unit tests in tests/unit/web/tool-sprites/. This file
// is the DOM glue. Every change to the cart is one workspace edit, so one stroke is one
// undo step.

import { DEFAULT_PALETTE } from '../../src/spec/memory.js'
import { PixelModel, TOOLS, isTool } from './sprites/model.js'
import { blockFor, spritesInBlock, animationFrames, pixelsToText, textToPixels, BLOCK_SIZES } from './sprites/sheet.js'
import { grid } from './sprites/raster.js'
import { readBlock, writeBlock, setFlagBit, describeBlock } from './sprites/edits.js'
import { readPrefs } from './sprites/prefs.js'
import { editorView } from './sprites/editor-view.js'
import { sheetView } from './sprites/sheet-view.js'
import { tiledPreview, animationPreview } from './sprites/previews.js'
import { watchRatio } from './sprites/ratio.js'

const PREFS_KEY = 'lantern.tool.sprites'
const SIZE_SHORTCUTS = { 1: '1', 2: '2', 4: '4' }

/** Shortcuts other than the tools', for the tooltips and the keys dialog. */
const ACTIONS = Object.freeze([
  { keys: 'x', what: 'Swap primary and secondary colour' },
  { keys: 'alt+click', what: 'Pick a colour with any tool' },
  { keys: 'h', what: 'Flip horizontally' },
  { keys: 'v', what: 'Flip vertically' },
  { keys: 't', what: 'Rotate clockwise' },
  { keys: 'shift+t', what: 'Rotate anticlockwise' },
  { keys: 'shift+left', what: 'Shift pixels left (wrapping round); also right, up, down' },
  { keys: 'mod+c', what: 'Copy the selection or the block (also as text)' },
  { keys: 'mod+x', what: 'Cut' },
  { keys: 'mod+v', what: 'Paste as a floating selection' },
  { keys: 'mod+a', what: 'Select the whole block' },
  { keys: 'delete', what: 'Clear the selection or the block' },
  { keys: 'enter', what: 'Drop the floating selection' },
  { keys: 'escape', what: 'Cancel the floating selection, or select nothing' },
  { keys: '[', what: 'Previous sprite' },
  { keys: ']', what: 'Next sprite' },
  { keys: '1', what: 'Edit 1 × 1 sprite (2 for 2 × 2, 4 for 4 × 4)' },
  { keys: 'g', what: 'Pixel grid on or off' },
  { keys: 'left', what: 'In the sheet: pick the next sprite that way. In the editor: move the cursor' },
  { keys: 'space', what: 'In the editor: use the tool at the cursor' },
])

/**
 * @param {HTMLElement} el
 * @param {{ workspace: any, runtime: any, ui: any, app: any }} ctx
 */
export function mount(el, ctx) {
  const { workspace, ui } = ctx
  const { h } = ui
  const store = ui.storage(PREFS_KEY)
  const prefs = readPrefs(store.get({}))
  const colors = ui.PALETTE_HEX.slice()
  const rgb = DEFAULT_PALETTE.map((c) => [c[0], c[1], c[2]])

  /** Everything to undo in unmount(). */
  const cleanups = []
  const listen = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts)
    cleanups.push(() => target.removeEventListener(type, fn, opts))
  }

  let block = blockFor(prefs.sprite, prefs.size)
  const model = new PixelModel(readBlock(workspace, block))
  model.keyColor = prefs.key >= 0 ? prefs.key : 0
  let active = false
  let stale = false
  let selfEdit = false
  /** @type {{ grid: import('./sprites/raster.js').Grid, text: string } | null} */
  let clip = null
  let hoverPixel = { x: -1, y: -1, inside: false }
  let hoverSprite = -1
  /** @type {any} */
  let pendingPaste = null
  let altPick = false

  const savePrefs = () => store.set({ ...prefs })

  // ── commits ─────────────────────────────────────────────────────────────
  function commit(c) {
    if (!c) return false
    selfEdit = true
    try {
      return writeBlock(workspace, block, c.grid, c.label)
    } catch (error) {
      ui.toast(`The sprite could not be changed: ${error.message}`, 'error')
      model.setBase(readBlock(workspace, block))
      return false
    } finally {
      selfEdit = false
    }
  }

  // ── toolbar ─────────────────────────────────────────────────────────────
  const sizeSeg = ui.segmented({
    label: 'Block size',
    hideLabel: true,
    size: 'sm',
    value: String(prefs.size),
    items: BLOCK_SIZES.map((s) => ({ id: String(s), label: `${s} × ${s}`, shortcut: SIZE_SHORTCUTS[s] })),
    onChange: (id) => setSize(Number(id)),
  })
  for (const s of BLOCK_SIZES) {
    const item = sizeSeg.item(String(s))
    item?.setAttribute('aria-label', `Edit ${s} × ${s} sprite${s > 1 ? 's' : ''}`)
  }

  const btn = (icon, label, shortcut, onClick, extra = {}) => ui.iconButton({ icon, label, shortcut, onClick, size: 'sm', ...extra })
  const transformButtons = [
    btn('flip-h', 'Flip horizontally', 'h', () => transform('flip-h')),
    btn('flip-v', 'Flip vertically', 'v', () => transform('flip-v')),
    btn('rotate', 'Rotate clockwise', 't', () => transform('rotate')),
    btn('rotate-ccw', 'Rotate anticlockwise', 'shift+t', () => transform('rotate-ccw')),
  ]
  const shiftButtons = [
    btn('arrow-left', 'Shift pixels left', 'shift+left', () => transform('shift', { dx: -1 })),
    btn('arrow-right', 'Shift pixels right', 'shift+right', () => transform('shift', { dx: 1 })),
    btn('arrow-up', 'Shift pixels up', 'shift+up', () => transform('shift', { dy: -1 })),
    btn('arrow-down', 'Shift pixels down', 'shift+down', () => transform('shift', { dy: 1 })),
  ]
  const copyButton = btn('copy', 'Copy', 'mod+c', () => copyNow(true))
  const pasteButton = btn('paste', 'Paste', 'mod+v', () => pasteFromButton())
  const clearButton = btn('trash', 'Clear the selection or the block', 'delete', () => eraseNow())
  const dropButton = ui.button({ label: 'Drop', icon: 'check', size: 'sm', shortcut: 'enter', onClick: () => dropFloat() })
  const cancelButton = ui.button({ label: 'Cancel', icon: 'close', size: 'sm', kind: 'ghost', shortcut: 'escape', onClick: () => cancelFloat() })
  const floatGroup = h('span.sprites-float', { hidden: true }, dropButton, cancelButton)
  const gridToggle = ui.toggle({
    label: 'Grid',
    checked: prefs.grid,
    onChange: (on) => {
      prefs.grid = on
      savePrefs()
      editor.draw()
    },
  })
  ui.tooltip(gridToggle.el, 'Pixel grid', { shortcut: 'g' })
  const keysButton = btn('keyboard', 'Keyboard shortcuts', undefined, () => showKeys())

  const keySelect = ui.select({
    label: 'Transparent',
    inline: true,
    class: 'sprites-key',
    value: prefs.key,
    options: [{ value: -1, label: 'None' }, ...colors.map((_, i) => ({ value: i, label: `${i} ${ui.COLOR_LABELS[i]}` }))],
    onChange: (v) => {
      prefs.key = Number(v)
      model.keyColor = prefs.key >= 0 ? prefs.key : 0
      savePrefs()
      markKey()
      redrawAll()
    },
  })
  ui.tooltip(keySelect.el, 'The colour a game draws as see-through (KEY register; 0 unless the game calls key()). The eraser paints it.')
  const bar = ui.toolbar(
    { label: 'Sprite editing', wrap: true, strip: true, class: 'sprites-bar' },
    sizeSeg.el,
    ui.separator(),
    ...transformButtons,
    ui.separator(),
    ...shiftButtons,
    ui.separator(),
    copyButton,
    pasteButton,
    clearButton,
    ui.spacer(),
    keySelect.el,
    gridToggle.el
  )

  // ── tool box ────────────────────────────────────────────────────────────
  const toolSeg = ui.segmented({
    label: 'Drawing tool',
    hideLabel: true,
    vertical: true,
    iconOnly: true,
    value: prefs.tool,
    items: TOOLS.map((t) => ({ id: t.id, label: t.label, icon: t.icon, shortcut: t.shortcut })),
    onChange: (id) => setTool(id),
  })
  toolSeg.item('ellipse-fill')?.classList.add('sprites-tool--filled')

  // ── editing canvas ──────────────────────────────────────────────────────
  const editor = editorView({
    model: () => model,
    colors: () => colors,
    options: () => ({ grid: prefs.grid, key: prefs.key, showKey: prefs.key >= 0 }),
    onDown: (e, x, y) => {
      const secondary = e.button === 2
      altPick = e.altKey
      const tool = e.altKey ? 'picker' : prefs.tool
      const r = model.down(x, y, { tool, color: secondary ? prefs.secondary : prefs.primary, shift: e.shiftKey })
      if (r.commit) commit(r.commit)
      if (r.pick !== undefined) setColor(secondary ? 'secondary' : 'primary', r.pick)
      afterChange()
    },
    onMove: (e, x, y) => {
      if (model.move(x, y, { shift: e.shiftKey })) editor.draw()
    },
    onUp: () => {
      const c = model.up()
      commit(c)
      altPick = false
      afterChange()
    },
    onHover: (x, y, inside) => {
      hoverPixel = { x, y, inside }
      updateStatus()
    },
    cursorFor: () => {
      if (altPick || prefs.tool === 'picker') return 'copy'
      if (prefs.tool === 'select') {
        const r = model.selectionRect()
        if (r && hoverPixel.inside && hoverPixel.x >= r.x && hoverPixel.y >= r.y && hoverPixel.x < r.x + r.w && hoverPixel.y < r.y + r.h) return 'move'
      }
      return 'crosshair'
    },
  })

  // ── palette ─────────────────────────────────────────────────────────────
  const swatches = ui.swatchGrid({
    primary: prefs.primary,
    secondary: prefs.secondary,
    columns: 2,
    label: 'Palette: click for the primary colour (left button), right-click for the secondary (right button)',
    onChange: ({ primary, secondary }) => {
      prefs.primary = primary
      prefs.secondary = secondary ?? prefs.secondary
      savePrefs()
      updateColorReadout()
    },
  })
  const keyMark = h('span.sprites-keymark', { 'aria-hidden': 'true' })
  const primaryChip = h('span.sprites-chip')
  const secondaryChip = h('span.sprites-chip')
  const primaryText = h('span.lt-mono')
  const secondaryText = h('span.lt-mono')
  const colorReadout = h(
    'div.sprites-colors',
    null,
    h('div.sprites-colors__row', { title: 'Left button' }, primaryChip, h('span.sprites-colors__what', null, 'L'), primaryText),
    h('div.sprites-colors__row', { title: 'Right button' }, secondaryChip, h('span.sprites-colors__what', null, 'R'), secondaryText)
  )

  const statusText = h('span.sprites-status__text')
  const statusHint = h('span.sprites-status__hint', { 'aria-live': 'polite' })
  const status = h('div.sprites-status', null, statusText, statusHint, h('span.lt-spacer'), floatGroup, keysButton)

  const toolbox = h('div.sprites-toolbox', null, toolSeg.el, h('div.sprites-toolbox__palette', null, swatches.el, colorReadout))
  const editArea = h('div.sprites-edit', null, toolbox, editor.el, h('div.sprites-edit__foot', null, status))

  // ── side: sheet, flags, previews ────────────────────────────────────────
  const sheet = sheetView({
    sheet: () => workspace.cart.sprites,
    rgb: () => rgb,
    state: () => ({ sprite: prefs.sprite, size: prefs.size, numbers: prefs.numbers, frames: animationFrames(prefs.sprite, prefs.animCount, prefs.size) }),
    onPick: (n) => selectSprite(n),
    onHover: (n) => {
      hoverSprite = n
      updateSheetFoot()
    },
    onFit: () => updateSheetFoot(),
  })
  const numbersToggle = ui.toggle({
    label: 'Numbers',
    checked: prefs.numbers,
    onChange: (on) => {
      prefs.numbers = on
      savePrefs()
      sheet.draw()
      updateSheetFoot()
    },
  })
  const sheetFoot = h('span.sprites-sheet__foot')
  const sheetPanel = ui.panel({ title: 'Sheet', icon: 'sprites', actions: [numbersToggle.el], body: sheet.el, footer: sheetFoot, class: 'sprites-panel' })

  const flagButtons = Array.from({ length: 8 }, (_, bit) =>
    ui.button({
      label: String(bit),
      size: 'sm',
      pressed: false,
      class: 'sprites-flag',
      title: `Flag ${bit} (value ${1 << bit})`,
      onClick: () => {
        const on = (workspace.cart.flags[prefs.sprite] >> bit) & 1
        try {
          setFlagBit(workspace, prefs.sprite, bit, !on)
        } catch (error) {
          ui.toast(`The flag could not be changed: ${error.message}`, 'error')
        }
      },
    })
  )
  const flagValue = h('span.sprites-flags__value.lt-mono')
  const flagsTitle = h('span.sprites-flags__title')
  const flagsPanel = ui.panel({
    title: 'Flags',
    icon: 'flag',
    body: h('div.sprites-flags', null, h('div.sprites-flags__bits', { role: 'group', 'aria-label': 'Flag bits' }, flagButtons), h('div.sprites-flags__info', null, flagsTitle, flagValue)),
    class: 'sprites-panel',
  })

  const tiled = tiledPreview()
  const anim = animationPreview()
  const playButton = ui.iconButton({ icon: 'play', label: 'Play the animation', size: 'sm', kind: 'default', onClick: () => setPlaying(true) })
  const pauseButton = ui.iconButton({ icon: 'pause', label: 'Pause the animation', size: 'sm', kind: 'default', onClick: () => setPlaying(false) })
  playButton.hidden = prefs.animPlay
  pauseButton.hidden = !prefs.animPlay
  const countStepper = ui.stepper({
    label: 'Frames',
    inline: true,
    min: 1,
    max: 16,
    value: prefs.animCount,
    onChange: (v) => {
      prefs.animCount = v
      savePrefs()
      animFrame = -1
      sheet.draw()
      drawAnimation(true)
    },
  })
  const speedStepper = ui.stepper({
    label: 'Ticks per frame',
    inline: true,
    min: 1,
    max: 60,
    value: prefs.animSpeed,
    onChange: (v) => {
      prefs.animSpeed = v
      savePrefs()
    },
  })
  ui.tooltip(speedStepper.el, 'How long each frame stays up, in 1/60 s ticks: lower is faster')
  const animCaption = h('span.sprites-anim__caption')
  const previewPanel = ui.panel({
    title: 'Preview',
    icon: 'eye',
    body: h(
      'div.sprites-previews',
      null,
      h('figure.sprites-preview', null, h('div.sprites-preview__well', null, tiled.el), h('figcaption.sprites-preview__caption', null, 'Tiled 3 × 3')),
      h('figure.sprites-preview', null, h('div.sprites-preview__well', null, anim.el), h('figcaption', null, animCaption)),
      h('div.sprites-anim', null, h('div.lt-row', null, playButton, pauseButton, countStepper.el), speedStepper.el)
    ),
    class: 'sprites-panel',
  })

  const side = ui.scrollArea({ class: 'sprites-side' }, h('div.sprites-side__inner', null, sheetPanel.el, flagsPanel.el, previewPanel.el))

  const root = h('div.sprites', null, bar)
  el.appendChild(root)

  // Wide: the sheet panel at the side. Narrow (a small window, or the preview dragged
  // wide): the sheet panels below the editor, so the canvas keeps a usable size.
  const NARROW = 680
  /** @type {{ el: HTMLElement, size: number, setSize(px: number): void } | null} */
  let main = null
  let layout = ''
  function arrange() {
    const width = root.clientWidth
    if (!(width > 0)) return
    const want = width < NARROW ? 'stacked' : 'side'
    if (want !== layout) {
      layout = want
      const next =
        want === 'side'
          ? ui.split({ first: editArea, second: side, fixed: 'second', size: 340, min: 240, max: 620, storageKey: 'lantern.split.sprites.side', label: 'Resize the sheet panel' })
          : ui.split({ first: editArea, second: side, direction: 'column', fixed: 'second', size: 240, min: 140, max: 640, storageKey: 'lantern.split.sprites.below', label: 'Resize the sheet panel' })
      if (main) main.el.replaceWith(next.el)
      else root.appendChild(next.el)
      main = next
      root.dataset.layout = want
    }
  }
  const rootObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => arrange()) : null
  rootObserver?.observe(root)
  cleanups.push(() => rootObserver?.disconnect())
  arrange()

  // ── actions ─────────────────────────────────────────────────────────────
  function setTool(id) {
    if (!isTool(id)) return
    if (model.busy) return
    if (id !== 'select' && model.float) commit(model.dropFloat())
    prefs.tool = id
    toolSeg.set(id)
    savePrefs()
    afterChange()
  }

  function setColor(which, c) {
    prefs[which] = c
    swatches.set(which === 'primary' ? { primary: c } : { secondary: c })
    savePrefs()
    updateColorReadout()
  }

  function setSize(size) {
    if (!BLOCK_SIZES.includes(size) || model.busy) return
    commit(model.dropFloat())
    prefs.size = size
    sizeSeg.set(String(size))
    rebase(true)
  }

  function selectSprite(n) {
    if (model.busy) return
    commit(model.dropFloat())
    prefs.sprite = ((n % 256) + 256) % 256
    rebase(true)
  }

  /** Re-read the block from the cart (after a selection change, a load or an outside edit). */
  function rebase(newPlace) {
    block = blockFor(prefs.sprite, prefs.size)
    model.setBase(readBlock(workspace, block))
    if (newPlace) {
      model.marquee = null
      savePrefs()
    }
    animFrame = -1
    redrawAll()
  }

  function transform(op, args) {
    if (model.busy) return
    commit(model.transform(op, args))
    afterChange()
  }

  function copyNow(toSystem) {
    const { grid: g, whole } = model.copy()
    const text = pixelsToText(g.data, g.w, g.h, whole ? block.first : undefined)
    clip = { grid: g, text }
    const what = whole ? describeBlock(block) : `${g.w} × ${g.h} pixels`
    if (toSystem) {
      ui.copyText(text).then((ok) => ui.toast(ok ? `Copied ${what}` : `Copied ${what} (inside Lantern only; the clipboard was refused)`, ok ? 'ok' : 'info'))
    } else {
      ui.toast(`Copied ${what}`, 'ok')
    }
    return text
  }

  function pasteGrid(g) {
    if (model.busy) return
    commit(model.paste(g))
    if (prefs.tool !== 'select') {
      prefs.tool = 'select'
      toolSeg.set('select')
      savePrefs()
    }
    afterChange()
    editor.canvas.focus({ preventScroll: true })
  }

  function pasteInternal() {
    if (!clip) {
      ui.toast('Nothing to paste yet: copy some pixels first.', 'info')
      return
    }
    pasteGrid(clip.grid)
  }

  async function pasteFromButton() {
    if (clip) {
      pasteInternal()
      return
    }
    try {
      const text = await navigator.clipboard.readText()
      const parsed = textToPixels(text)
      if (parsed.ok) {
        pasteGrid(grid(parsed.w, parsed.h, parsed.pixels))
        return
      }
    } catch {
      // Reading the clipboard was refused; say what does work.
    }
    ui.toast(`Nothing to paste yet: copy some pixels first, or paste sprite text with ${ui.keys.format('mod+v')}.`, 'info')
  }

  function eraseNow() {
    if (model.busy) return
    commit(model.erase())
    afterChange()
  }

  function dropFloat() {
    if (!model.float) return false
    commit(model.dropFloat())
    afterChange()
    return true
  }

  function cancelFloat() {
    if (!model.cancelFloat()) return false
    afterChange()
    return true
  }

  async function showKeys() {
    const row = (keysText, what) => h('tr', null, h('td', null, keysText.includes('click') ? h('span.lt-mono', null, keysText.replace('alt', ui.keys.mac ? '⌥' : 'Alt').replace('+', ' + ')) : ui.kbd(keysText)), h('td', null, what))
    const body = h(
      'div.sprites-keys',
      null,
      h('table.lt-table', null, h('tbody', null, TOOLS.map((t) => row(t.shortcut, t.label)), ACTIONS.map((a) => row(a.keys, a.what))))
    )
    await ui.dialog({ title: 'Sprite editor keys', icon: 'keyboard', body, actions: [{ label: 'Close', kind: 'primary', value: 'close' }] })
  }

  // ── drawing the panels ──────────────────────────────────────────────────
  function afterChange() {
    floatGroup.hidden = !model.float
    editor.draw()
    updateStatus()
  }

  function redrawAll() {
    if (!active) {
      stale = true
      return
    }
    stale = false
    editor.draw()
    sheet.draw()
    tiled.draw(workspace.cart.sprites, block, rgb, prefs.key)
    drawAnimation(true)
    updateFlags()
    updateStatus()
    updateSheetFoot()
    updateColorReadout()
    floatGroup.hidden = !model.float
  }

  function updateFlags() {
    const v = workspace.cart.flags[prefs.sprite]
    flagButtons.forEach((b, bit) => ui.setPressed(b, ((v >> bit) & 1) === 1))
    flagsTitle.textContent = `Sprite ${prefs.sprite}`
    flagValue.textContent = `Byte ${v.toString(16).padStart(2, '0')} hex = ${v}`
  }

  function updateColorReadout() {
    primaryChip.style.setProperty('--chip', colors[prefs.primary])
    secondaryChip.style.setProperty('--chip', colors[prefs.secondary])
    primaryText.textContent = String(prefs.primary)
    secondaryText.textContent = String(prefs.secondary)
    primaryChip.parentElement?.setAttribute('aria-label', `Primary colour (left button): ${prefs.primary} ${ui.COLOR_LABELS[prefs.primary]}`)
    secondaryChip.parentElement?.setAttribute('aria-label', `Secondary colour (right button): ${prefs.secondary} ${ui.COLOR_LABELS[prefs.secondary]}`)
  }

  function markKey() {
    keyMark.remove()
    if (prefs.key < 0) return
    swatches.el.querySelector(`.lt-swatch[data-index="${prefs.key}"]`)?.appendChild(keyMark)
  }

  function updateStatus() {
    const list = spritesInBlock(block)
    const where = list.length === 1 ? `Sprite ${list[0]}` : `Sprites ${list[0]}–${list[list.length - 1]} (${prefs.size} × ${prefs.size})`
    let text = where
    if (hoverPixel.inside) {
      const c = model.colorAt(hoverPixel.x, hoverPixel.y)
      const sx = block.x + hoverPixel.x
      const sy = block.y + hoverPixel.y
      text += ` · x ${hoverPixel.x}, y ${hoverPixel.y} (sheet ${sx}, ${sy}) · colour ${c} ${ui.COLOR_LABELS[c] ?? ''}`
    }
    statusText.textContent = text
    const sel = model.selectionRect()
    statusHint.textContent = model.float
      ? `${model.float.grid.w} × ${model.float.grid.h} floating`
      : sel
        ? `Selected ${sel.w} × ${sel.h}`
        : ''
    statusHint.title = model.float
      ? 'Drag inside it to move it. Enter drops it, Escape cancels.'
      : sel
        ? `Drag inside it to move the pixels. ${ui.keys.format('mod+c')} copies them.`
        : ''
    root.dataset.tool = prefs.tool
    root.dataset.floating = String(Boolean(model.float))
    const toolLabel = TOOLS.find((t) => t.id === prefs.tool)?.label ?? prefs.tool
    editor.canvas.setAttribute('aria-label', `${where}, ${block.w} × ${block.h} pixels. Tool: ${toolLabel}. Arrow keys move the cursor, Space uses the tool.`)
    sheet.canvas.setAttribute('aria-label', `Sprite sheet, sprite ${prefs.sprite} selected. Arrow keys pick another sprite.`)
  }

  function updateSheetFoot() {
    const n = hoverSprite >= 0 ? hoverSprite : prefs.sprite
    const f = workspace.cart.flags[n]
    const parts = [`${hoverSprite >= 0 ? 'Sprite' : 'Selected'} ${n}`, `column ${n % 16}, row ${n >> 4}`, `flags ${f.toString(16).padStart(2, '0')}`]
    sheetFoot.textContent = parts.join(' · ')
    const fits = sheet.numbersFit()
    numbersToggle.input.disabled = !fits
    numbersToggle.el.title = fits ? '' : 'Widen the panel to show numbers'
  }

  // ── animation ───────────────────────────────────────────────────────────
  let animRaf = 0
  let animStart = 0
  let animFrame = -1

  function drawAnimation(force) {
    const frames = animationFrames(prefs.sprite, prefs.animCount, prefs.size)
    const elapsed = prefs.animPlay && animStart ? performance.now() - animStart : 0
    const tick = Math.floor((elapsed * 60) / 1000)
    const index = Math.floor(tick / prefs.animSpeed) % frames.length
    if (!force && index === animFrame) return
    animFrame = index
    anim.draw(workspace.cart.sprites, blockFor(frames[index], prefs.size), rgb, prefs.key)
    animCaption.textContent = `Frame ${index + 1} of ${frames.length}: sprite ${frames[index]}`
  }

  function loop() {
    animRaf = 0
    if (!active || !prefs.animPlay) return
    drawAnimation(false)
    animRaf = requestAnimationFrame(loop)
  }

  function startAnimation() {
    if (animRaf || !active || !prefs.animPlay) return
    animStart = performance.now()
    animFrame = -1
    animRaf = requestAnimationFrame(loop)
  }

  function stopAnimation() {
    if (animRaf) cancelAnimationFrame(animRaf)
    animRaf = 0
  }

  function setPlaying(on) {
    prefs.animPlay = on
    savePrefs()
    const hadFocus = document.activeElement === playButton || document.activeElement === pauseButton
    playButton.hidden = on
    pauseButton.hidden = !on
    if (hadFocus) (on ? pauseButton : playButton).focus()
    if (on) startAnimation()
    else {
      stopAnimation()
      animStart = 0
      drawAnimation(true)
    }
  }

  // ── workspace events ────────────────────────────────────────────────────
  listen(workspace, 'change', (e) => {
    const section = e.detail?.section
    if (section === 'sprites') {
      if (!selfEdit) {
        // An undo, a redo or another tool changed the sheet under us.
        model.cancelGesture()
        model.cancelFloat()
        editor.release()
      }
      model.setBase(readBlock(workspace, block))
      redrawAll()
    } else if (section === 'flags') {
      if (active) {
        updateFlags()
        updateSheetFoot()
      } else stale = true
    }
  })
  listen(workspace, 'load', () => {
    model.cancelGesture()
    model.cancelFloat()
    model.marquee = null
    editor.release()
    rebase(false)
  })

  // ── clipboard events (real copy/paste where the page is allowed them) ───
  const mine = () => {
    const focused = document.activeElement
    return root.contains(focused) && !ui.isTypingTarget(focused) && !root.hidden
  }
  listen(document, 'copy', (e) => {
    if (!mine() || !clip) return
    e.clipboardData?.setData('text/plain', clip.text)
    e.preventDefault()
  })
  listen(document, 'cut', (e) => {
    if (!mine() || !clip) return
    e.clipboardData?.setData('text/plain', clip.text)
    e.preventDefault()
  })
  listen(document, 'paste', (e) => {
    if (!mine()) return
    clearTimeout(pendingPaste)
    pendingPaste = null
    e.preventDefault()
    const text = e.clipboardData?.getData('text/plain') ?? ''
    const parsed = textToPixels(text)
    if (parsed.ok && (!clip || text !== clip.text)) pasteGrid(grid(parsed.w, parsed.h, parsed.pixels))
    else if (clip) pasteInternal()
    else ui.toast(parsed.ok ? 'Nothing to paste.' : `That text is not pixels: ${parsed.error}`, 'error')
  })

  // ── keys ────────────────────────────────────────────────────────────────
  const bind = (scope, chord, fn, opts) => cleanups.push(ui.keys.bind(scope, chord, fn, opts))
  const notTyping = (fn) => (e) => (ui.isTypingTarget(e.target) ? false : fn(e))
  for (const t of TOOLS) bind(root, t.shortcut, () => setTool(t.id))
  bind(root, 'x', () => {
    swatches.swap()
    prefs.primary = swatches.primary
    prefs.secondary = swatches.secondary ?? prefs.secondary
    savePrefs()
    updateColorReadout()
  })
  bind(root, 'h', () => transform('flip-h'))
  bind(root, 'v', () => transform('flip-v'))
  bind(root, 't', () => transform('rotate'))
  bind(root, 'shift+t', () => transform('rotate-ccw'))
  bind(root, 'shift+left', () => transform('shift', { dx: -1 }), { repeat: true })
  bind(root, 'shift+right', () => transform('shift', { dx: 1 }), { repeat: true })
  bind(root, 'shift+up', () => transform('shift', { dy: -1 }), { repeat: true })
  bind(root, 'shift+down', () => transform('shift', { dy: 1 }), { repeat: true })
  for (const s of BLOCK_SIZES) bind(root, SIZE_SHORTCUTS[s], () => setSize(s))
  bind(root, '[', () => selectSprite(prefs.sprite - 1), { repeat: true })
  bind(root, ']', () => selectSprite(prefs.sprite + 1), { repeat: true })
  bind(root, 'g', () => {
    prefs.grid = !prefs.grid
    gridToggle.set(prefs.grid)
    savePrefs()
    editor.draw()
  })
  // Copy and paste let the browser's own copy/paste events run too (they carry text to
  // the system clipboard); without them the internal clipboard still works.
  bind(root, 'mod+c', notTyping(() => {
    copyNow(false)
    return false
  }))
  bind(root, 'mod+x', notTyping(() => {
    copyNow(false)
    eraseNow()
    return false
  }))
  bind(root, 'mod+v', notTyping(() => {
    clearTimeout(pendingPaste)
    pendingPaste = setTimeout(() => {
      pendingPaste = null
      pasteInternal()
    }, 0)
    return false
  }))
  bind(root, 'mod+a', notTyping(() => {
    commit(model.selectAll())
    afterChange()
  }))
  bind(root, 'delete', () => eraseNow())
  bind(root, 'backspace', () => eraseNow())
  bind(root, 'enter', () => (dropFloat() ? undefined : false))
  bind(root, 'escape', () => {
    if (model.busy) {
      model.cancelGesture()
      editor.release()
      afterChange()
      return
    }
    if (cancelFloat()) return
    if (model.marquee) {
      model.marquee = null
      afterChange()
      return
    }
    return false
  })
  // Undo while pixels float takes the floating selection back first; undo with the
  // button still down takes back the stroke in progress (not yet in the cart) only.
  bind(
    root,
    'mod+z',
    () => {
      if (model.busy) {
        model.cancelGesture()
        editor.release()
        afterChange()
        return
      }
      return model.float ? (cancelFloat(), undefined) : false
    },
    { whileTyping: false }
  )
  bind(root, 'mod+shift+z', () => (model.busy ? undefined : false))
  // Floating pixels are only on screen, not in the cart. Before anything outside the
  // tool can read or rewind the cart (Run, Save, the top bar's Undo, the preview),
  // put them down, so what runs is what the editor shows and an outside Undo takes
  // back the move instead of discarding it together with the step before.
  bind(root, 'mod+enter', () => (dropFloat(), false), { whileTyping: true })
  bind(root, 'mod+s', () => (dropFloat(), false), { whileTyping: true })
  listen(
    document,
    'pointerdown',
    (e) => {
      if (model.float && !root.contains(/** @type {Node} */ (e.target))) dropFloat()
    },
    true
  )
  listen(root, 'focusout', (e) => {
    const next = /** @type {Node | null} */ (e.relatedTarget)
    if (model.float && next && !root.contains(next)) dropFloat()
  })

  // The editor's keyboard cursor and the sheet's arrow keys.
  const cursorKeys = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }
  for (const [key, [dx, dy]] of Object.entries(cursorKeys)) {
    bind(editor.canvas, key, () => editor.moveCursor(dx, dy), { repeat: true })
    bind(sheet.canvas, key, () => selectSprite(prefs.sprite + dx + dy * 16), { repeat: true })
  }
  bind(editor.canvas, 'space', () => {
    if (prefs.tool === 'select') return false
    const { x, y } = editor.cursor
    const r = model.down(x, y, { tool: prefs.tool, color: prefs.primary })
    if (r.commit) commit(r.commit)
    if (r.pick !== undefined) setColor('primary', r.pick)
    commit(model.up())
    afterChange()
  })
  bind(sheet.canvas, 'enter', () => editor.canvas.focus())

  cleanups.push(watchRatio(() => redrawAll()))
  markKey()
  updateColorReadout()

  return {
    activate() {
      active = true
      editor.refit()
      sheet.refit()
      redrawAll()
      startAnimation()
    },
    deactivate() {
      if (model.busy) {
        commit(model.up())
        editor.release()
      }
      commit(model.dropFloat())
      active = false
      stopAnimation()
      floatGroup.hidden = true
    },
    reveal(target) {
      const n = Number(target?.sprite)
      if (Number.isInteger(n) && n >= 0 && n < 256) selectSprite(n)
      sheet.canvas.scrollIntoView?.({ block: 'nearest' })
      editor.canvas.focus({ preventScroll: true })
    },
    unmount() {
      stopAnimation()
      clearTimeout(pendingPaste)
      if (model.busy) commit(model.up())
      commit(model.dropFloat())
      for (const off of cleanups.splice(0)) off()
      editor.destroy()
      sheet.destroy()
      tiled.destroy()
      anim.destroy()
      root.remove()
    },
    /** For tests: the state a run-script can check. */
    get debug() {
      return { prefs: { ...prefs }, block: { ...block }, floating: Boolean(model.float), marquee: model.marquee, stale, active }
    },
  }
}
