# Map tool (web/tools/map.js): readings and gaps

## Spec readings

- **Tile 0 is the empty tile** (02-graphics §4: `tiles()` skips it). The editor treats
  painting with sprite 0 as erasing (undo label "Erase tiles"), draws empty cells in
  the cart's colour 0, and never tints tile 0 in the flag overlay even if `FLAGS[0]`
  has the bit.
- **Transparency in the map view**: tiles are drawn with colour 0 transparent, the
  default `KEY`, as `tiles()` draws them after `key()` has not been called. A cart that
  changes `KEY` at run time will look different in the preview than in the editor.
  The sprite picker shows every pixel (colour 0 opaque) so dark sprites can be found.
- **Paste position** (not in the spec): mod+V pastes at the cell under the pointer;
  with the pointer elsewhere, where the selection is, else at the keyboard cursor,
  else at the top-left of the view.
- **One drag is one undo step**: the stroke is drawn into a private copy of the map
  and written with one `workspace.edit('map', …)` on release. Arrow-key nudges of a
  selection use `{ merge: true }` so a run of them is one step.

## Shared components (web/lib/ui.js) – things the map tool had to work around

- `split()` has no way to cap the fixed pane relative to the container. In a narrow
  tool area the map's side column should give way to the map without forgetting the
  size the user chose (`setSize` saves it). The tool sets the split element's
  `--split-size` custom property itself (web/tools/map.js, `measure()`), which relies
  on a kit internal. A `split({ maxFraction })` option would remove that.
- `select()` has no `size: 'sm'`, so the flag overlay picker is 32 px tall in a
  toolbar of 24 px controls.

## Not verifiable headlessly

- Moving the window to a display of another density: the tool re-measures on the
  `(resolution: Ndppx)` media query's change and on `resize`, but headless Chrome's
  emulation fires neither, so only a fresh load at 2× is tested
  (tests/ui/tool-map/sizes.mjs).

## Frame observation (not a bug in the core)

- docs/studio-tools.md §2 says the tool area can be "about 400 px" wide on a 1280 px
  window; dragging the studio split as far as it goes leaves 496 px. The map tool is
  tested at that width.
