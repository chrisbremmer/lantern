# Lantern in the browser — integration report

The browser app (docs/spec/08-web.md) as it stands after integration on 2026-12-17:
what works and how that was checked, what is missing or weak, the size of a hosted
copy, and a summary of every core issue the web agents wrote up in
`notes/issues/web-*.md`.

## How to check it yourself

```bash
npm test                                             # everything, incl. the two below (~70 s)
node --test tests/ui/smoke.test.js                   # the whole-app walk in headless Chrome (~40 s)
node --test tests/unit/web/integrate/hosting.test.js # 08-web.md §1, file by file
node scripts/browser.js run tests/ui/smoke.mjs       # same walk; screenshots in out/ui/smoke/
```

## What works, and how it was verified

**`npm test`: 4,808 tests, 4,808 pass** (68 s), with 15 games in the library. Before
integration the only failure was the out-of-date `games/index.json`. A 16th game
(`lamplighter`) arrived afterwards. The index was regenerated for it and the smoke walk
rerun and passed, but the full `npm test` was not rerun after that.

**The smoke walk** (`tests/ui/smoke.mjs`, run by `tests/ui/smoke.test.js`). It is one
`scripts/browser.js` run-script on the real page at 1280 × 800, then 390 × 844 with touch.
It fails on any console error, uncaught exception, failed request or native dialog. In
order, it:

1. **Library.** Checks there is one cartridge per entry in `games/index.json`, plus the
   New cart card, and that the posters in view are drawn from the running games.
2. **Every game in the player** (all 16 at the last run). For each one it powers on with a click,
   presses START, arrows, A and B with real key events, and checks that the player is
   still `running` (no fault) and the screen shows something.
3. **Player input.** Pressing Z on Hello Lantern draws the chime ring: it counts
   lantern-yellow pixels before and after. Pause and resume are also checked.
4. **Studio, every tool**, on `#studio-hello-lantern`. Each tab must show only its own
   tool. The edits, made with real mouse and key events and each read back from the
   cart bytes:
   - **Sprites:** a pencil stroke paints sprite 4's top row in colour 7.
   - **Map:** a sprite-4 tile is stamped at cell (2, 2).
   - **Sound:** Q enters C-5 on row 3 of pattern 0.
   - **Code:** `clear(1)` is typed over to `clear(2)`, and a new line
     `sprite(4, 0, 120)` is added.
5. **Running the edits.** The preview's pixels show the result: the background is dusk
   and not plum, the edited sprite is at (0, 120), and the stamped tile is at (16, 16).
6. **Debugger.** Pause marks the current instruction. Step instruction moves the PC.
   Step frame advances the cart's `t` by exactly 1. Continue runs again.
7. **`#play`** runs the edited workspace cart, not the library copy.
8. **Manual.** Every page (19) renders text, search returns results, and an unknown
   page shows a "No such page" note. **Try it** asks before replacing the edited cart,
   puts the snippet into the studio, and the snippet runs.
9. **`#kit`**, the component gallery.
10. **`claude.hot`.** A stand-in host is installed before boot. The test checks that
    `web/app.js` registers the snapshot, and that the snapshot holds the route and the
    cart text. Then `localStorage` is made to throw, the page is reloaded with no hash,
    and the route and cart come back from `claude.hot.data` alone.
11. **Phone** (390 × 844, touch). The library fits with no sideways scrolling, the
    player shows its on-screen pad, the studio shows the "needs a bigger screen" note,
    and the manual works.

On every route the walk also checks the run-time half of §1: every `<a href>` is a
plain `#name` the router knows and not a reserved name; every resource the page loaded
(`performance.getEntriesByType('resource')`) came from its own origin; there is no
query string; nothing scrolls sideways. An init script also wraps `AudioContext`,
`requestFullscreen` and `requestPointerLock` and records `navigator.userActivation` at
each call. The walk asserts that the library creates no AudioContext, and that every
context was created during a click or key press.

I opened and looked at the screenshots: the library (top and bottom of a 15-game shelf),
each tool after its edit, the running preview, the debugger paused, Try it (dialog and
studio), the restored hot reload, the kit, two game screens (Lumen Racer, Hollow Golf),
and the phone
library, player and studio note. Two things that looked wrong were not bugs:

- The phone player looked washed out because the screenshot was taken during the
  power-on flash. The pixel under it is plum; the smoke script now waits for the flash
  to end.
- Two posters in the first library shot were still a single dot. They draw once
  rendered; the smoke script now waits for every poster in view.

**Hosting rules, file by file** (`tests/unit/web/integrate/hosting.test.js`, 13 tests).
It covers `index.html` and everything under `web/` (JS with comments and string
contents stripped, CSS, HTML, manual Markdown):

- Imports are relative and resolve inside the repository.
- Every module the page reaches in `src/` is free of `node:`, `process`, `Buffer` and
  `require`.
- No absolute `/` paths in imports, `fetch`, `new URL`, `href`/`src`, CSS `url()` or
  Markdown links.
- No URLs to other hosts (XML namespace names excepted).
- No `alert`, `confirm`, `prompt`, `window.open`, `print()`, service workers, iframes or
  media capture.
- Route literals in links, `navigate()` and `location.hash` are plain, known `#name`s,
  and none is reserved. There is no `pushState`, `replaceState` or `location.search`.
- `localStorage`, `sessionStorage`, `indexedDB` and cookies are touched only in the two
  wrappers. Both are exercised with a storage that throws on every call and one that is
  missing.
- `AudioContext` appears only in `web/lib/audio-out.js`. Constructing an `AudioOut`
  creates no context; `unlock()` creates exactly one, and a refusal returns false.
  `unlock()` is called only from the runtime's pointerdown/keydown listeners and the
  sound tool. Fullscreen is requested only by the player.
- Clipboard text goes through `ui.copyText`, which has a textarea fallback. The
  player's image copy is in a try/catch.
- The `claude.hot` snapshot and restore are wired in `web/app.js`, with the hot data
  tried before `localStorage`.
- `index.html` has the title, then claude:search (2–4 sentences), then a viewport
  without `viewport-fit`.

To prove the checks have teeth I planted a file in `web/` with one violation of each
kind. 8 of the 13 tests failed, one per rule (the other five are not about such a file).
I then removed it. Nothing in the real tree violates §1.

**Every other agent's run-script** (90 files under `tests/ui/`) was run against the
grown library. The ones that need a generated shelf were run with the `--root` and
`--mobile` setups their headers give. Results:

- After the test fixes below, the final rerun against the 15-game library was 90 runs
  and 90 passes: 81 plain scripts, plus 9 runs with the `--root` and `--mobile` setups
  their headers give.
- Three files exit with "no default export". They are helper modules that other
  scripts import, not run-scripts: `review-library-player/kit.mjs`,
  `tool-code/big-program.mjs`, `tool-code/png.mjs`.

## Changes made during integration

- **A dialog that had been answered still caught the next click.** During its
  fade-out the backdrop (`.lt-backdrop.is-leaving`) covered the whole page and
  swallowed the first click after any dialog closed. For example, Run right after
  Try it's "Open the example" did nothing. The same was true of leaving toasts.
  Fixed with `pointer-events: none` in `web/styles/components.css`; found by the
  smoke walk.
- **Run-scripts written before the real tools and the full library existed:**
  - `studio/journey.mjs` clicked the bare `[data-action=run]`, which matches the Debug
    tool's hidden Run button once that tab has been opened. It now uses
    `.studio-preview [data-action=…]`.
  - `studio/sizes.mjs` expected a focus outline on the code textarea. The Code tool
    draws it on the editor box, by design. The test also walked only 12 Tab stops, and
    the Code tool adds four, so it now walks further and ignores the moment focus
    leaves the page.
  - `review-library-player/phone.mjs` assumed Hello Lantern is the first card.
  - `review-library-player/library.mjs` compared a poster once, 700 ms after focus.
    Deepvault, now the first card, stands still for about a second in its demo, so it
    now polls for up to 2.5 s. A probe showed focus lights the card at once
    (`data-lit=true`, 8 distinct frames in 2 s).
- **`games/index.json` regenerated:** 16 games.

## A hosted copy

Counted from what the page can reach: `index.html`, its 12 style sheets, the module
graph from `web/app.js` (followed into `src/`), everything under `web/manual/` (the
manual fetches it) and `games/index.json` plus the 16 carts.

| Part | Files | Bytes |
|---|---:|---:|
| index.html | 1 | 2,474 |
| web/ (modules, styles, manual) | 158 | 1,516,305 |
| src/wick | 7 | 130,166 |
| src/machine | 5 | 124,015 |
| src/cart | 3 | 68,213 |
| src/host (input.js, starter.js, report.js) | 3 | 20,806 |
| src/spec | 2 | 11,246 |
| src/asm | 1 | 5,370 |
| games/ (index.json + 16 carts) | 17 | 932,484 |
| **Total** | **197** | **2,811,079 (2.7 MiB)** |

Copying whole directories instead (`index.html`, all of `web/`, `src/` without `src/cli`
and the unused part of `src/host`, the carts and the index) gives 200 files and
2,844,359 bytes. The three extra files are `web/dev/runtime.html` (the runtime area's
manual test page), `web/lib/ui/placeholder.js` (nothing imports it any more) and
`web/.gitkeep`. Every file in `src/asm`, `src/cart`, `src/machine`, `src/spec` and
`src/wick` is used. `src/host/headless.js`, `png.js` and `wav.js` are not.

## Missing or weak

**The game shelf is still moving.** Game agents were adding carts throughout this run:

- There were 10 games when I started and 16 at the end.
- When I last regenerated the index, `dusk-and-dawn`, `hollow-golf` and `lamplighter`
  were not yet committed by their owners, and `deepvault`, `lumen-racer` and
  `paper-boat` had uncommitted changes.
- The committed `games/index.json` lists them, so it matches the files on disk but not
  the last commit of those carts.
- Whoever lands the last game must run `node scripts/build-library.js` and commit the
  index. `tests/unit/web/library/build-library.test.js` fails until they do, which is
  intended.

**Not verifiable here:**

- **Real sound.** The harness's audio is muted, and Chrome starts an `AudioContext`
  running without a click there. So I checked that contexts are created during a
  gesture, but not that the power-on click is needed, and not how anything sounds.
- **Gamepads.**
- **The real hosted sandbox.** `claude.hot` was played by a stand-in with the
  documented shape; I have not run the page inside the actual host.
- **The primary clipboard path.** The harness denies the clipboard; the fallback path
  runs and the primary path was only stubbed.
- **A real refusal of fullscreen or pointer lock.**
- **Moving the window to a display of another density.**

**Weak spots in the UI** (mostly from the review notes; still open):

- **Toasts** sit top-centre. In the studio they cover the tool tabs, tool bars and, at
  900 px, the preview's Run button, for seconds. Four separate reviewers reported this.
  It wants per-view anchoring in `ui.toast`.
- **Try it** opens the studio on whichever tool was last used, which can be the
  Debugger rather than the code you came to see.
- **The Debug tool uses `data-action="run"`, `pause` and so on** on its own buttons,
  although `docs/studio-tools.md` reserves those hook names for the preview. I fixed
  the scripts, not the names.
- **Studio:**
  - At 900–1000 px the five tool tabs do not all fit, and the strip scrolls with no hint.
  - Shrinking an open window keeps the preview wide.
  - The preview column has about 280 px of empty bench at 1280 × 800.
- **Map:**
  - "Zoom to fit" cannot fit the 128 × 64 map at 1280 × 800.
  - After undoing a selection move, the dashed selection stays where the tiles went.
  - Its tool buttons are smaller than the Sprites tool's.
- **Sound:**
  - The tool's playback mixes with a running cart's music.
  - Below ~1000 px the instrument list and pattern picker are hidden.
- **Manual:** tutorial step 7's text route makes the reader type a 30-line listing.
- **Phone player:** a tall empty band sits between the controls and the pad.
- **Router:** `#play-HELLO-LANTERN` silently becomes the library, while
  `#play-no-such-game` gets a friendly page.
- **`ui.exportDialog`** does not report whether a copy was taken. The studio infers it
  from button clicks, so a blocked "Save file" still counts as exported. The draft is
  kept regardless.
- **The smoke walk is timing-sensitive** in a few places (it waits for posters, flashes
  and dialogs to fade).
  - Since its last fix it has passed every run: standalone, once alone under
    `node --test`, and once inside `npm test`, with 10, 15 and 16 games. That makes
    5 standalone runs in all.
  - Its earlier failures were all mistakes in the walk, apart from the backdrop bug
    above: a hash change taken for a reload, step frame judged by moving pixels, and a
    trailing newline.
  - On a heavily loaded machine, its `waitFor` timeouts (up to 60 s for posters) are
    what would give first.

## Core issues written up by the web agents (`notes/issues/web-*.md`)

None of them blocked the app; each has a workaround in place or needs none.

1. **`src/host` modules are used by the page** (web-runtime §12, web-workspace §4,
   web-studio B). `src/host/input.js` (input scripts), `starter.js` (the New cart) and
   `report.js` (the fault screen) are loaded in the browser, although
   07-interfaces.md calls `src/host` Node-only. They import nothing from Node today.
   The new hosting test fails if anything the page reaches in `src/` ever does. Moving
   them under `src/cart/` or `src/spec/`, or saying in the spec that they are
   isomorphic, would make the layering honest.
2. **`machine.resume()` only arms the "do not stop here again" skip when `tick()`
   itself hit the breakpoint** (web-runtime A). A host that paused between ticks, or
   stepped onto a breakpoint, stops again at once with 0 cycles run. Workaround: the
   runtime sets `machine.paused = true` before `resume()`.
3. **`step()` semantics the debugger has to know** (web-runtime B):
   - entering an entry also executes its first instruction;
   - after the final `RET`, the PC shows that `RET`;
   - `step()` never ticks the sound chip, while `tick()` does on the tick that stops at
     a breakpoint.
4. **`Apu.render` allocates about 25 KB per tick in Chrome** (web-runtime C). The
   cause is short-lived heap numbers in `mixVoice`, about 1.5 MB/s of garbage. The
   time cost is negligible.
5. **The machine allocates `front` and `frontPalette` every frame by design**
   (web-runtime D), and tick time is ~1.7 ms back to back but ~4 ms (p95 6.6 ms) at
   one tick per animation frame (web-runtime E). These are notes, not requests.
6. **A section-like line inside the code (`== map ==`) gives a cart diagnostic with
   `line: 0`** (web-workspace §2, web-studio C). The line is only in the message text,
   so "click to jump" and the gutter marker had nowhere to go. The studio parses the
   line out of the message, and such a cart cannot be serialised, so the workspace
   reports instead of throwing.
7. **Trailing blank lines of `cart.code` do not survive `serializeCart` → `parseCart`**
   (web-workspace §3). 06-cart.md promises the round trip "for every valid cart
   object". Harmless in practice; the claude.hot check in the smoke walk compares
   trimmed code for this reason.
8. **A header value containing a line break is flattened by `serializeCart` while
   `validateCart` says nothing** (web-studio D). The studio cleans header values first,
   so the UI cannot reach it.
9. **`rom.meta` carries only title, author and desc** (web-workspace §1), so the index
   is built from cart text, not ROMs. This is by the spec; noted as the reason.

Gaps in shared web modules, worked around inside the tools:

- `ui.exportDialog` result (web-studio A).
- No step-over or step-out icons and no virtual list in the kit (web-debug).
- `split()` has no `maxFraction` and `select()` has no small size (web-map).
- The workspace does not say whether an edit merged (web-tool-code 1).

Harness notes (web-runtime):

- `page.eval` runs with a user gesture that Chrome keeps for 5 s, so anything checked
  through it looks user-initiated.
- Lifting one of several touch fingers sends no event until the last is lifted.

No new core bug was found during integration.
