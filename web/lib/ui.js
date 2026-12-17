// Lantern's UI kit: DOM helpers and every shared component, in one import.
//
//   import * as ui from '../lib/ui.js'            // from web/views/ or web/tools/
//   import { h, button, toast } from '../lib/ui.js'
//
// Views and tools also receive this module as `ctx.ui`.
//
// The guide with an example for each component is docs/web-style-guide.md; the live
// gallery is the hidden route #kit. The contract for the first ten names is
// docs/spec/08-web.md §5; the rest are the shared components the tools build on, so
// that no tool has to invent its own button or slider.
//
// What returns what:
//   - an element:  h, icon, pixelText, pixelArt, heading, wordmark, button, iconButton,
//                  kbd, badge, field, scrollArea, toolbar, separator, spacer,
//                  emptyState, loading
//   - a handle { el, … }:  tabs, segmented, toggle, checkbox, slider, stepper, select,
//                  textField, meter, swatchGrid, panel, split, pixelCanvas, screenFrame
//   - a promise:   dialog, confirmDialog, promptDialog, exportDialog, menu, copyText,
//                  pickFile

// The contract (08-web.md §5)
export { h, icon, pixelText } from './ui/dom.js'
export { button, tabs } from './ui/controls.js'
export { toast, dialog, copyText } from './ui/overlays.js'
export { keys } from './ui/keys.js'
export { storage } from './ui/layout.js'

// DOM helpers
export { setProps, append, replaceChildren, uid, heading, pixelArt, wordmark, LANTERN_ART } from './ui/dom.js'

// Controls
export { iconButton, setPressed, kbd, badge, field, segmented, toggle, checkbox, slider, stepper, select, textField, meter, swatchGrid } from './ui/controls.js'

// Overlays, clipboard, files
export { confirmDialog, promptDialog, exportDialog, menu, saveFile, pickFile, dropTarget, focusableIn, isLayerOpen } from './ui/overlays.js'
export { tooltip, hideTooltip } from './ui/tooltip.js'

// Layout
export { panel, split, scrollArea, toolbar, separator, spacer, emptyState, loading } from './ui/layout.js'

// Canvases
export { pixelCanvas, screenFrame } from './ui/canvas.js'

// Data and pure helpers (no DOM)
export { ICON_NAMES, ICON_ALIASES, hasIcon } from './ui/icons.js'
export { PALETTE_HEX, COLOR_NAMES, COLOR_LABELS, resolveColor, rgbToHex, paletteBytesToHex, wantsDarkInk } from './ui/palette.js'
export { fitPixelScale, snapCssScale, pointerToPixel } from './ui/scale.js'
export { isTypingTarget } from './ui/keys.js'
