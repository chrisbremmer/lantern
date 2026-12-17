# Review: Library (`#library`) and Player (`#play-<slug>`, `#play`)

Reviewer with fresh eyes, after the builders finished. Driven as a user with
`scripts/browser.js` at 1280×800 and on phones (390×844, 375×667, 360×640, 320×568 and
568×320 / 844×390 on their side, `--mobile`), on the real one-game shelf and on a scratch
shelf of 23 carts (three broken), an empty shelf, a bad index and a missing index.

Run-scripts: `tests/ui/review-library-player/` (screenshots in `out/ui/review-library-player/`).

```
node tests/ui/libplay/make-root.mjs out/ui/review-library-player/root20 --count 20 --broken
node scripts/browser.js run tests/ui/review-library-player/regressions.mjs --root out/ui/review-library-player/root20
node scripts/browser.js run tests/ui/review-library-player/player.mjs
node scripts/browser.js run tests/ui/review-library-player/phone.mjs --size 390x844 --mobile --scale 2
node scripts/browser.js run tests/ui/review-library-player/input.mjs
node scripts/browser.js run tests/ui/review-library-player/spam.mjs
node scripts/browser.js run tests/ui/review-library-player/library.mjs  --root out/ui/review-library-player/root20
node scripts/browser.js run tests/ui/review-library-player/break.mjs    --root out/ui/review-library-player/root20
node scripts/browser.js run tests/ui/review-library-player/journeys.mjs --root out/ui/review-library-player/root20
```

## Defects

| # | Severity | Defect | Status | Check |
|---|----------|--------|--------|-------|
| 1 | Medium | **Coming back to the library lost your place.** On a long shelf, Play on a card far down, then Back (or the Library tab): the shelf was at the top again and the focus on `main`, so a keyboard user started over from the first card. | Fixed (`web/views/library.js`): the shelf remembers its scroll position and the card whose Play / Open in studio was used, restores the scroll (same width) or centres that card (new width), and puts the focus on its Play button if the focus is at rest. | `regressions.mjs` R1, `journeys.mjs` |
| 2 | Medium | **The on-screen pad and controls did not fit phones under 380 px.** At 320 px, A sat off the right edge (right edge 340 px) and the wrench in the controls was off the edge too (the toolbar scrolls sideways with no scrollbar). At 360 and 375 px the d-pad's right arm touched B with 0 px between them, an easy mis-press. | Fixed (`web/styles/play.css`): pad sizes are custom properties, a step smaller below 380 px and again below 340 px; the controls drop their gaps below 340 px. Gaps are now 44 / 64 / 79 / 26 px at 320 / 360 / 375 / 390, and at 320 the screen grew from 1× to 1.5×. | `regressions.mjs` R2 |
| 3 | Low | On a small phone on its side (568×320) the d-pad and B touched the screen's frame. | Fixed (`play.css`): the pad is a step smaller for short and narrow landscape screens. | `regressions.mjs` R2 (568×320) |
| 4 | Low | `#play-no-such-game` and a library entry whose file is missing still offered **Open in studio** in the control bar, linking to `#studio-no-such-game`, a dead end. | Fixed (`web/views/play.js`): the studio links and their separator are hidden while no cart is there; they come back for the next game, and stay for a cart with build errors (which the studio can fix). | `regressions.mjs` R3 |
| 5 | Nit | Phone library header: "Open the studio" and "Read the manual" were two ragged widths. | Fixed (`web/styles/library.css`): one width, stacked, on phones. | screenshot `l-phone-hero.png` |
| 6 | Nit | The pause button keeps its pause icon while paused; the paused state shows only as the pressed (yellow) frame and the PAUSED plate on the screen. | Not changed. It is a standard pressed toggle and the plate is unmissable. | — |
| 7 | Nit | Not mine (`web/app.js` / `web/lib/router.js`): `#play-` and `#play-HELLO-LANTERN` silently become `#library`, while `#play-no-such-game` gets a friendly "No cart in the slot" page. The spec says slugs are lower case, so this is defensible, but it is inconsistent. | Not fixed (shell's routing; reported here only). | `player.mjs` (odd hashes) |
| 8 | Nit | Moving from one game to a missing one (e.g. via the address bar) puts the focus on the error card's first action, **Library**. Pressing Enter (expecting "start") then leaves the player. A deliberate builder choice ("keep the keyboard in the game across a cart change"). | Not changed. | traced with a throwaway script |

## Checked against 08-web.md, and fine

Library: grid of cartridges; live posters built in the page at the poster tick with the
demo input; hover **and** focus animate the poster, which stops and returns to the poster
a few seconds after leaving; cards are built lazily (far cards stay `idle` until scrolled
to); title (pixel text with a readable name), author, genre, description; Play and Open in
studio; New cart asks before replacing unsaved work (one dialog per click; a fast triple
click ends on the backdrop, which keeps the work); Open in studio from a card or from the
player asks too; the header has the wordmark and links to studio and manual. Empty shelf,
unreadable index and missing index each say what happened and keep New cart. Broken carts
show "does not build" / a fault poster instead of a picture. On phones the card nearest the
middle plays (no hover there).

Player: whole-number scale at every desktop size tried (7× at 1920×1080 down to 2× at
700×420), no page scroll, `image-rendering: pixelated`; the glow follows the frame's average
colour (and turns wine on a fault); Press to start by click, tap or Enter; pause / P,
reset, mute / M with volume slider (named "Volume", remembered across reloads), screenshot
(dialog with the frame, Copy image with an explanation when the clipboard is refused, Save
file), full screen / F (refused in headless, shown as a toast, no error), controls legend
(with an on-screen pad toggle on touch devices), Open in studio. Keys reach the game only
while the screen has the focus; arrows and Space do not scroll the page. Input mapping
checked through the game's pixels: Z, K, Space and a standard gamepad's button 0 are A;
X, L and arrows are not; Z with the focus elsewhere does nothing. Touch pad: A held marks A,
a finger sliding off and lifting releases it, two fingers hold RIGHT + A, the page does not
scroll. The fault screen gives the name, a plain sentence, function and line, the source
line with a caret, and the machine message; a cart with build errors lists them with line
numbers. A hidden tab stops the game and a shown one resumes it. Fast switching between six
games leaves one animation loop (60 callbacks a second) showing the last game. Spam: six
Enters, twelve resets, five power-on clicks and mod+Z leave a running game; a reload while
paused comes back at the power-on cover.

## Readings and limits

- On a phone with devicePixelRatio 2 the screen is scaled 1.5× in CSS pixels (3× in device
  pixels) at 360 and 375 px wide. That is a whole number of device pixels, so pixels stay
  sharp; I read the spec's "integer factor" that way.
- Not provable in headless Chrome: that the audio context really needs the click (audio is
  allowed and muted in the harness), real gamepads (tested with a stubbed
  `navigator.getGamepads` + `gamepadconnected`), and `prefers-reduced-motion` (the code paths
  exist: the library skips previews, `play.css` has a reduced-motion block; not emulated).
- SAVE bytes, the 4-tick catch-up and the 80 ms audio lead are covered by the builders' unit
  tests (`tests/unit/web/runtime/`), which pass; I did not re-verify them in the browser.
