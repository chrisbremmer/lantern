// The map tool's remembered settings (kept under 'lantern.tool.map' by the page, see
// docs/studio-tools.md §1). No DOM: this only checks and repairs what comes back from
// storage, which may be missing, old or hand-edited.

import { MAP_W, MAP_H, brushToText, brushFromText } from './ops.js'
import { nearestZoom } from './view.js'
import { TOOLS } from './editor.js'

export const PREFS_KEY = 'lantern.tool.map'

/**
 * @typedef {object} MapPrefs
 * @property {string} tool       a tool id from TOOLS
 * @property {number} zoom       a zoom level
 * @property {boolean} grid      the tile grid
 * @property {boolean} screens   the 24 × 16 screen boundaries
 * @property {number} flagBit    the flag bit the overlay tints by, or −1 for no overlay
 * @property {number} left       map pixel at the left edge of the view
 * @property {number} top        map pixel at the top edge of the view
 * @property {string} brush      the brush, as map text (ops.brushToText)
 * @property {string} clipboard  copied tiles, as map text, or ''
 */

/** @type {MapPrefs} */
export const DEFAULT_PREFS = Object.freeze({
  tool: 'stamp',
  zoom: 2,
  grid: true,
  screens: true,
  flagBit: -1,
  left: 0,
  top: 0,
  brush: '01',
  clipboard: '',
})

const TOOL_IDS = new Set(TOOLS.map((t) => t.id))

/**
 * Settings from storage made safe to use: every field present and in range.
 * @param {any} raw
 * @returns {MapPrefs}
 */
export function sanitizePrefs(raw) {
  const o = raw && typeof raw === 'object' ? raw : {}
  const num = (v, min, max, fallback) => (Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : fallback)
  const brush = typeof o.brush === 'string' && brushFromText(o.brush) ? o.brush : DEFAULT_PREFS.brush
  const clipboard = typeof o.clipboard === 'string' && brushFromText(o.clipboard) ? o.clipboard : ''
  return {
    tool: TOOL_IDS.has(o.tool) ? o.tool : DEFAULT_PREFS.tool,
    zoom: Number.isFinite(o.zoom) ? nearestZoom(o.zoom) : DEFAULT_PREFS.zoom,
    grid: typeof o.grid === 'boolean' ? o.grid : DEFAULT_PREFS.grid,
    screens: typeof o.screens === 'boolean' ? o.screens : DEFAULT_PREFS.screens,
    flagBit: num(o.flagBit, -1, 7, -1),
    left: num(o.left, -64, MAP_W * 8, 0),
    top: num(o.top, -64, MAP_H * 8, 0),
    brush,
    clipboard,
  }
}

/**
 * The settings to store for an editor and a view.
 * @param {{ tool: string, brush: import('./ops.js').Brush, clipboard: import('./ops.js').Brush | null }} editor
 * @param {{ zoom: number, scale: number, x: number, y: number }} view
 * @param {{ grid: boolean, screens: boolean, flagBit: number }} overlays
 * @returns {MapPrefs}
 */
export function prefsFrom(editor, view, overlays) {
  return {
    tool: editor.tool,
    zoom: view.zoom,
    grid: overlays.grid,
    screens: overlays.screens,
    flagBit: overlays.flagBit,
    left: Math.round(view.x / view.scale),
    top: Math.round(view.y / view.scale),
    brush: brushToText(editor.brush),
    clipboard: editor.clipboard ? brushToText(editor.clipboard) : '',
  }
}
