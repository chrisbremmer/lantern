# Studio tools: the contract with the frame

The studio (`web/views/studio.js`) is a frame: a tab bar, a tool area, the preview
console and the studio's controls in the top bar. The five tools that live in it are
separate modules, `web/tools/code.js`, `sprites.js`, `map.js`, `sound.js` and
`debug.js`. This page is everything a tool can rely on. The spec's own words are in
`docs/spec/08-web.md` §5 ("Tools") and §6 ("Studio"); where the spec leaves a detail
open, the choice made by the frame is written down here and checked by
`tests/unit/web/studio/deck.test.js` and `tests/ui/studio/tools.mjs`.

For looks (tokens, components, class names) read `docs/web-style-guide.md`.

## 1. The module

```js
// web/tools/<name>.js
export function mount(el, ctx) {
  // build your UI inside el
  return { unmount() {}, activate() {}, deactivate() {}, reveal(target) {} }
}
```

- `mount` may be `async` (return a promise of the handle). While it is pending the
  frame leaves `el` alone, so show your own loading state if you need one.
- Only `unmount` is expected. `activate`, `deactivate` and `reveal` are optional;
  returning nothing at all is treated as `{}`.
- The module is imported the first time its tab is shown, never before. A tool the
  user does not open costs nothing. Keep import-time work to nothing: no DOM, no
  listeners, no timers at module top level.
- A tool keeps no global state. Everything it needs to remember across a remount goes
  in the cart (through `workspace.edit`) or in `ctx.ui.storage('lantern.tool.<name>')`.
- Your stylesheet is `web/styles/tool-<name>.css` (already linked from `index.html`);
  use your own class prefix and leave `studio-*` and `lt-*` classes alone.

## 2. The element you are given

`el` is `div.studio-tool[role=tabpanel][data-tool=<id>]`, labelled by your tab.

- It fills the tool area exactly: it is a one-cell grid (`minmax(0, 1fr)` both ways)
  with `overflow: hidden`, so a single root element of yours stretches to fill it. Do
  your own scrolling inside (`ui.scrollArea`); the page never scrolls.
- When `mount` runs, `el` is in the document, visible and laid out:
  `getBoundingClientRect()` gives real numbers and a canvas can be sized at once.
- When your tab is not the active one, `el` has the `hidden` attribute
  (`display: none`). You stay mounted; your DOM, scroll positions and state are kept.
- The size changes when the window is resized and when the user drags the split
  between tool and preview. There is no resize call: use a `ResizeObserver` on your
  own root if you draw to a canvas. Observers report nothing while hidden, so also
  re-measure in `activate()`.
- Width to design for: about 560 px at the narrowest window the studio is shown at
  (900 px), 840 px at 1280 × 800, 1050 px at 1680 × 1000. Those are the starting
  widths: the user can drag the split (the preview goes from 288 to 864 px wide), so
  the tool area can be as narrow as about 400 px on a 1280 px window. Lay out with
  flexible tracks and let panels scroll; do not assume a width.
- Do not set attributes or classes on `el` itself, and do not remove it. Put your
  root inside.

## 3. Lifecycle, in order

| When | The frame calls |
| --- | --- |
| Your tab is shown for the first time | `import()` your module, then `mount(el, ctx)`, then `handle.activate()` |
| The user switches to another tab | `handle.deactivate()`, then your `el` is hidden |
| The user comes back | your `el` is shown, then `handle.activate()` |
| The studio is left (another view, or the window drops below 900 px) | `handle.deactivate()` on the tool on screen, then `handle.unmount()` on every tool that was mounted |

Details that are easy to get wrong:

- `mount` is called once per visit to the studio, and only if your tab is still the
  active one when your module has loaded. You are never mounted into a hidden element.
- `activate()` is called after every `mount` (so it can hold "became visible" work
  such as focusing, re-measuring and starting animation), and `deactivate()` is always
  called before a hide or an `unmount` of the active tool. A tool that is mounted but
  was never the active tab again gets `unmount()` without a `deactivate()`.
- While deactivated you still receive `workspace` and `runtime` events. Stay in sync
  (cheaply: mark yourself stale and redraw in `activate()` if drawing is expensive),
  but stop anything that costs time per frame: animation loops, audition sound,
  per-frame runtime listeners.
- `unmount()` must remove every listener you added to `workspace`, `runtime`,
  `window` and `document`, every key binding, timer, observer and audio node. The
  frame removes `el` from the page afterwards. If the user leaves while your
  `async mount` is still pending, `unmount()` is called as soon as it resolves.
- Leaving the studio and coming back mounts you afresh. The workspace cart and its
  undo history survive (they belong to the app); your view state does not unless you
  stored it.

## 4. When a tool throws

The frame catches everything a tool throws at it, and the rest of the studio carries
on.

- **The module cannot be loaded or has no `mount`:** the tool area shows "The <Name>
  tool could not be loaded" with the reason and a **Try again** button, and the tab
  gets a `!` badge. Try again imports the module again.
- **`mount` throws, rejects, or returns something that is not an object:** the same,
  titled "The <Name> tool did not start", with your error's message. Whatever you had
  put in `el` before throwing is removed, and Try again calls `mount` again on the
  empty element.
- **`activate`, `deactivate` or `reveal` throws:** the tool stays mounted and shown,
  the error goes to an error toast ("The <Name> tool had a problem when it was shown:
  …") and the frame continues as if the call had returned.
- **`unmount` throws:** the frame carries on with the other tools and removes your
  element anyway.
- Every failure is also logged with `console.error('Lantern studio: …', error)`.
- Errors thrown later, from your own event handlers, are yours: the frame cannot see
  them. Wrap risky work and tell the user with `ui.toast(message, 'error')`.

## 5. `ctx`

```js
ctx = {
  workspace,   // the app's Workspace (web/lib/workspace.js)
  runtime,     // the preview's ConsoleRuntime (web/lib/runtime.js)
  ui,          // web/lib/ui.js
  app: {
    navigate(hash),            // e.g. '#manual-wick'; leaving the studio unmounts you
    run(options?),             // build and run from the start → true when running
    stop(),                    // switch the preview off
    // not in the spec; added by the frame:
    reset(),                   // restart the loaded cart → false when the console is off
    showTool(id),              // switch tabs → Promise<boolean>
    reveal(id, target),        // switch tabs and call that tool's reveal → Promise<boolean>
    activeTool,                // 'code' | 'sprites' | 'map' | 'sound' | 'debug'
  },
}
```

The same frozen object is given to every tool. Tool ids are `code`, `sprites`, `map`,
`sound` and `debug`.

### `ctx.app.run({ focus, quiet })`

What the Run button and `mod+Enter` do: `workspace.build()`, and if the cart builds,
`runtime.load(rom, { saveKey })` then `runtime.start()`. It returns `true` when the
cart is running. When the build fails nothing is loaded (a game that was already
running keeps running), the status line flashes, an error toast offers to show the
first error, and it returns `false`.

- `focus: true` gives the preview screen the keyboard (the Run button does this;
  `mod+Enter` does not, so typing continues in the editor). Escape on the screen
  gives the keyboard back to where it was.
- `quiet: true` leaves out the toast, for a tool that reports the failure itself.

### `ctx.runtime`

One `ConsoleRuntime`, owned by the frame, drawing to the preview screen. Tools may
read it and drive it: `pause()`, `resume()`, `stepFrame()`, `stepInstruction()`,
`machine` (registers, memory, breakpoints, `traceLog`), and its `'frame'`, `'state'`,
`'fault'` and `'trace'` events. The frame's lamp, glow and CPU meter follow whatever
state the runtime is in, so a debugger needs no call into the frame.

- Do not call `runtime.load()` or `runtime.destroy()`, and do not replace the canvas.
  To run the cart call `ctx.app.run()`, so that the build status, the save key and the
  read-outs stay right.
- The ROM on the console is `runtime.machine.rom` (`null` before the first Run); its
  `debug` table is what maps a PC to a function and a source line. A new Run shows as
  a `'state'` event to `'running'`; compare `runtime.machine.rom` with the one you
  indexed to notice a new build.
- The ROM that is running can be older than the cart: after an edit the old game runs
  on until the next Run. `runtime.machine.rom === workspace.lastBuild?.rom` tells you
  whether the two agree.
- The frame stops the console when another cart is loaded (`workspace` `'load'`) and
  when the studio is left.
- The preview's SAVE bytes are kept under `studio-<slug or title>`, apart from the
  player's.

### `ctx.workspace`

The cart lives here; see `web/lib/workspace.js` for the full API.

- Change the cart only inside `workspace.edit(section, label, fn, { merge })`. The
  label is shown to the user ("Undo: Draw on sprite 12"), so write it as a short
  action, and pass `{ merge: true }` for the steps of one gesture.
- React to `'change'` (your sections may have been edited by you, by undo/redo or by
  another tool) and to `'load'` (a different cart: drop selections, cursors and
  anything indexed by position).
- **Undo and redo belong to the frame**: buttons in the top bar and `mod+Z` /
  `mod+shift+Z`, bound on the document for as long as the studio is open. They act on
  the workspace history even when focus is in a text field, so the editor's own typing
  must go through `workspace.edit` (with merge) for undo to do what the user expects.
  A tool that truly needs the chord for itself binds it on its own root with
  `ui.keys.bind(root, 'mod+z', fn)`: the innermost binding wins while focus is inside.
- When an undo or redo changes a section that the tool on screen does not show, the
  frame announces it with a toast ("Undid: Edit cart details"). Which tool shows what:
  code → `code`; sprites → `sprites`, `flags`; map → `map`; sound → `audio`; debug
  and the cart header (`meta`) → none.

## 6. Builds and the status line

The frame keeps the cart built without running it: 350 ms after the last `'change'`
(at once after a `'load'`) it calls `workspace.build()`. Every build, whoever asked
for it, is announced by the workspace's `'build'` event, and the preview's status
line, problem list and ROM/RAM meters show it.

- A tool that wants diagnostics listens for `'build'` (`event.detail` is the
  `buildCart` result) or reads `workspace.lastBuild`. Do not run a second compiler
  pass on a timer of your own; if you need a result sooner than 350 ms, call
  `workspace.build()` (it is cached per revision) and everyone gets the event.
- Compile diagnostics carry `line` and `col`, 1-based, within the code section. That
  is the line number the Code tool shows in its gutter and the one `reveal` receives.
- The **Code tab's badge** (the count of errors in the code) is set by the frame. A
  failed tool's `!` badge is too. Tools do not set tab badges.

## 7. `reveal(target)`: "take me there"

Clicking a problem in the status list, the "Go to line" button of a fault report, or
the "Show" action of a failed Run switches to the tool that owns the place and then
calls its handle:

```js
handle.reveal(target)   // after mount and after activate(); your el is visible
```

`reveal` should bring the place into view, select or mark it, and take keyboard
focus. It is optional: without it the tab still switches. Targets are plain objects;
ignore fields you do not know, and never throw for a place that no longer exists.

| Tool | Target | Sent by the frame today |
| --- | --- | --- |
| `code` | `{ line, col?, message?, code? }`: `line` and `col` are 1-based in the code section; `message` and `code` are the diagnostic's, when there is one | build errors and warnings from the compiler, cart errors in the code section, runtime faults |
| `sprites` | `{ sprite?: 0..255 }` | cart errors in the sprites or flags sections (no index: the target is `{}`) |
| `map` | `{ x?: 0..127, y?: 0..63 }` in tiles | cart errors in the map section (`{}`) |
| `sound` | `{ instrument?, pattern?, row?, song? }` | cart errors in the audio sections (`{}`) |
| `debug` | `{ pc?: number }` | nothing yet |

Tools can send each other there with `ctx.app.reveal(id, target)`: the debugger's
source-line view can call `ctx.app.reveal('code', { line })`, the map editor's sprite
picker `ctx.app.reveal('sprites', { sprite })`. It resolves `true` when the tool was
shown and its `reveal` returned without throwing, `false` otherwise (an unknown id,
a tool that failed to start, or a handle without `reveal`).

A problem in the cart's header (title, author, …) has no tool: the frame opens the
Cart details dialog instead.

## 8. Keyboard

| Chord | Who | What |
| --- | --- | --- |
| `mod+Enter` | frame | build and run; focus stays where it is |
| `mod+Z`, `mod+shift+Z` | frame | workspace undo and redo |
| `mod+S` | shell | save the draft now (it is also saved by itself after every change) |
| arrows, WASD, Z/K/Space, X/L, Enter | runtime | the pad, only while the preview screen has focus |
| `Escape` on the preview screen | frame | give the keyboard back |

Bind your own shortcuts on your root element with `ui.keys.bind(root, chord, fn)` so
they apply only while focus is inside your tool, and unbind them in `unmount`. Leave
the chords above alone unless you mean to override them, and nothing fires behind an
open dialog.

## 9. What the frame keeps for itself

- **The top bar**: back to the library, the cart title (opens Cart details: title,
  author, description, genre, poster tick, demo input; one undo step labelled "Edit
  cart details" on the `meta` section), undo, redo, Import, Export, Play.
- **Files dropped anywhere on the studio** are taken as a cart to import. A tool
  should not accept file drops of its own. Dragging text or your own data inside a
  tool is untouched (the frame reacts to `Files` only).
- **Import and "#studio-<slug>"** replace the whole cart through `workspace.load`,
  after asking when there is work that was not exported. You hear `'load'`.
- **Dialogs and toasts** are the kit's (`ui.dialog`, `ui.toast`); when the studio is
  left with a dialog open the frame closes it.
- **Storage keys**: `lantern.studio.prefs` (the last tab), `lantern.studio.preview`
  (mute), `lantern.split.studio.preview` (the split). Tools use
  `lantern.tool.<name>`.

## 10. Testing a tool inside the frame

Before the studio mounts, a page can replace any tool's loader:

```js
window.lanternStudioTools = { sprites: () => import('./tests/ui/tool-sprites/fixture.js') }
```

Each entry is a function returning a promise of a module (an object with `mount`).
`tests/ui/studio/fixtures/tools.js` has stand-ins that record every call the frame
makes, and `tests/ui/studio/tools.mjs` shows how a run-script uses them. Selectors a
run-script can rely on:

| Selector | What |
| --- | --- |
| `.studio[data-tool]` | the frame; `data-tool` is the active tool id |
| `.lt-tab[data-id=<id>]` | a tool's tab |
| `.studio-tool[data-tool=<id>][data-state]` | a tool's element; state is `idle`, `loading`, `ready` or `failed` |
| `.studio-preview[data-state][data-build][data-scale]` | the preview: runtime state, `none` / `ok` / `warn` / `error`, and the screen's scale |
| `[data-action=run]`, `stop`, `reset`, `mute` | the preview's buttons |
| `.studio-preview__canvas` | the screen (192 × 128 backing store) |
| `.studio-status__text`, `.studio-problem` | the status line and its problem rows (`data-severity`, `data-line`) |
| `[data-meter=cpu] [role=meter]`, `rom`, `ram` | the meters (`aria-valuenow`, `aria-valuetext`) |
| `[data-action=back]`, `details`, `undo`, `redo`, `import`, `export`, `play` | the top bar |
