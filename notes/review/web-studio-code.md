# Review: the Studio frame and the Code tool (`#studio`, `#studio-hello-lantern`)

Reviewer with fresh eyes, after the builders finished. I drove the real page with
`scripts/browser.js` first (scripts in `tests/ui/review-studio-code/`, screenshots in
`out/ui/review-studio-code/`), then read the code to fix what I found.

What I tried: writing a small game from an emptied editor by typing (auto-indent,
completion, live errors, Run, moving with the arrows), breaking it while it ran,
clicking problems, undo/redo in bulk and at awkward moments (find box, dialogs, other
tabs, after Run), Import (empty, junk, a broken cart, over unsaved work), Export
(copy), dropping files, `#studio-<slug>` over unsaved work and with a missing slug,
fast route switching, reloads (with a dialog open, right after typing, after undoing),
hammering Run/Stop/Reset, keyboard-only walks, a 3,000-line paste, widths 1440, 1280,
1000, 900 and the phone note at 390 × 844.

Regression checks: `tests/ui/review-studio-code/regressions.mjs` (R1–R11),
`tests/ui/review-studio-code/drafts.mjs` (R12) and
`tests/unit/web/review-studio-code/status-note.test.js`. Each was run against the code
before the fix where that was practical (R1 and R12 fail there) and passes now.
`explore*.mjs` and `details.mjs` are the exploratory walks; they print what they find
and assert little.

## Defects

| # | Severity | Defect | Status |
|---|----------|--------|--------|
| 1 | High | **mod+Z in a dialog or on a button undid the cart behind it.** Chrome keeps one undo stack per page; mod+Z with focus in the Export dialog, the Cart details title field or on the Run button reached the code textarea as a `historyUndo` `beforeinput`, and the editor called `workspace.undo()`. The Export dialog then showed text that no longer matched the cart. | Fixed — `web/tools/code/editor.js` acts on `historyUndo`/`historyRedo` only while the textarea has focus (and always cancels it). R1. |
| 2 | High | **A wide preview left no room for the tool.** The preview's width is remembered (`lantern.split.studio.preview`). Dragged to its widest (864 px) and then shown on a narrower window, the tool area was 128 px at 1000 px and **28 px at 900 px** — the editor gone, and still so after a reload. | Fixed — `web/styles/studio.css` caps the preview column so the tool area keeps 408 px (the narrowest the tools are tested at, `tests/ui/tool-code/contract.mjs`). R6. |
| 3 | High | **Undone edits came back after a reload.** The shell saved the draft only while the cart was "edited"; undoing back to the loaded cart made it clean, so the last saved draft (with the edits) came back on reload, marked edited. | Fixed — `web/app.js` (shared; small edit, own commit) saves after any change, also one that makes the cart clean, and on page hide when something changed. R12 (`drafts.mjs`). |
| 4 | Medium | **Memory meters kept the previous cart's sizes.** After importing (or opening) a cart that does not build, ROM/RAM still showed the old cart's 408 B / 44 B. | Fixed — `web/views/studio/preview.js` zeroes and marks the meters stale on `load`. R3. |
| 5 | Medium | **No way back to a library game as the library has it.** `#studio-<slug>` keeps the edits when the workspace already holds that game (right for a reload), but did so silently, and "Open in studio" from the library led to the same edited copy: a dead end. | Fixed — `web/views/studio.js` shows "Your edited copy of “…”" with **Start over** (asks first if the work was not exported, then loads the library's copy). R10. |
| 6 | Medium | **mod+Z in the find box undid the code**, not the text typed in the box. | Fixed — `web/tools/code.js` keeps mod+Z / mod+shift+Z inside the find bar's inputs (the browser undoes the box). The studio's documented contract (docs/studio-tools.md: undo in a tool's text field is the workspace's) is unchanged. R2. |
| 7 | Low | **Pressing Run on a cart that does not build piled up identical toasts** (four on screen after four presses, over the editor). | Fixed — one "not run" note at a time (`preview.js`). R4. |
| 8 | Low | **The browser-tab title lost the cart's name** after "Keep my cart" (`#studio-<slug>` → `#studio`): it read "Studio — Lantern". | Fixed — `studio.js` sets it again in `update(route)`. R5. |
| 9 | Low | **A cart without `draw()` ran to a dark screen with no word why** — the first thing someone starting from an empty cart meets. | Fixed — the status line has a note: "There is no draw() function, so nothing is drawn on the screen." (`status.js`, `preview.js`, `studio.css`). R9 + unit test. |
| 10 | Low | **While the code does not build, the running preview is the old cart** and nothing said so (lamp "Running", status "Build failed"). | Fixed — note "The screen still runs the cart as it was when it last built." while running or paused. R11. |
| 11 | Low | **A tab chosen with the arrow keys stayed half hidden** when the tab strip scrolls (tool area under ~500 px). | Fixed — `web/lib/ui/controls.js` (shared; one line, own commit) scrolls it into view. R6. |
| 12 | Low | Outdent / Indent in the code toolbar are a bare pair of chevrons beside "Comment", which reads as previous/next. | Not fixed. Labelled buttons do not fit the 408 px tool area the toolbar is tested at; the tooltips and accessible names say Outdent / Indent. A distinct indent icon in the shared set would solve it. |
| 13 | Low | Toasts appear top-centre of the page and cover the Sound/Debug tabs for a few seconds. | Not fixed (shared toast placement in components.css; not worth a cross-cutting change during review). |
| 14 | Low | With the default 432 px preview on a 900–1000 px window the five tabs do not all fit; the strip scrolls sideways with no visible hint that there is more. | Not fixed (by design of the kit's tab strip; keyboard now reaches every tab fully, #11). |

### Checked and fine (no change)

- Typing a program with auto-indent, bracket matching, completion (opens after two
  letters), live re-check (red within ~300 ms), gutter markers with the message on
  hover, problem rows in both lists jump to line and column and pin the message.
- Import refuses empty text and non-carts with a message that names the first line;
  a cart that does not compile still loads (the studio is where it gets fixed); import
  and drop over unsaved work ask first; Keep / Export first / Replace work.
- Reload with a dialog open, fast route switching (library → studio → manual → play →
  studio within 60 ms each): one studio, no errors, edits kept.
- `#studio-no-such-game`: toast, cart untouched, address settles on `#studio`.
- Phone (390 × 844): the "needs a bigger screen" note with Play / Library.
- A 130 KB paste takes ~5 s in headless Chrome — the same as a plain `<textarea>` with
  `execCommand('insertText')`; typing afterwards is 5–10 ms a key; a build is ~50 ms.

## Spec check, docs/spec/08-web.md §6 Studio and Code

Present: tools by tabs (Code, Sprites, Map, Sound, Debug); preview with Run / Stop /
Reset, build status line with errors and line numbers that jump, CPU / ROM / RAM
meters; top bar with cart title (details dialog), undo/redo, Export (copy as primary,
Save file secondary), Import (paste, file, drop), Play (the full player), back to
library; mod+Enter, mod+S, mod+Z, mod+shift+Z. Code: line numbers, highlighting,
gutter markers with hover message, problems list, debounced live check, auto-indent,
Tab / Shift+Tab, bracket matching, find (and replace, go to line), textarea over a
highlighted mirror. §4: integer-scaled screen with a faint glow; below 900 px the
bigger-screen note.

Readings, not defects: "Play full screen" opens `#play` (the player) rather than the
browser's fullscreen; Import clears undo history (06/07: `load` clears history) — the
replace dialog guards it.

## In other agents' files (reported, not changed)

- **The Debug tool reuses the preview's hook names.** `web/tools/debug.js` sets
  `data-action="run"` (and `pause`, `continue`, …) on its own buttons, but
  docs/studio-tools.md reserves `[data-action=run]`, `stop`, `reset`, `mute` for the
  preview. Once the Debug tool has been opened, `document.querySelector('[data-action=run]')`
  is the hidden Debug button (0 × 0). This is why `tests/ui/studio/journey.mjs` fails
  (it fails on 7a636da, before this review, too). Suggested: `data-debug-action` in the
  debug tool. My scripts use `.studio-preview [data-action=run]`.
- **`tests/ui/studio/sizes.mjs` is stale against the real Code tool.** Its focus-ring
  walk expects an outline on the code textarea itself; the Code tool draws the ring on
  `.code-editor` (`:has(.code-input:focus-visible)`) and it is visible in the
  screenshots. The 12-stop walk also no longer reaches Run and Mute (the code tool adds
  stops). Fails before and after this review.
