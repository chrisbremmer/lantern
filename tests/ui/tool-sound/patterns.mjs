// The pattern editor in the real studio: note entry from the keyboard (read back from
// the cart bytes), instrument and volume digits, note-off, undo and redo, selection,
// copy/paste, transpose, insert and delete, speed, switching tabs away and back,
// playback with a moving row cursor and non-silent samples, and the edit heard in the
// preview console after Run.
//
//   node scripts/browser.js run tests/ui/tool-sound/patterns.mjs
//
// Screenshots: out/ui/tool-sound/patterns-*.png.

import { check, equal, openSound, showArea, patternBytes, trackerState, modKey, OUT } from './helpers.mjs'

const C5 = 49 // KeyQ at octave 4
const E5 = 53 // KeyE
const OFF = 97

async function clickCell(page, row, col) {
  await page.click(`.sound-tracker .sound-tcell[data-row="${row}"][data-col="${col}"]`)
  await page.frames(1)
}

export default async (page) => {
  await page.size(1280, 800)
  await openSound(page, '#studio-hello-lantern')
  const mod = await modKey(page)
  await showArea(page, 'patterns')

  const before = await patternBytes(page, 0)
  equal([before.speed, before.length], [12, 8], 'hello-lantern pattern 0 speed and length')

  // ── note entry ──
  await clickCell(page, 1, 0)
  let t = await trackerState(page)
  check(t.focused, 'clicking a cell focuses the tracker')
  equal(t.cursor, 'sound-cell-1-0', 'cursor on row 1, note column')
  await page.key('KeyQ')
  await page.frames(2)
  let bytes = await patternBytes(page, 0)
  equal(bytes.rows[1], [C5, 0x0f], 'Q enters C-5 with instrument 0, volume F on row 1')
  t = await trackerState(page)
  equal(t.cells[1], 'C-5 0 F', 'the tracker shows the new note')
  equal(t.cursor, 'sound-cell-2-0', 'the cursor moved down one row (step 1)')
  const heard = await page.eval(() => document.querySelector('.sound').soundPlayer.audition.voices.some((v) => v.active && v.note === 49))
  check(heard, 'entering a note sounds it (audition voice playing C-5)')

  // Note-off on row 2.
  await page.key('Digit1')
  await page.frames(1)
  bytes = await patternBytes(page, 0)
  equal(bytes.rows[2], [OFF, 0], '1 enters a note-off')

  // Instrument and volume digits on row 0.
  await clickCell(page, 0, 1)
  await page.key('Digit1')
  await clickCell(page, 0, 2)
  await page.key('Digit5')
  await page.frames(1)
  bytes = await patternBytes(page, 0)
  equal(bytes.rows[0], [25, 0x15], 'instrument 1, volume 5 on row 0 (C-3 = 25 kept)')
  // A digit on an empty row explains itself instead.
  await clickCell(page, 3, 1)
  await page.key('KeyA')
  t = await trackerState(page)
  check(/no note/.test(t.status), `a digit on an empty row says why nothing happened: "${t.status}"`)
  equal((await patternBytes(page, 0)).rows[3], [0, 0], 'row 3 still empty')

  // ── undo / redo through the studio ──
  await page.key('z', { mods: [mod] })
  await page.frames(2)
  equal((await patternBytes(page, 0)).rows[0], [25, 0x1a], 'undo takes back the volume')
  t = await trackerState(page)
  equal(t.cells[0], 'C-3 1 A', 'the tracker follows the undo')
  await page.key('z', { mods: [mod, 'Shift'] })
  await page.frames(2)
  equal((await patternBytes(page, 0)).rows[0], [25, 0x15], 'redo puts it back')

  await page.screenshot(`${OUT}/patterns-entry.png`)

  // ── selection, copy and paste ──
  await clickCell(page, 0, 0)
  await page.key('ArrowDown', { mods: ['Shift'] })
  await page.key('ArrowDown', { mods: ['Shift'] })
  t = await trackerState(page)
  equal(t.selected, [0, 1, 2], 'shift+down selects rows')
  await page.key('c', { mods: [mod] })
  await clickCell(page, 10, 0)
  await page.key('v', { mods: [mod] })
  await page.frames(1)
  bytes = await patternBytes(page, 0)
  equal(bytes.length, 13, 'pasting at row 10 grows the pattern to 13 rows')
  equal(bytes.rows.slice(10, 13), bytes.rows.slice(0, 3), 'rows 10–12 are a copy of rows 0–2')
  t = await trackerState(page)
  equal(t.selected.length, 3, 'the pasted rows are selected')

  // ── transpose the selection ──
  await page.key('ArrowUp', { mods: [mod] })
  await page.frames(1)
  bytes = await patternBytes(page, 0)
  equal(bytes.rows.slice(10, 13).map((r) => r[0]), [26, C5 + 1, OFF], 'mod+up: up a semitone, the note-off stays')
  await page.key('ArrowDown', { mods: [mod, 'Shift'] })
  await page.frames(1)
  bytes = await patternBytes(page, 0)
  equal(bytes.rows.slice(10, 13).map((r) => r[0]), [14, C5 - 11, OFF], 'mod+shift+down: down an octave')
  equal(bytes.rows[0][0], 25, 'rows outside the selection did not move')
  // The buttons work on the whole pattern when nothing is selected.
  await page.key('Escape')
  await page.click('.sound-editbar button[aria-label="+12"], .sound-editbar .lt-btn:nth-last-child(1)')
  await page.frames(1)
  bytes = await patternBytes(page, 0)
  equal(bytes.rows[0][0], 37, '+12 with no selection moves the whole pattern (row 0 C-3 → C-4)')
  await page.key('z', { mods: [mod] })
  await page.frames(1)

  // ── insert, delete row, clear ──
  await clickCell(page, 1, 0)
  const row1 = (await patternBytes(page, 0)).rows[1]
  await page.key('Insert')
  await page.frames(1)
  bytes = await patternBytes(page, 0)
  equal([bytes.rows[1], bytes.rows[2]], [[0, 0], row1], 'Insert pushes row 1 down')
  await page.key('Backspace')
  await page.frames(1)
  equal((await patternBytes(page, 0)).rows[1], row1, 'Backspace pulls it back up')
  await clickCell(page, 12, 0)
  await page.key('Delete')
  await page.frames(1)
  equal((await patternBytes(page, 0)).rows[12], [0, 0], 'Delete clears the row')

  // ── speed and length ──
  const speedPlus = await page.eval(() => {
    const field = [...document.querySelectorAll('.sound-pat-head .lt-field')].find((f) => f.querySelector('label')?.textContent === 'Speed')
    field.querySelector('.lt-stepper button:last-of-type').click()
    return window.lantern.workspace.cart.audio[0x80]
  })
  check(speedPlus === 13 || speedPlus === 14, `the Speed + button raises the speed (now ${speedPlus})`)
  const lengthSet = await page.eval(() => {
    const field = [...document.querySelectorAll('.sound-pat-head .lt-field')].find((f) => f.querySelector('label')?.textContent === 'Rows')
    const input = field.querySelector('input')
    input.focus()
    input.value = '16'
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    return window.lantern.workspace.cart.audio[0x81]
  })
  equal(lengthSet, 16, 'typing 16 in Rows sets the length')

  // ── tabs away and back keep the place ──
  await clickCell(page, 5, 0)
  await page.click('.lt-tab[data-id=code]')
  await page.waitFor(`document.querySelector('.studio')?.dataset.tool === 'code'`, 3000)
  await page.frames(2)
  await page.click('.lt-tab[data-id=sound]')
  await page.waitFor(`!document.querySelector('.studio-tool[data-tool=sound]').hidden`, 3000)
  await page.frames(2)
  t = await trackerState(page)
  equal(t.cursor, 'sound-cell-5-0', 'the cursor is where it was after switching tabs')
  equal(await page.eval(() => document.querySelector('.sound').dataset.area), 'patterns', 'still on Patterns')

  // ── playback: cursor follows, samples are not silent ──
  await page.click('[data-action=sound-play]')
  await page.waitFor(`document.querySelector('.sound').dataset.playing === 'pattern'`, 3000)
  const rowsSeen = new Set()
  for (let i = 0; i < 40; i++) {
    await page.frames(3)
    const r = await page.eval(() => document.querySelector('.sound-tracker').dataset.playingRow)
    if (r !== '') rowsSeen.add(Number(r))
  }
  check(rowsSeen.size >= 3, `the playing row moves: saw rows ${[...rowsSeen].join(', ')}`)
  const level = await page.eval(() => {
    const p = document.querySelector('.sound').soundPlayer
    return { max: p.maxPeak, state: p.soundState, meter: Number(document.querySelector('.sound-level [role=meter]').getAttribute('aria-valuenow')) }
  })
  check(level.max > 0.05, `playback produces non-silent samples (peak ${level.max})`)
  await page.screenshot(`${OUT}/patterns-playing.png`)
  await page.click('[data-action=sound-stop]')
  await page.waitFor(`document.querySelector('.sound').dataset.playing === ''`, 2000)
  await page.frames(2)
  t = await trackerState(page)
  equal(t.playing, [], 'Stop clears the playing row')

  // Space in the grid plays and stops too.
  await clickCell(page, 0, 0)
  await page.key(' ')
  await page.waitFor(`document.querySelector('.sound').dataset.playing === 'pattern'`, 2000)
  await page.key(' ')
  await page.waitFor(`document.querySelector('.sound').dataset.playing === ''`, 2000)

  // Switching to another tool while playing stops the sound (docs/studio-tools.md §3).
  await page.key(' ')
  await page.waitFor(`document.querySelector('.sound').dataset.playing === 'pattern'`, 2000)
  await page.click('.lt-tab[data-id=code]')
  await page.waitFor(`document.querySelector('.studio')?.dataset.tool === 'code'`, 3000)
  await page.frames(3)
  equal(await page.eval(() => document.querySelector('.sound').soundPlayer.running), false, 'deactivate stops playback')
  await page.click('.lt-tab[data-id=sound]')
  await page.waitFor(`!document.querySelector('.studio-tool[data-tool=sound]').hidden`, 3000)
  await page.frames(2)

  // ── the edit is heard in the preview console ──
  await page.click('[data-action=run]')
  await page.waitFor(`document.querySelector('.studio-preview')?.dataset.state === 'running'`, 8000)
  const running = await page.waitFor(`(() => {
    const r = window.__soundCtx?.runtime
    if (!r?.machine) return false
    const v = r.machine.apu.voices[0]
    return v.active && v.note === ${C5} ? 'C-5 heard on channel 0' : false
  })()`, 12000)
  check(running, 'the preview console plays the edited row')
  const romMatches = await page.eval(() => {
    const r = window.__soundCtx.runtime
    const ram = r.machine.ram
    const a = window.lantern.workspace.cart.audio
    for (let i = 0; i < a.length; i++) if (ram[0x7200 + i] !== a[i]) return `byte ${i} differs`
    return 'same'
  })
  equal(romMatches, 'same', "the console's sound RAM holds the edited cart's bytes")
  await page.screenshot(`${OUT}/patterns-run.png`)
  await page.click('[data-action=stop]')
}
