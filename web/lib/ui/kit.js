// The component gallery, at the hidden route #kit: every component and every icon in
// every state, for the people (and agents) who build and review the app. It is a view
// like any other: mount(el, ctx) → { unmount() }.

import * as ui from '../ui.js'
import { DEFAULT_PALETTE } from '../../../src/spec/memory.js'

const { h } = ui

const SEMANTIC_TOKENS = [
  ['--bg-well', 'wells: text boxes, meters'],
  ['--bg', 'the room'],
  ['--bg-bench', 'panels and bars'],
  ['--bg-raised', 'headers, menus'],
  ['--bg-control', 'things you press'],
  ['--bg-control-hover', 'pressed things, hovered'],
  ['--bg-selected', 'a selected row'],
  ['--line-soft', 'dividers'],
  ['--line', 'panel borders'],
  ['--line-strong', 'control borders'],
  ['--text', 'headings, values'],
  ['--text-body', 'running text'],
  ['--text-dim', 'secondary text'],
  ['--text-faint', 'disabled only'],
  ['--accent', 'selection, focus, primary'],
  ['--warn', 'warnings'],
  ['--danger', 'destructive, errors'],
  ['--ok', 'success'],
]

const TOOL_ITEMS = [
  { id: 'pencil', label: 'Pencil', icon: 'pencil', shortcut: 'b' },
  { id: 'eraser', label: 'Eraser', icon: 'eraser', shortcut: 'e' },
  { id: 'fill', label: 'Fill', icon: 'fill', shortcut: 'f' },
  { id: 'line', label: 'Line', icon: 'line', shortcut: 'l' },
  { id: 'rect', label: 'Rectangle', icon: 'rect', shortcut: 'r' },
  { id: 'ellipse', label: 'Ellipse', icon: 'ellipse', shortcut: 'o' },
  { id: 'select', label: 'Select', icon: 'select', shortcut: 's' },
  { id: 'picker', label: 'Pick colour', icon: 'picker', shortcut: 'i' },
  { id: 'stamp', label: 'Stamp', icon: 'stamp', disabled: true },
]

/** One gallery section: a heading in the console font, a note, and the samples. */
function section(id, title, note, ...children) {
  return h('section.kit-section', { id: `kit-${id}`, dataset: { kit: id } }, ui.heading(title, { level: 2, scale: 2 }), note && h('p.kit-note', null, note), children)
}

/** A labelled row of samples. */
function row(label, ...children) {
  return h('div.kit-row', null, h('div.kit-row__label', null, label), h('div.kit-row__items', null, children))
}

function colours() {
  const paints = DEFAULT_PALETTE.map((rgb, index) =>
    h(
      'div.kit-paint',
      null,
      h('span.kit-paint__chip', { style: { background: `var(--pal-${index})` } }),
      h('span.kit-paint__name', null, `${index} ${ui.COLOR_LABELS[index]}`),
      h('code.kit-paint__hex', null, ui.rgbToHex(rgb)),
      h('code.kit-paint__var', null, `--c-${ui.COLOR_NAMES[index]}`)
    )
  )
  const roles = SEMANTIC_TOKENS.map(([name, use]) =>
    h('div.kit-role', null, h('span.kit-role__chip', { style: { background: `var(${name})` } }), h('code', null, name), h('span.lt-dim', null, use))
  )
  return section(
    'colour',
    'Colour',
    'Lantern-16 is the whole paint box. Surfaces are night and plum and the steps between; text is paper and mist; lantern yellow is the only accent.',
    h('div.kit-paints', null, paints),
    h('div.kit-roles', null, roles)
  )
}

function type() {
  return section(
    'type',
    'Type',
    'Headings and the wordmark are drawn with the console font through pixelText. Everything else is the system UI font; code is the system monospace font.',
    row('wordmark()', ui.wordmark({ scale: 4 }), ui.wordmark({ scale: 2 })),
    row('pixelText scale 4', ui.pixelText('Glow Worm', { scale: 4 })),
    row('scale 3 · lantern', ui.pixelText('Press to start', { scale: 3, color: 'lantern' })),
    row('scale 2 (headings)', ui.pixelText('The quick brown fox jumps over 13 lazy dogs.', { scale: 2, wrap: isNarrow() ? 24 : undefined })),
    row('scale 1 (tiny labels)', ui.pixelText('CPU 42%  MEM 12 KB  0123456789  !?#$%&*+-/<=>@', { scale: 1, color: 'body', wrap: isNarrow() ? 48 : undefined })),
    row('shadow', ui.pixelText('GAME OVER', { scale: 3, color: 'paper', shadow: 'wine' })),
    row('body', h('p.kit-body', null, 'Body text is the system UI font at 14 px in mist. ', h('strong', null, 'Strong text is paper. '), h('span.lt-dim', null, 'Secondary text is dimmer. '), h('a', { href: '#kit' }, 'A link is lantern yellow.'))),
    row('code', h('code.kit-code', null, 'fn draw() { clear(1); sprite(1, 92, 60) }')),
    row('kbd()', ui.kbd('mod+z'), ui.kbd('mod+shift+z'), ui.kbd('mod+enter'), ui.kbd('escape'), ui.kbd('?'), ui.kbd('alt+left')),
    row('badge()', ui.badge('draft'), ui.badge('3', 'accent'), ui.badge('ok', 'ok'), ui.badge('slow', 'warn'), ui.badge('2 errors', 'error'))
  )
}

function icons() {
  const cells = ui.ICON_NAMES.map((name) => h('div.kit-icon', { dataset: { icon: name } }, ui.icon(name), h('span', null, name)))
  const aliases = Object.entries(ui.ICON_ALIASES).map(([alias, name]) => `${alias} → ${name}`)
  return section(
    'icons',
    'Icons',
    `${ui.ICON_NAMES.length} original pixel icons on a 12 × 12 grid, shown at two CSS pixels per cell. They take the text colour.`,
    h('div.kit-icons', null, cells),
    row('scale 1 / 2 / 3 / 4', ui.icon('lantern', { scale: 1 }), ui.icon('lantern', { scale: 2 }), ui.icon('lantern', { scale: 3 }), ui.icon('lantern', { scale: 4 })),
    row('colours', h('span.kit-tint', { style: { color: 'var(--accent)' } }, ui.icon('play')), h('span.kit-tint', { style: { color: 'var(--ok)' } }, ui.icon('check')), h('span.kit-tint', { style: { color: 'var(--warn)' } }, ui.icon('warning')), h('span.kit-tint', { style: { color: 'var(--danger)' } }, ui.icon('error')), h('span.kit-tint', { style: { color: 'var(--text-dim)' } }, ui.icon('info'))),
    row('aliases', h('p.kit-aliases', null, aliases.join(' · '))),
    row('unknown name', ui.icon('no-such-icon'))
  )
}

function buttons() {
  const pressed = ui.iconButton({ icon: 'grid', label: 'Grid', pressed: true, kind: 'default', onClick: () => ui.setPressed(pressed, pressed.getAttribute('aria-pressed') !== 'true') })
  const pressedGhost = ui.iconButton({ icon: 'eye', label: 'Flag overlay', pressed: false, onClick: () => ui.setPressed(pressedGhost, pressedGhost.getAttribute('aria-pressed') !== 'true') })
  return section(
    'buttons',
    'Buttons',
    'Key caps: they go down when pressed. One primary per group. Ghost for toolbars. Danger for anything that destroys work.',
    row('kinds', ui.button({ label: 'Default' }), ui.button({ label: 'Primary', kind: 'primary' }), ui.button({ label: 'Ghost', kind: 'ghost' }), ui.button({ label: 'Danger', kind: 'danger' })),
    row('with icons', ui.button({ label: 'Run', icon: 'play', kind: 'primary', shortcut: 'mod+enter', title: 'Run the cart' }), ui.button({ label: 'Export', icon: 'export' }), ui.button({ label: 'Import', icon: 'import', kind: 'ghost' }), ui.button({ label: 'Clear map', icon: 'trash', kind: 'danger' })),
    row('disabled', ui.button({ label: 'Default', disabled: true }), ui.button({ label: 'Primary', kind: 'primary', disabled: true }), ui.button({ label: 'Ghost', kind: 'ghost', icon: 'undo', disabled: true }), ui.button({ label: 'Danger', kind: 'danger', disabled: true })),
    row('sizes', ui.button({ label: 'Small', size: 'sm', icon: 'plus' }), ui.button({ label: 'Medium', icon: 'plus' }), ui.button({ label: 'Large', size: 'lg', icon: 'play', kind: 'primary' }), ui.button({ label: 'Large', size: 'lg' })),
    row('iconButton()', ui.iconButton({ icon: 'undo', label: 'Undo', shortcut: 'mod+z' }), ui.iconButton({ icon: 'redo', label: 'Redo', shortcut: 'mod+shift+z', disabled: true }), ui.iconButton({ icon: 'copy', label: 'Copy', kind: 'default' }), ui.iconButton({ icon: 'play', label: 'Run', kind: 'primary' }), ui.iconButton({ icon: 'trash', label: 'Delete', kind: 'danger' }), ui.iconButton({ icon: 'close', label: 'Close', size: 'sm' }), ui.iconButton({ icon: 'fullscreen', label: 'Full screen', size: 'lg' })),
    row('toggle buttons', pressed, pressedGhost, ui.button({ label: 'Loop', icon: 'loop', pressed: true })),
    row('links', ui.button({ label: 'Open in studio', icon: 'studio', href: '#kit' }), ui.button({ label: 'Play', icon: 'play', kind: 'primary', href: '#kit' }))
  )
}

function choosing() {
  const result = h('span.lt-dim', { id: 'kit-tabs-result' }, 'active: code')
  const tabs = ui.tabs({
    label: 'Studio tools',
    active: 'code',
    onChange: (id) => (result.textContent = `active: ${id}`),
    items: [
      { id: 'code', label: 'Code', icon: 'code' },
      { id: 'sprites', label: 'Sprites', icon: 'sprites' },
      { id: 'map', label: 'Map', icon: 'map' },
      { id: 'sound', label: 'Sound', icon: 'sound' },
      { id: 'debug', label: 'Debug', icon: 'debug' },
      { id: 'off', label: 'Disabled', disabled: true },
    ],
  })
  tabs.setBadge('code', 2, 'error')
  const plainTabs = ui.tabs({ label: 'Manual sections', items: [{ id: 'a', label: 'Quick start' }, { id: 'b', label: 'Tutorial' }, { id: 'c', label: 'Reference' }], active: 'b' })
  const compactTabs = ui.tabs({ label: 'Tools, compact', compact: true, active: 'map', items: [{ id: 'code', label: 'Code', icon: 'code' }, { id: 'sprites', label: 'Sprites', icon: 'sprites' }, { id: 'map', label: 'Map', icon: 'map' }] })
  const smallTabs = ui.tabs({ label: 'Sound areas, small', size: 'sm', active: 'patterns', items: [{ id: 'instruments', label: 'Instruments', icon: 'wave-triangle' }, { id: 'patterns', label: 'Patterns', icon: 'grid' }, { id: 'songs', label: 'Songs', icon: 'loop' }] })
  const smallPlainTabs = ui.tabs({ label: 'Inspector, small', size: 'sm', active: 'watch', items: [{ id: 'watch', label: 'Watch' }, { id: 'memory', label: 'Memory' }, { id: 'video', label: 'Video' }, { id: 'trace', label: 'Trace' }] })
  const verticalTabs = ui.tabs({ label: 'Pages', vertical: true, active: 'wick', items: [{ id: 'start', label: 'Quick start', icon: 'play' }, { id: 'wick', label: 'Wick', icon: 'code' }, { id: 'hardware', label: 'Hardware', icon: 'debug' }] })

  const tools = ui.segmented({ label: 'Drawing tool', hideLabel: true, iconOnly: true, value: 'pencil', items: TOOL_ITEMS })
  const toolBox = ui.segmented({ label: 'Tool box', hideLabel: true, iconOnly: true, vertical: true, value: 'fill', items: TOOL_ITEMS.slice(0, 5) })
  const brush = ui.segmented({ label: 'Selection', inline: true, value: '2', items: [{ id: '1', label: '1×1' }, { id: '2', label: '2×2' }, { id: '4', label: '4×4' }] })
  const mode = ui.segmented({ label: 'Mode', value: 'pattern', items: [{ id: 'pattern', label: 'Pattern', icon: 'grid' }, { id: 'song', label: 'Song', icon: 'sound' }] })
  const small = ui.segmented({ label: 'Zoom', hideLabel: true, size: 'sm', value: '2', items: [{ id: '1', label: '1×' }, { id: '2', label: '2×' }, { id: '4', label: '4×' }, { id: '8', label: '8×' }] })

  return section(
    'choosing',
    'Tabs and switches',
    'The lit lamp marks the current tab; a segment is a block of lantern yellow. Arrow keys move inside each group.',
    row('tabs()', h('div.kit-tabs', null, tabs.el), result),
    row('plain / compact', h('div.kit-tabs', null, plainTabs.el), h('div.kit-tabs', null, compactTabs.el)),
    row('size: sm', h('div.kit-tabs', null, smallTabs.el), h('div.kit-tabs', null, smallPlainTabs.el)),
    row('vertical', h('div.kit-tabs.kit-tabs--vertical', null, verticalTabs.el)),
    row('segmented() icons', tools.el, toolBox.el),
    row('with labels', brush.el, mode.el, small.el),
    row('toggle()', ui.toggle({ label: 'Grid', checked: true }).el, ui.toggle({ label: 'Screen bounds' }).el, ui.toggle({ label: 'Disabled', disabled: true }).el, ui.toggle({ label: 'Disabled on', checked: true, disabled: true }).el),
    row('checkbox()', ...['Solid', 'Hazard', 'Ladder', 'Water'].map((label, index) => ui.checkbox({ label, checked: index % 2 === 0 }).el), ui.checkbox({ label: 'Disabled', disabled: true }).el)
  )
}

function values() {
  const attack = ui.slider({ label: 'Attack', min: 0, max: 255, value: 8 })
  const volume = ui.slider({ label: 'Volume', inline: true, min: 0, max: 100, value: 70, format: (v) => `${v}%` })
  const sweep = ui.slider({ label: 'Sweep', min: -128, max: 127, value: -24, format: (v) => (v > 0 ? `+${v}` : String(v)) })
  const disabledSlider = ui.slider({ label: 'Disabled', value: 30, disabled: true })
  const speed = ui.stepper({ label: 'Speed', min: 1, max: 255, value: 6 })
  const pattern = ui.stepper({ label: 'Pattern', inline: true, min: 0, max: 47, value: 7, wrap: true, format: (n) => String(n).padStart(2, '0') })
  const sprite = ui.stepper({ label: 'Sprite', min: 0, max: 255, value: 255 })
  const hex = ui.stepper({ label: 'Flags (hex)', min: 0, max: 255, value: 0xa5, format: (n) => n.toString(16).toUpperCase().padStart(2, '0'), parse: (text) => parseInt(text, 16) })
  const wave = ui.select({ label: 'Wave', value: 2, options: [{ value: 0, label: 'Pulse 12.5%' }, { value: 1, label: 'Pulse 25%' }, { value: 2, label: 'Square' }, { value: 3, label: 'Triangle' }, { value: 4, label: 'Saw' }, { value: 5, label: 'Noise' }] })
  const song = ui.select({ label: 'Song', inline: true, options: ['Song 0', 'Song 1', 'Song 2'] })
  const disabledSelect = ui.select({ label: 'Disabled', options: ['Nothing here'], disabled: true })

  const title = ui.textField({ label: 'Title', value: 'Glow Worm', maxLength: 40 })
  const find = ui.textField({ label: 'Find', hideLabel: true, icon: 'search', placeholder: 'Find in code', type: 'search' })
  const bad = ui.textField({ label: 'Author', value: '', placeholder: 'Your name', hint: 'Shown on the cartridge label.' })
  bad.setError('A cart needs an author before it can go in the library.')
  const disabledText = ui.textField({ label: 'Disabled', value: 'Read me if you can', disabled: true })
  const notes = ui.textField({ label: 'Description', multiline: true, rows: 3, value: 'Eat the fireflies, mind the walls.' })
  const cart = ui.textField({ label: 'Cart text', multiline: true, rows: 3, mono: true, readOnly: true, value: 'lantern cart v1\ntitle: Glow Worm\n\n== code ==' })

  return section(
    'values',
    'Values and text',
    'Wells are darker than the bench. Every control has a label; hideLabel keeps it for screen readers only.',
    h('div.kit-grid', null, attack.el, sweep.el, disabledSlider.el, volume.el),
    h('div.kit-grid', null, speed.el, sprite.el, hex.el, pattern.el),
    h('div.kit-grid', null, wave.el, disabledSelect.el, song.el),
    h('div.kit-grid', null, title.el, find.el, bad.el, disabledText.el),
    h('div.kit-grid.kit-grid--wide', null, notes.el, cart.el)
  )
}

function readouts() {
  const cpu = ui.meter({ label: 'CPU', max: 500000, value: 212000 })
  const hot = ui.meter({ label: 'CPU', max: 500000, value: 431000 })
  const full = ui.meter({ label: 'CPU', max: 500000, value: 500000 })
  const mem = ui.meter({ label: 'MEM', max: 32768, value: 9200, segments: 16, format: (v) => `${(v / 1024).toFixed(1)}K` })
  const zero = ui.meter({ label: 'IDLE', max: 100, value: 0 })
  const live = ui.meter({ label: 'LIVE', max: 100, value: 0 })
  let t = 0
  const timer = setInterval(() => {
    t += 0.12
    live.set(50 + 50 * Math.sin(t))
  }, 100)

  const chosen = h('span.lt-dim', { id: 'kit-swatch-result' }, 'primary 6 · secondary 0')
  const grid = ui.swatchGrid({ primary: 6, secondary: 0, onChange: ({ primary, secondary }) => (chosen.textContent = `primary ${primary} · secondary ${secondary}`) })
  const strip = ui.swatchGrid({ columns: 16, size: 16, primary: 5, secondary: 8, label: 'Palette strip' })
  const block = ui.swatchGrid({ columns: 4, size: 32, primary: 12, secondary: null, label: 'Palette block' })

  return {
    el: section(
      'readouts',
      'Meters and the palette',
      'A meter is a row of lamps: yellow, then flame past 75%, ember past 90%. The palette grid marks the primary colour with a paper frame and the secondary with a corner tab.',
      h('div.kit-meters', null, cpu.el, hot.el, full.el, mem.el, zero.el, live.el),
      row('swatchGrid()', grid.el, chosen),
      row('16 columns', strip.el),
      row('4 columns, single', block.el)
    ),
    stop: () => clearInterval(timer),
  }
}

function layout() {
  const filled = ui.panel({
    title: 'Palette',
    icon: 'fill',
    actions: [ui.iconButton({ icon: 'swap', label: 'Swap colours', size: 'sm' }), ui.iconButton({ icon: 'more', label: 'More', size: 'sm' })],
    body: h('p', null, 'A panel is a bordered box on the bench with a header in the console font. Actions sit at the right of the header.'),
    footer: 'Footer: status text',
  })
  const flush = ui.panel({
    title: 'Problems',
    icon: 'warning',
    flush: true,
    scroll: true,
    body: h(
      'div.lt-list',
      { role: 'listbox', 'aria-label': 'Problems' },
      ['12:5  E_TYPE  expected int, found fix', '31:1  E_NAME  unknown function "sprit"', '44:9  W_UNUSED  local "t" is never read', '58:3  E_ARGS  line() takes 5 arguments', '61:3  E_ARGS  rect() takes 5 arguments', '77:1  E_SYNTAX  expected }'].map((text, index) =>
        h('button.lt-list__item.lt-mono', { type: 'button', role: 'option', 'aria-selected': String(index === 1) }, text)
      )
    ),
  })
  const bare = ui.panel({ body: ui.emptyState({ compact: true, icon: 'sound', title: 'No pattern selected', text: 'Pick a pattern from the list, or make a new one.', actions: ui.button({ label: 'New pattern', icon: 'plus', size: 'sm' }) }) })

  const splitDemo = ui.split({
    first: h('div.kit-pane', null, 'first pane — takes the rest'),
    second: h('div.kit-pane', null, 'second pane — fixed, drag the divider'),
    size: 260,
    min: 140,
    max: 420,
  })
  const columnSplit = ui.split({ direction: 'column', fixed: 'second', size: 64, min: 40, max: 120, first: h('div.kit-pane', null, 'top'), second: h('div.kit-pane', null, 'bottom — fixed') })

  const bar = ui.toolbar(
    { label: 'Example toolbar', strip: true },
    ui.segmented({ label: 'Tool', hideLabel: true, iconOnly: true, value: 'pencil', items: TOOL_ITEMS.slice(0, 4) }).el,
    ui.separator(),
    ui.iconButton({ icon: 'flip-h', label: 'Flip horizontally' }),
    ui.iconButton({ icon: 'flip-v', label: 'Flip vertically' }),
    ui.iconButton({ icon: 'rotate', label: 'Rotate' }),
    ui.separator(),
    ui.iconButton({ icon: 'undo', label: 'Undo', shortcut: 'mod+z' }),
    ui.iconButton({ icon: 'redo', label: 'Redo', shortcut: 'mod+shift+z' }),
    ui.spacer(),
    ui.toggle({ label: 'Grid', checked: true }).el,
    ui.iconButton({ icon: 'zoom-out', label: 'Zoom out' }),
    ui.iconButton({ icon: 'zoom-in', label: 'Zoom in' })
  )

  const scroller = ui.scrollArea({ class: 'kit-scroll', label: 'Scrolling sample' }, h('div.lt-prose', null, ...Array.from({ length: 8 }, (_, i) => h('p', null, `Line ${i + 1}. A scroll area has thin, square scroll bars and scrolls with the arrow keys when it has a label.`))))

  return section(
    'layout',
    'Panels and layout',
    'Panels, a split with a draggable divider, toolbars, scroll areas, lists and empty states.',
    h('div.kit-panels', null, filled.el, flush.el, bare.el),
    row('toolbar()', h('div.kit-toolbar', null, bar)),
    row('split()', h('div.kit-split', null, splitDemo.el)),
    row('split() column', h('div.kit-split.kit-split--column', null, columnSplit.el)),
    row('scrollArea()', scroller),
    row('emptyState()', h('div.kit-empty', null, ui.emptyState({ icon: 'cart', title: 'No carts yet', text: 'Nothing matches that search. Clear it, or start a cart of your own.', actions: [ui.button({ label: 'New cart', icon: 'plus', kind: 'primary' }), ui.button({ label: 'Clear search' })] }))),
    row('loading()', ui.loading('Building cart'), ui.loading('Loading', { hideLabel: true }))
  )
}

function overlays() {
  const result = h('span.lt-dim', { id: 'kit-overlay-result' }, 'result: —')
  const show = (value) => (result.textContent = `result: ${JSON.stringify(value)}`)
  const menuButton = ui.button({
    label: 'Open menu',
    icon: 'menu',
    onClick: async () =>
      show(
        await ui.menu({
          anchor: menuButton,
          label: 'Cart',
          items: [
            { id: 'rename', label: 'Rename…', icon: 'edit' },
            { id: 'duplicate', label: 'Duplicate', icon: 'copy', shortcut: 'mod+d' },
            { id: 'grid', label: 'Show grid', checked: true },
            { id: 'locked', label: 'Locked item', icon: 'flag', disabled: true },
            '-',
            { id: 'clear', label: 'Clear sprites', icon: 'trash', kind: 'danger' },
          ],
        })
      ),
  })
  menuButton.id = 'kit-open-menu'
  const tipTarget = ui.button({ label: 'Hover or focus me', title: 'A tooltip is a paper label', shortcut: 'mod+k' })
  tipTarget.id = 'kit-tooltip-target'
  const drop = h('div.kit-drop', { tabIndex: 0 }, 'Drop a file or some text here')
  ui.dropTarget(drop, { onFiles: (files) => ui.toast(`Dropped ${files.length} file(s): ${files[0].name}`, 'ok'), onText: (text) => ui.toast(`Dropped text: ${text.slice(0, 40)}`, 'ok') })

  const idButton = (id, options) => {
    const el = ui.button(options)
    el.id = id
    return el
  }
  return section(
    'overlays',
    'Dialogs, menus, toasts',
    'Nothing uses alert, confirm or prompt. Dialogs and menus trap focus, close on Escape and give focus back. Every export goes through exportDialog: copy first, save second.',
    row(
      'dialog()',
      idButton('kit-open-dialog', {
        label: 'Dialog',
        onClick: async () =>
          show(
            await ui.dialog({
              title: 'Discard changes?',
              icon: 'warning',
              body: 'Your edits to Glow Worm have not been exported.\n\nOpening another cart replaces them. You can undo this with the draft that is saved in this browser.',
              actions: [
                { label: 'Keep editing', kind: 'ghost', value: 'keep' },
                { label: 'Discard', kind: 'danger', value: 'discard' },
                { label: 'Export first', kind: 'primary', value: 'export' },
              ],
            })
          ),
      }),
      idButton('kit-open-confirm', { label: 'confirmDialog', onClick: async () => show(await ui.confirmDialog({ title: 'Clear the map?', body: 'All 8,192 tiles become empty.', confirmLabel: 'Clear', danger: true })) }),
      idButton('kit-open-prompt', { label: 'promptDialog', onClick: async () => show(await ui.promptDialog({ title: 'Rename cart', label: 'Title', value: 'Glow Worm', maxLength: 40, validate: (text) => (text.trim() ? null : 'A cart needs a title.') })) }),
      idButton('kit-open-export', { label: 'exportDialog', icon: 'export', onClick: () => ui.exportDialog({ title: 'Export cart', filename: 'glow-worm.lantern', note: 'This is the whole cart as text. Paste it anywhere; import it again from the studio.', text: SAMPLE_CART }) })
    ),
    row('menu()', menuButton, result),
    row(
      'toast()',
      idButton('kit-toast-info', { label: 'Info', onClick: () => ui.toast('Sprite 12 copied') }),
      idButton('kit-toast-ok', { label: 'OK', onClick: () => ui.toast('Draft saved in this browser', 'ok') }),
      idButton('kit-toast-error', { label: 'Error', onClick: () => ui.toast('That file is not a Lantern cart: line 1 must be "lantern cart v1".', 'error') }),
      idButton('kit-toast-action', { label: 'With action', onClick: () => ui.toast('Sprite cleared', 'info', { action: { label: 'Undo', onClick: () => ui.toast('Restored', 'ok') } }) })
    ),
    row('tooltip()', tipTarget, ui.iconButton({ icon: 'camera', label: 'Screenshot', shortcut: 'p' })),
    row('copyText() / pickFile()', idButton('kit-copy', { label: 'Copy "hello"', icon: 'copy', onClick: async () => ui.toast((await ui.copyText('hello')) ? 'Copied' : 'The clipboard is not available here', 'info') }), ui.button({ label: 'Pick a file', icon: 'file', onClick: async () => show((await ui.pickFile({ accept: '.lantern,.txt' })).map((file) => file.name)) })),
    row('dropTarget()', drop)
  )
}

const SAMPLE_CART = `lantern cart v1
title: Glow Worm
author: Lantern Team
desc: Eat the fireflies, mind the walls.

== code ==
fn init() { }
fn update() { }
fn draw() { clear(1); sprite(1, 92, 60) }
== sprites ==
# 1
..6666..
.666666.
66066066
66666666
66666666
66600666
.666666.
..6666..
`

/** A test card for the screen: palette bars, a grid and some text, drawn by hand. */
function drawTestCard(ctx, tick) {
  const w = 192
  const hgt = 128
  ctx.fillStyle = ui.PALETTE_HEX[1]
  ctx.fillRect(0, 0, w, hgt)
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = ui.PALETTE_HEX[i]
    ctx.fillRect(i * 12, 0, 12, 20)
  }
  ctx.fillStyle = ui.PALETTE_HEX[2]
  for (let x = 0; x < w; x += 16) ctx.fillRect(x, 20, 1, hgt)
  for (let y = 20; y < hgt; y += 16) ctx.fillRect(0, y, w, 1)
  // A bouncing lamp, so the glow has something to follow.
  const hue = [6, 7, 8, 12, 14, 15][Math.floor(tick / 40) % 6]
  const x = 24 + Math.round(60 + 60 * Math.sin(tick / 25))
  const y = 44 + Math.round(24 + 24 * Math.cos(tick / 17))
  ctx.fillStyle = ui.PALETTE_HEX[hue]
  ctx.fillRect(x, y, 24, 24)
  ctx.fillStyle = ui.PALETTE_HEX[5]
  ctx.fillRect(x + 8, y + 8, 8, 8)
  return ui.PALETTE_HEX[hue]
}

/** A phone-sized window: pixel text cannot wrap by itself, so the kit asks for it. */
function isNarrow() {
  return typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches
}

function screens() {
  const narrow = isNarrow()
  const lit = ui.screenFrame({ scale: narrow ? 1 : 2, label: 'Test card' })
  const off = ui.screenFrame({ scale: 1, label: 'Console off' })
  let tick = 0
  let raf = 0
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const frame = () => {
    const hex = drawTestCard(lit.ctx, tick)
    // The real runtime gives the average colour of the frame; the test card leans
    // towards its lamp.
    const n = parseInt(hex.slice(1), 16)
    lit.setGlow([(n >> 16) & 255, (n >> 8) & 255, n & 255])
    tick++
    if (!reduced) raf = requestAnimationFrame(frame)
  }
  frame()

  const readout = h('span.lt-dim', { id: 'kit-pixel-result' }, 'move over the canvas')
  const sheet = ui.pixelCanvas({ width: 32, height: 32, scale: 6, label: 'Pixel canvas sample', class: 'kit-sheet' })
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      sheet.ctx.fillStyle = ui.PALETTE_HEX[((x >> 2) + (y >> 2) * 3) % 16]
      sheet.ctx.fillRect(x, y, 1, 1)
    }
  }
  sheet.el.addEventListener('pointermove', (event) => {
    const { x, y } = sheet.pixelAt(event)
    readout.textContent = `pixel ${x}, ${y} · ${sheet.scale}× CSS px`
  })
  const zoom = ui.segmented({ label: 'Zoom', inline: true, value: '6', onChange: (id) => sheet.setScale(Number(id)), items: [{ id: '3', label: '3×' }, { id: '6', label: '6×' }, { id: '8', label: '8×' }] })

  const fitted = ui.screenFrame({ label: 'Fitted screen' })
  drawTestCard(fitted.ctx, 30)
  fitted.setGlow([255, 216, 102])

  return {
    el: section(
      'screen',
      'The screen and its glow',
      'screenFrame() is the console screen with the light it throws on the wall, tinted by the picture. pixelCanvas() keeps any canvas at a whole number of device pixels per pixel.',
      row('screenFrame() lit / off', h('div.kit-screen', null, lit.el), h('div.kit-screen', null, off.el)),
      row('fitted to its box', h('div.kit-screen-fit', null, fitted.el)),
      row('pixelCanvas()', sheet.el, h('div.lt-stack', null, zoom.el, readout))
    ),
    stop: () => {
      cancelAnimationFrame(raf)
      lit.destroy()
      off.destroy()
      fitted.destroy()
      sheet.destroy()
    },
  }
}

/**
 * Mount the gallery.
 * @param {HTMLElement} el
 * @param {{ ui: typeof ui }} ctx
 * @returns {{ unmount(): void }}
 */
export function mount(el, ctx) {
  const meters = readouts()
  const screen = screens()
  const toc = [
    ['colour', 'Colour'],
    ['type', 'Type'],
    ['icons', 'Icons'],
    ['buttons', 'Buttons'],
    ['choosing', 'Tabs & segments'],
    ['values', 'Values'],
    ['readouts', 'Meters & palette'],
    ['layout', 'Layout'],
    ['overlays', 'Overlays'],
    ['screen', 'Screen'],
  ]
  const root = h(
    'div.kit',
    null,
    h(
      'header.kit-header',
      null,
      ui.heading('Component kit', { level: 1, scale: 4, wrap: isNarrow() ? 9 : undefined }),
      h('p.kit-lede', null, 'Everything in web/lib/ui.js, in every state. If something you need is not here, it does not exist yet: ask for it instead of building a private one. The guide with code for each piece is docs/web-style-guide.md.'),
      h(
        'nav.kit-toc',
        { 'aria-label': 'Kit sections' },
        toc.map(([id, label]) => ui.button({ label, size: 'sm', kind: 'ghost', onClick: () => root.querySelector(`#kit-${id}`)?.scrollIntoView({ block: 'start' }) }))
      )
    ),
    colours(),
    type(),
    icons(),
    buttons(),
    choosing(),
    values(),
    meters.el,
    layout(),
    overlays(),
    screen.el
  )
  el.appendChild(root)
  ctx?.app?.setTitle?.('Component kit')
  return {
    unmount() {
      meters.stop()
      screen.stop()
      root.remove()
    },
  }
}
