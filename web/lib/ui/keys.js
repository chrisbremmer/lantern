// Keyboard shortcuts bound to a part of the page.
//
//   const off = keys.bind(panelEl, 'mod+z', () => workspace.undo())
//   keys.bind(document, '?', showHelp)
//   keys.unbind(panelEl, 'mod+z')         // or call off()
//
// A binding fires for keydown events that happen inside its scope element. The
// innermost scope wins: a handled chord does not travel on to outer scopes, so a tool
// can take 'mod+s' from the shell while it has focus. Return `false` from a handler to
// say "not handled" and let the event carry on.
//
// Chords without Control/Command (a bare 'b', '?', 'space', arrows) are ignored while
// the user is typing in a text field, unless the binding says `{ whileTyping: true }`.
// While a dialog or menu is open, bindings outside it do not fire.

import { parseChord, matchChord, firesWhileTyping, formatChord, formatChordParts, isMacPlatform } from './keys-core.js'

/**
 * @typedef {object} Binding
 * @property {string} text
 * @property {import('./keys-core.js').Chord} chord
 * @property {(event: KeyboardEvent) => any} fn
 * @property {boolean} whileTyping
 * @property {boolean} repeat
 */

/** @type {WeakMap<EventTarget, { bindings: Binding[], listener: (e: KeyboardEvent) => void }>} */
const scopes = new WeakMap()

function detectMac() {
  try {
    const nav = globalThis.navigator
    return isMacPlatform(nav?.userAgentData?.platform || nav?.platform || nav?.userAgent)
  } catch {
    return false
  }
}

const mac = detectMac()

/**
 * Is the user typing text into this element?
 * @param {EventTarget | null} target
 * @returns {boolean}
 */
export function isTypingTarget(target) {
  if (!(target instanceof Element)) return false
  if (target instanceof HTMLTextAreaElement) return !target.readOnly
  if (target instanceof HTMLSelectElement) return true
  if (target instanceof HTMLInputElement) {
    const type = target.type
    const textual = !['button', 'checkbox', 'radio', 'range', 'color', 'file', 'submit', 'reset', 'image'].includes(type)
    return textual && !target.readOnly
  }
  return target instanceof HTMLElement && target.isContentEditable
}

function dispatch(scopeEl, event) {
  const scope = scopes.get(scopeEl)
  if (!scope || event.defaultPrevented) return
  // A modal layer (dialog, menu) swallows shortcuts that belong to what is behind it.
  const layer = event.target instanceof Element ? event.target.closest('[data-lt-layer]') : null
  if (layer && !(scopeEl instanceof Node && layer.contains(scopeEl))) return
  const typing = isTypingTarget(event.target)
  for (let i = scope.bindings.length - 1; i >= 0; i--) {
    const binding = scope.bindings[i]
    if (!matchChord(binding.chord, event, { mac })) continue
    if (event.repeat && !binding.repeat) continue
    if (typing && !binding.whileTyping && !firesWhileTyping(binding.chord)) continue
    if (binding.fn(event) === false) continue
    event.preventDefault()
    event.stopPropagation()
    return
  }
}

export const keys = {
  /** True on Apple platforms, where `mod` means Command. */
  mac,

  /**
   * Run `fn` when the chord is pressed inside `scopeEl`.
   * @param {EventTarget} scopeEl  an element, or `document` for the whole page
   * @param {string} chord         see web/lib/ui/keys-core.js for the grammar
   * @param {(event: KeyboardEvent) => any} fn  return false for "not handled"
   * @param {{ whileTyping?: boolean, repeat?: boolean }} [options]
   *   whileTyping: fire even when a text field has focus (default: only chords with
   *   Control/Command, Escape and function keys do);
   *   repeat: also fire for auto-repeat while the key is held (default false)
   * @returns {() => void} call to remove this binding
   */
  bind(scopeEl, chord, fn, { whileTyping = false, repeat = false } = {}) {
    if (!scopeEl || typeof scopeEl.addEventListener !== 'function') {
      throw new Error('keys.bind(scopeEl, chord, fn): scopeEl must be an element or document.')
    }
    if (typeof fn !== 'function') throw new Error(`keys.bind: the handler for "${chord}" must be a function.`)
    const binding = { text: chord, chord: parseChord(chord), fn, whileTyping, repeat }
    let scope = scopes.get(scopeEl)
    if (!scope) {
      scope = { bindings: [], listener: (event) => dispatch(scopeEl, event) }
      scopes.set(scopeEl, scope)
      scopeEl.addEventListener('keydown', scope.listener)
    }
    scope.bindings.push(binding)
    return () => removeBindings(scopeEl, (b) => b === binding)
  },

  /**
   * Remove bindings from `scopeEl`: one handler of a chord, every handler of a chord
   * (omit `fn`), or everything bound there (omit both).
   * @param {EventTarget} scopeEl
   * @param {string} [chord]
   * @param {Function} [fn]
   */
  unbind(scopeEl, chord, fn) {
    removeBindings(scopeEl, (b) => (chord === undefined || b.text === chord) && (fn === undefined || b.fn === fn))
  },

  /**
   * Does this event match the chord on this platform?
   * @param {KeyboardEvent} event
   * @param {string} chord
   */
  matches(event, chord) {
    return matchChord(chord, event, { mac })
  },

  /** The chord for a tooltip: '⌘Z' on a Mac, 'Ctrl+Z' elsewhere. */
  format(chord) {
    return formatChord(chord, { mac })
  },

  /** The chord as key-cap labels: ['⌘', 'Z'] or ['Ctrl', 'Z']. */
  parts(chord) {
    return formatChordParts(chord, { mac })
  },
}

function removeBindings(scopeEl, shouldRemove) {
  const scope = scopes.get(scopeEl)
  if (!scope) return
  scope.bindings = scope.bindings.filter((b) => !shouldRemove(b))
  if (scope.bindings.length === 0) {
    scopeEl.removeEventListener('keydown', scope.listener)
    scopes.delete(scopeEl)
  }
}
