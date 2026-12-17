// Where the caret goes on undo and redo. The workspace keeps the text history; this
// keeps, step for step beside it, the selection before and after each of the editor's
// steps, so that an undo puts the caret back where the undone typing began (a diff of
// the texts cannot always tell: taking "\n  if x {" out of "{\n  if x {\n  t" is the
// same text change as taking out "{\n  if x " one character earlier). No DOM.
//
// The workspace does not say whether an edit joined the previous step, so the rule it
// uses is repeated here (same label, `merge` on both, nothing in between, within the
// merge window). If the two ever disagree only the caret placement suffers: callers
// check the text and fall back to the diff.

/** @typedef {{ start: number, end: number }} Selection */
/** @typedef {{ label: string, before: Selection, after: Selection, time: number, text: string, lengthBefore: number } | null} Entry  null: a step of another tool */

export class SelectionHistory {
  /** @type {Entry[]} */ #undo = []
  /** @type {Entry[]} */ #redo = []
  #mergeOpen = false
  #window
  #limit

  /** @param {{ mergeWindow?: number, limit?: number }} [opts] */
  constructor({ mergeWindow = 1000, limit = 400 } = {}) {
    this.#window = mergeWindow
    this.#limit = limit
  }

  /**
   * The editor made an edit.
   * @param {string} label
   * @param {boolean} merge
   * @param {Selection} before  the selection before the edit
   * @param {Selection} after   the selection after it
   * @param {string} text       the text after it
   * @param {number} lengthBefore  the length of the text before it
   * @param {number} now        ms
   */
  edit(label, merge, before, after, text, lengthBefore, now) {
    const top = this.#undo[this.#undo.length - 1]
    if (merge && this.#mergeOpen && top && top.label === label && now - top.time <= this.#window) {
      top.after = after
      top.time = now
      top.text = text
    } else {
      this.#undo.push({ label, before, after, time: now, text, lengthBefore })
      if (this.#undo.length > this.#limit) this.#undo.shift()
      this.#mergeOpen = merge
    }
    this.#redo = []
  }

  /** Someone else recorded a step (another tool, the cart details). */
  other() {
    this.#undo.push(null)
    if (this.#undo.length > this.#limit) this.#undo.shift()
    this.#redo = []
    this.#mergeOpen = false
  }

  /** The workspace was told to end the current gesture. */
  breakMerge() {
    this.#mergeOpen = false
  }

  /**
   * An undo happened, leaving `text`: the selection to put back, or null when the step
   * was not the editor's (or the text does not look like the one before it).
   * @param {string} text
   * @returns {Selection | null}
   */
  undo(text) {
    this.#mergeOpen = false
    if (this.#undo.length === 0) return null
    const entry = this.#undo.pop() ?? null
    this.#redo.push(entry)
    return entry && text.length === entry.lengthBefore ? entry.before : null
  }

  /**
   * A redo happened, leaving `text`: the selection after the step, or null.
   * @param {string} text
   * @returns {Selection | null}
   */
  redo(text) {
    this.#mergeOpen = false
    if (this.#redo.length === 0) return null
    const entry = this.#redo.pop() ?? null
    this.#undo.push(entry)
    return entry && text === entry.text ? entry.after : null
  }

  /** A different cart: forget everything. */
  clear() {
    this.#undo = []
    this.#redo = []
    this.#mergeOpen = false
  }
}
