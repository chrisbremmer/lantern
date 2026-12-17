// Panels about the machine itself: the 64 KB of memory, the sprite sheet / VRAM /
// palette, the sound channels and the trace log.

import { h, button, iconButton, textField, select, pixelCanvas, emptyState, scrollArea, copyText, toast } from '../../lib/ui.js'
import { virtualList } from './vlist.js'
import { REGIONS, describeAddress, labelsInRange, parseAddress, regionAt } from './memmap.js'
import { channelStatus, musicStatus } from './sound.js'
import { hex2, hex4, read32 } from './types.js'
import { MEM, REG } from '../../../src/spec/memory.js'

const MEM_ROW = 18

/**
 * A hex viewer over the whole address space with the memory map labelled.
 * @param {any} session
 */
export function memoryPanel(session) {
  let perRow = 8
  let selected = -1
  const jump = textField({
    label: 'Go to address',
    hideLabel: true,
    icon: 'search',
    placeholder: 'Go to: 0x8000, MAP, FRAME, score',
    mono: true,
    onEnter: (text) => {
      const r = parseAddress(text, session.program?.values ?? null, session.machine.ram)
      jump.setError(r.ok ? null : r.error)
      if (r.ok) goTo(r.addr)
    },
    onInput: () => jump.setError(null),
  })
  // The region menu names the region at the top of the view (where it starts: VRAM).
  const region = select({
    label: 'Region',
    hideLabel: true,
    value: regionAt(0).id,
    options: REGIONS.map((r) => ({ value: r.id, label: `${r.name}  ${hex4(r.start)}` })),
    onChange: (id) => goTo(REGIONS.find((r) => r.id === id).start, 'top'),
  })
  const list = virtualList({
    rowHeight: MEM_ROW,
    label: 'Memory',
    class: 'debug-mem',
    render: (i, row) => renderRow(i, row),
    onClick: (i, e) => {
      const b = e.target.closest('[data-addr]')
      if (b) pick(Number(b.dataset.addr))
    },
  })
  const footer = h('div.debug-mem__footer', { 'aria-live': 'polite' })
  const el = h('div.debug-panel.debug-panel--mem', null, h('div.debug-panel__bar', null, jump.el, region.el), list.el, footer)

  const sizer = new ResizeObserver(() => fitColumns())
  sizer.observe(el)

  // Scrolling by hand keeps the region menu in step with what is on show.
  let shownRegion = regionAt(0).id
  let ownScroll = -1 // the scroll position goTo left, whose scroll event changes nothing
  list.viewport.addEventListener('scroll', () => {
    if (list.viewport.scrollTop === ownScroll) return
    ownScroll = -1
    const top = Math.min(0xffff, Math.floor(list.viewport.scrollTop / MEM_ROW) * perRow)
    const id = regionAt(top).id
    if (id !== shownRegion) {
      shownRegion = id
      region.set(id)
    }
  }, { passive: true })

  function fitColumns() {
    const width = el.clientWidth
    if (width === 0) return
    const next = width >= 600 ? 16 : 8
    if (next === perRow && list.count > 0) return
    const top = Math.floor(list.viewport.scrollTop / MEM_ROW) * perRow
    perRow = next
    list.setCount(0x10000 / perRow)
    list.scrollTo(Math.floor(top / perRow), 'top')
  }

  /** Select a byte and scroll to it (centred, or at the top for a region's start). */
  function goTo(addr, how = 'center') {
    pick(addr)
    const i = Math.floor(addr / perRow)
    list.measure()
    list.scrollTo(i, how)
    ownScroll = list.viewport.scrollTop
    region.set((shownRegion = regionAt(addr).id))
  }

  function pick(addr) {
    selected = addr & 0xffff
    list.refresh()
    describe()
  }

  function describe() {
    if (selected < 0) {
      footer.textContent = 'Click a byte to see what it is.'
      return
    }
    const ram = session.machine.ram
    const { region: r, detail } = describeAddress(selected, session.program?.values ?? null)
    const b = ram[selected]
    footer.replaceChildren(
      h('span.debug-mem__addr', null, hex4(selected)),
      h('span', null, ` ${r.name}${detail ? ' · ' + detail : ''}`),
      h('span.debug-mem__val', null, ` = 0x${hex2(b)} (${b})  ·  int ${read32(ram, selected)}`)
    )
  }

  /** The parts of each row element, made once and then updated in place. */
  const parts = new WeakMap()

  function partsOf(row) {
    let p = parts.get(row)
    if (!p || p.bytes.length !== perRow) {
      const bytes = Array.from({ length: perRow }, () => h('span.debug-mem__b'))
      p = {
        addr: h('span.debug-mem__addr'),
        bytes,
        ascii: h('span.debug-mem__ascii'),
        label: h('span.debug-mem__label'),
        labelFor: -1,
      }
      row.replaceChildren(p.addr, h('span.debug-mem__bytes', null, bytes), p.ascii, p.label)
      parts.set(row, p)
    }
    return p
  }

  function renderRow(i, row) {
    const ram = session.machine.ram
    const base = session.baseRam()
    const start = i * perRow
    const r = regionAt(start)
    const cls = `debug-vlist__row debug-mem__row debug-mem__row--${r.id}${start === r.start ? ' is-region-start' : ''}`
    if (row.className !== cls) row.className = cls
    const p = partsOf(row)
    const addr = hex4(start).slice(2)
    if (p.addr.textContent !== addr) p.addr.textContent = addr
    let ascii = ''
    for (let k = 0; k < perRow; k++) {
      const a = start + k
      const v = ram[a]
      const el = p.bytes[k]
      const text = hex2(v)
      if (el.textContent !== text) el.textContent = text
      el.dataset.addr = String(a)
      el.classList.toggle('is-changed', base !== null && base[a] !== v)
      el.classList.toggle('is-selected', a === selected)
      ascii += v >= 32 && v < 127 ? String.fromCharCode(v) : '·'
    }
    if (p.ascii.textContent !== ascii) p.ascii.textContent = ascii
    const version = session.programVersion
    if (p.labelFor !== start || p.labelVersion !== version) {
      const labels = labelsInRange(start, start + perRow, session.program?.values ?? null)
      p.label.textContent = labels.join(' · ')
      p.label.title = labels.join(', ')
      p.labelFor = start
      p.labelVersion = version
    }
  }

  fitColumns()
  describe()
  return {
    el,
    refresh() {
      if (list.count === 0) fitColumns()
      list.refresh()
      if (selected >= 0) describe()
    },
    goTo,
    activate() {
      fitColumns()
      list.refresh()
    },
    destroy() {
      sizer.disconnect()
      list.destroy()
    },
  }
}

/**
 * The sprite sheet and VRAM drawn from RAM with the palette registers, and the palette.
 * @param {any} session
 */
export function videoPanel(session) {
  const sheet = pixelCanvas({ width: 128, height: 128, scale: 2, label: 'Sprite sheet in RAM' })
  const vram = pixelCanvas({ width: 192, height: 128, scale: 2, label: 'VRAM: the screen being drawn' })
  const swatches = h('div.debug-pal', { role: 'list', 'aria-label': 'Palette registers' })
  const cells = []
  for (let i = 0; i < 16; i++) {
    const chip = h('span.debug-pal__chip')
    const text = h('span.debug-pal__hex')
    const cell = h('div.debug-pal__cell', { role: 'listitem' }, chip, h('span.debug-pal__idx', null, String(i)), text)
    cells.push({ cell, chip, text })
    swatches.appendChild(cell)
  }
  const where = h('div.debug-video__where', { 'aria-live': 'off' }, 'Point at VRAM or the sheet to read a pixel.')
  const el = scrollArea({ class: 'debug-panel debug-panel--video', label: 'Video memory' },
    h('h4.debug-sub', null, 'VRAM (the frame being drawn)'), h('div.debug-video__box', null, vram.el),
    h('h4.debug-sub', null, 'Sprite sheet'), h('div.debug-video__box', null, sheet.el),
    h('h4.debug-sub', null, 'Palette'), swatches,
    where)
  const sheetImage = sheet.ctx.createImageData(128, 128)
  const vramImage = vram.ctx.createImageData(192, 128)
  const lut = new Uint32Array(16)

  vram.el.addEventListener('pointermove', (e) => {
    const p = vram.pixelAt(e)
    if (!p.inside) return
    const ram = session.machine.ram
    const b = ram[MEM.VRAM + p.y * 96 + (p.x >> 1)]
    where.textContent = `VRAM (${p.x}, ${p.y}) = colour ${(p.x & 1) === 0 ? b & 15 : b >> 4} · ${hex4(MEM.VRAM + p.y * 96 + (p.x >> 1))}`
  })
  sheet.el.addEventListener('pointermove', (e) => {
    const p = sheet.pixelAt(e)
    if (!p.inside) return
    const ram = session.machine.ram
    const b = ram[MEM.SPRITES + p.y * 64 + (p.x >> 1)]
    where.textContent = `Sprite ${(p.y >> 3) * 16 + (p.x >> 3)} pixel (${p.x & 7}, ${p.y & 7}) = colour ${(p.x & 1) === 0 ? b & 15 : b >> 4}`
  })

  function blit(image, ctx, ram, base, w, hgt, stride) {
    const out = new Uint32Array(image.data.buffer)
    let j = 0
    for (let y = 0; y < hgt; y++) {
      const row = base + y * stride
      for (let x = 0; x < w; x += 2) {
        const b = ram[row + (x >> 1)]
        out[j++] = lut[b & 15]
        out[j++] = lut[b >> 4]
      }
    }
    ctx.putImageData(image, 0, 0)
  }

  function refresh() {
    const ram = session.machine.ram
    for (let i = 0; i < 16; i++) {
      const r = ram[REG.PALETTE + i * 3]
      const g = ram[REG.PALETTE + i * 3 + 1]
      const b = ram[REG.PALETTE + i * 3 + 2]
      lut[i] = (255 << 24) | (b << 16) | (g << 8) | r
      const hex = `#${hex2(r)}${hex2(g)}${hex2(b)}`
      if (cells[i].text.textContent !== hex) {
        cells[i].text.textContent = hex
        cells[i].chip.style.background = hex
        cells[i].cell.setAttribute('aria-label', `Colour ${i}: ${hex}`)
      }
    }
    blit(vramImage, vram.ctx, ram, MEM.VRAM, 192, 128, 96)
    blit(sheetImage, sheet.ctx, ram, MEM.SPRITES, 128, 128, 64)
  }

  function fit() {
    const width = el.clientWidth
    if (width > 0) vram.setScale(width >= 192 * 2 + 24 ? 2 : 1)
  }

  return {
    el,
    refresh,
    activate: fit,
    destroy() {
      sheet.destroy()
      vram.destroy()
    },
  }
}

/** Wave names short enough for the narrow column (the full name is the cell's title). */
const SHORT_WAVES = { 'pulse 12.5%': '12.5%', 'pulse 25%': '25%', triangle: 'tri' } // as the Sound tool's buttons say

/**
 * The four channels from the status mirror, and the song.
 * @param {any} session
 */
export function soundPanel(session) {
  const rows = []
  const table = h('div.debug-snd', { role: 'table', 'aria-label': 'Sound channels' },
    h('div.debug-snd__row.debug-snd__head', { role: 'row' }, ...[['Ch', 'Channel'], ['Plays', 'Music, a sound effect, or nothing'], ['Note', 'Nearest note'], ['Hz', 'Frequency'], ['Wave', 'Waveform'], ['Ins', 'Instrument'], ['Level', 'Envelope level'], ['Pat', 'Pattern and row']].map(([t, title]) => h('span', { role: 'columnheader', title }, t))))
  for (let c = 0; c < 4; c++) {
    const cells = Array.from({ length: 8 }, () => h('span', { role: 'cell' }))
    const level = h('span.debug-snd__level', null, h('i'))
    cells[6].replaceChildren(level)
    const row = h('div.debug-snd__row', { role: 'row' }, ...cells)
    rows.push({ row, cells, bar: level.firstChild })
    table.appendChild(row)
  }
  const music = h('p.debug-snd__music')
  const el = scrollArea({ class: 'debug-panel debug-panel--sound', label: 'Sound channels' }, table, music)

  function refresh() {
    const ram = session.machine.ram
    for (let c = 0; c < 4; c++) {
      const s = channelStatus(ram, c)
      const { row, cells, bar } = rows[c]
      row.classList.toggle('is-active', s.active)
      const texts = [String(c), s.active ? (s.sfx ? 'sfx' : 'music') : 'silent', s.note, s.active ? String(s.freq) : '–', SHORT_WAVES[s.waveName] ?? s.waveName, String(s.instrument), null, s.pattern === null ? '–' : `${s.pattern}:${s.row}`]
      cells[4].title = s.waveName
      for (let k = 0; k < 8; k++) if (texts[k] !== null && cells[k].textContent !== texts[k]) cells[k].textContent = texts[k]
      bar.style.width = `${Math.round((s.level / 255) * 100)}%`
      cells[6].title = `level ${s.level} of 255`
    }
    const m = musicStatus(ram)
    music.textContent = m.song === null ? 'No song is playing.' : `Song ${m.song}, order row ${m.row}.`
  }

  return { el, refresh }
}

/**
 * The trace log: bounded, newest at the bottom, follows new lines while scrolled down.
 * @param {any} session
 */
export function tracePanel(session) {
  const log = session.traces
  const count = h('span.debug-trace__count', { 'aria-live': 'polite' })
  const copy = iconButton({ icon: 'copy', label: 'Copy the trace log', size: 'sm', onClick: async () => {
    if (await copyText(log.text())) toast('Trace log copied', 'ok')
    else toast('The trace log could not be copied', 'error')
  } })
  const clear = button({ label: 'Clear', icon: 'trash', size: 'sm', kind: 'ghost', onClick: () => {
    log.clear()
    session.machine.traceLog.length = 0
    refresh(true)
  } })
  clear.dataset.action = 'clear-trace'
  const list = virtualList({
    rowHeight: 18,
    label: 'Trace log',
    class: 'debug-trace',
    render: (i, row) => {
      const line = log.lines[i]
      row.className = `debug-vlist__row debug-trace__line${line?.kind === 'note' ? ' is-note' : ''}`
      row.textContent = line ? (line.kind === 'note' ? `— ${line.text} —` : line.text) : ''
    },
  })
  const empty = h('div.debug-panel-empty')
  const el = h('div.debug-panel.debug-panel--trace', null, h('div.debug-panel__bar', null, count, h('span.lt-spacer'), copy, clear), empty, list.el)
  let drawn = -1
  let firstDrawn = -1

  function refresh(force = false) {
    if (!force && drawn === log.version) return
    drawn = log.version
    const follow = list.count === 0 || list.atBottom()
    const traces = log.lines.filter((l) => l.kind === 'trace').length
    count.textContent = `${traces} line${traces === 1 ? '' : 's'}${log.dropped ? ` (${log.dropped} older dropped)` : ''}`
    copy.disabled = clear.disabled = log.lines.length === 0
    empty.hidden = log.lines.length > 0
    list.el.hidden = log.lines.length === 0
    if (log.lines.length === 0) empty.replaceChildren(emptyState({ compact: true, icon: 'info', title: 'No traces yet', text: 'trace(value) in the code writes a line here while the cart runs.' }))
    // Lines only added at the end since the last draw: the rows on screen stay as they are.
    const head = log.lines[0]?.n ?? -1
    list.setCount(log.lines.length, !force && head === firstDrawn)
    firstDrawn = head
    if (follow) list.scrollTo(log.lines.length - 1, 'bottom')
  }

  return { el, refresh, activate: () => refresh(true), destroy: () => list.destroy() }
}
