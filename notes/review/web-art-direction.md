# Web app: art direction pass

What I looked at, what I changed and what I would still do. The before and after
screenshots are in `out/ui/art-direction/` (not committed); the scripts that make them
are in `tests/ui/art-direction/`.

## How I looked

- `survey.mjs`: every route and every studio tool at 1280×800 and 1680×1000 (and
  900×700, the narrowest studio), the library, player, manual and the studio's
  "bigger screen" note at 390×844 `--mobile`, with Hello Lantern running wherever there
  is a screen.
- `states.mjs`: power-on, a fault in the player, a cart that does not build (code and
  debug), the details / export / import dialogs, a toast with a tooltip and a focus
  ring, the studio at 900×700.
- `shelf.mjs --root <make-root folder>`: a full shelf of 23 cartridges (broken, missing
  and faulting ones included) at the three sizes.
- `kit.mjs`: the component kit (`#kit`) as one tall picture.
- `details.mjs`: the studio at device scale 2, to compare the tool bars side by side.
- `reduced-motion.mjs`: with `prefers-reduced-motion: reduce` emulated, no CSS
  animation or transition with a duration runs on the library (hovered card), the
  player (waiting and power-on), the studio (tab change, toast, dialog) or the manual.
  The same script with the preference off finds 30-odd running animations, so the
  probe is not vacuous.
- `tests/unit/web/art-direction/tokens.test.js` (new): Lantern-16 in `tokens.css`
  matches `src/spec/memory.js`; no style sheet but `tokens.css` uses a literal colour;
  every font size is on the type scale; `--text`, `--text-body`, `--text-dim`,
  `--accent` and `--warn` reach 4.5:1 on all seven surfaces and the focus ring 3:1;
  the canvas role `dim` equals `--text-dim`; the syntax colours live in one place;
  `index.html` links every sheet, tokens first. (The header of `tokens.css` said such a
  test existed; it did not.)

The app was already one family: the key-cap buttons, the lamp under the current tab,
the wells, the pixel headings and the 4 px grid are used with discipline, and there was
not a single literal colour outside `tokens.css`. The changes below are about the
places where the family resemblance broke.

## What I changed

### The studio's bars line up (shared component first)

Each tool had built its own top bar: 40, 41, 42, 44 and 42 px tall; three on the bench
colour and two transparent; four on a 2 px rule and the map on a 1 px soft one. The
tool tabs (40 px) and the preview's Run bar (42 px) missed each other by 2 px across the
split.

- New token `--strip-h: 42px` and a kit variant `toolbar({ strip: true })`
  (`.lt-toolbar--strip`): bench colour, 2 px rule, one height. The Code, Sprites, Map,
  Sound and Debug bars and the preview's Run bar use it; the five private copies of
  padding / border / background in the tool sheets are gone.
- The studio's tool tabs are `--strip-h` tall, so their rule continues the Run bar's.

### Tabs a level down look a level down

The Sound tool's Instruments / Patterns / Songs tabs were the same size, weight and
24 px icons as the studio's Code / Sprites / Map tabs right above them, and drew their
own rule on top of the bar's (a 4 px double line). The debugger's inspector tabs were
small, but by restyling `.lt-tab` from `tool-debug.css`.

- New kit option `tabs({ size: 'sm' })` (`.lt-tabs--sm`): 12 px type, 12 px (one-pixel)
  icons, a 2 px lamp. Sound's area tabs and the debugger's two tab boxes use it; the
  debugger's override of `.lt-tab` is gone.
- Tabs inside a toolbar stand on the toolbar's rule and fill its height, so the lamp
  sits on the rule (also when the bar wraps at 900 px).
- Both variants are shown in the kit (`#kit`, "size: sm"; the toolbar example is now a
  strip).

### One syntax palette

The same Wick line was coloured three ways: the editor (keywords sky, numbers clay),
the debugger's source view (keywords lavender and bold, numbers flame, strings moss) and
the manual (keywords flame, built-ins ice). Flame and moss mean "warning" and "ok"
everywhere else.

- `--syn-*` tokens in `tokens.css` (keyword, type, number, string, built-in, call,
  constant, punctuation, plain, comment), taken from the editor's palette, which already
  avoided the colours that carry meaning. `tool-code.css`, `tool-debug.css` and
  `manual.css` all use them; the manual's private `--tok-*` set is gone. An example in
  the manual now looks exactly as it will after Try it, and the debugger's source looks
  like the editor's.
- `--fs-code: 13px` replaces four literal `13px`s (editor, multi-line mono text box,
  manual code and trace); the debugger's source and disassembly move from 12 to 13 px
  so a line has the same size in the editor and the debugger (rows stay 20 px).

### The glow is visible on dark games

The glow is the frame's average colour, and on this palette most frames are night and
plum: Hello Lantern's average is about rgb(45 35 70), which at 30 % over the night wall
was all but invisible, so the signature effect was missing exactly where it should be
seen. `.lt-screen` now keeps the frame's hue but lifts its lightness to at least
oklch 0.66 (relative colour syntax inside `@supports`, so older browsers keep the old
glow). `--glow` itself is still the true average (the player tests read it). Player and
studio preview share it.

### One accent

The manual's page titles were drawn in lantern yellow; every other heading (library,
kit, panels, dialogs, the studio's notes) is paper, and yellow means "selected, focused
or the primary action". Manual titles are paper now.

### Contrast

- `--text-dim` was 4.31:1 on a selected row and 4.47:1 on a hovered control. It is
  `#a69cc2` now (4.84:1 and 5.01:1; 7.5:1 on the room), and `resolveColor('dim')` in
  `web/lib/ui/palette.js` follows it.
- Text box placeholders used `--text-faint` (3.5–4.2:1). They are hints people have to
  read, so they use `--text-dim`.

### A bug found on the way

The manual's contents page printed the word "null" under its two big buttons when
there was no reading place to return to (`replaceChildren(null)`).

## Verified

- `node --test "tests/unit/web/**/*.test.js"`: 838 pass. The one failure is
  `build-library.test.js` "the index committed in games/ is what the script generates":
  game authors are adding carts to `games/` right now (`moth-patrol.lantern`,
  `deepvault.lantern` are untracked) and the index has not been regenerated. Not
  mine.
- Every run-script under `tests/ui/` (the library-player ones with their `--root`
  folders) passes, except `tests/ui/studio/sizes.mjs` and `tests/ui/studio/journey.mjs`,
  which fail the same way on an untouched export of HEAD (see below).
- I looked at every screenshot named above.

## Found, not fixed (not visual, or not mine)

- `tests/ui/studio/journey.mjs` clicks `[data-action=run]`, but the debugger's Run
  button also has `data-action="run"` (`web/tools/debug.js`), and once the Debug tool
  has been mounted the first match is the hidden one (0 × 0). The debugger's own
  run-scripts select `.debug-btn[data-action=run]`, so renaming either side breaks the
  other; the studio scripts should use `.studio-preview [data-action=run]`.
- `tests/ui/studio/sizes.mjs` expects a 2 px outline on every Tab stop, but the code
  editor's textarea (`code-input`) shows focus on its frame, not with an outline on
  itself. One of the two should change.
- `docs/web-style-guide.md` should mention `toolbar({ strip: true })`,
  `tabs({ size: 'sm' })`, `--strip-h`, `--fs-code` and the `--syn-*` tokens. It is
  outside my paths.

## What I would still improve

- **Toasts** sit top-centre. In the studio at 1280 px they cover the tool tabs, and at
  900 px they cover the preview's Run button. I tried the top right; that covered Run
  at 900 px instead, and the studio scripts (rightly) refused to click through it. The
  right answer is probably per-view anchoring (studio: bottom of the tool area; player:
  above the control strip; phone: top), which needs a small API in `toast()`.
- **The preview column** at 1280×800 has about 280 px of empty bench between the build
  line and the meters when there are no problems. Letting the stage grow (the screen
  centred on a taller wall, so the glow has room) while the problem list keeps its
  space when there are errors would use it, but the studio's layout tests pin the
  current geometry, so it wants its own change with those tests.
- **Panel headers** pair a 12 px one-pixel icon with pixel text drawn at two pixels:
  two stroke weights side by side. Either drop the icons from panel headers (they say
  little the title does not) or draw a small set of 6 × 6 header glyphs at scale 2.
- **Two icon weights.** Small buttons use 12 px one-pixel icons, everything else 24 px
  two-pixel ones; within a bar that is consistent, but the Debug bar (24 px key caps,
  deliberately: they drive the machine like Run / Stop) sits right next to tool bars
  of 12 px ghost buttons. I kept it and would write the rule down: machine controls are
  key caps, editing tools are ghosts.
- **Disabled** is drawn three ways: buttons by colour, tabs and segments by colour plus
  opacity. One rule (colour only) would be cleaner.
- **The phone player** leaves a tall empty band between the control icons and the pad.
  Anchoring the pad to the bottom (thumb reach) and the title under the screen would
  read more like a handheld.
