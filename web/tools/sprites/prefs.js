// The sprite editor's remembered settings (ui.storage('lantern.tool.sprites')). No DOM.

import { isTool } from './model.js'
import { BLOCK_SIZES } from './sheet.js'

export const DEFAULTS = Object.freeze({
  tool: 'pencil',
  size: 1,
  sprite: 1,
  grid: true,
  numbers: false,
  key: 0,
  primary: 6,
  secondary: 0,
  animCount: 4,
  animSpeed: 8,
  animPlay: true,
})

/** Preferences from storage, with anything out of range replaced by the default. */
export function readPrefs(saved) {
  const p = { ...DEFAULTS }
  if (!saved || typeof saved !== 'object') return p
  const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi
  if (isTool(saved.tool)) p.tool = saved.tool
  if (BLOCK_SIZES.includes(saved.size)) p.size = saved.size
  if (int(saved.sprite, 0, 255)) p.sprite = saved.sprite
  if (typeof saved.grid === 'boolean') p.grid = saved.grid
  if (typeof saved.numbers === 'boolean') p.numbers = saved.numbers
  if (int(saved.key, -1, 15)) p.key = saved.key
  if (int(saved.primary, 0, 15)) p.primary = saved.primary
  if (int(saved.secondary, 0, 15)) p.secondary = saved.secondary
  if (int(saved.animCount, 1, 16)) p.animCount = saved.animCount
  if (int(saved.animSpeed, 1, 60)) p.animSpeed = saved.animSpeed
  if (typeof saved.animPlay === 'boolean') p.animPlay = saved.animPlay
  return p
}

