// The Code tool: the Wick editor of the studio (docs/spec/08-web.md §6, the contract
// with the frame in docs/studio-tools.md).
//
//   toolbar      find · go to line · comment · indent/outdent · check status
//   find bar     (mod+F) query, count, previous/next, options, replace
//   editor       web/tools/code/editor.js: highlighted mirror, gutter, markers
//   problems     the latest build's errors and warnings for the code; click to jump
//   status bar   line and column, selection, call signature, code and data sizes
//
// Every change to the text goes through workspace.edit('code', …) so the studio's
// undo and redo work across tools; typing is merged into one step per burst.

import { CodeEditor } from './code/editor.js'
import { createFindBar } from './code/find-bar.js'
import { codeMarkers, buildSizes, formatBytes, plural } from './code/diagnostics.js'
import { signatureOf } from './code/complete.js'
import { SelectionHistory } from './code/history.js'

/** How long after the last keystroke the code is checked by the compiler (ms). */
const CHECK_DELAY = 250

/**
 * @param {HTMLElement} el
 * @param {{ workspace: any, runtime: any, ui: typeof import('../lib/ui.js'), app: any }} ctx
 */
export function mount(el, ctx) {
  const { workspace, ui } = ctx
  const { h } = ui
  const prefs = ui.storage('lantern.tool.code')
  /** The editor is the one sending this edit: its own 'change' event is not news. */
  let editing = false
  let checkTimer = 0
  /** True from an edit until the build of that text arrives. */
  let stale = false
  /** @type {any} */
  let lastResult = null
  /** Sizes of the last build that worked, shown (dimmed) while the code does not build. */
  let lastSizes = null
  /** The selection before and after each of the editor's undo steps. */
  const selections = new SelectionHistory()

  // ── Status bar ──
  const where = h('span.code-status__where', { 'aria-live': 'off' })
  const hint = h('span.code-status__hint.lt-mono')
  const sizes = h('span.code-status__sizes')
  const check = h('span.code-status__check', { role: 'status' })
  const status = h('div.code-status', null, where, hint, ui.spacer(), sizes, check)

  // ── Editor ──
  const editor = new CodeEditor({
    text: workspace.cart.code ?? '',
    onEdit(text, label, merge, info) {
      editing = true
      try {
        const changed = workspace.edit('code', label, (cart) => {
          cart.code = text
        }, { merge })
        if (changed) selections.edit(label, merge, info.before, info.after, text, info.lengthBefore, Date.now())
      } catch (error) {
        console.error('Lantern code tool: an edit was refused', error)
        ui.toast(`That edit could not be kept: ${error.message}`, 'error')
        editor.setText(workspace.cart.code ?? '')
      } finally {
        editing = false
      }
      stale = true
      showCheck()
      find.refresh()
      scheduleCheck()
    },
    onBreakMerge() {
      workspace.breakMerge?.()
      selections.breakMerge()
    },
    onUndo: () => workspace.canUndo && workspace.undo(),
    onRedo: () => workspace.canRedo && workspace.redo(),
    onCaret(info) {
      where.textContent = `Ln ${info.line}, Col ${info.col}${info.selected ? ` (${info.selected.toLocaleString('en-US')} selected)` : ''}`
      const sig = info.call ? signatureOf(info.call) : null
      hint.textContent = sig ?? ''
      hint.title = sig ?? ''
    },
  })

  const find = createFindBar(editor, { storage: ui.storage('lantern.tool.code.find') })

  // ── Problems ──
  const problemList = h('ul.code-problems', { 'aria-label': 'Problems in the code' })
  const problemsPanel = ui.panel({ title: 'Problems', icon: 'warning', flush: true, scroll: true, grow: true, body: problemList, class: 'code-problems-panel' })

  // ── Toolbar ──
  const goToLine = async () => {
    const { line } = editor.doc.positionOf(editor.selection.start)
    const count = editor.doc.lineCount
    const answer = await ui.promptDialog({
      title: 'Go to line',
      label: `Line number (1 to ${count.toLocaleString('en-US')})`,
      value: String(line + 1),
      confirmLabel: 'Go',
      validate: (text) => {
        const n = Number(text.trim().split(/[:,\s]/)[0])
        return Number.isInteger(n) && n >= 1 ? null : 'Type a whole number, such as 12 (or 12:5 for a column).'
      },
    })
    if (answer === null || answer === undefined) return editor.focus()
    const [l, c] = String(answer).trim().split(/[:,\s]+/).map(Number)
    editor.revealPosition(Math.min(l, count), Number.isInteger(c) && c > 0 ? c : 1, { selectWord: false })
    editor.focus()
  }
  const bar = ui.toolbar(
    { label: 'Code tools', strip: true, class: 'code-bar' },
    ui.button({ label: 'Find', icon: 'search', kind: 'ghost', size: 'sm', shortcut: 'mod+f', onClick: () => find.show() }),
    ui.button({ label: 'Go to line', icon: 'arrow-right', kind: 'ghost', size: 'sm', shortcut: 'mod+g', onClick: goToLine }),
    ui.separator(),
    ui.button({ label: 'Comment', icon: 'code', kind: 'ghost', size: 'sm', shortcut: 'mod+/', title: 'Comment or uncomment the selected lines', onClick: () => editor.toggleComment() }),
    ui.iconButton({ icon: 'chevron-left', label: 'Outdent', size: 'sm', shortcut: 'shift+tab', onClick: () => editor.indent(true) }),
    ui.iconButton({ icon: 'chevron-right', label: 'Indent', size: 'sm', shortcut: 'tab', onClick: () => editor.indent(false) })
  )

  const split = ui.split({
    first: editor.el,
    second: problemsPanel.el,
    direction: 'column',
    fixed: 'second',
    size: 132,
    min: 64,
    max: 480,
    label: 'Resize the problems list',
    storageKey: 'lantern.split.code.problems',
    class: 'code-split',
  })
  const root = h('div.code', null, bar, find.el, split.el, status)
  el.appendChild(root)

  // ── Keys (only while focus is inside the tool) ──
  // In the find and replace boxes mod+Z undoes the typing in the box, as in any text
  // box, rather than the code (docs/studio-tools.md: a tool may keep the chord for
  // itself). The browser's own undo does it, so the chord only has to stay away from
  // the studio's binding on the document.
  const keepUndoInFindBar = (/** @type {KeyboardEvent} */ event) => {
    if (!(event.target instanceof HTMLInputElement)) return
    if (ui.keys.matches(event, 'mod+z') || ui.keys.matches(event, 'mod+shift+z')) event.stopPropagation()
  }
  find.el.addEventListener('keydown', keepUndoInFindBar)
  const offs = [
    () => find.el.removeEventListener('keydown', keepUndoInFindBar),
    rovingFocus(bar),
    ui.keys.bind(root, 'mod+f', () => find.show()),
    ui.keys.bind(root, 'mod+g', () => void goToLine()),
    ui.keys.bind(root, 'mod+/', () => editor.toggleComment()),
    ui.keys.bind(root, 'f3', () => find.step(1)),
    ui.keys.bind(root, 'shift+f3', () => find.step(-1)),
    ui.keys.bind(root, 'escape', () => {
      if (!find.open) return false
      find.hide()
    }),
  ]

  // ── Diagnostics ──
  function showCheck() {
    const markers = editor.markers
    const errors = markers.filter((m) => m.severity === 'error').length
    const warnings = markers.length - errors
    let text
    let kind
    if (stale) [text, kind] = ['Checking…', 'busy']
    else if (!lastResult) [text, kind] = ['Not checked yet', 'none']
    else if (errors > 0) [text, kind] = [plural(errors, 'error') + (warnings ? `, ${plural(warnings, 'warning')}` : ''), 'error']
    else if (!lastResult.ok) [text, kind] = ['The cart has a problem outside the code', 'error']
    else if (warnings > 0) [text, kind] = [plural(warnings, 'warning'), 'warn']
    else [text, kind] = ['No problems', 'ok']
    check.textContent = text
    check.dataset.kind = kind
    const fresh = buildSizes(lastResult)
    if (fresh) lastSizes = fresh
    const s = fresh ?? lastSizes
    sizes.textContent = s ? `${fresh ? '' : 'Last good build: '}Code ${formatBytes(s.code)} · Data ${formatBytes(s.data)} · RAM ${formatBytes(s.ram)} of 32 KB` : ''
    sizes.classList.toggle('is-stale', Boolean(s && !fresh))
    sizes.title = s
      ? `${fresh ? '' : 'From the last build that worked. '}Bytecode: ${s.code.toLocaleString('en-US')} of ${s.codeLimit.toLocaleString('en-US')} bytes. Data image: ${s.data.toLocaleString('en-US')} bytes. Globals reach ${s.ram.toLocaleString('en-US')} of ${s.ramLimit.toLocaleString('en-US')} bytes of RAM.`
      : ''
  }

  function drawProblems() {
    const markers = editor.markers
    if (markers.length === 0) {
      ui.replaceChildren(
        problemList,
        h('li.code-problems__empty', null, ui.emptyState({
          icon: lastResult ? 'check' : 'info',
          title: lastResult ? (lastResult.ok ? 'No problems in the code' : 'No problems in the code itself') : 'Not checked yet',
          text: lastResult && !lastResult.ok ? 'The build failed elsewhere in the cart: see the status line under the preview.' : 'The code is checked as you type.',
          compact: true,
        }))
      )
      problemsPanel.setTitle('Problems')
      return
    }
    problemsPanel.setTitle(`Problems (${markers.length})`)
    ui.replaceChildren(
      problemList,
      markers.map((m) =>
        h('li', null, h(
          'button.code-problem',
          {
            type: 'button',
            dataset: { severity: m.severity, line: m.line },
            onClick: () => {
              editor.revealPosition(m.line, m.col)
              editor.focus()
            },
          },
          ui.icon(m.severity === 'error' ? 'error' : 'warning', { scale: 1, label: m.severity === 'error' ? 'Error' : 'Warning' }),
          h('span.code-problem__where.lt-mono', null, `${m.line}:${m.col}`),
          h('span.code-problem__message', null, m.message),
          h('span.code-problem__code.lt-mono', null, m.code)
        ))
      )
    )
  }

  /** A build arrived (ours or anyone's): show what it says about the code. */
  function onBuild(event) {
    // Only a build of the text on screen counts; an older one would put markers in the wrong places.
    if (event.detail !== workspace.lastBuild) return
    lastResult = event.detail
    stale = false
    clearTimeout(checkTimer)
    editor.setMarkers(codeMarkers(lastResult, (line) => editor.doc.line(line - 1)))
    showCheck()
    drawProblems()
  }

  function scheduleCheck() {
    clearTimeout(checkTimer)
    checkTimer = setTimeout(() => {
      // The frame builds 350 ms after a change; the editor wants its answer a little sooner.
      // build() is cached per revision and announces itself, so this costs nothing twice.
      if (!workspace.lastBuild) workspace.build()
    }, CHECK_DELAY)
  }

  function onChange(event) {
    const detail = event.detail ?? {}
    const sections = detail.sections ?? [detail.section]
    // One event per section changed: count each step once.
    if (editing || detail.section !== sections[0]) return
    const code = workspace.cart.code ?? ''
    let selection = null
    if (detail.kind === 'undo') selection = selections.undo(code)
    else if (detail.kind === 'redo') selection = selections.redo(code)
    else selections.other()
    if (!sections.includes('code')) return
    // Undo, redo or another tool changed the code.
    editor.setText(code, { cause: 'history', selection })
    stale = true
    showCheck()
    find.refresh()
    scheduleCheck()
  }

  function onLoad() {
    selections.clear()
    lastSizes = null
    editor.setText(workspace.cart.code ?? '', { cause: 'load' })
    lastResult = null
    stale = true
    find.refresh()
    showCheck()
    drawProblems()
    if (workspace.lastBuild) onBuild({ detail: workspace.lastBuild })
    else scheduleCheck()
  }

  workspace.addEventListener('change', onChange)
  workspace.addEventListener('load', onLoad)
  workspace.addEventListener('build', onBuild)

  // Where the user was in this cart, the last time the tool was open.
  const cartKey = () => workspace.slug ?? workspace.cart?.meta?.title ?? ''
  const place = prefs.get(null)
  showCheck()
  drawProblems()
  if (workspace.lastBuild) onBuild({ detail: workspace.lastBuild })
  else {
    stale = true
    showCheck()
    scheduleCheck()
  }
  let restored = false
  const restorePlace = () => {
    if (restored) return
    restored = true
    if (place && place.cart === cartKey() && Number.isInteger(place.caret)) {
      editor.select(place.caret, place.caret)
      editor.scrollTo(place.top ?? 0, place.left ?? 0)
    }
  }

  return {
    activate() {
      editor.refresh()
      restorePlace()
    },
    deactivate() {
      workspace.breakMerge?.()
    },
    /** @param {{ line?: number, col?: number, message?: string, code?: string }} target */
    reveal(target) {
      const line = Number.isInteger(target?.line) && target.line > 0 ? target.line : 1
      const col = Number.isInteger(target?.col) && target.col > 0 ? target.col : 1
      restored = true
      const shown = editor.revealPosition(line, col)
      editor.focus()
      if (typeof target?.message === 'string' && target.message) {
        const severity = typeof target.code === 'string' && target.code.startsWith('W') ? 'warning' : 'error'
        editor.showMessageAt(shown - 1, target.code ? `${target.message} (${target.code})` : target.message, severity)
      }
    },
    unmount() {
      prefs.set({ cart: cartKey(), caret: editor.selection.start, ...editor.scrollPosition })
      clearTimeout(checkTimer)
      workspace.removeEventListener('change', onChange)
      workspace.removeEventListener('load', onLoad)
      workspace.removeEventListener('build', onBuild)
      for (const off of offs) off()
      find.destroy()
      editor.destroy()
    },
  }
}

/**
 * Make a toolbar one Tab stop: the arrow keys, Home and End move between its buttons
 * (the WAI-ARIA toolbar pattern; the kit's toolbar sets the role only).
 * @param {HTMLElement} bar
 * @returns {() => void} removes the listeners
 */
function rovingFocus(bar) {
  const items = () => /** @type {HTMLButtonElement[]} */ ([...bar.querySelectorAll('button')].filter((b) => !b.disabled))
  const settle = (current) => {
    for (const b of items()) b.tabIndex = b === current ? 0 : -1
  }
  settle(items()[0])
  const onKey = (/** @type {KeyboardEvent} */ e) => {
    const list = items()
    const at = list.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement))
    if (at < 0 || e.altKey || e.ctrlKey || e.metaKey) return
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: list.length - 1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    const target = list[(next + list.length) % list.length]
    settle(target)
    target.focus()
  }
  const onFocus = (/** @type {FocusEvent} */ e) => {
    if (e.target instanceof HTMLButtonElement) settle(e.target)
  }
  bar.addEventListener('keydown', onKey)
  bar.addEventListener('focusin', onFocus)
  return () => {
    bar.removeEventListener('keydown', onKey)
    bar.removeEventListener('focusin', onFocus)
  }
}
