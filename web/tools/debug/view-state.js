// Panels about where the program is: the selected frame's locals and the data stack,
// the call stack, and the list of breakpoints.

import { h, iconButton, button, checkbox, textField, emptyState, scrollArea } from '../../lib/ui.js'
import { valueTree } from './tree.js'
import { stackCells, localType } from './frames.js'
import { hex4, hex8 } from './types.js'

/**
 * Locals of the selected frame (typed, editable while paused) and every cell of the
 * data stack, top first, named where the debug info knows the cell.
 * @param {any} session
 */
export function stackPanel(session) {
  const tree = valueTree({
    label: 'Locals of the selected frame',
    values: () => session.program?.values ?? null,
    ram: () => session.machine.ram,
    canEdit: () => session.canEdit(),
    changed: (node, root) => session.localChanged(node, root),
    onWrite: (node, root, raw) => session.writeValue(node, root, raw),
    onError: (message) => session.say(message, 'error'),
  })
  const localsTitle = h('h4.debug-sub', null, 'Locals')
  const cellsTitle = h('h4.debug-sub', null, 'Data stack')
  const cells = h('div.debug-cells', { role: 'table', 'aria-label': 'Data stack, top first' })
  const empty = h('div.debug-panel-empty')
  const el = scrollArea({ class: 'debug-panel debug-panel--stack', label: 'Locals and data stack' }, empty, localsTitle, tree.el, cellsTitle, cells)

  function refresh() {
    const program = session.program
    const frames = session.frames
    const has = program && frames.length > 0 && session.machine.rom !== null && session.inspectable()
    empty.hidden = Boolean(has)
    localsTitle.hidden = cellsTitle.hidden = tree.el.hidden = cells.hidden = !has
    if (!has) {
      empty.replaceChildren(emptyState({ compact: true, icon: 'debug', title: 'No stack to show', text: session.inspectHint() }))
      return
    }
    const frame = frames[Math.min(session.selectedFrame, frames.length - 1)]
    localsTitle.textContent = frame.fn ? `Locals of ${frame.fn.name}()` : 'Locals'
    tree.setRoots(
      frame.locals.length === 0
        ? [{ key: 'none', node: null, label: 'No locals here', error: '' }]
        : frame.locals.map((l) => ({
            key: `${frame.depth}:${l.name}`,
            frame,
            local: l,
            node: program.values.cellNode(session.machine.ram, { path: l.name, label: l.name, type: localType(l.type), typeText: l.type }, session.machine.cpu.stack[l.cell]),
          }))
    )
    drawCells(frames)
  }

  function drawCells(frames) {
    const cpu = session.machine.cpu
    const list = stackCells(frames, cpu)
    const fnOf = new Map(frames.map((f) => [f.depth, f.fn?.name ?? '?']))
    const rows = []
    if (list.length === 0) rows.push(h('div.debug-cells__none', null, 'The data stack is empty.'))
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i]
      rows.push(
        h('div', { class: ['debug-cells__row', c.frameStart && 'is-frame-start', c.depth === frames[session.selectedFrame]?.depth && 'is-selected'], role: 'row' },
          h('span.debug-cells__idx', { role: 'cell' }, String(c.cell)),
          h('span.debug-cells__val', { role: 'cell', title: hex8(c.value) }, String(c.value)),
          h('span.debug-cells__name', { role: 'cell' }, c.name ? `${c.name}` : c.depth >= 0 ? 'temp' : ''),
          h('span.debug-cells__fn', { role: 'cell' }, c.frameStart ? `${fnOf.get(c.depth)}()` : '')
        )
      )
    }
    if (cpu.sp > 400) rows.length = Math.min(rows.length, 400)
    cells.replaceChildren(...rows)
  }

  return { el, refresh, tree }
}

/**
 * The call stack, innermost first: function, line, and the selected frame.
 * @param {any} session
 */
export function callsPanel(session) {
  const list = h('div.lt-list.debug-calls', { role: 'listbox', 'aria-label': 'Call stack, innermost first', tabIndex: 0 })
  const empty = h('div.debug-panel-empty')
  const el = scrollArea({ class: 'debug-panel debug-panel--calls', label: 'Call stack' }, empty, list)

  list.addEventListener('keydown', (e) => {
    const n = session.frames.length
    let i = session.selectedFrame
    if (e.key === 'ArrowDown') i = Math.min(n - 1, i + 1)
    else if (e.key === 'ArrowUp') i = Math.max(0, i - 1)
    else if (e.key === 'Home') i = 0
    else if (e.key === 'End') i = n - 1
    else return
    e.preventDefault()
    session.selectFrame(i)
  })

  function refresh() {
    const frames = session.frames
    const program = session.program
    const ok = program && frames.length > 0 && session.inspectable()
    empty.hidden = Boolean(ok)
    list.hidden = !ok
    if (!ok) {
      empty.replaceChildren(emptyState({ compact: true, icon: 'debug', title: 'No calls to show', text: session.inspectHint() }))
      return
    }
    const finished = session.entryFinished()
    list.replaceChildren(
      ...frames.map((f, i) => {
        const args = f.locals.filter((l) => l.param).map((l) => `${l.name}=${program.values.cellNode(session.machine.ram, { path: l.name, label: l.name, type: localType(l.type) }, l.value).text}`)
        const selected = i === session.selectedFrame
        return h('div', {
          class: ['lt-list__item', 'debug-calls__item'],
          role: 'option',
          'aria-selected': String(selected),
          dataset: { index: String(i) },
          onClick: () => session.selectFrame(i),
        },
          h('span.debug-calls__fn', null, `${f.fn ? f.fn.name : hex4(f.pc)}(${args.join(', ')})`),
          h('span.debug-calls__where', null, f.line ? `line ${f.line}` : hex4(f.pc)),
          i === 0 && finished ? h('span.debug-calls__note', null, 'finished') : null
        )
      })
    )
    list.setAttribute('aria-activedescendant', '')
  }

  return { el, refresh }
}

/**
 * Every breakpoint: enable, remove, see where it stops; add one by line or address.
 * @param {any} session
 */
export function breakpointsPanel(session) {
  const add = textField({
    label: 'Add a breakpoint',
    hideLabel: true,
    icon: 'plus',
    placeholder: 'Line number or address (0x…)',
    mono: true,
    onEnter: (text) => {
      const error = session.addBreakpoint(text)
      add.setError(error)
      if (!error) add.set('')
    },
    onInput: () => add.setError(null),
  })
  const clear = button({ label: 'Remove all', size: 'sm', kind: 'ghost', icon: 'trash', onClick: () => session.clearBreakpoints() })
  const list = h('div.debug-bps', { role: 'list', 'aria-label': 'Breakpoints' })
  const empty = h('div.debug-panel-empty')
  const el = h('div.debug-panel.debug-panel--bps', null, h('div.debug-panel__bar', null, add.el, clear), scrollArea({ class: 'debug-bps__scroll' }, empty, list))
  let drawn = -1

  function refresh() {
    const bps = session.breakpoints
    const resolved = session.resolved
    const key = `${bps.version}:${session.programVersion}`
    if (key === drawn) return
    drawn = key
    clear.disabled = bps.items.length === 0
    empty.hidden = bps.items.length > 0
    if (bps.items.length === 0) {
      empty.replaceChildren(emptyState({ compact: true, icon: 'breakpoint', title: 'No breakpoints', text: 'Click beside a line of the source or the disassembly, or type a line number above.' }))
    }
    const program = session.program
    list.replaceChildren(
      ...bps.items.map((b) => {
        const places = resolved.places.get(b.id) ?? []
        const where = b.kind === 'line' ? `Line ${b.line}` : b.fn ? `${b.fn}+${b.offset}` : hex4(b.offset)
        let detail = ''
        if (b.kind === 'line') detail = session.codeLineText(b.line)
        else if (program && places.length) detail = `${hex4(places[0])}  ${program.instrAt(places[0])?.text ?? ''}`
        const nowhere = program && places.length === 0
        const edited = b.kind === 'line' && session.lineEdited(b.line)
        const check = checkbox({ label: `Enable breakpoint at ${where}`, hideLabel: true, checked: b.enabled, onChange: (on) => session.enableBreakpoint(b.id, on) })
        return h('div', { class: ['debug-bps__item', !b.enabled && 'is-disabled', nowhere && 'is-nowhere'], role: 'listitem', dataset: { id: String(b.id), kind: b.kind } },
          check.el,
          h('button.debug-bps__go', { type: 'button', onClick: () => session.goToBreakpoint(b), title: 'Show it' },
            h('span.debug-bps__where', null, where),
            h('span.debug-bps__detail', null, !nowhere ? detail : edited ? `${detail} · edited since this build: Run to use it` : 'no code here in this build')
          ),
          iconButton({ icon: 'close', label: `Remove the breakpoint at ${where}`, size: 'sm', onClick: () => session.removeBreakpoint(b.id) })
        )
      })
    )
  }

  return { el, refresh, invalidate: () => (drawn = -1) }
}
