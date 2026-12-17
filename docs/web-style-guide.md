# Lantern web style guide

How to build a view or a tool so that it looks and behaves like the rest of Lantern.
Everything described here is on one page: open `#kit` in the app and you see every
component, icon and colour in every state. If you need something that is not there,
ask for it to be added to `web/lib/ui.js` rather than building a private one.

```js
import * as ui from '../lib/ui.js'   // from web/views/ or web/tools/
const { h } = ui
```

## 1. The idea

A small glowing machine in a dark, warm workshop. The room is night blue with a
pegboard of faint dots; panels are benches a shade lighter; the only bright things are
the console's screen and whatever is selected.

- **One UI pixel is 2 CSS pixels.** Icons (12 × 12 cells) and headings (the console's
  own 6 × 8 font) are drawn at that size, and borders are 2 px, so everything sits on
  the same grid as the machine's pixels.
- **Lantern yellow is the only accent.** It means "selected", "focused" or "the one
  thing to press". Nothing else is yellow. Flame, ember and moss appear only as
  warning, error and success.
- **Corners are square, edges are crisp.** No soft shadows, no gradients, no blur. The
  single exception is the light the screen throws on the wall (`screenFrame`).
- **Buttons are key caps:** a 2 px border with a heavier bottom edge that goes down
  when pressed. **Wells** (text boxes, the code editor, meters) are darker than the
  bench they are set into.
- **Headings are drawn with the console font** through `heading()` / `pixelText()`.
  Running text and labels use the system UI font; code and numbers use the system
  monospace font. No web fonts.

## 2. Tokens (`web/styles/tokens.css`)

Never write a colour, a font or a pixel size that has a token. A unit test fails if
`base.css` or `components.css` contains a literal colour; hold your own sheets to the
same rule.

| Group | Tokens |
|---|---|
| Lantern-16, by name | `--c-night` `--c-plum` `--c-dusk` `--c-lavender` `--c-mist` `--c-paper` `--c-lantern` `--c-flame` `--c-ember` `--c-wine` `--c-bark` `--c-clay` `--c-moss` `--c-teal` `--c-sky` `--c-ice` |
| Lantern-16, by index | `--pal-0` … `--pal-15` (for anything that shows a palette index) |
| Surfaces, dark to light | `--bg-well` (sunken) · `--bg` (the room) · `--bg-bench` (panels, bars) · `--bg-raised` (headers, menus) · `--bg-control` (things you press) · `--bg-control-hover` · `--bg-selected` (a selected row) |
| Lines | `--line-soft` (dividers) · `--line` (panel borders) · `--line-strong` (control borders) · `--line-hover` |
| Text | `--text` (headings, values) · `--text-body` (running text, labels) · `--text-dim` (secondary) · `--text-faint` (disabled, decoration only) · `--text-on-accent` |
| Meaning | `--accent` `--accent-edge` · `--warn` · `--danger` `--danger-edge` · `--ok` · `--focus` |
| Type | `--font-ui` `--font-mono` · `--fs-xs` 11 · `--fs-sm` 12 · `--fs-code` 13 (monospace code; sits with 14 px UI text) · `--fs-md` 14 (the UI) · `--fs-lg` 16 (reading) · `--fs-xl` 20 · `--lh-tight` `--lh` `--lh-read` |
| Spacing | `--sp-1` 4 · `--sp-2` 8 · `--sp-3` 12 · `--sp-4` 16 · `--sp-5` 24 · `--sp-6` 32 · `--sp-7` 48 · `--sp-8` 64 |
| Sizes | `--ctl-sm` 24 · `--ctl` 32 · `--ctl-lg` 44 (control heights) · `--bar-h` 48 (the top bar) · `--strip-h` 42 (the bar along the top of a tool or the preview: a 32 px control and its edge) · `--border` 2px · `--hair` 1px · `--content-max` 1120px · `--read-max` 68ch |
| Wick syntax | `--syn-keyword` (keywords; also `true` `false` `nil` in the editor) · `--syn-type` (`int` `fix` … and struct names) · `--syn-number` (numbers, characters) · `--syn-string` · `--syn-builtin` (built-in functions, names being declared) · `--syn-call` (other calls) · `--syn-constant` (built-in constants) · `--syn-punct` (operators, punctuation) · `--syn-plain` (names, brackets) · `--syn-comment` |
| Layers | `--z-bar` < `--z-popover` < `--z-modal` < `--z-toast` < `--z-tooltip` |
| Motion | `--t-fast` 80ms · `--t` 140ms · `--t-slow` 280ms · `--ease-step` · `--ease-out` (all durations are 0 under `prefers-reduced-motion`) |

The `--syn-*` colours are one palette for Wick wherever it is shown (the code editor,
the debugger's source view, the manual's examples), so a line reads the same in all
three. They leave out yellow, flame, ember and moss, which already mean something.
Colour code with them; do not invent per-tool syntax colours. Set code in `--font-mono`
at `--fs-code`.

Contrast: `--text`, `--text-body` and `--text-dim` are readable on every surface.
`--text-faint` is not; use it only for disabled things and decoration.

In JavaScript the same colours are `ui.PALETTE_HEX[index]` and
`ui.resolveColor(6 | 'lantern' | 'accent' | [r, g, b])`. A canvas that shows *cart*
colours must read the cart's palette, not the tokens.

## 3. Layout conventions

- **The shell owns the top bar and the page frame.** Your view gets one element that
  fills the space under the bar (`div.shell-page`, a flex column with `min-height: 0`).
  Fill it; scroll inside your own panes (`ui.scrollArea`, or `panel({ scroll: true })`),
  never the document.
- **Spacing:** 4 px inside a control, 8 px between related controls, 12–16 px of
  padding inside a panel, 24 px and more between groups. Always a `--sp-*` token.
- **Controls** are 32 px high; 24 px (`size: 'sm'`) in dense tool rows; 44 px
  (`size: 'lg'`) for a call to action and for anything meant to be touched.
- **A tool** is a toolbar on top (`toolbar({ strip: true })`, see below), panels below, separated with `split()` so the user
  can resize them. Give every `split` a `storageKey` (`'lantern.split.<tool>.<name>'`).
- **Reading text** (manual, descriptions) is `--fs-lg`, at most `--read-max` wide, in an
  element with class `lt-prose`.
- **Class names:** `lt-` belongs to the kit, `shell-` to the shell. Prefix yours with
  your area (`library-`, `play-`, `studio-`, `manual-`, `code-`, `sprites-`, `map-`,
  `sound-`, `debug-`) and put them in your own sheet under `web/styles/`, which
  `index.html` already links. Do not restyle `lt-*` classes from your sheet; ask for a
  variant instead.
- **Helper classes:** `lt-row` (flex row, centred, 8 px gap; `lt-row--wrap`),
  `lt-stack` (flex column, 8 px gap), `lt-grow`, `lt-dim`, `lt-mono`, `lt-prose`,
  `lt-sr` (screen readers only), `lt-list` + `lt-list__item` (a selectable list; mark
  the row with `aria-selected="true"`), `lt-table` (+ `lt-num` on numeric cells).
- **Phones (390 px):** library, player and manual must work. The studio does not: the
  shell replaces it with a note below 900 px, so tools may assume 900 px or more.

## 4. The components

All of these come from `web/lib/ui.js`. Builders that are only an element return the
element; anything with a value returns a handle `{ el, value, set(v), … }`. `set()`
never calls `onChange`: only the user does.

### Building DOM

```js
h('div.sprites-grid', { dataset: { tool: 'pencil' }, onClick: paint }, child, 'text', [more])
h('button#save.lt-btn', { type: 'button', disabled: true, 'aria-label': 'Save' })
ui.replaceChildren(el, a, b)      // empty el, then append
```

`h(tag, props, ...children)`: the tag may carry classes and an id; props are `class`
(string or array, falsy entries dropped), `dataset`, `style` (object; `--custom`
properties work), `on<Event>` listeners, `aria-*`/`role`/other attributes, and DOM
properties such as `value`, `checked`, `disabled`, `hidden`, `tabIndex`. Children may be
nodes, strings, numbers, arrays, or `null`/`false` (skipped).

### Text, icons, pictures

```js
ui.heading('Sprites', { level: 2 })                    // <h2> drawn in the console font
ui.pixelText('CPU 42%', { scale: 1, color: 'dim' })    // a canvas; scale 1 for tiny labels
ui.pixelText('The studio needs a bigger screen', { wrap: 16, align: 'center' })
ui.icon('pencil')                                      // 24 px; { scale: 1 } for 12 px
ui.icon('warning', { label: 'Build failed' })          // labelled = announced; else decorative
ui.kbd('mod+z')                                        // key caps: ⌘Z on a Mac, Ctrl+Z elsewhere
ui.badge(3, 'error')                                   // info | ok | warn | error | accent
ui.wordmark()                                          // the lantern and the name
```

A canvas cannot wrap its own text: one character is `6 × scale` CSS pixels wide, so
pass `wrap` (a number of characters) where a heading might not fit. Scale 2 is the
heading size, scale 1 is for labels of a few characters, scale 3–4 for a page title.

Icons take the text colour (`currentColor`). The set (see `#kit` for the pictures):
play, pause, stop, reset, step, step-frame, continue, record, power, loop · mute,
volume · fullscreen, fullscreen-exit, camera, screen, gamepad, keyboard · undo, redo,
copy, paste, import, export, save, file, trash, close, check, plus, minus, search,
more, menu, grip, swap, move, eye, flag · code, sprites, map, sound, debug (the five
tools), bug, library, studio, book, cart, lantern · pencil, eraser, fill, line, rect,
rect-fill, ellipse, select, picker, stamp, flip-h, flip-v, rotate, rotate-ccw, grid,
zoom-in, zoom-out · arrow-left/right/up/down, chevron-left/right/up/down · info,
warning, error, help · wave-square, wave-pulse, wave-triangle, wave-saw, wave-noise.
`ui.ICON_NAMES` is the list; an unknown name draws a placeholder and warns in the
console. Do not draw your own icons in a view; add them to `web/lib/ui/icons.js`.

### Buttons

```js
ui.button({ label: 'Run', icon: 'play', kind: 'primary', shortcut: 'mod+enter', onClick: run })
ui.button({ label: 'Delete', kind: 'danger', onClick: remove })
ui.button({ label: 'Cancel', kind: 'ghost' })
ui.button({ label: 'Play', icon: 'play', kind: 'primary', href: '#play-glow-worm' })   // a link
ui.iconButton({ icon: 'undo', label: 'Undo', shortcut: 'mod+z', onClick: undo })       // label is required
const loop = ui.button({ label: 'Loop', icon: 'loop', pressed: false, onClick: () => ui.setPressed(loop, !on) })
```

`kind`: none (a key cap), `'primary'` (lantern yellow; at most one per screen or
dialog), `'ghost'` (no box until hovered; toolbars and quiet actions), `'danger'`.
`size`: `'sm'` 24, `'md'` 32, `'lg'` 44. `title` is shown as a tooltip; `shortcut` is
shown in the tooltip as key caps (it does not bind the key: use `keys.bind`).
`iconButton` is `'ghost'` by default; pass `kind: 'default'` for a key cap.

### Choosing

```js
const tools = ui.tabs({
  label: 'Studio tools', active: 'code', onChange: showTool,
  items: [{ id: 'code', label: 'Code', icon: 'code' }, { id: 'map', label: 'Map', icon: 'map' }],
})
tools.setActive('map'); tools.setBadge('code', 2, 'error'); tools.setBadge('code', null)

const tool = ui.segmented({
  label: 'Drawing tool', hideLabel: true, iconOnly: true, value: 'pencil', onChange: setTool,
  items: [{ id: 'pencil', label: 'Pencil', icon: 'pencil', shortcut: 'b' }, { id: 'fill', label: 'Fill', icon: 'fill' }],
})
const grid = ui.toggle({ label: 'Grid', checked: true, onChange: setGrid })     // a switch: takes effect at once
const solid = ui.checkbox({ label: 'Solid', checked: false, onChange: setFlag }) // one of several independent flags
const wave = ui.select({ label: 'Wave', value: 2, options: [{ value: 0, label: 'Pulse' }, { value: 2, label: 'Square' }], onChange })
```

Tabs switch what is shown (options: `vertical`, `compact` for icons only, and
`size: 'sm'` for tabs inside a tool or a panel: smaller type and 12 px icons, so they
read as a level below the studio's own tabs). A segmented
control picks one of a few values (options: `iconOnly`, `vertical`, `inline`,
`size: 'sm'`); beyond about eight choices use `select`. Arrow keys move inside tabs and
segments; each group is one Tab stop.

### Values and text

```js
const attack = ui.slider({ label: 'Attack', min: 0, max: 255, value: 8, onInput: preview, onChange: commit })
const speed  = ui.stepper({ label: 'Speed', min: 1, max: 255, value: 6, onChange: setSpeed })
const flags  = ui.stepper({ label: 'Flags', max: 255, format: (n) => n.toString(16).toUpperCase().padStart(2, '0'), parse: (t) => parseInt(t, 16) })
const title  = ui.textField({ label: 'Title', value: 'Glow Worm', maxLength: 40, onChange: rename })
const find   = ui.textField({ label: 'Find', hideLabel: true, icon: 'search', placeholder: 'Find in code', onInput: search })
title.setError('A cart needs a title.'); title.setError(null)
ui.field({ label: 'Tempo', control: myOwnControl, id: myOwnControl.id })   // the same label for a custom control
```

Every control takes a `label` (required), `hideLabel` (keep it for screen readers
only), `inline` (label on the left) and `disabled`. `slider.onInput` fires while
dragging, `onChange` when released: put the undo step in `onChange`. A stepper holds
whole numbers: arrows ±1, PageUp/PageDown ±10, Home/End, hold a button to repeat,
`wrap: true` to come round.

### Readouts and the palette

```js
const cpu = ui.meter({ label: 'CPU', max: 500000 })
cpu.set(runtime.stats.cycles)                 // cheap enough to call every frame

const palette = ui.swatchGrid({ primary: 6, secondary: 0, onChange: ({ primary, secondary }) => setColours(primary, secondary) })
palette.setColors(ui.paletteBytesToHex(paletteBytes))   // show the cart's own palette
```

A meter is a row of lamps: yellow, flame past 75 %, ember past 90 %. In the palette
grid a click picks the primary colour; right-click or Shift-click picks the secondary;
`X` swaps them; `secondary: null` makes a single-selection grid.

### Panels and layout

```js
const side = ui.panel({ title: 'Palette', icon: 'fill', actions: [ui.iconButton({ icon: 'swap', label: 'Swap colours', size: 'sm' })], body: palette.el, footer: status })
const list = ui.panel({ title: 'Problems', flush: true, scroll: true, grow: true, body: rows })
const main = ui.split({ first: canvasPane, second: side.el, fixed: 'second', size: 280, min: 200, max: 480, storageKey: 'lantern.split.sprites.side' })
const bar  = ui.toolbar({ label: 'Sprite tools' }, tool.el, ui.separator(), undoButton, redoButton, ui.spacer(), grid.el)
ui.scrollArea({ label: 'Manual page' }, content)
ui.emptyState({ icon: 'cart', title: 'No carts yet', text: 'Nothing matches that search.', actions: ui.button({ label: 'Clear search' }) })
ui.loading('Building cart')
```

`toolbar` options: `wrap`, `vertical`, and `strip: true` for the bar along the top
edge of a studio tool or panel: the bench colour, a rule underneath and a minimum
height of `--strip-h`, so the bars of all the tools line up with each other and with
the preview's Run bar. Tabs placed directly in a toolbar stretch to its height and
stand on its rule instead of drawing their own.

```js
const bar = ui.toolbar({ label: 'Code tools', strip: true }, findButton, ui.separator(), commentButton)
```

`panel`: `flush` removes the body padding (lists, canvases), `scroll` makes the body
scroll, `grow` lets the panel take the remaining space of a flex parent. `split`:
`direction: 'row' | 'column'`; the divider can be dragged and moved with the arrow
keys. Every pane that can be empty shows an `emptyState` saying what is missing and
what to do about it (`compact: true` inside small panels). Never leave a blank box.

### Dialogs, menus, toasts, tooltips

```js
const answer = await ui.dialog({
  title: 'Discard changes?', icon: 'warning',
  body: 'Your edits to Glow Worm have not been exported.',
  actions: [{ label: 'Keep editing', kind: 'ghost', value: 'keep' }, { label: 'Discard', kind: 'danger', value: 'discard' }],
})                                             // null when dismissed (Escape, ×, a click outside)
if (await ui.confirmDialog({ title: 'Clear the map?', body: 'All 8,192 tiles become empty.', confirmLabel: 'Clear', danger: true })) clear()
const name = await ui.promptDialog({ title: 'Rename cart', label: 'Title', value: old, validate: (t) => (t.trim() ? null : 'A cart needs a title.') })
const id = await ui.menu({ anchor: moreButton, label: 'Cart', items: [{ id: 'rename', label: 'Rename…', icon: 'edit' }, '-', { id: 'clear', label: 'Clear', kind: 'danger' }] })
ui.toast('Sprite 12 copied')                   // 'info' (default) | 'ok' | 'error'
ui.toast('Sprite cleared', 'info', { action: { label: 'Undo', onClick: () => workspace.undo() } })
ui.tooltip(el, 'Flip horizontally', { shortcut: 'h' })
```

**Never call `alert`, `confirm`, `prompt`, `window.open` or `window.print`:** the page
is hosted where they do nothing. Dialogs and menus trap focus, close on Escape and
return focus to where it was. In a dialog, focus starts on the primary action, or on
Cancel when the only other action is dangerous. `body` may be a string (blank lines
split paragraphs), a node, or `(close) => node`. Toasts never take focus; an error
toast stays longer. A tooltip is extra help, never the only name of a control.

### Getting data in and out

```js
await ui.exportDialog({ title: 'Export cart', text: cartText, filename: 'glow-worm.lantern', note: 'The whole cart as text.' })
if (await ui.copyText(text)) ui.toast('Copied', 'ok')
const [file] = await ui.pickFile({ accept: '.lantern,.txt' })     // [] when cancelled
ui.dropTarget(el, { onFiles: (files) => importFile(files[0]), onText: importText })
```

**Every export goes through `exportDialog`:** it shows the text, copies it to the
clipboard as the primary action and offers a file download as the second, because
downloads can fail without a trace where the page is hosted. Imports accept a pasted
text as well as a picked or dropped file.

### Keyboard

```js
const off = ui.keys.bind(el, 'mod+z', () => workspace.undo())
ui.keys.bind(el, 'b', () => tool.set('pencil'))          // ignored while typing in a text box
ui.keys.bind(el, 'mod+shift+z', redo); ui.keys.bind(el, 'escape', cancel); ui.keys.bind(el, 'left', nudge, { repeat: true })
off()                                                    // or ui.keys.unbind(el, 'mod+z')
```

`mod` is ⌘ on a Mac and Ctrl elsewhere. A chord fires when the event happens inside
`el` (bind on your view's element, not on `document`); the innermost scope wins;
return `false` from the handler to let the event carry on. Chords without `mod`/`ctrl`
do not fire while the user types in a field, and nothing fires behind an open dialog
or menu. Unbind everything in `unmount()`. Taken by the shell: `mod+s` (save draft),
`?` and `F1` (shortcuts list). Use `ui.keys.format('mod+z')` when you print a shortcut.

Every control must be reachable with Tab and show the yellow focus ring (`:focus-visible`
is styled globally; do not remove outlines). A custom widget takes `tabindex="0"`, a
`role`, an accessible name, and arrow keys of its own.

### Storage

```js
const prefs = ui.storage('lantern.sprites.prefs')
prefs.set({ grid: true, zoom: 8 }); prefs.get({ grid: false, zoom: 4 }); prefs.remove()
```

Safe everywhere: when `localStorage` is missing or throws, values live in memory for
the page and `set` returns `false`. Do not touch `localStorage` directly. Keys start
with `lantern.`. The cart itself is saved by the shell (`lantern.draft`); do not save
your own copy.

### Canvases and the screen

```js
const sheet = ui.pixelCanvas({ width: 128, height: 128, fit: paneEl, max: 6, label: 'Sprite sheet' })
sheet.ctx.fillRect(x, y, 1, 1)                       // draw in source pixels
sheet.el.addEventListener('pointermove', (e) => { const { x, y, inside } = sheet.pixelAt(e) })
sheet.destroy()                                      // in unmount(): stops watching the pane

const screen = ui.screenFrame({ label: 'Glow Worm' })     // 192 × 128; fills the box you put screen.el in
const runtime = new ConsoleRuntime({ canvas: screen.canvas })
runtime.addEventListener('frame', () => screen.setGlow(runtime.averageColor()))
screen.setGlow(null)                                 // when the console is off
```

`pixelCanvas` keeps a whole number of *device* pixels per source pixel (so 2.5× CSS on
a 2× display is allowed, 2.3× is not), re-fits when its `fit` element changes size, and
sets `image-rendering: pixelated`. Pass `scale` instead of `fit` for a fixed zoom and
change it with `setScale(n)`. `screenFrame` is the console screen with the light it
throws on the wall: this glow is the only soft light in the product, so do not imitate
it elsewhere. Call `setGlow` at most once per frame; it is smoothed for you.

## 5. Views, tools and the shell

A view module (`web/views/<name>.js`) and a tool module (`web/tools/<name>.js`) export

```js
export function mount(el, ctx) {
  // build into el …
  return {
    unmount() { /* remove listeners, stop timers and runtimes, call destroy() on canvases */ },
    update(route) { /* optional: the same view with a new slug or page */ },
  }
}
```

`mount` may be `async`. `ctx` is `{ workspace, ui, route, app }`:

- `ctx.route` is `{ view, slug, page, hash }` (`web/lib/router.js`). `#play-glow-worm`
  gives `slug: 'glow-worm'`; `#manual-wick` gives `page: 'wick'`. Slugs are lower-case
  letters, digits and hyphens; anything else has already fallen back to the library.
- `ctx.workspace` is the one `Workspace` of the app. It is restored after a reload
  before your view mounts.
- `ctx.app.navigate('#play-glow-worm')` or `navigate({ view: 'studio', slug })`;
  `app.setTitle('Glow Worm')` sets the tab title; `app.bar` is an element in the top
  bar for your view's own controls (emptied when the view goes away);
  `app.saveDraft()`; `app.showHelp()`.
- Links are plain `<a href="#manual-wick">` or `ui.button({ href })`. Never use
  `history.pushState`, a path, a query string, or a `target`.
- Without `update`, a change from `#manual-a` to `#manual-b` unmounts and mounts the
  view again. Implement `update` when that would lose state (the manual's scroll
  position, a running game).
- If `mount` throws, the shell shows the error with a way back; it does not take the
  app down. Throw an `Error` whose message a person can act on.
- `#studio` below 900 px never reaches `web/views/studio.js`.

The page must work from any folder and inside a sandboxed frame: relative `import` and
`fetch` paths only (never a leading `/`), no requests to other hosts, nothing that
needs a server.

## 6. Do and do not

Do:

- Use the tokens, the kit and the spacing scale; look at `#kit` before you build.
- Label every control; give every icon-only button a `label`.
- Show an `emptyState` wherever something can be empty and a `loading()` wherever
  something takes time.
- Write messages for a person: what is wrong, where, and what to do.
- Test with the keyboard only, and at 1280 × 800 (and 390 × 844 where phones count).
- Clean up in `unmount()`.

Do not:

- Use yellow for decoration, or a second accent colour.
- Round corners, add drop shadows, gradients, blur or glows.
- Use cards with big padding, pill buttons, avatars, hamburger sidebars or anything
  else that makes it read as a generic web dashboard.
- Scale a pixel canvas by a fraction of a device pixel, or smooth it.
- Use `alert`/`confirm`/`prompt`, `localStorage` directly, absolute paths, or a
  download as the only way to export.
- Restyle `lt-*` classes or copy a component to change it.

## 7. Checking your work

```bash
node --test "tests/unit/web/ui/*.test.js"                    # router, keys, storage, icons, pixels, hosting rules
node scripts/browser.js run tests/ui/shell/routes.mjs        # every route, fallbacks, the small-screen rule, focus
node scripts/browser.js run tests/ui/shell/components.mjs    # every component with real keys and clicks
node scripts/browser.js run tests/ui/shell/persist.mjs       # drafts, hot reload, blocked storage
node scripts/browser.js run tests/ui/shell/kit-shots.mjs [-- zoom | -- phone]   # screenshots of #kit
```

Screenshots land in `out/ui/shell/`. In a run-script, wait for
`document.querySelector('#view').dataset.state === 'mounted'` (and `dataset.view`)
before you look at the page; `window.lantern` gives a test `{ app, workspace, ui,
route }`.
