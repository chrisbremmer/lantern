// Key chords without a DOM: parsing 'mod+shift+z', matching a keyboard event against
// it, and writing it out for a person. web/lib/ui/keys.js binds these to elements.
//
// A chord is modifier names and exactly one key, joined with '+':
//
//   mod+z   mod+shift+z   mod+enter   escape   shift+tab   alt+left   ?   space   f1
//
// `mod` is Command on a Mac and Control everywhere else. Modifiers: mod, ctrl, meta
// (cmd), alt (option), shift. Key names are case-insensitive: letters, digits,
// punctuation, and enter, escape, space, tab, backspace, delete, home, end, pageup,
// pagedown, left, right, up, down, f1 … f12. Write the plus key as 'plus'.

/**
 * @typedef {object} Chord
 * @property {string} key      normalised key name, e.g. 'z', 'enter', 'arrowleft', '?'
 * @property {boolean} mod     Command on a Mac, Control elsewhere
 * @property {boolean} ctrl
 * @property {boolean} meta
 * @property {boolean} alt
 * @property {boolean} shift
 * @property {boolean} anyShift  true when Shift is not compared (a symbol such as '?')
 */

/**
 * The parts of a keyboard event that matching looks at (a real KeyboardEvent fits).
 * @typedef {object} KeyLike
 * @property {string} key
 * @property {string} [code]
 * @property {boolean} [ctrlKey]
 * @property {boolean} [metaKey]
 * @property {boolean} [altKey]
 * @property {boolean} [shiftKey]
 */

const MODIFIER_ALIASES = Object.freeze({
  mod: 'mod',
  ctrl: 'ctrl',
  control: 'ctrl',
  meta: 'meta',
  cmd: 'meta',
  command: 'meta',
  super: 'meta',
  alt: 'alt',
  option: 'alt',
  opt: 'alt',
  shift: 'shift',
})

const KEY_ALIASES = Object.freeze({
  esc: 'escape',
  return: 'enter',
  ' ': 'space',
  spacebar: 'space',
  del: 'delete',
  ins: 'insert',
  left: 'arrowleft',
  right: 'arrowright',
  up: 'arrowup',
  down: 'arrowdown',
  plus: '+',
  minus: '-',
  comma: ',',
  period: '.',
  slash: '/',
})

const NAMED_KEYS = new Set([
  'enter', 'escape', 'space', 'tab', 'backspace', 'delete', 'insert', 'home', 'end',
  'pageup', 'pagedown', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'capslock',
  'contextmenu',
])

const chordCache = new Map()

/**
 * Normalise one key name ('Esc', ' ', 'Left', 'Z') to the form chords use.
 * @param {string} name
 * @returns {string}
 */
export function normalizeKeyName(name) {
  const lower = name === ' ' ? ' ' : String(name).trim().toLowerCase()
  return KEY_ALIASES[lower] ?? lower
}

/**
 * Parse a chord such as 'mod+shift+z'. Throws an Error that says what is wrong for
 * anything that is not a chord, so a typo in a binding is found at once.
 * @param {string} text
 * @returns {Chord}
 */
export function parseChord(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new Error(`Key chord must be a string such as "mod+z", got ${JSON.stringify(text)}.`)
  }
  const cached = chordCache.get(text)
  if (cached) return cached

  // A trailing '+' is the plus key itself: 'mod++' or just '+'.
  const source = text.trim()
  const parts = source === '+' ? ['+'] : source.endsWith('++') ? [...source.slice(0, -2).split('+'), '+'] : source.split('+')

  const chord = { key: '', mod: false, ctrl: false, meta: false, alt: false, shift: false, anyShift: false }
  for (const raw of parts) {
    const part = raw === '+' || raw === ' ' ? raw : raw.trim().toLowerCase()
    if (part === '') {
      throw new Error(`Key chord ${JSON.stringify(text)} has an empty part; write the plus key as "plus".`)
    }
    const modifier = MODIFIER_ALIASES[part]
    if (modifier) {
      chord[modifier] = true
      continue
    }
    if (chord.key !== '') {
      throw new Error(
        `Key chord ${JSON.stringify(text)} names two keys ("${chord.key}" and "${part}"); a chord is modifiers plus one key.`
      )
    }
    const key = normalizeKeyName(part)
    const known = key.length === 1 || NAMED_KEYS.has(key) || /^f([1-9]|1[0-2])$/.test(key)
    if (!known) {
      throw new Error(`Key chord ${JSON.stringify(text)}: "${part}" is not a key name this app knows.`)
    }
    chord.key = key
  }
  if (chord.key === '') {
    throw new Error(`Key chord ${JSON.stringify(text)} has modifiers but no key.`)
  }
  // '?' or '+' already say whether Shift is down on the user's layout, so do not insist.
  chord.anyShift = !chord.shift && chord.key.length === 1 && !/[a-z0-9]/.test(chord.key)
  Object.freeze(chord)
  chordCache.set(text, chord)
  return chord
}

/**
 * The key a physical key code stands for when `event.key` cannot be trusted (Option on
 * a Mac turns 'z' into 'Ω'): 'KeyZ' → 'z', 'Digit4' → '4'. Empty for other codes.
 * @param {string | undefined} code
 * @returns {string}
 */
export function keyFromCode(code) {
  if (!code) return ''
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase()
  if (/^Digit[0-9]$/.test(code)) return code.slice(5)
  return ''
}

/**
 * Does this keyboard event match the chord?
 * @param {string | Chord} chord
 * @param {KeyLike} event
 * @param {{ mac?: boolean }} [options] `mac` decides what `mod` means; default false
 * @returns {boolean}
 */
export function matchChord(chord, event, { mac = false } = {}) {
  const c = typeof chord === 'string' ? parseChord(chord) : chord
  const wantCtrl = c.ctrl || (c.mod && !mac)
  const wantMeta = c.meta || (c.mod && mac)
  if (Boolean(event.ctrlKey) !== wantCtrl) return false
  if (Boolean(event.metaKey) !== wantMeta) return false
  if (Boolean(event.altKey) !== c.alt) return false
  if (!c.anyShift && Boolean(event.shiftKey) !== c.shift) return false
  if (typeof event.key !== 'string') return false
  if (normalizeKeyName(event.key) === c.key) return true
  return keyFromCode(event.code) === c.key
}

/**
 * True for a chord that should still fire while the user is typing in a text field:
 * anything with Control or Command, plus Escape and the function keys.
 * @param {string | Chord} chord
 * @returns {boolean}
 */
export function firesWhileTyping(chord) {
  const c = typeof chord === 'string' ? parseChord(chord) : chord
  return c.mod || c.ctrl || c.meta || c.key === 'escape' || /^f\d+$/.test(c.key)
}

const KEY_LABELS = Object.freeze({
  enter: 'Enter',
  escape: 'Esc',
  space: 'Space',
  tab: 'Tab',
  backspace: 'Backspace',
  delete: 'Del',
  insert: 'Ins',
  home: 'Home',
  end: 'End',
  pageup: 'PgUp',
  pagedown: 'PgDn',
  arrowleft: '←',
  arrowright: '→',
  arrowup: '↑',
  arrowdown: '↓',
  capslock: 'Caps',
  contextmenu: 'Menu',
})

/**
 * The chord as key-cap labels, in the order a person expects.
 * formatChordParts('mod+shift+z', { mac: true }) → ['⌘', '⇧', 'Z'];
 * elsewhere → ['Ctrl', 'Shift', 'Z'].
 * @param {string | Chord} chord
 * @param {{ mac?: boolean }} [options]
 * @returns {string[]}
 */
export function formatChordParts(chord, { mac = false } = {}) {
  const c = typeof chord === 'string' ? parseChord(chord) : chord
  const parts = []
  const ctrl = c.ctrl || (c.mod && !mac)
  const meta = c.meta || (c.mod && mac)
  if (ctrl) parts.push(mac ? '⌃' : 'Ctrl')
  if (c.alt) parts.push(mac ? '⌥' : 'Alt')
  if (c.shift) parts.push(mac ? '⇧' : 'Shift')
  if (meta) parts.push(mac ? '⌘' : 'Win')
  const label = KEY_LABELS[c.key] ?? (/^f\d+$/.test(c.key) ? c.key.toUpperCase() : c.key.toUpperCase())
  parts.push(label)
  return parts
}

/**
 * The chord as one string for a tooltip: '⌘⇧Z' on a Mac, 'Ctrl+Shift+Z' elsewhere.
 * @param {string | Chord} chord
 * @param {{ mac?: boolean }} [options]
 * @returns {string}
 */
export function formatChord(chord, { mac = false } = {}) {
  return formatChordParts(chord, { mac }).join(mac ? '' : '+')
}

/**
 * Is this platform string (navigator.platform or userAgentData.platform) an Apple one?
 * @param {string | undefined | null} platform
 * @returns {boolean}
 */
export function isMacPlatform(platform) {
  return /mac|iphone|ipad|ipod/i.test(platform ?? '')
}
