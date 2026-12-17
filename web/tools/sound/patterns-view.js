// The Patterns area: a picker for the 48 patterns and a tracker-style editor for one of
// them — note, instrument and volume columns, note entry from the computer keyboard,
// selection, copy/paste, transpose, speed and length. Keys are interpreted by
// tracker.js; every change goes through S.edit so undo and redo work.

import { h } from '../../lib/ui.js'
import {
  PATTERN_COUNT, PATTERN_ROWS, readRows, patternLength, patternSpeed, patternUses, patternTicks,
  setRow, setRowPart, setSpeed, setLength, clearRows, insertRow, deleteRow, transposeRows, transposeBlocker,
  copyRows, pasteRows, copyPattern, DEFAULT_SPEED,
} from './audio-data.js'
import { noteName, NOTE_OFF, OCTAVE_MIN, OCTAVE_MAX } from './notes.js'
import { trackerAction, moveCursor, selectedRows, COL_NOTE, COLUMNS } from './tracker.js'
import { ticksText } from './envelope.js'

const hex = (n) => n.toString(16).toUpperCase()
const two = (n) => String(n).padStart(2, '0')
const PICKER_COLUMNS = 6
/** How long the note you just entered sounds, in ticks. */
const ENTRY_TICKS = 18

/**
 * @param {import('../sound.js').SoundContext} S
 */
export function patternsView(S) {
  const { ui } = S
  const prefs = S.prefs.get()
  let current = prefs.pattern ?? 0
  /** @type {import('./tracker.js').Cursor} */
  let cursor = { row: 0, col: COL_NOTE, anchor: null }
  /** @type {import('./audio-data.js').Cell[] | null} */
  let clip = null
  let playingRows = new Set()
  let stale = true

  // ── pattern picker ──
  const pickerCells = []
  const picker = h('div.sound-picker', { role: 'listbox', 'aria-label': 'Patterns', tabIndex: 0, style: { '--cols': String(PICKER_COLUMNS) } })
  for (let p = 0; p < PATTERN_COUNT; p++) {
    const cell = h('div.sound-picker__cell', { role: 'option', id: `sound-pat-${p}`, dataset: { pattern: p }, onClick: () => { selectPattern(p); picker.focus({ preventScroll: true }) } }, two(p))
    pickerCells.push(cell)
    picker.append(cell)
  }
  picker.addEventListener('keydown', (event) => {
    const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -PICKER_COLUMNS, ArrowDown: PICKER_COLUMNS }
    if (event.key in moves) {
      event.preventDefault()
      selectPattern(Math.min(PATTERN_COUNT - 1, Math.max(0, current + moves[event.key])))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      grid.focus({ preventScroll: true })
    }
  })
  const legend = h(
    'div.sound-picker-legend.lt-dim',
    null,
    h('span', null, h('i.sound-swatch.sound-swatch--used'), 'has rows'),
    h('span', null, h('i.sound-swatch.sound-swatch--ordered'), 'in the order list')
  )

  // ── header: pattern settings ──
  const which = ui.stepper({ label: 'Pattern', min: 0, max: PATTERN_COUNT - 1, value: current, inline: true, format: two, onChange: (v) => selectPattern(v) })
  which.el.classList.add('sound-which')
  const speed = ui.stepper({
    label: 'Speed',
    min: 1,
    max: 255,
    value: DEFAULT_SPEED,
    inline: true,
    onChange: (v) => S.edit(`Set speed of pattern ${current}`, (a) => setSpeed(a, current, v)),
  })
  const length = ui.stepper({
    label: 'Rows',
    min: 0,
    max: PATTERN_ROWS,
    value: 0,
    inline: true,
    onChange: (v) => S.edit(`Set length of pattern ${current}`, (a) => setLength(a, current, v)),
  })
  const duration = h('span.sound-caption.lt-dim')
  const copyFrom = ui.select({
    label: 'Copy from',
    hideLabel: true,
    options: [{ value: -1, label: 'Copy from…' }, ...Array.from({ length: PATTERN_COUNT }, (_, p) => ({ value: p, label: `Pattern ${two(p)}` }))],
    value: -1,
    onChange: (from) => {
      copyFrom.set(-1)
      if (from < 0 || from === current) return
      S.edit(`Copy pattern ${from} to ${current}`, (a) => copyPattern(a, from, current))
    },
  })

  // ── entry settings ──
  const octave = ui.stepper({
    label: 'Octave',
    min: OCTAVE_MIN,
    max: OCTAVE_MAX,
    value: prefs.octave ?? 4,
    inline: true,
    onChange: (v) => S.prefs.set({ octave: v }),
  })
  const instrument = ui.stepper({
    label: 'Instrument',
    min: 0,
    max: 15,
    value: prefs.instrument ?? 0,
    inline: true,
    format: hex,
    parse: (t) => parseInt(t, 16),
    onChange: (v) => S.prefs.set({ instrument: v }),
  })
  const volume = ui.stepper({
    label: 'Volume',
    min: 0,
    max: 15,
    value: prefs.volume ?? 15,
    inline: true,
    format: hex,
    parse: (t) => parseInt(t, 16),
    onChange: (v) => S.prefs.set({ volume: v }),
  })
  const step = ui.stepper({
    label: 'Step',
    min: 0,
    max: 8,
    value: prefs.step ?? 1,
    inline: true,
    onChange: (v) => S.prefs.set({ step: v }),
  })

  // ── edit buttons ──
  const act = (type, extra = {}) => () => {
    apply({ type, ...extra })
    grid.focus({ preventScroll: true })
  }
  const small = (icon, label, onClick, shortcut) => ui.iconButton({ icon, label, onClick, size: 'sm', shortcut })
  const tool = (label, onClick, title) => ui.button({ label, onClick, size: 'sm', kind: 'ghost', title })
  const editBar = ui.toolbar(
    { label: 'Pattern editing', class: 'sound-editbar', wrap: true },
    tool('Off', act('off'), 'Enter a note-off (key 1)'),
    tool('Ins', act('insert'), 'Insert an empty row (Insert)'),
    tool('Del', act('delete-row'), 'Delete the row, pulling the rest up (Backspace)'),
    tool('Clear', act('clear'), 'Clear the selected rows (Delete)'),
    ui.separator(),
    small('copy', 'Copy rows', act('copy'), 'mod+c'),
    small('paste', 'Paste rows', act('paste'), 'mod+v'),
    ui.separator(),
    tool('−12', act('transpose', { semitones: -12 }), 'Down an octave (mod+shift+↓); the selection, or the whole pattern'),
    tool('−1', act('transpose', { semitones: -1 }), 'Down a semitone (mod+↓); the selection, or the whole pattern'),
    tool('+1', act('transpose', { semitones: 1 }), 'Up a semitone (mod+↑); the selection, or the whole pattern'),
    tool('+12', act('transpose', { semitones: 12 }), 'Up an octave (mod+shift+↑); the selection, or the whole pattern')
  )

  // ── the tracker grid ──
  const rowEls = []
  const grid = h('div.sound-tracker', {
    role: 'grid',
    tabIndex: 0,
    'aria-label': 'Pattern rows',
    'aria-rowcount': PATTERN_ROWS,
    'aria-colcount': COLUMNS,
  })
  grid.append(
    h('div.sound-trow.sound-trow--head', { role: 'row', 'aria-hidden': 'true' }, h('span.sound-tcell.sound-tcell--num', null, 'row'), h('span.sound-tcell', null, 'note'), h('span.sound-tcell', null, 'in'), h('span.sound-tcell', null, 'vo'))
  )
  for (let r = 0; r < PATTERN_ROWS; r++) {
    const cells = [0, 1, 2].map((c) => h('span.sound-tcell', { role: 'gridcell', id: `sound-cell-${r}-${c}`, dataset: { row: r, col: c } }))
    const row = h('div.sound-trow', { role: 'row', dataset: { row: r }, class: [r % 4 === 0 && 'is-beat'] }, h('span.sound-tcell.sound-tcell--num', { role: 'rowheader' }, two(r)), cells)
    rowEls.push({ row, cells })
    grid.append(row)
  }
  const status = h('div.sound-status.lt-dim', { role: 'status', 'aria-live': 'polite' })

  const keysHelp = h(
    'div.sound-keys',
    { 'aria-label': 'Keys' },
    h('div.sound-group__label', null, 'Keys'),
    h(
      'dl.sound-keys__list',
      null,
      ...[
        ['Z S X D C … M', 'notes at the octave'],
        ['Q 2 W 3 E … U', 'notes an octave up'],
        ['1', 'note-off'],
        ['0–9 A–F', 'instrument / volume'],
        ['Delete', 'clear'],
        ['Insert', 'insert row'],
        ['Backspace', 'delete row'],
        ['Shift + arrows', 'select rows'],
        [`${ui.keys.format('mod+c')} ${ui.keys.format('mod+v')}`, 'copy, paste'],
        [`${ui.keys.format('mod+up')} ${ui.keys.format('mod+down')}`, 'transpose ±1'],
        ['+ −', 'octave'],
        ['Space', 'play / stop'],
      ].flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)])
    )
  )

  const entry = h(
    'section.sound-entry',
    { 'aria-label': 'Note entry' },
    h('div.sound-group__label', null, 'Note entry'),
    octave.el,
    instrument.el,
    volume.el,
    step.el
  )

  const head = h(
    'div.sound-pat-head',
    null,
    h('div.lt-row.lt-row--wrap', null, which.el, speed.el, length.el, duration),
    h('div.lt-row.lt-row--wrap', null, editBar, ui.spacer(), copyFrom.el)
  )

  const el = h(
    'div.sound-area.sound-patterns',
    { dataset: { area: 'patterns' } },
    h('div.sound-side', null, h('div.sound-side__title', null, 'Patterns'), ui.scrollArea({ class: 'sound-side__scroll' }, picker, legend)),
    h(
      'div.sound-main.sound-pat-main',
      null,
      head,
      h('div.sound-pat-body', null, ui.scrollArea({ class: 'sound-tracker-scroll' }, grid), h('div.sound-pat-aside', null, entry, status, keysHelp))
    )
  )

  // ── pointer: click a cell, shift-click or drag to select rows ──
  let dragging = false
  grid.addEventListener('pointerdown', (event) => {
    const cell = event.target instanceof Element ? event.target.closest('[data-row]') : null
    if (!cell || event.button !== 0) return
    event.preventDefault()
    grid.focus({ preventScroll: true })
    const row = Number(cell.dataset.row)
    const col = cell.dataset.col !== undefined ? Number(cell.dataset.col) : cursor.col
    cursor = moveCursor(cursor, row, col, event.shiftKey)
    dragging = true
    paintCursor()
  })
  grid.addEventListener('pointermove', (event) => {
    if (!dragging || !(event.buttons & 1)) return
    const cell = document.elementFromPoint(event.clientX, event.clientY)?.closest?.('.sound-trow[data-row], .sound-tcell[data-row]')
    if (!cell || !grid.contains(cell)) return
    const row = Number(cell.dataset.row)
    if (row === cursor.row) return
    cursor = moveCursor(cursor, row, cursor.col, true)
    paintCursor()
  })
  const endDrag = () => {
    dragging = false
  }
  grid.addEventListener('pointerup', endDrag)
  grid.addEventListener('pointercancel', endDrag)

  grid.addEventListener('keydown', (event) => {
    const action = trackerAction(event, { cursor, octave: octave.value, length: patternLength(S.audio(), current) || PATTERN_ROWS, mac: ui.keys.mac })
    if (!action) return
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat && (action.type === 'note' || action.type === 'off' || action.type === 'toggle-play')) return
    apply(action)
  })

  function say(text) {
    status.textContent = text
  }

  /** Move down by the step after an entry; a pattern grows when a note is entered past its end. */
  function advance() {
    cursor = { row: Math.min(PATTERN_ROWS - 1, cursor.row + step.value), col: cursor.col, anchor: null }
  }

  /** @param {import('./tracker.js').TrackerAction} action */
  function apply(action) {
    if (!action) return
    const p = current
    const { from, to, selected } = selectedRows(cursor)
    const rows = patternLength(S.audio(), p)
    const whole = selected ? { from, to } : { from: 0, to: Math.max(0, rows - 1) }
    switch (action.type) {
      case 'move':
        cursor = moveCursor(cursor, action.row, action.col, action.extend)
        break
      case 'note': {
        const inst = instrument.value
        const vol = volume.value
        const row = cursor.row
        S.edit(`Enter ${noteName(action.note)} in pattern ${p}`, (a) => setRow(a, p, row, { note: action.note, instrument: inst, volume: vol }))
        S.sound.noteOn(action.note, inst, vol, { ticks: ENTRY_TICKS })
        say(`Row ${two(row)}: ${noteName(action.note)} ${hex(inst)} ${hex(vol)}`)
        advance()
        break
      }
      case 'off': {
        const row = cursor.row
        S.edit(`Enter note-off in pattern ${p}`, (a) => setRow(a, p, row, { note: NOTE_OFF, instrument: 0, volume: 0 }))
        say(`Row ${two(row)}: note-off`)
        advance()
        break
      }
      case 'digit': {
        const row = cursor.row
        const part = action.part
        let had = false
        S.edit(`Set ${part} in pattern ${p}`, (a) => {
          had = row < patternLength(a, p) && setRowPart(a, p, row, part, action.value)
        })
        if (had) {
          if (part === 'instrument') instrument.set(action.value)
          else volume.set(action.value)
          S.prefs.set({ [part]: action.value })
          advance()
          say(`Row ${two(row)}: ${part} ${hex(action.value)}`)
        } else {
          say(`Row ${two(row)} has no note: enter a note first, then its ${part}.`)
        }
        break
      }
      case 'clear':
        S.edit(`Clear rows in pattern ${p}`, (a) => clearRows(a, p, from, to))
        break
      case 'insert':
        if (cursor.row >= rows) say('Insert works inside the pattern: give it more rows first.')
        else S.edit(`Insert a row in pattern ${p}`, (a) => insertRow(a, p, cursor.row))
        break
      case 'delete-row':
        if (cursor.row < rows) S.edit(`Delete a row in pattern ${p}`, (a) => deleteRow(a, p, cursor.row))
        break
      case 'copy':
      case 'cut':
        clip = copyRows(S.audio(), p, from, to)
        if (action.type === 'cut') S.edit(`Cut rows in pattern ${p}`, (a) => clearRows(a, p, from, to))
        say(`${action.type === 'cut' ? 'Cut' : 'Copied'} ${clip.length} row${clip.length === 1 ? '' : 's'}`)
        break
      case 'paste': {
        if (!clip) {
          say('Nothing to paste yet: select rows and copy them first.')
          break
        }
        const at = from
        const pasted = clip
        let count = 0
        S.edit(`Paste rows in pattern ${p}`, (a) => {
          count = pasteRows(a, p, at, pasted)
        })
        cursor = { row: at, col: cursor.col, anchor: count > 1 ? at + count - 1 : null }
        say(`Pasted ${count} row${count === 1 ? '' : 's'} at row ${two(at)}`)
        break
      }
      case 'transpose': {
        let moved = 0
        const n = action.semitones
        const blocker = transposeBlocker(S.audio(), p, whole.from, whole.to, n)
        if (blocker !== null) {
          // Non-breaking hyphens keep a note name such as B-8 on one line.
          const nb = (text) => text.replace(/-/g, '\u2011')
          say(`Cannot move ${selected ? 'the selection' : 'the pattern'} ${n > 0 ? 'up' : 'down'}: ${nb(noteName(blocker))} would go ${n > 0 ? `above ${nb('B-8')}` : `below ${nb('C-1')}`}, the ${n > 0 ? 'highest' : 'lowest'} note`)
          break
        }
        S.edit(`Transpose pattern ${p} ${n > 0 ? 'up' : 'down'}`, (a) => {
          moved = transposeRows(a, p, whole.from, whole.to, n)
        })
        say(`${moved} note${moved === 1 ? '' : 's'} ${n > 0 ? 'up' : 'down'} ${Math.abs(n) === 12 ? 'an octave' : `${Math.abs(n)} semitone${Math.abs(n) === 1 ? '' : 's'}`}${selected ? ' in the selection' : ''}`)
        break
      }
      case 'octave':
        octave.set(Math.min(OCTAVE_MAX, Math.max(OCTAVE_MIN, octave.value + action.delta)))
        S.prefs.set({ octave: octave.value })
        say(`Octave ${octave.value}`)
        break
      case 'select-all':
        cursor = { row: Math.max(0, (rows || PATTERN_ROWS) - 1), col: cursor.col, anchor: 0 }
        break
      case 'deselect':
        cursor = { ...cursor, anchor: null }
        break
      case 'toggle-play':
        S.transport.toggle()
        break
      default:
    }
    paintCursor()
  }

  function selectPattern(p) {
    if (p === current) return
    current = p
    cursor = { row: 0, col: cursor.col, anchor: null }
    S.prefs.set({ pattern: p })
    render()
    S.transport.contextChanged()
    pickerCells[p].scrollIntoView({ block: 'nearest' })
  }

  function paintCursor() {
    const { from, to, selected } = selectedRows(cursor)
    for (let r = 0; r < PATTERN_ROWS; r++) {
      const { row, cells } = rowEls[r]
      row.classList.toggle('is-cursor-row', r === cursor.row)
      row.classList.toggle('is-selected', selected && r >= from && r <= to)
      row.setAttribute('aria-selected', String(selected && r >= from && r <= to))
      for (let c = 0; c < COLUMNS; c++) cells[c].classList.toggle('is-cursor', r === cursor.row && c === cursor.col)
    }
    grid.setAttribute('aria-activedescendant', `sound-cell-${cursor.row}-${cursor.col}`)
    const cell = rowEls[cursor.row].cells[cursor.col]
    cell.scrollIntoView({ block: 'nearest' })
  }

  function render() {
    if (el.hidden || !el.isConnected) {
      stale = true
      return
    }
    stale = false
    const shared = S.prefs.get()
    if (Number.isInteger(shared.instrument)) instrument.set(shared.instrument)
    if (Number.isInteger(shared.octave)) octave.set(shared.octave)
    const audio = S.audio()
    const uses = patternUses(audio)
    for (let p = 0; p < PATTERN_COUNT; p++) {
      const cell = pickerCells[p]
      const len = patternLength(audio, p)
      cell.classList.toggle('is-used', len > 0)
      cell.classList.toggle('is-ordered', uses[p] > 0)
      cell.setAttribute('aria-selected', String(p === current))
      cell.setAttribute('aria-label', `Pattern ${p}${len > 0 ? `, ${len} rows` : ', empty'}${uses[p] > 0 ? `, used ${uses[p]} times in the order list` : ''}`)
    }
    picker.setAttribute('aria-activedescendant', `sound-pat-${current}`)

    const len = patternLength(audio, current)
    const spd = patternSpeed(audio, current)
    which.set(current)
    length.set(len)
    speed.set(spd || DEFAULT_SPEED)
    speed.input.disabled = len === 0
    for (const b of speed.el.querySelectorAll('button')) b.disabled = len === 0
    duration.textContent = len === 0 ? 'Empty: enter a note or set the rows' : `${ticksText(patternTicks(audio, current))}${uses[current] ? ` · in the order list ×${uses[current]}` : ' · not in the order list'}`

    const rows = readRows(audio, current)
    for (let r = 0; r < PATTERN_ROWS; r++) {
      const cell = rows[r]
      const { row, cells } = rowEls[r]
      const isNote = cell.note > 0 && cell.note < NOTE_OFF
      cells[0].textContent = noteName(cell.note)
      cells[1].textContent = isNote ? hex(cell.instrument) : '.'
      cells[2].textContent = isNote ? hex(cell.volume) : '.'
      row.classList.toggle('is-beyond', r >= len)
      row.classList.toggle('is-off', cell.note === NOTE_OFF)
      row.classList.toggle('is-empty', cell.note === 0)
      row.setAttribute('aria-label', `Row ${r}${r >= len ? ' (past the end)' : ''}: ${isNote ? `${noteName(cell.note)}, instrument ${hex(cell.instrument)}, volume ${hex(cell.volume)}` : cell.note === NOTE_OFF ? 'note-off' : 'empty'}`)
    }
    paintCursor()
    paintPlaying()
  }

  function paintPlaying() {
    for (let r = 0; r < PATTERN_ROWS; r++) rowEls[r].row.classList.toggle('is-playing', playingRows.has(r))
    grid.dataset.playingRow = playingRows.size ? String([...playingRows][0]) : ''
  }

  return {
    el,
    name: 'patterns',
    render,
    refresh() {
      render()
    },
    get stale() {
      return stale
    },
    get pattern() {
      return current
    },
    get cursor() {
      return { ...cursor }
    },
    /** Follow playback: light the rows of this pattern that are sounding. */
    showPosition(pos) {
      const next = new Set()
      if (pos) for (const ch of pos.channels) if (ch.pattern === current && pos.mode !== null) next.add(ch.row)
      const same = next.size === playingRows.size && [...next].every((r) => playingRows.has(r))
      if (same) return
      playingRows = next
      paintPlaying()
      if (next.size && !el.hidden) rowEls[[...next][0]].row.scrollIntoView({ block: 'nearest' })
    },
    reveal({ pattern, row }) {
      if (Number.isInteger(pattern) && pattern >= 0 && pattern < PATTERN_COUNT) {
        current = -1
        selectPattern(pattern)
      }
      if (Number.isInteger(row) && row >= 0 && row < PATTERN_ROWS) cursor = { row, col: COL_NOTE, anchor: null }
      paintCursor()
      grid.focus({ preventScroll: true })
    },
    focus() {
      grid.focus({ preventScroll: true })
    },
    reset() {
      cursor = { row: 0, col: COL_NOTE, anchor: null }
      current = 0
      clip = null
      playingRows = new Set()
    },
  }
}
