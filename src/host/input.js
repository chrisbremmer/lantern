// Input scripts: a tiny text format that says which buttons are held on which tick.
// See docs/spec/07-interfaces.md §8.
//
//   0:- 30:RIGHT 90:RIGHT+A 96:RIGHT 200:-
//
// Each token is `tick:BUTTONS`. It sets what is held from that tick (0-based) until the
// next token. BUTTONS is `-` for nothing, or names joined with `+`. A name prefixed
// with `2.` is a button on pad 2. Lines starting with `#` are comments.

import { BUTTON } from '../spec/memory.js'

/** Button names in bit order (bit 0 first). */
export const BUTTON_NAMES = Object.freeze(
  Object.entries(BUTTON)
    .sort((a, b) => a[1] - b[1])
    .map(([name]) => name)
)

/**
 * @typedef {(tick: number) => [number, number]} InputFn
 *   Given a 0-based tick number, the button bit masks for pad 1 and pad 2.
 */

/**
 * Parse an input script.
 *
 * Throws an Error whose message names the line, the token and the fix for anything
 * it does not understand. The returned function also carries `segments`, the parsed
 * `{ tick, pads: [b0, b1] }` list, and `lastTick`, the tick of the last token (−1 for
 * an empty script).
 *
 * @param {string} text
 * @returns {InputFn & { segments: { tick: number, pads: [number, number] }[], lastTick: number }}
 */
export function parseInputScript(text) {
  if (typeof text !== 'string') {
    throw new TypeError(`input script: expected a string, got ${text === null ? 'null' : typeof text}`)
  }
  /** @type {{ tick: number, pads: [number, number] }[]} */
  const segments = []
  // 07-interfaces §8: "whitespace-separated tokens … Lines starting with `#` are
  // comments." A lone CR ends a line too (as CR LF and LF do), so that a script saved
  // with old-style line ends is not swallowed whole by a comment on its first line.
  const lines = text.split(/\r\n|\r|\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (line === '' || line.startsWith('#')) continue
    for (const token of line.split(/\s+/)) {
      const where = `input script line ${i + 1}, token "${token}"`
      const segment = parseToken(token, where)
      const previous = segments[segments.length - 1]
      if (previous && segment.tick <= previous.tick) {
        const problem =
          segment.tick === previous.tick
            ? `tick ${segment.tick} is given twice`
            : `tick ${segment.tick} comes after tick ${previous.tick}`
        throw new Error(
          `${where}: ${problem}. Ticks must increase from one token to the next; ` +
            `to hold several buttons at once join them with "+", for example ${segment.tick}:RIGHT+A.`
        )
      }
      segments.push(segment)
    }
  }

  let cursor = 0 // index of the segment that answered the previous call
  const fn = (tick) => {
    if (segments.length === 0 || tick < segments[0].tick) return [0, 0]
    // Callers nearly always ask for consecutive ticks, so look near the last answer first.
    if (segments[cursor].tick > tick) cursor = 0
    while (cursor + 1 < segments.length && segments[cursor + 1].tick <= tick) cursor++
    const pads = segments[cursor].pads
    return [pads[0], pads[1]]
  }
  fn.segments = segments
  fn.lastTick = segments.length ? segments[segments.length - 1].tick : -1
  return fn
}

/**
 * @param {string} token
 * @param {string} where prefix for error messages
 * @returns {{ tick: number, pads: [number, number] }}
 */
function parseToken(token, where) {
  const colon = token.indexOf(':')
  if (colon < 0) {
    throw new Error(
      `${where}: expected tick:BUTTONS, for example 30:RIGHT+A or 30:- (no ":" found). ` +
        `Do not put spaces inside a token.`
    )
  }
  const tickText = token.slice(0, colon)
  const buttonsText = token.slice(colon + 1)
  if (!/^\d+$/.test(tickText)) {
    throw new Error(
      `${where}: "${tickText}" is not a tick number. ` +
        `The part before ":" must be a whole number, 0 or more (ticks are 1/60 s, starting at 0).`
    )
  }
  const tick = Number(tickText)
  if (!Number.isSafeInteger(tick)) {
    throw new Error(`${where}: tick ${tickText} is too large.`)
  }
  if (buttonsText === '') {
    throw new Error(`${where}: nothing after ":". Write ${tick}:- to release every button.`)
  }
  /** @type {[number, number]} */
  const pads = [0, 0]
  if (buttonsText === '-') return { tick, pads }
  for (const part of buttonsText.split('+')) {
    if (part === '') {
      throw new Error(`${where}: stray "+". Join button names with single "+" signs, for example ${tick}:RIGHT+A.`)
    }
    if (part === '-') {
      throw new Error(`${where}: "-" means no buttons and cannot be combined with button names.`)
    }
    let pad = 0
    let name = part
    const dot = part.indexOf('.')
    if (dot >= 0) {
      const padText = part.slice(0, dot)
      name = part.slice(dot + 1)
      if (padText !== '1' && padText !== '2') {
        throw new Error(
          `${where}: unknown pad "${padText}" in "${part}". ` +
            `Use a plain name for pad 1 and the prefix "2." for pad 2, for example 2.LEFT.`
        )
      }
      pad = Number(padText) - 1
    }
    const bit = BUTTON[name.toUpperCase()]
    if (bit === undefined) {
      const guess = closestButton(name)
      throw new Error(
        `${where}: unknown button "${name}".` +
          (guess ? ` Did you mean ${guess}?` : '') +
          ` The buttons are ${BUTTON_NAMES.join(' ')}.`
      )
    }
    pads[pad] |= 1 << bit
  }
  return { tick, pads }
}

/** The button name within two edits of `name`, if there is exactly one best match. */
function closestButton(name) {
  const upper = name.toUpperCase()
  let best = null
  let bestDistance = 3
  for (const candidate of BUTTON_NAMES) {
    const d = editDistance(upper, candidate)
    if (d < bestDistance) {
      best = candidate
      bestDistance = d
    } else if (d === bestDistance) {
      best = null
    }
  }
  return best
}

/** Levenshtein distance between two short strings. */
export function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    row = next
  }
  return row[b.length]
}

/**
 * Write button masks the way an input script spells them: `-`, `RIGHT+A`, `A+2.LEFT`.
 * @param {number} buttons0 pad 1 bit mask
 * @param {number} [buttons1] pad 2 bit mask
 * @returns {string}
 */
export function formatButtons(buttons0, buttons1 = 0) {
  const names = []
  for (let bit = 0; bit < BUTTON_NAMES.length; bit++) {
    if (buttons0 & (1 << bit)) names.push(BUTTON_NAMES[bit])
  }
  for (let bit = 0; bit < BUTTON_NAMES.length; bit++) {
    if (buttons1 & (1 << bit)) names.push('2.' + BUTTON_NAMES[bit])
  }
  return names.length ? names.join('+') : '-'
}
