// The watch list: globals (or paths into them, such as ships[2].x) decoded by type,
// expandable, with changes since the last stop marked and scalars editable while paused.

import { h, button, textField, emptyState, scrollArea, uid } from '../../lib/ui.js'
import { valueTree } from './tree.js'

/**
 * @param {any} session
 */
export function watchPanel(session) {
  const listId = uid('debug-globals')
  const datalist = h('datalist', { id: listId })
  const add = textField({
    label: 'Watch a global',
    hideLabel: true,
    icon: 'eye',
    placeholder: 'e.g. score or ships[2].x',
    mono: true,
    onEnter: (text) => {
      const error = session.addWatch(text)
      add.setError(error)
      if (!error) add.set('')
    },
    onInput: () => add.setError(null),
  })
  add.input.setAttribute('list', listId)
  const all = button({ label: 'Watch all', size: 'sm', kind: 'ghost', icon: 'plus', onClick: () => session.watchAll() })
  const tree = valueTree({
    label: 'Watched values',
    values: () => session.program?.values ?? null,
    ram: () => session.machine.ram,
    canEdit: () => session.canEdit(),
    changed: (node) => session.ramChanged(node),
    onRemove: (root) => session.removeWatch(root.key),
    onWrite: (node, root, raw) => session.writeValue(node, root, raw),
    onError: (message) => session.say(message, 'error'),
  })
  const empty = h('div.debug-panel-empty')
  const el = h('div.debug-panel.debug-panel--watch', null, h('div.debug-panel__bar', null, add.el, all, datalist), scrollArea({ class: 'debug-watch__scroll' }, empty, tree.el))
  let listed = null

  function refresh() {
    const program = session.program
    const values = program?.values
    if (values !== listed) {
      listed = values
      datalist.replaceChildren(...(values?.globals ?? []).map((g) => h('option', { value: g.name }, g.typeText)))
      tree.reset()
    }
    all.disabled = !values || values.globals.length === 0
    const names = session.watches
    empty.hidden = names.length > 0
    tree.el.hidden = names.length === 0
    if (names.length === 0) {
      const count = values?.globals.length ?? 0
      empty.replaceChildren(
        emptyState({
          compact: true,
          icon: 'eye',
          title: 'Nothing watched',
          text: count > 1 ? `Type the name of a global above, or watch all ${count} of them.` : count === 1 ? `Type the name of a global above, or watch ${values.globals[0].name}, the only one.` : program ? 'This program has no globals.' : 'Run the cart, or wait for it to build, to see its globals.',
          actions: count > 0 ? button({ label: count === 1 ? `Watch ${values.globals[0].name}` : `Watch all ${count}`, size: 'sm', onClick: () => session.watchAll() }) : null,
        })
      )
      return
    }
    const ram = session.machine.ram
    // With the console off, RAM holds zeros, not the program's values: say so instead.
    const off = session.machine.rom === null || session.runtime.state === 'off'
    tree.setRoots(
      names.map((name) => {
        if (!values) return { key: name, node: null, label: name, error: 'no program', removable: true }
        const at = values.resolve(ram, name)
        if (!at.ok) return { key: name, node: null, label: name, error: at.error, removable: true }
        if (off) return { key: name, node: null, label: name, error: 'run the cart to see its value', hint: true, removable: true }
        return { key: name, removable: true, node: values.node(ram, { path: at.path, label: name, type: at.type, typeText: at.typeText, addr: at.addr }) }
      })
    )
  }

  return { el, refresh, tree }
}
