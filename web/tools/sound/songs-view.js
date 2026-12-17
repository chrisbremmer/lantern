// The Songs area: the order list (64 rows of a pattern per channel) and the 8 songs
// (start, end and loop rows), all editable, with the playing order row lit.

import { h } from '../../lib/ui.js'
import {
  ORDER_ROWS, CHANNELS, NONE, PATTERN_COUNT, SONG_COUNT, readOrder, setOrder, insertOrderRow, deleteOrderRow,
  readSong, setSong, clearSong, songUsed, songTicks, orderRowTicks, patternLength, lastOrderRow,
} from './audio-data.js'
import { orderDigit } from './tracker.js'
import { ticksText } from './envelope.js'

const two = (n) => String(n).padStart(2, '0')

/**
 * @param {import('../sound.js').SoundContext} S
 */
export function songsView(S) {
  const { ui } = S
  let song = S.prefs.get().song ?? 0
  let cursor = { row: 0, ch: 0 }
  let pending = { value: null, at: 0 }
  let playingRow = -1
  let stale = true

  // ── the song list ──
  const songItems = []
  const songList = h('div.lt-list.sound-song-list', { role: 'listbox', 'aria-label': 'Songs', tabIndex: 0 })
  for (let s = 0; s < SONG_COUNT; s++) {
    const sub = h('span.sound-song-list__sub.lt-dim')
    const item = h(
      'div.lt-list__item.sound-song-list__item',
      { role: 'option', id: `sound-song-${s}`, dataset: { song: s }, onClick: () => selectSong(s) },
      h('span.sound-song-list__name', null, `Song ${s}`),
      sub
    )
    songItems.push({ item, sub })
    songList.append(item)
  }
  songList.addEventListener('keydown', (event) => {
    let next = null
    if (event.key === 'ArrowDown') next = Math.min(SONG_COUNT - 1, song + 1)
    else if (event.key === 'ArrowUp') next = Math.max(0, song - 1)
    else if (/^[0-7]$/.test(event.key)) next = Number(event.key)
    else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault()
      S.transport.toggle()
      return
    }
    if (next === null) return
    event.preventDefault()
    selectSong(next)
  })

  // ── the selected song ──
  const songWhich = ui.stepper({ label: 'Song', min: 0, max: SONG_COUNT - 1, value: song, inline: true, onChange: (v) => selectSong(v) })
  const songTitle = songWhich.el
  const start = ui.stepper({ label: 'Start row', min: 0, max: ORDER_ROWS - 1, inline: true, format: two, onChange: (v) => change({ start: v }, 'start') })
  const end = ui.stepper({ label: 'End row', min: 0, max: ORDER_ROWS - 1, inline: true, format: two, onChange: (v) => change({ end: v }, 'end') })
  const loops = ui.toggle({ label: 'Loop', onChange: (on) => change({ loop: on ? readSong(S.audio(), song).start : null }, 'loop') })
  const loopRow = ui.stepper({ label: 'Loop to row', min: 0, max: ORDER_ROWS - 1, inline: true, format: two, onChange: (v) => change({ loop: v }, 'loop') })
  const songInfo = h('p.sound-caption.lt-dim.sound-song-info')
  const clearButton = ui.button({ label: 'Clear song', kind: 'ghost', size: 'sm', icon: 'trash', onClick: () => S.edit(`Clear song ${song}`, (a) => clearSong(a, song)) })

  function change(changes, what) {
    S.edit(`Set ${what} of song ${song}`, (a) => {
      // A song that was all zero (start 0, end 0, loop 0) keeps its other values.
      setSong(a, song, changes)
    })
  }

  // ── the order list ──
  const rowEls = []
  const grid = h('div.sound-order', { role: 'grid', tabIndex: 0, 'aria-label': 'Order list', 'aria-rowcount': ORDER_ROWS, 'aria-colcount': CHANNELS })
  grid.append(
    h(
      'div.sound-orow.sound-orow--head',
      { role: 'row', 'aria-hidden': 'true' },
      h('span.sound-ocell.sound-ocell--mark'),
      h('span.sound-ocell.sound-ocell--num', null, 'row'),
      ...Array.from({ length: CHANNELS }, (_, c) => h('span.sound-ocell', null, `ch${c}`)),
      h('span.sound-ocell.sound-ocell--len', null, 'ticks')
    )
  )
  for (let r = 0; r < ORDER_ROWS; r++) {
    const mark = h('span.sound-ocell.sound-ocell--mark', { 'aria-hidden': 'true' })
    const cells = Array.from({ length: CHANNELS }, (_, c) => h('span.sound-ocell', { role: 'gridcell', id: `sound-ord-${r}-${c}`, dataset: { row: r, ch: c } }))
    const len = h('span.sound-ocell.sound-ocell--len.lt-dim')
    const row = h('div.sound-orow', { role: 'row', dataset: { row: r }, class: [r % 4 === 0 && 'is-beat'] }, mark, h('span.sound-ocell.sound-ocell--num', { role: 'rowheader' }, two(r)), cells, len)
    rowEls.push({ row, cells, mark, len })
    grid.append(row)
  }
  const status = h('div.sound-status.lt-dim', { role: 'status', 'aria-live': 'polite' })

  const toolButton = (label, onClick, title) => ui.button({ label, onClick, size: 'sm', kind: 'ghost', title })
  const orderBar = ui.toolbar(
    { label: 'Order list editing', class: 'sound-editbar', wrap: true },
    toolButton('Ins row', () => act('insert'), 'Insert an empty order row (Insert)'),
    toolButton('Del row', () => act('delete'), 'Delete the order row (Backspace)'),
    toolButton('Clear', () => act('clear'), 'No pattern in this channel (Delete)'),
    ui.separator(),
    toolButton('Set start', () => act('start'), 'Start the song at this row (S)'),
    toolButton('Set end', () => act('end'), 'End the song at this row (E)'),
    toolButton('Set loop', () => act('loop'), 'Loop back to this row (L)'),
    ui.separator(),
    toolButton('Edit pattern', () => act('open'), 'Open this pattern in the pattern editor (Enter)')
  )

  const keysHelp = h(
    'div.sound-keys',
    null,
    h('div.sound-group__label', null, 'Keys'),
    h(
      'dl.sound-keys__list',
      null,
      ...[
        ['0–9', 'pattern number (two digits: 1 then 2 is 12)'],
        ['Delete . -', 'no pattern'],
        ['Insert / Backspace', 'insert / delete row'],
        ['S E L', 'song start, end, loop here'],
        ['Enter', 'edit the pattern'],
        ['Space', 'play / stop the song'],
      ].flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)])
    )
  )

  const el = h(
    'div.sound-area.sound-songs',
    { dataset: { area: 'songs' } },
    h(
      'div.sound-side.sound-side--songs',
      null,
      h('div.sound-side__title', null, 'Songs'),
      ui.scrollArea({ class: 'sound-side__scroll' }, songList)
    ),
    h(
      'div.sound-main.sound-songs-main',
      null,
      h(
        'div.sound-song-head',
        null,
        h('div.lt-row.lt-row--wrap', null, songTitle, start.el, end.el, ui.spacer(), clearButton),
        h('div.lt-row.lt-row--wrap', null, loops.el, loopRow.el),
        songInfo,
        h('div.lt-row', null, orderBar)
      ),
      h('div.sound-pat-body', null, ui.scrollArea({ class: 'sound-order-scroll' }, grid), h('div.sound-pat-aside', null, status, keysHelp))
    )
  )

  grid.addEventListener('pointerdown', (event) => {
    const cell = event.target instanceof Element ? event.target.closest('[data-row]') : null
    if (!cell || event.button !== 0) return
    event.preventDefault()
    grid.focus({ preventScroll: true })
    cursor = { row: Number(cell.dataset.row), ch: cell.dataset.ch !== undefined ? Number(cell.dataset.ch) : cursor.ch }
    pending = { value: null, at: 0 }
    paintCursor()
  })
  grid.addEventListener('dblclick', (event) => {
    const cell = event.target instanceof Element ? event.target.closest('[data-ch]') : null
    if (cell) act('open')
  })

  grid.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const k = event.key
    const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-8, 0], PageDown: [8, 0] }
    let handled = true
    if (k in moves) {
      const [dr, dc] = moves[k]
      cursor = { row: clamp(cursor.row + dr, 0, ORDER_ROWS - 1), ch: clamp(cursor.ch + dc, 0, CHANNELS - 1) }
      pending = { value: null, at: 0 }
    } else if (k === 'Home') cursor = { row: 0, ch: cursor.ch }
    else if (k === 'End') cursor = { row: Math.max(0, lastOrderRow(S.audio())), ch: cursor.ch }
    else if (/^[0-9]$/.test(k)) {
      const result = orderDigit(pending, Number(k), performance.now())
      pending = result.pending
      const value = result.value
      const { row, ch } = cursor
      S.edit(`Set order row ${row}, channel ${ch}`, (a) => setOrder(a, row, ch, value), { merge: true })
      if (pending.value === null) S.workspace.breakMerge()
      say(`Row ${two(row)}, channel ${ch}: pattern ${two(value)}`)
    } else if (k === 'Delete' || k === '.' || k === '-') act('clear')
    else if (k === 'Insert') act('insert')
    else if (k === 'Backspace') act('delete')
    else if (k === 'Enter') act('open')
    else if (k === ' ') {
      if (!event.repeat) S.transport.toggle()
    } else if (k === 's' || k === 'S') act('start')
    else if (k === 'e' || k === 'E') act('end')
    else if (k === 'l' || k === 'L') act('loop')
    else handled = false
    if (!handled) return
    event.preventDefault()
    event.stopPropagation()
    paintCursor()
  })

  function act(what) {
    const { row, ch } = cursor
    const s = song
    switch (what) {
      case 'insert':
        S.edit(`Insert order row ${row}`, (a) => insertOrderRow(a, row))
        break
      case 'delete':
        S.edit(`Delete order row ${row}`, (a) => deleteOrderRow(a, row))
        break
      case 'clear':
        S.edit(`Clear order row ${row}, channel ${ch}`, (a) => setOrder(a, row, ch, NONE))
        break
      case 'start':
        S.edit(`Set start of song ${s}`, (a) => setSong(a, s, { start: row, end: Math.max(row, readSong(a, s).end) }))
        break
      case 'end':
        S.edit(`Set end of song ${s}`, (a) => setSong(a, s, { end: row }))
        break
      case 'loop':
        S.edit(`Set loop of song ${s}`, (a) => setSong(a, s, { loop: row }))
        break
      case 'open': {
        const p = readOrder(S.audio(), row, ch)
        if (p === NONE) say('No pattern here: type its number first.')
        else S.showArea('patterns', { pattern: p })
        return
      }
      default:
    }
    grid.focus({ preventScroll: true })
    paintCursor()
  }

  function say(text) {
    status.textContent = text
  }

  function selectSong(s) {
    song = s
    S.prefs.set({ song: s })
    render()
    S.transport.contextChanged()
  }

  function paintCursor() {
    for (let r = 0; r < ORDER_ROWS; r++) {
      const { row, cells } = rowEls[r]
      row.classList.toggle('is-cursor-row', r === cursor.row)
      for (let c = 0; c < CHANNELS; c++) cells[c].classList.toggle('is-cursor', r === cursor.row && c === cursor.ch)
    }
    grid.setAttribute('aria-activedescendant', `sound-ord-${cursor.row}-${cursor.ch}`)
    rowEls[cursor.row].cells[cursor.ch].scrollIntoView({ block: 'nearest' })
  }

  function render() {
    if (el.hidden || !el.isConnected) {
      stale = true
      return
    }
    stale = false
    const audio = S.audio()
    for (let s = 0; s < SONG_COUNT; s++) {
      const info = readSong(audio, s)
      const { item, sub } = songItems[s]
      item.setAttribute('aria-selected', String(s === song))
      const used = songUsed(audio, s)
      item.classList.toggle('is-unused', !used)
      sub.textContent = used || s === song
        ? `rows ${two(info.start)}–${two(info.end)}${info.loop === null ? ', stops' : `, loops to ${two(info.loop)}`}`
        : 'untouched: loops row 00' // an all-zero song still plays: music(n) loops order row 0
    }
    songList.setAttribute('aria-activedescendant', `sound-song-${song}`)

    const info = readSong(audio, song)
    songWhich.set(song)
    start.set(info.start)
    end.set(info.end)
    loops.set(info.loop !== null)
    loopRow.set(info.loop ?? info.start)
    loopRow.input.disabled = info.loop === null
    for (const b of loopRow.el.querySelectorAll('button')) b.disabled = info.loop === null
    const ticks = songTicks(audio, song)
    const startEmpty = orderRowTicks(audio, info.start) === 0
    songInfo.textContent = startEmpty
      ? `The start row ${two(info.start)} has no pattern, so the song plays nothing. Put patterns in the order list below.`
      : `One pass: ${ticksText(ticks)}${info.loop === null ? ', then it stops.' : `, then it loops back to row ${two(info.loop)}.`}${info.end < info.start ? ' The end is before the start: the song runs on until a row with no pattern.' : ''}`

    for (let r = 0; r < ORDER_ROWS; r++) {
      const { row, cells, mark, len } = rowEls[r]
      let any = false
      for (let c = 0; c < CHANNELS; c++) {
        const p = readOrder(audio, r, c)
        const cell = cells[c]
        cell.textContent = p === NONE ? '--' : two(p)
        cell.classList.toggle('is-none', p === NONE)
        cell.classList.toggle('is-hollow', p !== NONE && p < PATTERN_COUNT && patternLength(audio, p) === 0)
        cell.title = p !== NONE && patternLength(audio, p) === 0 ? `Pattern ${p} is empty: it plays nothing` : ''
        if (p !== NONE) any = true
      }
      const t = orderRowTicks(audio, r)
      len.textContent = any && t ? String(t) : ''
      const inSong = r >= info.start && r <= info.end
      row.classList.toggle('is-in-song', inSong)
      const marks = []
      if (r === info.start) marks.push('S')
      if (r === info.end) marks.push('E')
      if (info.loop !== null && r === info.loop) marks.push('L')
      mark.textContent = marks.join('')
      row.setAttribute('aria-label', `Order row ${r}${marks.length ? ` (song ${song} ${marks.map((m) => ({ S: 'start', E: 'end', L: 'loop' })[m]).join(', ')})` : ''}`)
    }
    paintCursor()
    paintPlaying()
  }

  function paintPlaying() {
    for (let r = 0; r < ORDER_ROWS; r++) rowEls[r].row.classList.toggle('is-playing', r === playingRow)
    grid.dataset.playingRow = playingRow >= 0 ? String(playingRow) : ''
  }

  return {
    el,
    name: 'songs',
    render,
    refresh() {
      render()
    },
    get stale() {
      return stale
    },
    get song() {
      return song
    },
    get cursor() {
      return { ...cursor }
    },
    showPosition(pos) {
      const next = pos && pos.mode === 'song' ? pos.orderRow : -1
      if (pos && pos.mode === 'song') {
        const chans = pos.channels.map((c, i) => (c.pattern === NONE ? `ch${i} --` : `ch${i} ${two(c.pattern)}:${two(c.row)}`)).join('  ')
        say(`Playing song ${pos.song === NONE ? song : pos.song}, row ${two(pos.orderRow)} · ${chans}`)
      }
      if (next === playingRow) return
      playingRow = next
      paintPlaying()
      if (next >= 0 && !el.hidden) rowEls[next].row.scrollIntoView({ block: 'nearest' })
    },
    reveal({ song: s }) {
      if (Number.isInteger(s) && s >= 0 && s < SONG_COUNT) selectSong(s)
      grid.focus({ preventScroll: true })
    },
    focus() {
      grid.focus({ preventScroll: true })
    },
    reset() {
      cursor = { row: 0, ch: 0 }
      song = 0
      playingRow = -1
    },
  }
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v))
}
