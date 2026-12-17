// Find and replace for the Code tool: a bar above the editor with the query, a match
// count, previous/next, match case, whole word, regular expression, and replace /
// replace all. Every replacement is one undo step through the editor.

import * as ui from '../../lib/ui.js'
import { findAll, nextMatch, previousMatch, replacementFor, replaceAll } from './edits.js'
import { diffText } from './document.js'

const { h } = ui

/**
 * @param {import('./editor.js').CodeEditor} editor
 * @param {{ storage: ReturnType<typeof ui.storage> }} opts  where the options are remembered
 */
export function createFindBar(editor, { storage }) {
  const saved = storage.get({}) ?? {}
  const options = { caseSensitive: Boolean(saved.caseSensitive), wholeWord: Boolean(saved.wholeWord), regex: Boolean(saved.regex) }
  /** @type {[number, number][]} */
  let matches = []
  let current = -1
  let open = false
  let timer = 0

  const count = h('span.code-find__count', { role: 'status', 'aria-live': 'polite' })
  const query = ui.textField({ label: 'Find', hideLabel: true, icon: 'search', placeholder: 'Find', mono: true, onInput: () => search({ jump: true }), class: 'code-find__query' })
  const replace = ui.textField({ label: 'Replace with', hideLabel: true, placeholder: 'Replace with', mono: true, class: 'code-find__replace' })
  const toggle = (label, title, key) => {
    const button = ui.button({
      label,
      title,
      kind: 'ghost',
      size: 'sm',
      pressed: options[key],
      class: 'code-find__option',
      onClick: () => {
        options[key] = !options[key]
        ui.setPressed(button, options[key])
        storage.set(options)
        search({ jump: true })
      },
    })
    button.setAttribute('aria-label', title)
    return button
  }
  const prev = ui.iconButton({ icon: 'chevron-up', label: 'Previous match', size: 'sm', shortcut: 'shift+enter', onClick: () => step(-1) })
  const next = ui.iconButton({ icon: 'chevron-down', label: 'Next match', size: 'sm', shortcut: 'enter', onClick: () => step(1) })
  const close = ui.iconButton({ icon: 'close', label: 'Close find', size: 'sm', shortcut: 'escape', onClick: () => hide() })
  const replaceOne = ui.button({ label: 'Replace', size: 'sm', onClick: () => replaceCurrent() })
  const replaceEvery = ui.button({ label: 'Replace all', size: 'sm', onClick: () => replaceAllMatches() })

  const el = h(
    'div.code-find',
    { role: 'search', 'aria-label': 'Find in code', hidden: true },
    h('div.code-find__row', null, query.el, count, prev, next, toggle('Aa', 'Match case', 'caseSensitive'), toggle('W', 'Whole word', 'wholeWord'), toggle('.*', 'Regular expression', 'regex'), close),
    h('div.code-find__row', null, replace.el, replaceOne, replaceEvery)
  )

  query.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      step(event.shiftKey ? -1 : 1)
    }
  })
  replace.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      if (event.metaKey || event.ctrlKey) replaceAllMatches()
      else replaceCurrent()
    }
  })

  function setCount(text, kind = '') {
    count.textContent = text
    count.dataset.kind = kind
  }

  /**
   * Look again. `jump`: select the first match at or after the caret (while typing the
   * query); otherwise only keep the highlights and the count up to date.
   */
  function search({ jump = false } = {}) {
    if (!open) return
    const q = query.input.value
    const result = findAll(editor.text, q, options)
    matches = result.matches
    // The reason goes in the count (and on the box) rather than in the kit's error line,
    // which would make the bar a line taller while the pattern is being typed.
    query.input.removeAttribute('aria-invalid')
    count.title = ''
    if (result.error) {
      setCount('Bad pattern', 'error')
      count.title = result.error
      query.input.setAttribute('aria-invalid', 'true')
      current = -1
    } else if (!q) {
      setCount('')
      current = -1
    } else if (matches.length === 0) {
      setCount('No matches', 'none')
      current = -1
    } else {
      const { start, end } = editor.selection
      const at = matches.findIndex(([s, e]) => s === start && e === end)
      current = at >= 0 ? at : jump ? nextMatch(matches, start) : -1
      if (jump && current >= 0 && at < 0) editor.select(matches[current][0], matches[current][1], { center: true })
      showCount(result.capped)
    }
    editor.setMatches(matches, current)
    const none = matches.length === 0
    // A button that is disabled while it has focus drops the focus on the page body,
    // where Escape and the tool's keys no longer reach: keep it in the bar.
    const lost = none && [prev, next, replaceOne, replaceEvery].includes(/** @type {any} */ (document.activeElement))
    prev.disabled = none
    next.disabled = none
    replaceOne.disabled = none
    replaceEvery.disabled = none
    if (lost) replace.input.focus()
  }

  function showCount(capped = false) {
    const total = `${matches.length.toLocaleString('en-US')}${capped ? '+' : ''}`
    setCount(current >= 0 ? `${(current + 1).toLocaleString('en-US')} of ${total}` : `${total} found`)
  }

  /** Go to the next (+1) or previous (−1) match, wrapping round. */
  function step(direction) {
    if (!open) show()
    if (matches.length === 0) return search({ jump: true })
    const { start, end } = editor.selection
    current = direction > 0 ? nextMatch(matches, current >= 0 && matches[current][0] === start ? start + 1 : end) : previousMatch(matches, start)
    editor.select(matches[current][0], matches[current][1], { center: true })
    editor.setMatches(matches, current)
    showCount()
  }

  function replaceCurrent() {
    if (matches.length === 0) return
    const { start, end } = editor.selection
    let index = matches.findIndex(([s, e]) => s === start && e === end)
    if (index < 0) {
      // First press: go to the match, the next press replaces it.
      step(1)
      return
    }
    const match = matches[index]
    const text = replacementFor(editor.text, match, query.input.value, replace.input.value, options)
    editor.apply({ from: match[0], to: match[1], insert: text, selStart: match[0] + text.length, selEnd: match[0] + text.length }, 'Replace')
    search()
    if (matches.length > 0) {
      index = nextMatch(matches, match[0] + text.length)
      current = index
      editor.select(matches[index][0], matches[index][1], { center: true })
      editor.setMatches(matches, current)
      showCount()
    }
  }

  function replaceAllMatches() {
    const before = editor.text
    const { text, count: n } = replaceAll(before, query.input.value, replace.input.value, options)
    if (n === 0) return
    const change = diffText(before, text)
    if (!change) return
    editor.apply({ from: change.start, to: change.endBefore, insert: text.slice(change.start, change.endAfter), selStart: change.start, selEnd: change.start }, 'Replace all')
    search()
    ui.toast(`Replaced ${n.toLocaleString('en-US')} ${n === 1 ? 'match' : 'matches'}`, 'ok')
  }

  /** Open the bar; with `withSelection`, start from the selected text. */
  function show({ withSelection = true } = {}) {
    open = true
    el.hidden = false
    const { start, end } = editor.selection
    const selected = editor.text.slice(start, end)
    if (withSelection && selected && !selected.includes('\n')) query.set(options.regex ? selected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : selected)
    query.focus()
    search()
  }

  function hide() {
    if (!open) return
    open = false
    el.hidden = true
    matches = []
    current = -1
    editor.setMatches([], -1)
    editor.focus()
  }

  return {
    el,
    get open() {
      return open
    },
    show,
    hide,
    step,
    /** The text changed: look again a moment later (highlights move along meanwhile). */
    refresh() {
      if (!open) return
      clearTimeout(timer)
      timer = setTimeout(() => search(), 120)
    },
    destroy() {
      clearTimeout(timer)
    },
  }
}
