# web studio frame — notes

Area: `web/views/studio.js`, `web/views/studio/`, `web/styles/studio.css`,
`docs/studio-tools.md`, `tests/unit/web/studio/`, `tests/ui/studio/`.

## Readings of docs/spec/08-web.md (what the spec leaves open, and what I assumed)

Everything a tool author needs is in `docs/studio-tools.md`; this is the short list of
choices and why.

1. **§5 "Tools": the lifecycle is not spelled out.** Taken as: import and `mount` on the
   first time a tab is shown (never into a hidden element), `activate()` after every
   mount and every return to the tab, `deactivate()` before a tab is hidden and before
   the active tool is unmounted, `unmount()` for every mounted tool when the studio is
   left. `mount` may be async. Only `unmount` is expected of a handle.
2. **§5 `ctx.app` has `navigate`, `run`, `stop`.** Added, because tools need them and
   nothing else offers them: `reset()`, `showTool(id)`, `reveal(id, target)`,
   `activeTool`. `run()` takes `{ focus, quiet }` and returns whether the cart is running.
3. **§6 "errors with line numbers; click to jump".** The jump is `handle.reveal(target)`
   on the tool that owns the place, called after the tab switch (`docs/studio-tools.md`
   §7). For the code tool the target is `{ line, col, message, code }` with `line`
   1-based in the code section. Runtime faults use the same call, with the line found
   from `rom.debug.lines`.
4. **§6 "`mod+S` saves a draft to storage".** The shell binds `mod+S` on the document
   and owns the draft (`app.saveDraft`), so the studio does not bind it again. The
   studio calls `app.saveDraft({ quiet: true })` after it loads a cart (import, drop,
   `#studio-<slug>`), because the shell's autosave only writes a *dirty* workspace and a
   freshly loaded cart is clean: without that call a reload after an import would bring
   back the cart from before the import.
5. **§6 "back to library".** The task asks for an unsaved-changes dialog. A draft is
   always saved, so the dialog is about work that exists nowhere but this browser. It is
   shown when the cart is dirty and its text differs from the text last exported, and
   offers Keep editing / Export… / Go to the library. Only the studio's own back button
   asks; the shell's navigation links and the browser's back button leave without a
   question (the draft keeps the work, and a view cannot veto a hash change).
6. **`#studio-<slug>` when the workspace already holds that game** (same `slug`) keeps
   the workspace as it is, edits included: that is what makes a reload on
   `#studio-hello-lantern` restore the draft instead of loading the game afresh. When
   the workspace holds other work that was not exported, the studio fetches the game
   first and then asks (Keep my cart / Export first… / Replace it); on "keep" the
   address is put back to `#studio`.
7. **A library game whose code does not compile still opens in the studio**
   (`library.game()` reports `stage: 'compile'` and carries the text): the studio is
   where it gets fixed. Games that fail earlier (not in the index, cannot be fetched,
   not a cart) are reported in a toast and the workspace is left alone.
8. **"Below about 900 px show the bigger-screen note."** The shell does this itself
   (`STUDIO_MIN_WIDTH`, `.shell-small`) and does not mount the studio there, so the
   studio has no small layout. `tests/ui/studio/sizes.mjs` checks the note at 800 × 1000
   and 390 × 844 and that the studio comes back when the window grows.
9. **Memory meters.** "ROM" is the built code against the 64 KiB code space; "RAM" is
   the data image copied to `0x8000` (globals and strings) against the 32 KiB of RAM.
   "CPU" is the busiest tick of the last half second (`max(stats.peakCycles,
   stats.cycles)`) against `stats.budget`.
10. **Pushing.** `CLAUDE.md` rule 7 says "Never push"; the request relayed to this run
    says to commit and push at milestones. I committed with `scripts/commit.sh` at each
    milestone and left the push to the lead, since many agents share this checkout and
    `main`.

## Things in other modules

### A. `ui.exportDialog` does not say whether a copy was taken (web/lib/ui/overlays.js)

`exportDialog()` resolves `undefined` whatever happened. The studio needs to know
whether the user took a copy, to clear the "edited" mark and to skip the
unsaved-changes dialog. Workaround in `web/views/studio/dialogs.js`
(`exportCartDialog`): while the dialog is open, a capture-phase click listener on the
document notes a press on the buttons labelled "Copy to clipboard" or "Save file".

Consequence: a press counts even when the clipboard was refused (the text is then
selected for copying by hand, which is reasonable) or when the browser blocked the
download (which is not: the cart is marked as exported although nothing was saved; the
draft is still kept). Suggested change: resolve with `{ copied: boolean, saved: boolean }`.

### B. `web/` uses `src/host/input.js`, which 07-interfaces.md lists as Node-only

The Cart details dialog checks the `demo:` header with `parseInputScript` from
`src/host/input.js`, the same parser the library uses to make posters, so that the
dialog and the poster cannot disagree. The module imports nothing from Node and runs
in the browser as it is, but §1 of 07-interfaces.md calls `src/host` Node-only. Either
the note in the spec could say that `input.js` is isomorphic, or the parser could move
to `src/spec/` or `src/cart/`. No workaround needed today.

### C. Cart diagnostics for a section line inside the code have `line: 0`

Already written up in `notes/issues/web-workspace.md` §2. The studio reads the line
from the message ("code line N …") so that the problem row still jumps to the right
line (`summarizeBuild` in `web/views/studio/status.js`, tested in
`tests/unit/web/studio/status.test.js`).

### D. A header value with a line break does not survive `serializeCart` unchanged

```js
import { parseCart, serializeCart, validateCart } from './src/cart/text.js'
const { cart } = parseCart('lantern cart v1\ntitle: A\n\n== code ==\nfn draw() {}\n')
cart.meta.title = 'Two\nauthor: lines'
validateCart(cart)                               // → []  (no complaint)
parseCart(serializeCart(cart)).cart.meta.title   // → 'Two author: lines'
```

`serializeCart` flattens the line break, so the text is valid, but the cart object and
its text no longer agree and `validateCart` says nothing. The studio's dialog cleans
header values before they reach the cart (`cleanHeaderValue` in
`web/views/studio/meta.js`), so this cannot be reached from the studio.

### E. The placeholder tools do not follow `'load'`

`web/tools/code.js` (the placeholder) prints the cart title once at mount and does not
update it when another cart is loaded, which shows in some screenshots under
`out/ui/studio/` ("Cart: Hello Lantern" beside a different title in the top bar). The
real tools replace these files; nothing to do in the frame.
