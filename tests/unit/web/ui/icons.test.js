import test from 'node:test'
import assert from 'node:assert/strict'
import { ICON_NAMES, ICON_ALIASES, ICON_SIZE, hasIcon, iconRows, iconPath, rowsToPath } from '../../../../web/lib/ui/icons.js'

/** The icons the brief for the design system asks for by name. */
const REQUIRED = [
  'play', 'pause', 'stop', 'reset', 'step', 'mute', 'volume', 'fullscreen', 'camera', 'undo', 'redo', 'copy', 'paste',
  'import', 'export', 'close', 'search',
  'code', 'sprites', 'map', 'sound', 'debug',
  'pencil', 'eraser', 'fill', 'line', 'rect', 'ellipse', 'select', 'picker', 'stamp', 'flip-h', 'flip-v', 'rotate', 'grid',
  'arrow-left', 'arrow-right', 'arrow-up', 'arrow-down', 'bug',
]

test('every required icon exists', () => {
  for (const name of REQUIRED) assert.equal(hasIcon(name), true, `icon "${name}" is missing`)
})

test('every icon is 12 rows of 12 cells and not blank', () => {
  assert.equal(ICON_SIZE, 12)
  for (const name of ICON_NAMES) {
    const rows = iconRows(name)
    assert.equal(rows.length, 12, name)
    for (const row of rows) assert.match(row, /^[#.]{12}$/, name)
    const ink = rows.join('').split('#').length - 1
    assert.ok(ink >= 6, `${name} has only ${ink} cells of ink`)
    assert.ok(ink <= 110, `${name} is nearly a solid block (${ink} cells)`)
  }
})

test('no two icons are the same drawing', () => {
  const seen = new Map()
  for (const name of ICON_NAMES) {
    const key = iconRows(name).join('\n')
    assert.equal(seen.has(key), false, `${name} is identical to ${seen.get(key)}`)
    seen.set(key, name)
  }
})

test('names are lower-case words joined by hyphens, sorted', () => {
  for (const name of ICON_NAMES) assert.match(name, /^[a-z]+(-[a-z]+)*$/)
  assert.deepEqual([...ICON_NAMES], [...ICON_NAMES].sort())
})

test('aliases point at drawn icons and do not shadow them', () => {
  for (const [alias, target] of Object.entries(ICON_ALIASES)) {
    assert.equal(ICON_NAMES.includes(target), true, `alias ${alias} → ${target}, which is not drawn`)
    assert.equal(ICON_NAMES.includes(alias), false, `alias ${alias} hides a drawn icon`)
    assert.equal(iconPath(alias), iconPath(target))
  }
})

test('mirrored icons really are mirror images', () => {
  const mirror = (rows) => rows.map((row) => [...row].reverse().join(''))
  assert.deepEqual(iconRows('redo'), mirror(iconRows('undo')))
  assert.deepEqual(iconRows('arrow-left'), mirror(iconRows('arrow-right')))
  assert.deepEqual(iconRows('arrow-up'), [...iconRows('arrow-down')].reverse())
  assert.deepEqual(iconRows('chevron-left'), mirror(iconRows('chevron-right')))
  // flip-v is flip-h turned a quarter: its columns are flip-h's rows.
  const flipH = iconRows('flip-h')
  const flipV = iconRows('flip-v')
  for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) assert.equal(flipV[y][x], flipH[x][y])
})

test('unknown icons are reported as missing, not thrown', () => {
  assert.equal(hasIcon('no-such-icon'), false)
  assert.equal(iconRows('no-such-icon'), null)
  assert.equal(iconPath('no-such-icon'), null)
})

test('rowsToPath draws one rectangle per run of cells', () => {
  assert.equal(rowsToPath(['#']), 'M0 0h1v1h-1z')
  assert.equal(rowsToPath(['.##.', '#..#']), 'M1 0h2v1h-2zM0 1h1v1h-1zM3 1h1v1h-1z')
  assert.equal(rowsToPath(['....']), '')
})

test('the path covers exactly the inked cells', () => {
  for (const name of ['play', 'map', 'select', 'bug']) {
    const rows = iconRows(name)
    const cells = new Set()
    for (const [, x, y, w] of iconPath(name).matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      for (let i = 0; i < Number(w); i++) cells.add(`${Number(x) + i},${y}`)
    }
    const expected = new Set()
    rows.forEach((row, y) => [...row].forEach((cell, x) => cell === '#' && expected.add(`${x},${y}`)))
    assert.deepEqual([...cells].sort(), [...expected].sort(), name)
  }
})
