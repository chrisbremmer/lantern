import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fitCanvas, cellAt, previewScale } from '../../../../web/tools/sprites/fit.js'

test('the editing canvas gets whole device pixels per cell at any ratio', () => {
  for (const dpr of [1, 1.25, 1.5, 2, 2.625, 3]) {
    for (const cells of [8, 16, 32, 128]) {
      for (const room of [100, 333, 517, 800]) {
        const f = fitCanvas({ cells, availWidth: room, availHeight: room + 50, dpr, maxCss: 1000 })
        assert.ok(Number.isInteger(f.cell) && f.cell >= 1)
        assert.equal(f.backing, f.cell * cells)
        assert.ok(Math.abs(f.css * dpr - f.backing) < 1e-9, 'CSS size × ratio is the backing size exactly')
        if (f.cell > Math.ceil(2 * dpr)) assert.ok(f.css <= room + 1e-9, `${cells} cells in ${room}px at ${dpr}: fits`)
      }
    }
  }
  assert.deepEqual(fitCanvas({ cells: 8, availWidth: 400, availHeight: 300, dpr: 1 }), { cell: 37, backing: 296, css: 296, cssCell: 37 })
  assert.equal(fitCanvas({ cells: 8, availWidth: 4000, availHeight: 4000 }).cssCell, 64, 'capped at maxCss')
  assert.equal(fitCanvas({ cells: 32, availWidth: 10, availHeight: 10, dpr: 2 }).cell, 4, 'never below minCss')
  assert.equal(fitCanvas({ cells: 8, availWidth: -5, availHeight: 0 }).cell, 2)
})

test('cellAt maps every CSS position inside a cell to that cell, at fractional sizes too', () => {
  for (const dpr of [1, 1.5, 2]) {
    const f = fitCanvas({ cells: 16, availWidth: 333, availHeight: 333, dpr })
    const rect = { left: 10.5, top: 20.25, width: f.css, height: f.css }
    for (let c = 0; c < 16; c++) {
      const start = rect.left + c * f.cssCell
      // the first and last device pixel of the cell, at their centres
      const first = start + 0.5 / dpr
      const last = start + f.cssCell - 0.5 / dpr
      assert.equal(cellAt(first, rect.top + 1, rect, 16).x, c)
      assert.equal(cellAt(last, rect.top + 1, rect, 16).x, c)
      assert.equal(cellAt(rect.left + 1, rect.top + c * f.cssCell + 0.5 / dpr, rect, 16).y, c)
      assert.equal(cellAt(rect.left + 1, rect.top + (c + 1) * f.cssCell - 0.5 / dpr, rect, 16).y, c)
    }
  }
  const rect = { left: 0, top: 0, width: 80, height: 80 }
  assert.deepEqual(cellAt(-1, 5, rect, 8), { x: -1, y: 0, inside: false })
  assert.deepEqual(cellAt(80, 79.9, rect, 8), { x: 8, y: 7, inside: false })
  assert.deepEqual(cellAt(79.9, 0, rect, 8), { x: 7, y: 0, inside: true })
  assert.deepEqual(cellAt(5, 5, { left: 0, top: 0, width: 0, height: 0 }, 8).inside, false)
})

test('previewScale', () => {
  assert.equal(previewScale(24, 144, 1), 6)
  assert.equal(previewScale(96, 144, 1), 1)
  assert.equal(previewScale(96, 144, 2), 1.5)
  assert.equal(previewScale(500, 144, 1), 1, 'never below one device pixel')
  assert.equal(previewScale(500, 144, 2), 0.5)
})
