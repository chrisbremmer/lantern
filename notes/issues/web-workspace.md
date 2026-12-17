# Web: workspace and library — notes

Area: `web/lib/workspace.js`, `web/lib/workspace/`, `web/lib/library.js`,
`web/lib/library/`, `scripts/build-library.js`, `games/index.json`,
`games/hello-lantern.lantern`. Tests: `tests/unit/web/workspace/`,
`tests/unit/web/library/`, browser run-scripts in `tests/ui/workspace/`.

## Core: observations (nothing here blocks the web app)

### 1. Unknown header keys are preserved — no issue

Asked to check. `parseCart` keeps every header key in `cart.meta` in file order and
`serializeCart` writes them back after `title`/`author`/`desc`; values containing
colons (the `demo` script) stay whole. `tests/unit/web/library/build-library.test.js`
("the cart format keeps the header keys the index is made from") pins this.

`rom.meta` carries only `title`, `author`, `desc` (as 06-cart.md §3 says), so a binary
`.rom` loses `genre`/`poster`/`demo`. The index is therefore generated from the cart
text, never from ROMs. Not a bug, just the reason.

### 2. A section-like line in the code gives a build error with no line number

```js
import { emptyCart } from './src/cart/text.js'
import { buildCart } from './src/cart/build.js'
const cart = emptyCart()
cart.code = 'fn init() { }\n== map =='
buildCart(cart).errors
// [{ stage: 'cart', code: 'E_CART', section: 'code', line: 0, col: 1, cartLine: 0,
//    message: 'code line 2 ("== map ==") would be read as a section line when the cart is loaded; …' }]
```

`validateCart` knows the code line (it is in the message) but the diagnostic has
`line: 0` and `cartLine: 0`, so the studio's "click the error to jump" has nowhere to
go and the code editor cannot put a gutter marker on it. A `line` (code-section line)
on this diagnostic would fix it.

Consequence handled in the workspace: such a cart cannot be serialised at all
(`serializeCart` throws), so `Workspace.toText()` throws for it. `textOrNull()`,
`problems()`, `draftOf()` and `saveDraft()` report it instead of throwing, and
`build()` returns the error above. The edit itself is accepted (it is the author's
typing), and undo gets out of it.

### 3. Trailing blank lines in `code` do not round-trip

`serializeCart` documents that it drops trailing blank lines of `cart.code`, so
`parseCart(serializeCart(c)).cart.code !== c.code` when the code ends in `"\n"`.
06-cart.md §2 promises the round trip "for every valid cart object" without saying
that such code is not valid. Harmless for the workspace (the editor's text and the
saved draft differ by trailing newlines only), but two different `cart.code` values
give the same `toText()`.

### 4. `web/` imports a module from `src/host`

07-interfaces.md lists `src/host` as Node-only. `web/lib/workspace/starter.js`
imports `src/host/starter.js` (so "New cart" and `lantern new` are the same cart).
The file has no imports and touches no Node API; `tests/unit/web/workspace/starter.test.js`
fails if that changes. Moving `starter.js` under `src/cart/` (or saying in the spec that
it is isomorphic) would make the layering honest. (`web/lib/runtime/poster.js` does the
same with `src/host/input.js`.)

## Readings of docs/spec/08-web.md I settled on

- **`build()` "emits 'build'"** — on every call, cached or not, so a Run button that
  waits for the event works twice in a row. A cached result is the same object
  (`===`) as last time; `workspace.lastBuild` is the result while it is fresh, else null.
- **'change' is also emitted for undo and redo.** Detail is
  `{ section, label, kind: 'edit' | 'undo' | 'redo', sections }`. One event per section
  that actually changed, so `e.detail.section === 'sprites'` filters always work.
- **`edit` and sections.** The history stores a patch per changed section (the changed
  byte range, or the changed stretch of text), not whole copies. Before each edit the
  four byte sections are copied into one reused scratch buffer (20 KB) so that a
  change `fn` makes *outside* the named section is still found, recorded and undone,
  instead of silently escaping undo. `section` may be a list.
- **Invalid edits are refused.** An edit that leaves the cart impossible to save (a
  non-string header value, sound bytes the text format cannot hold such as pattern
  data beyond `length`, a member of the wrong type or size) is rolled back and
  `edit()` throws `WorkspaceEditError`. Tools must keep the audio bytes expressible
  (06-cart.md §2, last paragraph).
- **`{ merge: true }` and "one gesture".** A merge edit joins the previous step when
  that step has the same label, was made with `merge`, nothing else happened since,
  and it was last touched ≤ 1 s ago (the window slides). `breakMerge()` ends a gesture
  explicitly (pointer-up, blur). Merged edits that cancel out leave no step.
- **`dirty`** follows the history: undoing back to the loaded state clears it.
  `markClean()` moves the clean point; `load(…, { dirty: true })` restores a draft as
  edited.
- **`load` of something that is not a cart** throws `CartLoadError` (with `.errors`)
  and leaves the workspace untouched. It returns `{ warnings }`.
- **A new `Workspace()` holds the starter cart**, so `#studio` and `#play` have
  something that runs before anything is loaded.
- **History bound**: 200 steps (`historyLimit` option).

## Library

- `games/index.json` has all of `slug file title author desc genre poster` for every
  game and `demo` only when the cart has one; `Library.index()` fills in defaults
  (`poster` 120, `demo` '') so consumers always get all eight keys.
- `Library.game(slug)` never rejects. Build failures are cached; fetch failures are
  not (the next call retries). A game whose code does not compile still returns its
  `text`, so the studio can open it to fix it.
- `scripts/build-library.js` also plays each cart to its poster tick on its demo
  script and treats a fault as an error (the card would show a fault). A poster tick
  beyond 3600 (one minute) is an error too: every tick up to the poster has to be run,
  by this script and by the library card, so the limit is what bounds that work.
  Warnings: missing author/desc/genre, a flat-colour poster frame, two carts with one
  title. `--check` validates and compares without writing;
  `--keep-going` writes the carts that pass.
- `tests/unit/web/library/build-library.test.js` runs `--check` on the real `games/`:
  **it fails when a cart is added or its header changed without regenerating the
  index**, and when any cart in `games/` does not pass. That is intended; run
  `node scripts/build-library.js`.
- I first wrote a poster runner in `web/lib/library/poster.js`; the runtime area
  already has `web/lib/runtime/poster.js`, so mine was removed. `build-library.js` uses
  the core `runCart`.
