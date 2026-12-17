# Code tool (web/tools/code.js): readings of the spec and gaps found

## Readings where the spec leaves a choice

- **Undo labels.** Typing is recorded as `workspace.edit('code', 'typing', …, { merge: true })`
  as the brief says, so the frame's toast reads "Undid: typing". Enter starts a new
  step (it calls `breakMerge()`), as do caret jumps (click, arrow keys) and blur.
  Commands have their own steps: Indent, Outdent, Toggle comment, Paste, Cut, Move
  text, Replace, Replace all.
- **Live re-check.** studio-tools.md §6 says not to run a compiler pass on a private
  timer. The tool calls `workspace.build()` 250 ms after the last keystroke, and only
  when `workspace.lastBuild` is null (nothing built for this revision yet). The frame's
  own build at 350 ms then hits the cache. Diagnostics come only from the `'build'`
  event, and only from a build of the current revision.
- **Shortcuts** (bound on the tool's root, so only while focus is inside it): mod+F
  find, Enter / Shift+Enter next / previous in the find box, F3 / Shift+F3 too, mod+G
  go to line (accepts `12` or `12:5`), mod+/ comment, Tab / Shift+Tab indent,
  Ctrl+Space completion, Escape closes the find bar. Escape then Tab moves the focus
  out of the editor (Tab otherwise indents); the textarea's description says so.
- **Completion** opens by itself after two letters of a name. Tab takes the item; Enter
  takes it only after the user moved in the list or asked with Ctrl+Space, so Enter at
  the end of a word still makes a new line. It inserts and never overwrites the word
  after the caret.
- **Status bar sizes** come from the latest build that succeeded: bytecode, data image,
  and how far the globals reach into the 32 KB of RAM. While the code does not build,
  the last good sizes stay, prefixed "Last good build:".
- **Reveal** selects the word at `{ line, col }` (the caret sits at its end, so the
  status bar shows the column after the word), flashes the line and pins the
  diagnostic's message under it until the next key or click. Lines past the end go to
  the last line; a missing or bad line goes to line 1; it never throws.

## Gaps in shared modules (worked around)

1. **The workspace does not say whether an edit joined the previous step.** To put the
   caret back where the undone typing began, the tool keeps its own stack of
   selections (`web/tools/code/history.js`) and repeats the workspace's merge rule
   (same label, merge on both, within `MERGE_WINDOW_MS`, nothing in between). A text
   diff alone cannot place it: taking `"\n  if x {"` out of `"{\n  if x {\n  t"` is the
   same change as taking out `"{\n  if x "` one character earlier. If the two rules
   ever disagree only the caret placement suffers (the text check makes it fall back
   to the diff). A `merged: true` in the `'change'` detail, or an `undoDepth` getter,
   would remove the duplication.
   Reproduction of the ambiguity: for `diffText('fn a() {\n  if x {\n  t', 'fn a() {\n  t')`
   (web/tools/code/document.js) every start from 6 to 11 is a correct answer; it gives
   11, or 6 when asked to prefer the left, while the typing really began at 8.
2. **No code-editor component in the kit.** Everything is built in the tool's own files.
   The kit's `textField` error line would make the find bar grow by a line while a bad
   regular expression is typed, so the reason is shown in the bar's own count instead.

## Things a browser does that the mirror has to match

- Chrome snaps the width of every inline box to 1/64 px. The mirror draws a line as
  many token spans, the textarea as one run, so on a ~1,000-character line the mirror
  drifted 1.3 px. The editor measures the font's advance and adds a letter spacing of
  less than 1/64 px to both layers so that every character is a whole number of layout
  units wide. `tests/ui/tool-code/align.mjs` checks this by painting each layer's text
  red in turn and comparing the screenshots glyph by glyph (largest shift now 0.28 px,
  most screens 0.00 px).

## Keyboard walk

- The toolbar is one Tab stop; the arrow keys, Home and End move inside it (the kit's
  `toolbar` sets the role only, so `rovingFocus` in web/tools/code.js does this).
- Arriving in the editor with Tab, Tab moves on until another key is pressed, so a
  keyboard user walking the page is not trapped. Arriving by a click or a tool command,
  Tab indents; Escape then Tab always leaves.
- The focus ring of the editor is drawn on its frame (`.code-editor:has(.code-input:focus-visible)`),
  not on the textarea: the textarea is as large as the whole program and scrolls inside
  the frame, so an outline on it would be off screen.

## Seen elsewhere while testing (not filed by me)

- `tests/ui/studio/sizes.mjs` (studio's file) now fails with the real Code tool mounted:
  its focus walk takes 12 Tab stops from the bar and expects to reach the preview's
  Run and mute buttons, and it expects every stop to have an outline on the element
  itself. With the Code tool the stops after the Code tab are: the toolbar (one stop),
  the editor (ring on its frame, see above), the problems divider and the problems
  list (the kit's split divider and scroll area), then the studio divider; Run is the
  13th stop. Run `node scripts/browser.js run tests/ui/studio/sizes.mjs` to see it.
- `tests/ui/studio/journey.mjs` fails at `page.click('[data-action=run]')`: the Debug
  tool (web/tools/debug.js line 309) also puts `data-action="run"` on its own Run
  button, which is first in the page and hidden while the Code tab is shown.

- `node --test "tests/unit/web/runtime/*.test.js"`: "one tick per animation frame at
  60 Hz, and the canvas shows what the headless host shows" failed on 2026-12-17 while
  files of the runtime and gpu areas were being edited in the working tree. Not caused
  by the Code tool (it does not touch the runtime).
