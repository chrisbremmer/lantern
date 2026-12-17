# Review: the Manual (`#manual`, `#manual-…`)

Reviewer with fresh eyes, after the builders finished. Method: used the real page with
`scripts/browser.js` as a newcomer would before reading any code. I followed the quick start
and **the whole tutorial literally**: New cart, delete its code, type every step into the
studio (keystroke by keystroke, letting the editor indent), draw the jar and the firefly
pixel by pixel in the Sprites tab, add the sound the way step 7 says, run each step and
play it with the keyboard. Then I tried to break it: odd routes, odd search input, fast
repeated clicks, Back and reload mid-tutorial, leaving while a dialog is open, resizing,
keyboard-only, 1280 × 800 and 390 × 844 (`--mobile`). I looked at every screenshot.

Run-scripts: `tests/ui/review-manual/` (screenshots in `out/ui/review-manual/`).
Unit tests: `tests/unit/web/review-manual/`.

| # | Severity | Defect | Status |
|---|---|---|---|
| 1 | **High** | Tutorial step 7 is a dead end. It said "paste these sections into the cart text (Export, edit, Import)". The cart you start from (New cart) already has `instruments`, `patterns`, `order` and `songs` sections, so pasting adds a second copy of each and Import refuses the cart with four "section appears twice" errors. The tutorial gave no way forward. | Fixed: step 7 now says the sections **replace** the cart's own and gives four exact steps (Export → Copy, Import → paste, select from `== instruments ==` to the end and type the listing, Load cart / Replace it), with Try it as a way out. `tutorial-walk.mjs` follows those steps literally in the studio and the cart loads. `tutorial-steps.test.js` keeps the reason (appending is refused, replacing gives exactly step 7's sounds). |
| 2 | Medium | Steps 2 and 4 said "select sprite 1 and draw a jar" / "draw a firefly as sprite 2". The New cart already has a lantern in sprite 1 and a wall brick in sprite 2, so a newcomer paints over a picture. Nothing said how to find colour number 3, 4 or 5 in the palette either. | Fixed: the text says to clear the sprite with the bin button (named by its label) and that the palette is in number order, two to a row. Test checks the starter still has those sprites, so the advice cannot go stale silently. |
| 3 | Medium | Back from **Try it** threw the reader to the top of the tutorial (a reader at step 5 lands 5,900 px above where they were). A reload did the same. | Fixed: the manual remembers the reading place per page (`web/views/manual/place.js`, in memory and in storage, wrapped) and restores it when the reader comes back (first page shown after the manual opens). Links inside the manual still open pages at the top; a link to a heading still wins. `regressions.mjs` §2–3, `place.test.js`. |
| 4 | Medium | The **Manual** tab in the top bar always opens the contents (`#manual`, as the spec says), so after Try it the reader had to find their page again. | Fixed within the spec: the contents show **Continue reading: <page> · <heading>**, which returns to the exact place. `regressions.mjs` §4, `quickstart-walk.mjs`. |
| 5 | Medium | The contents' primary button "Start here: your first program" and the missing page's "Open the contents" had pale text on lantern yellow (contrast about 1.3:1): `.manual-article a` overrode the button colours of link-buttons. | Fixed in `manual.css` (`a:not(.lt-btn)`). `regressions.mjs` checks contrast ≥ 4.5 on both. |
| 6 | Low | "No such page" with no near matches (e.g. `#manual-zzqqxx`) printed the word `null` under the button. | Fixed (`replaceChildren` was passed `null`). `regressions.mjs` §1. |
| 7 | Low | Resizing the window (or turning a phone) moved the text being read by ~300 px: the browser's scroll anchoring stands aside when the column itself changes width, and the heading re-render replaced the nodes. After that re-render the outline also lost its "current section" mark. | Fixed: the view keeps the block at the top of the column in place across width changes and re-marks the outline. `regressions.mjs` §5b (800, 1100, 1280 wide). |
| 8 | Low | A 240-character search word pushed the results column 900 px sideways. | Fixed (`overflow-wrap: anywhere` on the results). `regressions.mjs` §6. |
| 9 | Low | If the reader left the manual while "Replace your cart?" (Try it with unsaved work) was open — the dialog stays open over the library — answering "Open the example" still replaced the cart and pulled them into the studio. | Fixed: nothing happens once the manual is gone. `regressions.mjs` §7 (verified it fails without the fix). |
| 10 | Low | Typing a step exactly as shown (with its leading spaces) gives a staircase of indentation, because the editor auto-indents. Harmless to the compiler but confusing. | Fixed in text: the tutorial says to let the editor indent. `tutorial-walk.mjs` types every step without leading spaces and gets the manual's layout exactly. |
| 11 | Low | On a phone the tutorial asks you to type into a studio that a phone cannot show. | Fixed in text: a note says the studio needs a wide screen and Try it plays each step in the player there. |
| 12 | Low | "Make it yours" suggests drawing a meadow and calling `tiles()`, but the New cart's map is a room made of tile 2, which by then is the firefly. | Fixed in text; a test checks the starter map still uses tile 2. |

## Checked and fine

- Quick start, literally: Try it → Run → the text is on screen; change the text and
  `mod+Enter` → the change shows; "A moving ball" moves; "Steer the lantern": after Run
  the arrow keys steer it; the Sprites tab opens on sprite 1 (the lantern); the four
  "Where to go next" links open their pages at the top.
- Tutorial, literally, all nine steps: every typed step builds and runs; the drawn
  sprites match the listings pixel for pixel; holding → moves the jar; fireflies appear;
  step 8 shows the title screen and START begins a night (time bar across the top);
  step 9 draws the halo.
- Spec §6 Manual: quick start, tutorial, language guide, generated built-in reference
  (description and example per entry; the builders' unit tests enforce it), hardware
  reference (memory map, palette with swatches, sound), cart format, cheat sheet, Try it,
  own search box — all present. Routes are plain `#manual-…` hashes; no `alert`/`confirm`/
  `prompt`/`window.open`/`pushState`; relative fetches only; storage access wrapped.
- Search with `(`, `[a-`, `*`, `"`, `\`, `#`, `ü`, HTML, spaces only: no errors, sensible
  "nothing found" state. Double-clicking Try it on a clean workspace opens one studio.
- Keyboard: skip link, nav, search, contents links, then Copy / Try it per example, all
  with a visible focus ring.

## Not done / still open

- The step-7 text route still needs the reader to **type** the 30-line sound listing into
  the Import box (the Export box is read-only, and the clipboard can hold only the cart
  or the listing). The tutorial says so and offers Try it; a studio feature such as
  "Import: add these sections to my cart" would make it one paste. Studio's call.
- The remembered place is a pixel offset: coming back at a different window width lands
  near, not exactly at, the same text.
- Not reviewed in depth: the prose of the language guide, reference and hardware pages
  (the builders' `all.mjs` walks every page; I looked at a sample of its screenshots).
