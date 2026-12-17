// The two code views: the source text with the current line marked, and the
// disassembly of the whole program that follows the PC. Both are virtualised, and
// both set breakpoints (a click in the gutter, or F9 / Enter on the cursor row).

import { h, panel, iconButton, keys } from '../../lib/ui.js'
import { virtualList } from './vlist.js'
import { highlightLines } from './highlight.js'
import { hex4 } from './types.js'

const ROW = 20

/**
 * @param {any} session  the debugger's shared state (web/tools/debug.js)
 */
export function sourceView(session) {
  let segments = []
  let cursor = -1
  let program = null

  const list = virtualList({
    rowHeight: ROW,
    label: 'Source',
    role: 'listbox',
    class: 'debug-code debug-source',
    render: (i, row) => renderLine(i, row),
    onClick: (i, e) => {
      setCursor(i)
      if (e.target.closest('.debug-gutter')) session.toggleLine(i + 1)
    },
    onDblClick: (i, e) => {
      if (!e.target.closest('.debug-gutter')) session.toggleLine(i + 1)
    },
  })

  const editButton = iconButton({
    icon: 'code',
    label: 'Show this line in the Code tool',
    size: 'sm',
    onClick: () => session.revealCode(cursor >= 0 ? cursor + 1 : (session.currentLine() ?? 1)),
  })
  const note = h('span.debug-source__note')
  const view = panel({ title: 'Source', icon: 'code', flush: true, grow: true, class: 'debug-pane', actions: [note, editButton], body: list.el })

  keys.bind(list.el, 'down', () => moveCursor(1), { repeat: true })
  keys.bind(list.el, 'up', () => moveCursor(-1), { repeat: true })
  keys.bind(list.el, 'pagedown', () => moveCursor(10), { repeat: true })
  keys.bind(list.el, 'pageup', () => moveCursor(-10), { repeat: true })
  keys.bind(list.el, 'enter', () => cursor >= 0 && session.toggleLine(cursor + 1))
  list.el.addEventListener('focus', () => {
    if (cursor < 0) setCursor(Math.max(0, (session.currentLine() ?? 1) - 1))
  })

  function moveCursor(d) {
    if (list.count === 0) return
    setCursor(Math.max(0, Math.min(list.count - 1, (cursor < 0 ? 0 : cursor) + d)))
    list.scrollTo(cursor)
  }

  function setCursor(i) {
    const old = list.rowAt(cursor)
    cursor = i
    old?.classList.remove('is-cursor')
    list.rowAt(i)?.classList.add('is-cursor')
    const row = list.rowAt(i)
    if (row) list.el.setAttribute('aria-activedescendant', (row.id = 'debug-src-cursor'))
  }

  function renderLine(i, row) {
    const line = i + 1
    const marks = session.lineMarks(line)
    row.className = 'debug-vlist__row debug-line'
    row.dataset.line = String(line)
    if (marks.current) row.classList.add('is-current')
    if (marks.frame) row.classList.add('is-frame')
    if (marks.fault) row.classList.add('is-fault')
    if (i === cursor) row.classList.add('is-cursor')
    if (row.id && i !== cursor) row.removeAttribute('id')
    const code = program?.lineHasCode(line)
    const bp = marks.breakpoint
    const gutter = h('span.debug-gutter', { 'aria-hidden': 'true', title: code ? 'Click to set or clear a breakpoint' : 'No code on this line' },
      h('span', { class: ['debug-dot', bp === 'on' && 'is-on', bp === 'off' && 'is-off', bp === 'nowhere' && 'is-nowhere'] }))
    const num = h('span', { class: ['debug-line__num', !code && 'is-empty'] }, String(line))
    const arrow = h('span.debug-line__arrow', { 'aria-hidden': 'true' }, marks.current ? '▶' : marks.frame ? '▷' : '')
    const text = h('span.debug-line__text', null, (segments[i] ?? []).map((s) => (s.kind ? h(`span.debug-tok--${s.kind}`, null, s.text) : s.text)))
    row.replaceChildren(gutter, num, arrow, text)
    row.setAttribute('aria-selected', String(i === cursor))
    row.setAttribute('aria-label', `Line ${line}${marks.current ? ', current line' : ''}${bp === 'on' ? ', breakpoint' : ''}: ${program?.sourceLines[i] ?? ''}`)
  }

  return {
    el: view.el,
    list,
    /** A new program (or none). */
    setProgram(p) {
      program = p
      const lines = p ? p.sourceLines : []
      segments = highlightLines(lines)
      const widest = lines.reduce((m, l) => Math.max(m, l.length), 0)
      list.setWidth(`calc(${widest}ch + 96px)`)
      cursor = -1
      list.setCount(lines.length)
    },
    setNote(text) {
      note.textContent = text
    },
    refresh() {
      list.refresh()
    },
    /** Bring a line into view (1-based). */
    show(line, how = 'nearest') {
      if (line < 1) return
      list.measure()
      list.scrollTo(line - 1, list.isVisible(line - 1) ? 'nearest' : how)
    },
    focusLine(line) {
      list.measure()
      setCursor(line - 1)
      list.scrollTo(line - 1, 'center')
      list.el.focus()
    },
  }
}

/**
 * @param {any} session
 */
export function disasmView(session) {
  let program = null
  let cursor = -1

  const list = virtualList({
    rowHeight: ROW,
    label: 'Disassembly',
    role: 'listbox',
    class: 'debug-code debug-disasm',
    render: (i, row) => renderRow(i, row),
    onClick: (i, e) => {
      setCursor(i)
      const r = program?.rows[i]
      if (!r) return
      if (e.target.closest('.debug-gutter')) toggle(i)
      else if (r.kind === 'line') session.showLine(r.line)
    },
    onDblClick: (i, e) => {
      if (!e.target.closest('.debug-gutter')) toggle(i)
    },
  })
  const where = h('span.debug-source__note')
  const view = panel({ title: 'Disassembly', icon: 'debug', flush: true, grow: true, class: 'debug-pane', actions: [where], body: list.el })

  keys.bind(list.el, 'down', () => moveCursor(1), { repeat: true })
  keys.bind(list.el, 'up', () => moveCursor(-1), { repeat: true })
  keys.bind(list.el, 'pagedown', () => moveCursor(16), { repeat: true })
  keys.bind(list.el, 'pageup', () => moveCursor(-16), { repeat: true })
  keys.bind(list.el, 'enter', () => cursor >= 0 && toggle(cursor))
  list.el.addEventListener('focus', () => {
    if (cursor < 0 && program) setCursor(rowOfPc(session.machine.cpu.pc))
  })

  function toggle(i) {
    const r = program?.rows[i]
    if (!r) return
    if (r.kind === 'instr') session.togglePc(r.pc)
    else if (r.kind === 'line') session.toggleLine(r.line)
  }

  function moveCursor(d) {
    if (list.count === 0) return
    setCursor(Math.max(0, Math.min(list.count - 1, (cursor < 0 ? 0 : cursor) + d)))
    list.scrollTo(cursor)
  }

  function setCursor(i) {
    list.rowAt(cursor)?.classList.remove('is-cursor')
    cursor = i
    const row = list.rowAt(i)
    if (row) {
      row.classList.add('is-cursor')
      list.el.setAttribute('aria-activedescendant', (row.id = 'debug-dis-cursor'))
    }
  }

  function rowOfPc(pc) {
    if (!program) return -1
    const i = program.indexOfPc(pc)
    return i >= 0 ? program.rowOfInstr[i] : -1
  }

  function renderRow(i, row) {
    const r = program.rows[i]
    row.className = `debug-vlist__row debug-dis debug-dis--${r.kind}`
    delete row.dataset.pc
    delete row.dataset.line
    if (r.kind === 'line') row.dataset.line = String(r.line)
    if (r.kind === 'instr') row.dataset.pc = String(program.instrs[r.index].pc)
    if (i === cursor) row.classList.add('is-cursor')
    if (row.id && i !== cursor) row.removeAttribute('id')
    row.setAttribute('aria-selected', String(i === cursor))
    if (r.kind === 'fn') {
      const f = r.fn
      row.replaceChildren(h('span.debug-dis__fn', null, `${f.name}()`), h('span.debug-dis__range', null, `${hex4(f.addr)}–${hex4(f.end - 1)} · line ${f.line}`))
      row.setAttribute('aria-label', `Function ${f.name}, line ${f.line}`)
      return
    }
    if (r.kind === 'line') {
      const bp = session.lineMarks(r.line).breakpoint
      const text = (program.sourceLines[r.line - 1] ?? '').trim()
      row.replaceChildren(
        h('span.debug-gutter', { 'aria-hidden': 'true' }, h('span', { class: ['debug-dot', bp === 'on' && 'is-on', bp === 'off' && 'is-off'] })),
        h('span.debug-dis__lineno', null, String(r.line)),
        h('span.debug-dis__src', null, text)
      )
      row.setAttribute('aria-label', `Line ${r.line}: ${text}`)
      return
    }
    const ins = program.instrs[r.index]
    const marks = session.pcMarks(ins.pc)
    if (marks.current) row.classList.add('is-current')
    if (marks.frame) row.classList.add('is-frame')
    if (marks.fault) row.classList.add('is-fault')
    const note = program.annotate(ins)
    const [op, ...rest] = ins.text.split(' ')
    row.replaceChildren(
      h('span.debug-gutter', { 'aria-hidden': 'true', title: 'Click to set or clear a breakpoint on this instruction' },
        h('span', { class: ['debug-dot', marks.breakpoint === 'on' && 'is-on', marks.breakpoint === 'off' && 'is-off'] })),
      h('span.debug-dis__pc', null, hex4(ins.pc)),
      h('span.debug-line__arrow', { 'aria-hidden': 'true' }, marks.current ? '▶' : marks.frame ? '▷' : ''),
      h('span.debug-dis__op', null, op),
      h('span.debug-dis__args', null, rest.join(' ')),
      note && h('span.debug-dis__note', null, note)
    )
    row.setAttribute('aria-label', `${hex4(ins.pc)} ${ins.text}${note ? ` (${note})` : ''}${marks.current ? ', current instruction' : ''}${marks.breakpoint === 'on' ? ', breakpoint' : ''}`)
  }

  return {
    el: view.el,
    list,
    setProgram(p) {
      program = p
      cursor = -1
      list.setCount(p ? p.rows.length : 0)
    },
    setNote(text) {
      where.textContent = text
    },
    refresh() {
      list.refresh()
    },
    /** Scroll the row of a pc into view: centred when it was off screen. */
    show(pc) {
      const i = rowOfPc(pc)
      if (i < 0) return
      list.measure()
      list.scrollTo(i, list.isVisible(i) ? 'nearest' : 'center')
    },
    focusPc(pc) {
      const i = rowOfPc(pc)
      if (i < 0) return
      list.measure()
      setCursor(i)
      list.scrollTo(i, 'center')
      list.el.focus()
    },
  }
}
