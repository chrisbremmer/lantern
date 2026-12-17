// The Wick editor: a <textarea> that does the typing, over a highlighted copy of the
// text drawn line by line behind it, with a gutter of line numbers and markers.
//
// How the two layers stay pixel-aligned: they share one font, line height, padding
// and tab size; neither wraps; and neither scrolls by itself. The textarea is as big as
// the whole text and sits, with the highlighted copy, inside one scrolling box. The
// browser scrolls both together, so they cannot drift. Only the lines in view (plus a
// margin) are drawn, so a 3,000-line program costs the same as a 30-line one.
//
// The editor knows nothing about the workspace: it reports edits through `onEdit` and
// takes text from outside through `setText` (undo, redo, another cart).

import { h, uid } from '../../lib/ui.js'
import { CodeDocument, diffText } from './document.js'
import {
  INDENT,
  TAB_SIZE,
  indentSelection,
  outdentSelection,
  newline,
  typeCloser,
  toggleComment,
  matchBracket,
  visualColumn,
  columnAtVisual,
  visualWidth,
  wordBefore,
} from './edits.js'
import { mapOffset, moveMarkers, markersByLine } from './diagnostics.js'
import { completions, declaredNames } from './complete.js'

/** Lines drawn above and below the visible ones, so a quick scroll shows no gaps. */
const OVERSCAN = 12

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ESCAPES[c])

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Meta', 'Alt'])
const NAVIGATION_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'])

/**
 * @typedef {import('./diagnostics.js').Marker} Marker
 * @typedef {import('./edits.js').Edit} Edit
 *
 * @typedef {object} EditorOptions
 * @property {string} text
 * @property {(text: string, label: string, merge: boolean, info: EditInfo) => void} onEdit  the text changed under the user's hands
 * @property {() => void} [onBreakMerge]  the caret jumped: the next typing is a new undo step
 * @property {() => void} [onUndo]   the browser asked for an undo (Edit menu, context menu)
 * @property {() => void} [onRedo]
 * @property {(info: CaretInfo) => void} [onCaret]  the caret or selection moved
 *
 * @typedef {object} EditInfo
 * @property {{ start: number, end: number }} before  the selection before the edit
 * @property {{ start: number, end: number }} after   the selection after it
 * @property {number} lengthBefore  the length of the text before it
 *
 * @typedef {object} CaretInfo
 * @property {number} line      1-based
 * @property {number} col       1-based
 * @property {number} selected  characters selected
 * @property {number} lines     lines in the text
 * @property {string | null} call  the built-in or function whose arguments the caret is in
 */

export class CodeEditor {
  /** @type {HTMLElement} */ el
  /** @type {HTMLTextAreaElement} */ input
  doc = new CodeDocument('')
  /** @type {Marker[]} */ #markers = []
  /** @type {Map<number, Marker[]>} */ #markersByLine = new Map()
  /** @type {[number, number][]} */ #matches = []
  #currentMatch = -1
  /** @type {{ at: number, match: number } | null} */ #bracket = null
  #caretLine = 0
  #opts
  #scroller
  #sizer
  #gutter
  #body
  #lines
  #numbers
  #current
  #hover
  #flash
  #note
  #noteTimer = 0
  #complete
  /** @type {Map<number, HTMLElement>} drawn line elements by line index */
  #lineEls = new Map()
  /** @type {Map<number, HTMLElement>} */
  #numberEls = new Map()
  #lineHeight = 20
  #charWidth = 8
  #padTop = 8
  #padLeft = 12
  #gutterWidth = 48
  #maxWidth = 0
  #frame = 0
  #caretFrame = 0
  #revealCaret = false
  #tabEscapes = false
  #pointerFocus = false
  #quietFocus = false
  #destroyed = false
  /** `chosen`: the user asked for the list or moved in it, so Enter takes an item rather than a line break.
   * @type {{ start: number, word: string, items: import('./complete.js').Completion[], index: number, chosen: boolean } | null} */
  #completion = null
  /** @type {{ version: number, names: string[] }} */
  #declared = { version: -1, names: [] }
  /** @type {(() => void)[]} */
  #cleanup = []
  /** The selection and length before the edit the browser is about to make. */
  #before = { start: 0, end: 0, length: 0 }

  /** @param {EditorOptions} opts */
  constructor(opts) {
    this.#opts = opts
    const id = uid('code')
    this.input = /** @type {HTMLTextAreaElement} */ (
      h('textarea.code-input', {
        spellcheck: false,
        autocomplete: 'off',
        autocapitalize: 'off',
        // data-undo: mod+Z here is the studio's (the workspace's) undo, not the text box's own.
        attrs: { autocorrect: 'off', wrap: 'off', 'aria-label': 'Wick code', 'aria-describedby': `${id}-help`, 'aria-autocomplete': 'list', 'data-undo': 'workspace' },
      })
    )
    this.input.setAttribute('wrap', 'off')
    this.#lines = h('div.code-lines', { 'aria-hidden': 'true' })
    this.#current = h('div.code-current', { 'aria-hidden': 'true' })
    this.#flash = h('div.code-flash', { 'aria-hidden': 'true', hidden: true })
    this.#note = h('div.code-note', { role: 'status', hidden: true })
    this.#complete = h('div.code-complete', { id: `${id}-complete`, role: 'listbox', 'aria-label': 'Completions', hidden: true })
    this.#body = h('div.code-body', null, h('div.code-layer', { 'aria-hidden': 'true' }, this.#current, this.#flash, this.#lines), this.input, this.#note, this.#complete)
    this.#numbers = h('div.code-numbers')
    this.#gutter = h('div.code-gutter', { 'aria-hidden': 'true' }, this.#numbers)
    this.#sizer = h('div.code-sizer', null, this.#gutter, this.#body)
    this.#scroller = h('div.code-scroll', null, this.#sizer)
    this.#hover = h('div.code-hover', { role: 'tooltip', hidden: true })
    const help = h(
      'p.lt-sr',
      { id: `${id}-help` },
      'Tab indents, Shift+Tab outdents. To move focus out of the editor press Escape, then Tab; arriving with Tab, Tab moves on until you press another key. Errors are listed under the editor.'
    )
    this.el = h('div.code-editor', null, this.#scroller, this.#hover, help)

    this.#listen(this.input, 'input', (e) => this.#onInput(/** @type {InputEvent} */ (e)))
    this.#listen(this.input, 'beforeinput', (e) => this.#onBeforeInput(/** @type {InputEvent} */ (e)))
    this.#listen(this.input, 'keydown', (e) => this.#onKeyDown(/** @type {KeyboardEvent} */ (e)))
    this.#listen(this.input, 'pointerdown', () => {
      if (document.activeElement !== this.input) this.#pointerFocus = true
      this.#hideNote()
      this.#closeCompletion()
      this.#opts.onBreakMerge?.()
    })
    // Someone walking the page with Tab is not trapped: until they press another key,
    // Tab moves on. Arriving by a click, or by a command of the tool, Tab indents.
    this.#listen(this.input, 'focus', () => {
      this.#tabEscapes = !this.#pointerFocus && !this.#quietFocus
      this.#pointerFocus = false
    })
    this.#listen(this.input, 'blur', () => {
      this.#closeCompletion()
      this.#opts.onBreakMerge?.()
    })
    for (const type of ['select', 'keyup', 'pointerup', 'focus']) this.#listen(this.input, type, () => this.#scheduleCaret())
    this.#listen(document, 'selectionchange', () => {
      if (document.activeElement === this.input) this.#scheduleCaret()
    })
    // The textarea must never scroll by itself: the box around it does the scrolling.
    this.#listen(this.input, 'scroll', () => {
      if (this.input.scrollTop !== 0) this.input.scrollTop = 0
      if (this.input.scrollLeft !== 0) this.input.scrollLeft = 0
    })
    this.#listen(this.#scroller, 'scroll', () => {
      this.#hideHover()
      this.#render()
    })
    this.#listen(this.input, 'mousemove', (e) => this.#onHoverText(/** @type {MouseEvent} */ (e)))
    this.#listen(this.input, 'mouseleave', () => this.#hideHover())
    this.#listen(this.#gutter, 'mousemove', (e) => this.#onHoverGutter(/** @type {MouseEvent} */ (e)))
    this.#listen(this.#gutter, 'mouseleave', () => this.#hideHover())
    this.#listen(this.#gutter, 'pointerdown', (e) => {
      const line = this.#lineAtY(/** @type {MouseEvent} */ (e).clientY)
      if (line < 0) return
      e.preventDefault()
      const start = this.doc.lineStart(line)
      const end = line + 1 < this.doc.lineCount ? this.doc.lineStart(line + 1) : this.doc.lineEnd(line)
      this.select(start, end)
      this.focus()
    })
    this.#listen(this.#complete, 'pointerdown', (e) => {
      e.preventDefault()
      const item = /** @type {Element} */ (e.target).closest('[data-index]')
      if (item) this.#acceptCompletion(Number(/** @type {HTMLElement} */ (item).dataset.index))
    })
    const resize = new ResizeObserver(() => this.#render())
    resize.observe(this.#scroller)
    this.#cleanup.push(() => resize.disconnect())

    this.setText(opts.text ?? '', { cause: 'load' })
  }

  #listen(target, type, fn) {
    target.addEventListener(type, fn)
    this.#cleanup.push(() => target.removeEventListener(type, fn))
  }

  // ── Text in and out ───────────────────────────────────────────────────────────

  /** The text in the editor. */
  get text() {
    return this.input.value
  }

  /**
   * Put text in from outside (a load, an undo or redo, another tool). Keeps the scroll
   * position; after an undo or redo the caret goes to the place that changed.
   * @param {string} text
   * @param {{ cause?: 'load' | 'history', selection?: { start: number, end: number } | null }} [opts]
   *   selection: where the caret goes (the selection before the undone step); without
   *   it, to the end of what changed
   */
  setText(text, { cause = 'history', selection = null } = {}) {
    const next = String(text ?? '')
    const before = this.input.value
    if (next === before && cause !== 'load') return
    const top = this.#scroller.scrollTop
    const left = this.#scroller.scrollLeft
    // When the change could be in several places ("\n  " taken out before another
    // "\n  "), take the leftmost: that is where the undone typing began.
    const change = cause === 'load' ? null : diffText(before, next, 0)
    const offsets = this.#markerOffsets()
    this.input.value = next
    const docChange = this.doc.setText(next, 0)
    this.#closeCompletion()
    if (cause === 'load') {
      this.#markers = []
      this.#markersByLine = new Map()
      this.input.setSelectionRange(0, 0)
      this.#scroller.scrollTop = 0
      this.#scroller.scrollLeft = 0
    } else {
      this.#setMarkersQuiet(moveMarkers(this.#markers, offsets, docChange, (o) => this.doc.positionOf(o)))
      if (selection && selection.end <= next.length && selection.start <= selection.end) {
        this.input.setSelectionRange(selection.start, selection.end)
      } else {
        // The caret goes where the change happened: after what came back, or where text went.
        const caret = change ? change.endAfter : Math.min(this.input.selectionEnd, next.length)
        this.input.setSelectionRange(caret, caret)
      }
      this.#scroller.scrollTop = top
      this.#scroller.scrollLeft = left
    }
    this.#measureWidth()
    this.#layout()
    this.#render()
    this.#updateCaret(cause !== 'load')
  }

  /**
   * Replace part of the text as the user (a command, a replace): the edit is reported
   * through `onEdit` like typing.
   * @param {Edit} edit
   * @param {string} label  the undo step's name
   * @param {boolean} [merge]
   */
  apply(edit, label, merge = false) {
    this.#before = { start: this.input.selectionStart, end: this.input.selectionEnd, length: this.input.value.length }
    const offsets = this.#markerOffsets()
    this.input.setRangeText(edit.insert, edit.from, edit.to, 'end')
    this.input.setSelectionRange(edit.selStart, edit.selEnd)
    this.#changed(label, merge, offsets, edit.selEnd)
  }

  #markerOffsets() {
    return this.#markers.map((m) => this.doc.offsetOf(m.line - 1, m.col - 1))
  }

  /** The text area's value changed: index it, move the markers, report it, redraw. */
  #changed(label, merge, offsets, caret) {
    const change = this.doc.setText(this.input.value, caret)
    if (!change) return
    this.#setMarkersQuiet(moveMarkers(this.#markers, offsets, change, (o) => this.doc.positionOf(o)))
    if (this.#matches.length > 0) {
      // Keep the find highlights in place until the finder looks again.
      this.#matches = this.#matches
        .map(([s, e]) => [mapOffset(s, change), mapOffset(e, change)])
        .filter(([s, e]) => e > s)
    }
    this.#measureWidth(change)
    this.#layout()
    this.#render()
    this.#revealCaret = true
    this.#updateCaret(true)
    const before = this.#before
    this.#opts.onEdit(this.input.value, label, merge, {
      before: { start: before.start, end: before.end },
      after: { start: this.input.selectionStart, end: this.input.selectionEnd },
      lengthBefore: before.length,
    })
  }

  #onBeforeInput(event) {
    // Undo and redo belong to the workspace, also when the browser's menus ask for them.
    // The browser keeps one undo stack for the whole page, so mod+Z pressed in a dialog
    // or on a button can land here although the editor does not have focus: that must
    // not change the cart behind the user's back.
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
      event.preventDefault()
      if (document.activeElement !== this.input) return
      if (event.inputType === 'historyUndo') this.#opts.onUndo?.()
      else this.#opts.onRedo?.()
    } else {
      this.#before = { start: this.input.selectionStart, end: this.input.selectionEnd, length: this.input.value.length }
    }
  }

  #onInput(event) {
    const type = event.inputType ?? ''
    let label = 'typing'
    let merge = true
    if (type === 'insertFromPaste' || type === 'insertFromPasteAsQuotation') [label, merge] = ['Paste', false]
    else if (type === 'deleteByCut') [label, merge] = ['Cut', false]
    else if (type === 'insertFromDrop' || type === 'deleteByDrag') [label, merge] = ['Move text', false]
    // The markers' offsets are taken from the document, which still holds the old text.
    this.#changed(label, merge, this.#markerOffsets(), this.input.selectionEnd)
    if (type === 'insertText' && event.data && /^[A-Za-z0-9_]$/.test(event.data)) this.#openCompletion(false)
    else if (this.#completion) this.#openCompletion(false)
  }

  // ── Keys ──────────────────────────────────────────────────────────────────────

  #onKeyDown(event) {
    if (event.isComposing || event.defaultPrevented) return
    const { key } = event
    if (!MODIFIER_KEYS.has(key)) this.#hideNote()
    const mod = event.metaKey || event.ctrlKey
    const tabEscapes = this.#tabEscapes
    if (!MODIFIER_KEYS.has(key)) this.#tabEscapes = false

    if (this.#completion) {
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        event.preventDefault()
        const n = this.#completion.items.length
        this.#completion.index = (this.#completion.index + (key === 'ArrowDown' ? 1 : n - 1)) % n
        this.#completion.chosen = true
        this.#drawCompletion()
        return
      }
      if ((key === 'Tab' || (key === 'Enter' && this.#completion.chosen)) && !mod && !event.shiftKey && !event.altKey) {
        event.preventDefault()
        this.#acceptCompletion(this.#completion.index)
        return
      }
      if (key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        this.#closeCompletion()
        return
      }
    }
    if (NAVIGATION_KEYS.has(key)) {
      this.#closeCompletion()
      this.#opts.onBreakMerge?.()
      this.#revealCaret = true
      return
    }
    if (key === ' ' && event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      this.#openCompletion(true)
      return
    }
    if (mod || event.altKey) return

    const { selectionStart: start, selectionEnd: end, value } = this.input
    if (key === 'Escape') {
      // Escape, then Tab: leave the editor with the keyboard.
      this.#tabEscapes = true
      return
    }
    if (key === 'Tab') {
      if (tabEscapes) return
      event.preventDefault()
      const edit = event.shiftKey ? outdentSelection(value, start, end) : indentSelection(value, start, end)
      if (edit) this.apply(edit, event.shiftKey ? 'Outdent' : 'Indent')
      return
    }
    if (key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      this.#opts.onBreakMerge?.()
      this.apply(newline(value, start, end), 'typing', true)
      return
    }
    if (key === '}' || key === ')' || key === ']') {
      const edit = typeCloser(value, start, end, key)
      if (edit) {
        event.preventDefault()
        this.apply(edit, 'typing', true)
      }
    }
  }

  // ── Commands the tool calls ──────────────────────────────────────────────────

  /** Comment out the selected lines, or back. */
  toggleComment() {
    const { selectionStart, selectionEnd, value } = this.input
    const edit = toggleComment(value, selectionStart, selectionEnd)
    if (edit) this.apply(edit, 'Toggle comment')
    this.focus()
  }

  /** Indent (or with `out`, outdent) the selected lines. */
  indent(out = false) {
    const { selectionStart, selectionEnd, value } = this.input
    const edit = out ? outdentSelection(value, selectionStart, selectionEnd) : indentSelection(value, selectionStart, selectionEnd, INDENT)
    if (edit) this.apply(edit, out ? 'Outdent' : 'Indent')
    this.focus()
  }

  /** Give the editor the keyboard without scrolling. */
  focus() {
    this.#quietFocus = true
    this.input.focus({ preventScroll: true })
    this.#quietFocus = false
  }

  /** @returns {{ start: number, end: number }} */
  get selection() {
    return { start: this.input.selectionStart, end: this.input.selectionEnd }
  }

  /**
   * Select a range and bring it into view.
   * @param {number} start
   * @param {number} [end]
   * @param {{ center?: boolean }} [opts]  center: put it in the middle of the view (for jumps)
   */
  select(start, end = start, { center = false } = {}) {
    const n = this.input.value.length
    const a = Math.max(0, Math.min(n, start))
    const b = Math.max(a, Math.min(n, end))
    this.#opts.onBreakMerge?.()
    this.input.setSelectionRange(a, b)
    this.#closeCompletion()
    this.#reveal(a, b, center)
    this.#updateCaret(false)
  }

  /**
   * Go to a 1-based line and column, select the word there and flash the line.
   * Lines past the end go to the last line.
   */
  revealPosition(line, col = 1, { selectWord = true } = {}) {
    const index = Math.max(0, Math.min(this.doc.lineCount - 1, (Number(line) || 1) - 1))
    const text = this.doc.line(index)
    const c = Math.max(0, Math.min(text.length, (Number(col) || 1) - 1))
    const start = this.doc.lineStart(index) + c
    let end = start
    if (selectWord) {
      const word = /^[A-Za-z0-9_]+/.exec(text.slice(c))
      if (word) end = start + word[0].length
    }
    this.select(start, end, { center: true })
    this.flashLine(index)
    return index + 1
  }

  /** Briefly light a line (0-based) up, to show where a jump landed. */
  flashLine(index) {
    const flash = this.#flash
    flash.hidden = false
    flash.style.top = `${this.#padTop + index * this.#lineHeight}px`
    flash.classList.remove('is-on')
    void flash.offsetWidth
    flash.classList.add('is-on')
  }

  /**
   * Show the problems of the latest build.
   * @param {Marker[]} markers
   */
  setMarkers(markers) {
    this.#setMarkersQuiet(markers)
    this.#renderAll()
  }

  #setMarkersQuiet(markers) {
    this.#markers = markers
    this.#markersByLine = markersByLine(markers)
  }

  /** The markers as they stand (moved along by edits since the build). */
  get markers() {
    return this.#markers
  }

  /**
   * Highlight find results.
   * @param {[number, number][]} matches
   * @param {number} current  index of the match to mark as current, or −1
   */
  setMatches(matches, current = -1) {
    this.#matches = matches
    this.#currentMatch = current
    this.#renderAll()
  }

  /**
   * Pin a message under a line (0-based), for a jump from elsewhere: it scrolls with
   * the text and goes away at the next key or click, or after a while.
   */
  showMessageAt(index, text, severity = 'error') {
    const note = this.#note
    note.textContent = text
    note.dataset.severity = severity
    note.hidden = false
    note.style.left = `${this.#padLeft}px`
    note.style.top = `${this.#padTop + (index + 1) * this.#lineHeight + 2}px`
    clearTimeout(this.#noteTimer)
    this.#noteTimer = setTimeout(() => this.#hideNote(), 8000)
  }

  #hideNote() {
    if (this.#note.hidden) return
    clearTimeout(this.#noteTimer)
    this.#note.hidden = true
  }

  /** The scroll position of the text, to keep across a remount. */
  get scrollPosition() {
    return { top: this.#scroller.scrollTop, left: this.#scroller.scrollLeft }
  }

  /** Scroll the text to a position (pixels). */
  scrollTo(top, left = 0) {
    this.#scroller.scrollTop = top
    this.#scroller.scrollLeft = left
    this.#render()
  }

  /** Measure fonts and sizes again (after becoming visible). */
  refresh() {
    this.#measureFont()
    this.#measureWidth()
    this.#layout()
    this.#renderAll()
  }

  destroy() {
    this.#destroyed = true
    clearTimeout(this.#noteTimer)
    cancelAnimationFrame(this.#frame)
    cancelAnimationFrame(this.#caretFrame)
    for (const fn of this.#cleanup.splice(0)) fn()
  }

  // ── Measuring and layout ─────────────────────────────────────────────────────

  #measureFont() {
    if (!this.el.isConnected) return
    const style = getComputedStyle(this.input)
    const lh = parseFloat(style.lineHeight)
    if (lh > 0) this.#lineHeight = lh
    this.#padTop = parseFloat(style.paddingTop) || 0
    this.#padLeft = parseFloat(style.paddingLeft) || 0
    // The mirror draws each token as its own span, and the browser snaps the width of
    // every span to its layout unit (1/64 px); the textarea lays a line out as one run.
    // Over a long line with hundreds of tokens those roundings add up to a visible
    // pixel. A letter spacing of less than 1/64 px, given to both layers, makes every
    // character exactly a whole number of layout units wide, so nothing is rounded.
    this.el.style.setProperty('--code-ls', '0px')
    const probe = h('span.code-probe', null, 'M'.repeat(1000))
    this.#lines.appendChild(probe)
    const natural = probe.getBoundingClientRect().width / 1000
    probe.remove()
    if (!(natural > 0)) return
    const snapped = Math.ceil(natural * 64 - 1e-3) / 64
    const spacing = snapped - natural
    this.el.style.setProperty('--code-ls', `${spacing > 1e-5 ? spacing.toFixed(6) : 0}px`)
    this.#charWidth = snapped
  }

  /** The widest line, in columns. Cheap enough for every keystroke on 3,000 lines. */
  #measureWidth() {
    const lines = this.doc.lines
    let max = 0
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      if (line.length <= max && line.indexOf('\t') < 0) continue
      const w = visualWidth(line, TAB_SIZE)
      if (w > max) max = w
    }
    this.#maxWidth = max
  }

  #layout() {
    if (this.#charWidth === 8 && this.el.isConnected) this.#measureFont()
    const digits = Math.max(3, String(this.doc.lineCount).length)
    const gutter = Math.ceil(digits * this.#charWidth + 28)
    if (gutter !== this.#gutterWidth) {
      this.#gutterWidth = gutter
      this.el.style.setProperty('--code-gutter', `${gutter}px`)
    }
    // Room for the caret after the longest line, and one spare line at the bottom.
    const width = Math.ceil(this.#padLeft * 2 + (this.#maxWidth + 2) * this.#charWidth)
    const height = Math.ceil(this.#padTop * 2 + (this.doc.lineCount + 1) * this.#lineHeight)
    this.#body.style.width = `${width}px`
    this.#sizer.style.height = `${height}px`
  }

  #lineAtY(clientY) {
    const box = this.#scroller.getBoundingClientRect()
    const y = clientY - box.top + this.#scroller.scrollTop - this.#padTop
    const line = Math.floor(y / this.#lineHeight)
    return line >= 0 && line < this.doc.lineCount ? line : -1
  }

  // ── Drawing ───────────────────────────────────────────────────────────────────

  /** Draw every visible line again (decorations changed). */
  #renderAll() {
    for (const el of this.#lineEls.values()) el.dataset.key = ''
    for (const el of this.#numberEls.values()) el.dataset.key = ''
    this.#render()
  }

  /** Draw the lines in view; reuse every line whose look did not change. */
  #render() {
    if (this.#destroyed) return
    const view = this.#scroller.clientHeight || 600
    const top = this.#scroller.scrollTop
    const lh = this.#lineHeight
    const count = this.doc.lineCount
    const first = Math.max(0, Math.floor((top - this.#padTop) / lh) - OVERSCAN)
    const last = Math.min(count - 1, Math.ceil((top + view - this.#padTop) / lh) + OVERSCAN)

    for (const [i, el] of this.#lineEls) {
      if (i < first || i > last) {
        el.remove()
        this.#lineEls.delete(i)
      }
    }
    for (const [i, el] of this.#numberEls) {
      if (i < first || i > last) {
        el.remove()
        this.#numberEls.delete(i)
      }
    }

    const decorations = this.#decorations(first, last)
    for (let i = first; i <= last; i++) {
      const text = this.doc.line(i)
      const decos = decorations.get(i)
      const key = `${this.doc.startsInComment(i) ? 1 : 0}${decos ? decos.map((d) => `${d.start},${d.end},${d.cls}`).join(';') : ''}\u0000${text}`
      let el = this.#lineEls.get(i)
      if (!el) {
        el = document.createElement('div')
        el.className = 'code-line'
        el.style.top = `${this.#padTop + i * lh}px`
        this.#lines.appendChild(el)
        this.#lineEls.set(i, el)
      }
      if (el.dataset.key !== key) {
        el.dataset.key = key
        el.innerHTML = this.#lineHtml(i, text, decos)
      }

      const marks = this.#markersByLine.get(i + 1)
      const severity = marks ? marks[0].severity : ''
      const numberKey = `${i === this.#caretLine ? 'c' : ''}${severity}`
      let num = this.#numberEls.get(i)
      if (!num) {
        num = document.createElement('div')
        num.className = 'code-number'
        num.style.top = `${this.#padTop + i * lh}px`
        num.textContent = String(i + 1)
        num.dataset.key = '?'
        this.#numbers.appendChild(num)
        this.#numberEls.set(i, num)
      }
      if (num.dataset.key !== numberKey) {
        num.dataset.key = numberKey
        num.classList.toggle('is-current', i === this.#caretLine)
        if (severity) num.dataset.severity = severity
        else delete num.dataset.severity
      }
    }
  }

  /**
   * Find results, the bracket pair and problem underlines for lines first..last.
   * @returns {Map<number, { start: number, end: number, cls: string }[]>}
   */
  #decorations(first, last) {
    /** @type {Map<number, { start: number, end: number, cls: string }[]>} */
    const out = new Map()
    const add = (line, start, end, cls) => {
      if (end <= start) return
      const list = out.get(line)
      if (list) list.push({ start, end, cls })
      else out.set(line, [{ start, end, cls }])
    }
    const doc = this.doc
    const addRange = (from, to, cls) => {
      const a = doc.positionOf(from)
      const b = doc.positionOf(to)
      for (let l = Math.max(a.line, first); l <= Math.min(b.line, last); l++) {
        add(l, l === a.line ? a.col : 0, l === b.line ? b.col : doc.line(l).length, cls)
      }
    }
    if (this.#matches.length > 0) {
      const lo = doc.lineStart(first)
      const hi = doc.lineEnd(last)
      // Binary search for the first match in view.
      let a = 0
      let b = this.#matches.length
      while (a < b) {
        const mid = (a + b) >> 1
        if (this.#matches[mid][1] <= lo) a = mid + 1
        else b = mid
      }
      for (let k = a; k < this.#matches.length && this.#matches[k][0] <= hi; k++) {
        addRange(this.#matches[k][0], this.#matches[k][1], k === this.#currentMatch ? 'code-d-match code-d-match--current' : 'code-d-match')
      }
    }
    for (const [line, marks] of this.#markersByLine) {
      const i = line - 1
      if (i < first || i > last) continue
      const text = doc.line(i)
      for (const m of marks) {
        const start = Math.min(m.col - 1, text.length)
        const end = Math.min(text.length, start + m.length)
        if (end > start) add(i, start, end, `code-d-${m.severity}`)
        else add(i, Math.max(0, text.length - 1), text.length, `code-d-${m.severity}`)
      }
    }
    const bracket = this.#bracket
    if (bracket) {
      const cls = bracket.match < 0 ? 'code-d-bracket code-d-bracket--alone' : 'code-d-bracket'
      for (const at of [bracket.at, bracket.match]) {
        if (at < 0) continue
        const p = doc.positionOf(at)
        if (p.line >= first && p.line <= last) add(p.line, p.col, p.col + 1, cls)
      }
    }
    return out
  }

  /** One line as HTML: token spans, split where decorations begin and end. */
  #lineHtml(index, text, decos) {
    if (text.length === 0) return ''
    const tokens = this.doc.tokens(index)
    if (!decos) {
      let html = ''
      let at = 0
      for (const t of tokens) {
        if (t.start > at) html += escapeHtml(text.slice(at, t.start))
        html += `<span class="code-t-${t.type}">${escapeHtml(text.slice(t.start, t.end))}</span>`
        at = t.end
      }
      if (at < text.length) html += escapeHtml(text.slice(at))
      return html
    }
    // Cut points: every token edge and decoration edge.
    const cuts = new Set([0, text.length])
    for (const t of tokens) {
      cuts.add(t.start)
      cuts.add(t.end)
    }
    for (const d of decos) {
      cuts.add(Math.min(d.start, text.length))
      cuts.add(Math.min(d.end, text.length))
    }
    const points = [...cuts].sort((a, b) => a - b)
    let html = ''
    let k = 0
    for (let p = 0; p + 1 < points.length; p++) {
      const a = points[p]
      const b = points[p + 1]
      if (b <= a) continue
      while (k < tokens.length && tokens[k].end <= a) k++
      const token = k < tokens.length && tokens[k].start <= a ? tokens[k] : null
      const classes = []
      if (token) classes.push(`code-t-${token.type}`)
      for (const d of decos) if (d.start <= a && d.end >= b) classes.push(d.cls)
      const piece = escapeHtml(text.slice(a, b))
      html += classes.length ? `<span class="${classes.join(' ')}">${piece}</span>` : piece
    }
    return html
  }

  // ── The caret ─────────────────────────────────────────────────────────────────

  #scheduleCaret() {
    if (this.#caretFrame) return
    this.#caretFrame = requestAnimationFrame(() => {
      this.#caretFrame = 0
      if (!this.#destroyed) this.#updateCaret(this.#revealCaret)
    })
  }

  /** Move the current-line band, find the bracket pair, tell the tool. */
  #updateCaret(reveal) {
    this.#revealCaret = false
    const ta = this.input
    const focus = ta.selectionDirection === 'backward' ? ta.selectionStart : ta.selectionEnd
    const { line, col } = this.doc.positionOf(focus)
    const lineChanged = line !== this.#caretLine
    this.#caretLine = line
    this.#current.style.top = `${this.#padTop + line * this.#lineHeight}px`
    const bracket = ta.selectionStart === ta.selectionEnd ? matchBracket(this.doc, focus, 1500) : null
    const old = this.#bracket
    const bracketChanged = (old?.at ?? -2) !== (bracket?.at ?? -2) || (old?.match ?? -2) !== (bracket?.match ?? -2)
    this.#bracket = bracket
    if (bracketChanged || lineChanged) {
      // Only the lines that show the old or the new pair, and the two line numbers, change.
      const dirty = new Set([line])
      for (const b of [old, bracket]) {
        if (!b) continue
        dirty.add(this.doc.positionOf(b.at).line)
        if (b.match >= 0) dirty.add(this.doc.positionOf(b.match).line)
      }
      for (const el of this.#numberEls.values()) el.dataset.key = el.dataset.key === '?' ? '?' : `${el.dataset.key}~`
      if (bracketChanged) for (const i of dirty) this.#lineEls.get(i)?.setAttribute('data-key', '')
      this.#render()
    }
    if (reveal) this.#reveal(focus, focus, false)
    this.#opts.onCaret?.({
      line: line + 1,
      col: col + 1,
      selected: Math.abs(ta.selectionEnd - ta.selectionStart),
      lines: this.doc.lineCount,
      call: this.#enclosingCall(line, col),
    })
  }

  /** The name of the call whose brackets hold the caret, on the caret's line. */
  #enclosingCall(line, col) {
    const tokens = this.doc.tokens(line)
    const text = this.doc.line(line)
    let depth = 0
    for (let k = tokens.length - 1; k >= 0; k--) {
      const t = tokens[k]
      if (t.start >= col) continue
      if (t.type !== 'bracket') continue
      const c = text[t.start]
      if (c === ')') depth++
      else if (c === '(') {
        if (depth > 0) {
          depth--
          continue
        }
        const before = tokens[k - 1]
        if (before && (before.type === 'builtin' || before.type === 'call' || before.type === 'type')) return text.slice(before.start, before.end)
        return null
      }
    }
    return null
  }

  /** Scroll so that the range is in view (and clear of the gutter). */
  #reveal(start, end, center) {
    const sc = this.#scroller
    const a = this.doc.positionOf(start)
    const b = this.doc.positionOf(end)
    const lh = this.#lineHeight
    const top = this.#padTop + a.line * lh
    const bottom = this.#padTop + (b.line + 1) * lh
    const view = sc.clientHeight
    if (center && (top < sc.scrollTop || bottom > sc.scrollTop + view)) {
      sc.scrollTop = Math.max(0, top - Math.round(view / 3))
    } else if (top < sc.scrollTop) sc.scrollTop = top - this.#padTop
    else if (bottom > sc.scrollTop + view) sc.scrollTop = bottom - view + this.#padTop
    const x = this.#padLeft + visualColumn(this.doc.line(b.line), b.col) * this.#charWidth
    const visible = sc.clientWidth - this.#gutterWidth
    if (x < sc.scrollLeft + this.#padLeft) sc.scrollLeft = Math.max(0, x - this.#padLeft * 2)
    else if (x > sc.scrollLeft + visible - this.#charWidth * 2) sc.scrollLeft = x - visible + this.#charWidth * 4
    this.#render()
  }

  // ── Hover messages ────────────────────────────────────────────────────────────

  #onHoverGutter(event) {
    const line = this.#lineAtY(event.clientY)
    const marks = line >= 0 ? this.#markersByLine.get(line + 1) : null
    if (!marks) return this.#hideHover()
    this.#showHover(marks.map((m) => `${m.message} (${m.code})`).join('\n'), marks[0].severity, event.clientX + 12, event.clientY + 14)
  }

  #onHoverText(event) {
    if (event.buttons) return
    const line = this.#lineAtY(event.clientY)
    const marks = line >= 0 ? this.#markersByLine.get(line + 1) : null
    if (!marks) return this.#hideHover()
    const box = this.#body.getBoundingClientRect()
    const visual = (event.clientX - box.left - this.#padLeft) / this.#charWidth
    const col = columnAtVisual(this.doc.line(line), Math.floor(visual) + 0.5) // 0-based
    const hit = marks.filter((m) => col >= m.col - 1 && col < m.col - 1 + Math.max(1, m.length))
    if (hit.length === 0) return this.#hideHover()
    this.#showHover(hit.map((m) => `${m.message} (${m.code})`).join('\n'), hit[0].severity, event.clientX + 12, event.clientY + 16)
  }

  #showHover(text, severity, x, y) {
    const box = this.#hover
    if (box.textContent !== text) box.textContent = text
    box.dataset.severity = severity
    box.hidden = false
    const own = this.el.getBoundingClientRect()
    const w = box.offsetWidth
    const left = Math.max(4, Math.min(x - own.left, own.width - w - 4))
    box.style.left = `${left}px`
    box.style.top = `${Math.min(y - own.top, own.height - box.offsetHeight - 4)}px`
  }

  #hideHover() {
    if (!this.#hover.hidden) this.#hover.hidden = true
  }

  // ── Completion ────────────────────────────────────────────────────────────────

  /** @param {boolean} asked  Ctrl+Space: show even for one letter, and say when there is nothing */
  #openCompletion(asked) {
    const ta = this.input
    if (ta.selectionStart !== ta.selectionEnd) return this.#closeCompletion()
    const caret = ta.selectionEnd
    const { start, word } = wordBefore(ta.value, caret)
    const token = this.doc.tokenAt(this.doc.positionOf(caret).line, Math.max(0, this.doc.positionOf(caret).col - 1))
    if (token && (token.type === 'comment' || token.type === 'string' || token.type === 'char' || token.type === 'number')) return this.#closeCompletion()
    if (word.length < (asked ? 1 : 2)) return this.#closeCompletion()
    if (this.#declared.version !== this.doc.version && (!this.#completion || asked)) {
      this.#declared = { version: this.doc.version, names: declaredNames(this.doc.lines) }
    }
    const items = completions(word, { declared: this.#declared.names.filter((n) => n !== word), limit: 8 })
    if (items.length === 0) return this.#closeCompletion()
    const keep = this.#completion && this.#completion.start === start ? items.findIndex((c) => c.name === this.#completion.items[this.#completion.index]?.name) : -1
    const chosen = asked || Boolean(this.#completion?.chosen && this.#completion.start === start)
    this.#completion = { start, word, items, index: Math.max(0, keep), chosen }
    this.#drawCompletion()
  }

  #drawCompletion() {
    const c = this.#completion
    if (!c) return
    const box = this.#complete
    const id = box.id
    box.replaceChildren(
      ...c.items.map((item, i) =>
        h(
          'div.code-complete__item',
          { id: `${id}-${i}`, role: 'option', 'aria-selected': i === c.index ? 'true' : 'false', dataset: { index: String(i), kind: item.kind } },
          h('span.code-complete__name', null, item.name),
          h('span.code-complete__detail', null, item.detail)
        )
      )
    )
    box.hidden = false
    const p = this.doc.positionOf(c.start)
    const x = this.#padLeft + visualColumn(this.doc.line(p.line), p.col) * this.#charWidth - 6
    let y = this.#padTop + (p.line + 1) * this.#lineHeight + 2
    // Flip above the line when there is no room below.
    if (y + box.offsetHeight > this.#scroller.scrollTop + this.#scroller.clientHeight && y - box.offsetHeight - this.#lineHeight - 4 > this.#scroller.scrollTop) {
      y = this.#padTop + p.line * this.#lineHeight - box.offsetHeight - 2
    }
    box.style.left = `${Math.max(0, x)}px`
    box.style.top = `${y}px`
    this.input.setAttribute('aria-controls', id)
    this.input.setAttribute('aria-activedescendant', `${id}-${c.index}`)
  }

  #closeCompletion() {
    if (!this.#completion) return
    this.#completion = null
    this.#complete.hidden = true
    this.#complete.replaceChildren()
    this.input.removeAttribute('aria-activedescendant')
  }

  #acceptCompletion(index) {
    const c = this.#completion
    const item = c?.items[index]
    if (!c || !item) return
    this.#closeCompletion()
    const ta = this.input
    // Insert, do not overwrite: a word right after the caret stays as it is.
    const to = ta.selectionEnd
    const callable = item.kind === 'builtin' || item.kind === 'cast' || (item.kind === 'declared' && /^fn\b/.test(this.#declarationOf(item.name)))
    const opensCall = callable && ta.value[to] !== '(' && !/[A-Za-z0-9_]/.test(ta.value[to] ?? '')
    const insert = opensCall ? `${item.name}()` : item.name
    const at = c.start + item.name.length + (opensCall ? 1 : 0)
    this.apply({ from: c.start, to, insert, selStart: at, selEnd: at }, 'typing', true)
    this.focus()
  }

  /** The line that declares a name, trimmed ('' when not found). */
  #declarationOf(name) {
    const re = new RegExp(`^\\s*(fn|struct|const|var)\\s+${name}\\b`)
    for (const line of this.doc.lines) if (re.test(line)) return line.trim()
    return ''
  }
}
