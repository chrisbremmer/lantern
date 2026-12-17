# Review: the Sound and Debug tools of the studio

Reviewer with fresh eyes, after the builders had finished. Method: drove the real page with
`scripts/browser.js` as a user (run-scripts in `tests/ui/review-sound-debug/`, screenshots in
`out/ui/review-sound-debug/`), compared with docs/spec/08-web.md §6 line by line, then fixed
the most serious defects first. Every fix has a regression check: a run-script in
`tests/ui/review-sound-debug/` or a unit test in `tests/unit/web/review-sound-debug/`.

## Tasks tried from start to finish

- **Make an instrument and a pattern and hear it in a cart** (`sound-task.mjs`): pick the
  empty instrument 2 from the list, Saw, attack +3 with the arrow keys, sustain to the top
  with End, audition on the piano; Patterns, pattern 02 (note entry picks up instrument 2
  by itself), type `z c b q` into the tracker (C-4 E-4 G-4 C-5, the pattern gets rows by
  itself), Space plays it with a moving row cursor; then write `play(2)` in the Code tool,
  Run, and the preview console plays pattern 2 with instrument 2 on channel 3. Works.
- **Songs** (`full-cart.mjs` and probes): order-list entry by typed pattern numbers, S/E/L
  marks, playing a song with the order cursor, `music(1)` in a cart. Works.
- **Debug a running cart** (`debug-task.mjs`): breakpoint from the source gutter before
  running, Run stops on it, step line, step into a call / step out, watches typed and
  "Watch all", structs and arrays expand (mouse and ArrowRight), `fix` is a decimal, a value
  edited in place (score := 999 lands in RAM), Continue stops again on the next tick,
  clearing the breakpoint lets it run. Keyboard F5/F7/F8 work. Works.
- **Try to break it**: odd stepper input (`zz`, `99`, `-5`, `300`, empty, `G`, `1F`), ten
  undos in a row, 15 fast Play clicks, 40 fast step clicks, switching tool tabs and routes
  while sound plays, undo while the tracker has focus and while a slider is being dragged,
  shrinking a pattern while it loops, breakpoint field and watch field with junk, editing the
  code while paused, Stop and Reset of the preview while paused, reload with breakpoints and
  watches set, a breakpoint hit while the Sound tool is in front, a faulting cart, a cart with
  every instrument / pattern / order row / song used and a 910-line program, 960x640 and a
  390x844 phone (the studio's "bigger screen" note shows, as specified), Tab-only walks.

## Spec check (08-web.md §6)

Sound: waveform picker, envelope sliders with a drawn curve, vibrato, sweep, audition;
tracker with piano-layout note entry, instrument and volume columns, speed, length,
copy/paste, transpose; order list and songs; playback of instrument, pattern and song on a
private Apu with a moving row cursor — all present.
Debug: pause, step instruction, step frame, continue, breakpoints from disassembly and
source; disassembly with current PC, function names and source lines; registers, data
stack, call stack with names; watch list decoded by type (structs/arrays expandable, fix as
decimal); memory viewer with regions labelled; sprite sheet, VRAM and palette; sound
channel status; trace log; per-frame CPU meter — all present. The meter did not say
"cycles out of 500,000" until fixed (below).

## Defects

| # | Severity | Defect | Status |
|---|----------|--------|--------|
| 1 | High | **A fault hid its own line.** At a fault the fault banner appears above the source pane in the same step as the "show the current line" scroll; the list judged visibility against its height from before the banner, so the faulting line sat under the bottom edge (seen at 1280x800 with a fault on line 12). Fixed: `vlist.measure()` re-reads the viewport before every reveal in the source and disassembly views. Check: `debug-regressions.mjs` (fails without the fix). | Fixed |
| 2 | Medium | **Breakpoints panel quoted the wrong line after an edit.** Breakpoint line numbers follow the edited code, but the quoted text came from the running build, so after inserting a line above, "Line 14" showed the text of the old line 14. An edit of the breakpoint's own line said "no code here in this build". Fixed: the panel quotes the edited code, redraws on every code change, and says "edited since this build: Run to use it". Check: `debug-regressions.mjs`. | Fixed |
| 3 | Medium | **Transpose bent melodies.** Transposing a selection moved only the notes that stayed inside C-1…B-8, so near the range ends intervals changed silently, and a fully refused move said "0 notes up an octave" and still recorded an undo step. Fixed: notes move together or not at all (`transposeBlocker`), with "Cannot move the selection up: C-8 would go above B-8, the highest note" and no undo step. Checks: `tests/unit/web/review-sound-debug/transpose.test.js`, `sound-regressions.mjs`. | Fixed |
| 4 | Medium | **The audition piano was 24 Tab stops**, whites first and then blacks (out of pitch order), to get past one control. Fixed: one Tab stop with a roving tabindex; ←/→ (and ↑/↓) move by semitone, Home/End to the ends, Enter/Space plays; the stop survives an octave change. Check: `sound-regressions.mjs`. | Fixed |
| 5 | Medium | **Bad breakpoint entries raised toasts** that stacked (identical ones twice) over the debugger's toolbar for seconds, while the Watch field beside it reports inline. Fixed: the breakpoint field reports inline like the Watch field, cleared on typing. Check: `debug-regressions.mjs`. | Fixed |
| 6 | Low | **CPU meter caption** read "0% · 813" (no unit, no budget, 0% for a non-zero count) pinned to the top-left corner; its accessible name read "last frame no frames yet cycles of 500,000". Fixed: "831 of 500,000 cycles · <1%", vertically centred; "CPU per frame: no frames yet" before the first frame. Check: `debug-panels.mjs`. | Fixed |
| 7 | Low | **Watches showed 0 with the console off** (RAM is empty then), e.g. `speed 0.0` for `var speed = 1.5`. Fixed: an italic hint "run the cart to see its value" until there is a program running; the row keeps its path, so focus stays when the value appears. Check: `debug-panels.mjs`. | Fixed |
| 8 | Low | **Memory region menu disagreed with the view**: it said PROGRAM while the view showed VRAM at 0x0000, and did not follow scrolling. Fixed: it names the region at the top of the view and follows scrolling; picking a region puts its start at the top. Check: `debug-panels.mjs`. | Fixed |
| 9 | Low | **Row cursor blinked out once per loop** of a looping pattern (the mirror names no pattern on the last tick, per 03-audio.md §3). Fixed in the player: the last row stays lit through its last tick. Check: `tests/unit/web/review-sound-debug/player-cursor.test.js`. | Fixed |
| 10 | Nit | Debug sound table cut wave names ("triang…"). Fixed: short names (tri, 12.5%, 25%, as on the Sound tool's buttons) with the full name as the cell title. Check: `debug-panels.mjs`. | Fixed |
| 11 | Nit | Songs never touched were labelled "not set", though `music(n)` on one loops order row 0 (it is what the starter cart's `music(0)` plays). Now "untouched: loops row 00". Check: `sound-regressions.mjs`. | Fixed |
| 12 | Nit | Watch field: Chrome's datalist arrow sat on the placeholder, which was cut off; "watch all 1 of them" / "Watch all 1" for a single global. Fixed (arrow hidden, shorter placeholder, "Watch n"). Check: `full-cart.mjs`. | Fixed |
| 13 | Nit | Fault status read "Fault DIV_ZERO at Line 12…"; the long status in the toolbar is cut at narrow widths with no way to read it. Fixed: "at line 12", and the status carries its text as a tooltip. | Fixed |
| 14 | Nit | Sound lamp tooltip said "Sound is playing through the speakers" whenever the output was merely on. Reworded. | Fixed |

## Still open (not fixed)

- **Toasts in the shared kit** (`ui.toast`) stack identical messages and sit over the top
  of the tool area (covering the debugger's toolbar and the Sound tool's Play/Stop) for
  seconds. Outside my files; the debugger still toasts for a gutter click on a line with no
  code, a rejected value edit, and "Line N has been changed since this build".
- **Cart sound and tool sound overlap.** With the preview console running a cart that
  plays music, pressing Play in the Sound tool mixes the tool's private chip with the cart's
  music. The spec does not say what should happen; ducking or pausing the cart's sound
  while auditioning would be kinder. Not changed (design decision for the lead).
- **Narrow widths (< ~1000 px)**: the Sound tool hides the instrument list and the pattern
  picker (the steppers still reach every item), and the debugger hides some registers.
  Usable, but less discoverable.
- **Source view scroll is not snapped to rows**, so the top row can be half visible.
- **Locals declared later in a function are not listed** before their line runs (in
  `bump()` at line 8, `let m` is absent and its stack cell reads "temp"). A reasonable
  reading, noted for the lead.
- Nits seen and left: vibrato speed shows "0" beside depth "off"; an inline field error
  under the Watch/Breakpoint field pushes the neighbouring button off centre.

## Files changed

web/tools/debug.js, web/tools/debug/{vlist,view-code,view-state,view-watch,view-machine,view-cpu,tree}.js,
web/styles/tool-debug.css, web/tools/sound.js, web/tools/sound/{piano,audio-data,patterns-view,songs-view,player}.js.
No shared file and no core file was changed.
