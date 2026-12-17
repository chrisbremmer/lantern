# Review: the Sprites and Map tools (fresh eyes)

Scope: drawing a sprite, using it in the map, running a cart that shows both
(docs/spec/08-web.md §6 "Sprites" and "Map", plus §4 look and feel and keyboard access).
Everything was driven in the real page with `scripts/browser.js`; the scripts are in
`tests/ui/review-sprites-map/`, the screenshots in `out/ui/review-sprites-map/`.

- `journey.mjs`: the whole task end to end. Draw a new sprite (pencil and filled rectangle),
  set flag 0, pick it in the map's sprite picker, paint a row, Run. It checks that the preview
  screen has the sprite's colours at the painted cells.
- `regressions.mjs`: one check for each defect fixed below (R1 to R6).
- `probe-*.mjs`: exploratory runs that log what happens: odd input, fast clicks, undo
  mid-gesture, tab and route changes mid-gesture, reload, resize, keyboard only, empty and
  full carts, sizes from 900 × 700 to 1920 × 1080, 2× density, phone. They make no assertions.

## Spec check, line by line

Sprites (§6). All present: the 128 × 128 sheet navigator, a zoomed editor for 1×1, 2×2 and 4×4
blocks, pencil, eraser, flood fill, line, rectangle (outline and filled), ellipse (outline and
filled), select/move, colour picker, flip, rotate, shift, copy/paste between sprites (also as
text), the 16-colour palette with primary/secondary (left/right button, X swaps), the eight
flag bits of the selected sprite, a live tiled preview, plus an animation preview.

Map (§6). All present: the 128 × 64 map with pan (wheel, Space-drag, middle-drag, minimap)
and zoom (Ctrl/pinch wheel, − / = keys, buttons), a sprite picker, a stamp with one tile or a
block brush (drag on the sheet, or the eyedropper dragged over the map), rectangle fill,
flood fill, eyedropper, select/copy/cut/paste/move, a grid toggle, the 24 × 16 screen
boundaries with screen numbers, and a flag overlay for any one of the eight bits.

Keyboard (§4). Both tools can be used without a mouse. Tab reaches every control, each
group (tools, palette, size) is one Tab stop, and focus rings are visible. The editor,
sheet, map and picker take arrow keys, and Space or Enter applies the tool.

Reload keeps the cart, the tab and the selected sprite. Editing a sprite updates the map
tool and the previews at once. Undo from the top bar while the other tool is showing also
keeps everything in sync.

## Defects

| # | Severity | Where | Defect | Status |
|---|----------|-------|--------|--------|
| 1 | Medium | Sprites | **Undo from the top bar while a selection floats lost work.** Floating pixels exist only on screen, not in the cart. The top bar's Undo (or mod+Z with focus outside the tool) silently dropped the float *and* undid the step before it, e.g. a fill on another sprite. mod+Z inside the tool already behaved correctly. | Fixed: a pointer press outside the tool, or focus leaving it, puts the float down first, so Undo takes back just the move (`web/tools/sprites.js`). Check R1. |
| 2 | Medium | Sprites | **Run with a floating selection ran something else.** Run or mod+Enter built the cart without the floating pixels, so the preview showed the sprite unmoved while the editor showed it moved. mod+S saved a draft without them too. | Fixed: the Run click (a press outside the tool), mod+Enter and mod+S put the float down first. Check R2. |
| 3 | Medium | Map, Sprites | **mod+Z in the middle of a drag undid two things.** In the map, pressing mod+Z during a rectangle (or any stroke) undid the *previous* step and also threw away the drag in progress. Sprites did the same once there was a step to undo. | Fixed: with the button down, mod+Z cancels only the gesture in progress (it is not in the cart yet), and mod+shift+Z is ignored. Check R6. |
| 4 | Low | Map | **A stroke still under the button was lost when the tab or route changed** (e.g. a tab click from the keyboard, or browser Back). The Sprites tool kept such a stroke, the Map tool threw it away. | Fixed: the map commits it as one undo step, as Sprites does. Check R5. |
| 5 | Low | Sprites | **The editor's keyboard cursor was a 1 px paper outline**, invisible on paper, ice, mist or lantern pixels. | Fixed: a paper outline with a night inner ring, visible on any colour. Check R3; screenshot `r3-cursor-on-paper.png`. |
| 6 | Low | Sprites | **Sheet numbers overlapped when the sheet is small.** In the stacked layout (around 900 × 700) the sheet is drawn at 1× and "10 11 12 …" and the row numbers ran into each other. | Fixed: below 14 px per sprite only every other column and row is numbered. Check R4; screenshot `r4-sheet-900.png`. |
| 7 | Low | Map | After undoing a selection move, the dashed selection stays where the tiles *were moved to*, over empty cells. The tiles themselves come back correctly. | Not fixed. It needs the selection recorded with each undo step. |
| 8 | Low (design) | Map | "Zoom out to fit the map" cannot fit the whole map at 1280 × 800. The smallest zoom is 1× (8 px a tile) and the map is 1024 px wide in a ~530 px pane. You get half the map, with empty bands above and below. The minimap is the only way to see the whole map. | Not fixed. A 0.5× level breaks the "whole view pixels per map pixel" rule the view math is built on (crisp on 1× displays). Worth a design decision: a ½× overview, or rename the button. |
| 9 | Low (shared) | Toasts | Toasts appear top-centre just below the bar. In the studio that covers the tool's toolbar (Transparent select, Grid toggle) for a few seconds, e.g. "Copied sprite 1". | Not fixed. A cross-view placement choice in `components.css`; left to the owner of the shared kit. |
| 10 | Low (design) | Map | The map toolbar's tool buttons (20 px, small icons) are smaller than the Sprites toolbox's (28 px). "Screens ⚑ Flags: off" reads as if the flag icon belonged to "Screens". | Not fixed (cosmetic). |
| 11 | Info | Sprites | While a selection floats with Drop/Cancel showing, the status text is cut off with an ellipsis ("Sprite 1 · x 4, y …"). | Not fixed. The ellipsis is intended, and the full text is in the tooltip. |

## Behaviour that looked odd but is reasonable

- Dragging a map rectangle off the canvas keeps tracking the pointer in map coordinates
  (pointer capture), so it can fill cells beyond the visible part. This is the usual
  image-editor behaviour.
- A 4×4 block picked at sprite 255 becomes 204–255, because the block never runs off the
  sheet. A block picked at sprite 1 is 1–52 (blocks are not aligned to 4). This matches
  `sprite(n, x, y, flip, w, h)`.
- With a 4×4 block near the end of the sheet, the animation-frame ticks wrap round to the top
  rows (documented in `animationFrames`).
- Putting floating pixels down when focus moves into the keys dialog, or onto a toast's
  close button, commits the move (one undo step). This follows from fixes 1 and 2.

## Observed outside my files

- Studio (not in my files): open the studio at 1280 × 800, then shrink the window to
  900 × 700. The studio split keeps the preview wide, so the tool area is only about
  460 px. The tab row is cut off ("Debug" shows as "Del…") and the Sprites toolbar wraps
  onto two rows. Screenshot: `out/ui/review-sprites-map/b4-resized-900.png`. A fresh load at
  900 × 700 is fine.
- `tests/ui/tool-map/sizes.mjs` failed once mid-review ("the tool area is as narrow as the
  studio lets it be (560 px)"), while another agent was changing the studio split. It
  passes on the final run.
- No defects found in the console core.
