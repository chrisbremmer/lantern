// The on-screen piano of the instrument editor: two octaves of keys you can press with
// the mouse or a finger, each labelled with the computer key that plays it. For the
// keyboard the piano is one Tab stop: the arrow keys move along the keys in pitch
// order (Home / End to the ends) and Enter or Space plays the focused key.

import { h } from '../../lib/ui.js'
import { BLACK_KEYS, noteName, noteNumber } from './notes.js'

const BOTTOM_ROW = ['Z', 'S', 'X', 'D', 'C', 'V', 'G', 'B', 'H', 'N', 'J', 'M']
const TOP_ROW = ['Q', '2', 'W', '3', 'E', 'R', '5', 'T', '6', 'Y', '7', 'U']

/**
 * @param {object} o
 * @param {number} o.octave  the first octave shown (the computer keyboard's bottom row)
 * @param {(note: number) => any} o.onDown   returns a token passed to onUp
 * @param {(token: any) => void} o.onUp
 * @returns {{ el: HTMLElement, setOctave(octave: number): void, setDown(note: number, down: boolean): void, releaseAll(): void }}
 */
export function piano({ octave, onDown, onUp }) {
  const el = h('div.sound-piano', { role: 'group', 'aria-label': 'Audition keyboard' })
  /** @type {Map<number, HTMLElement>} */
  const keysByNote = new Map()
  /** @type {Map<number, any>} pointerId → token */
  const held = new Map()
  /** @type {HTMLElement[]} the playable keys in pitch order */
  let ordered = []
  /** Semitone (0–23) of the key that takes the Tab stop. */
  let rover = 0

  const setRover = (i, focus) => {
    if (ordered.length === 0) return
    const index = Math.max(0, Math.min(ordered.length - 1, i))
    ordered.forEach((key, k) => (key.tabIndex = k === index ? 0 : -1))
    rover = Number(ordered[index].dataset.semis)
    if (focus) ordered[index].focus({ preventScroll: false })
  }

  const build = (first) => {
    el.textContent = ''
    keysByNote.clear()
    ordered = []
    const whites = h('div.sound-piano__whites')
    const blacks = h('div.sound-piano__blacks', { 'aria-hidden': 'false' })
    let whiteIndex = 0
    for (let semis = 0; semis < 24; semis++) {
      const oct = first + Math.floor(semis / 12)
      const s = semis % 12
      const note = noteNumber(oct, s)
      const label = (semis < 12 ? BOTTOM_ROW : TOP_ROW)[s]
      const black = BLACK_KEYS[s]
      const key = h(
        'button.sound-key',
        {
          type: 'button',
          class: [black ? 'sound-key--black' : 'sound-key--white'],
          disabled: note === 0,
          dataset: { note, semis },
          'aria-label': note ? `${noteName(note)}, computer key ${label}` : 'No note',
          style: black ? { '--at': String(whiteIndex) } : undefined,
        },
        h('span.sound-key__label', { 'aria-hidden': 'true' }, label),
        s === 0 && !black ? h('span.sound-key__name', { 'aria-hidden': 'true' }, note ? noteName(note) : '') : null
      )
      if (note) {
        keysByNote.set(note, key)
        ordered.push(key)
      }
      if (black) blacks.append(key)
      else {
        whites.append(key)
        whiteIndex++
      }
    }
    el.style.setProperty('--whites', String(whiteIndex))
    el.append(whites, blacks)
    const keep = ordered.findIndex((key) => Number(key.dataset.semis) >= rover)
    setRover(keep < 0 ? ordered.length - 1 : keep, false)
  }

  const press = (event) => {
    const key = event.target instanceof Element ? event.target.closest('.sound-key') : null
    if (!key || key.disabled || event.button !== 0) return
    event.preventDefault()
    key.focus({ preventScroll: true })
    try {
      key.setPointerCapture(event.pointerId)
    } catch {
      // Synthetic events have no capture; the up still arrives.
    }
    setRover(ordered.indexOf(key), false)
    const note = Number(key.dataset.note)
    held.set(event.pointerId, { token: onDown(note), note })
    key.classList.add('is-down')
  }
  const release = (event) => {
    const entry = held.get(event.pointerId)
    if (!entry) return
    held.delete(event.pointerId)
    keysByNote.get(entry.note)?.classList.remove('is-down')
    onUp(entry.token)
  }
  const MOVES = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: -1, ArrowUp: 1 }
  // Enter or Space on a focused key plays a short note; arrows move between keys.
  const keyPress = (event) => {
    const key = event.target instanceof Element ? event.target.closest('.sound-key') : null
    if (key && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const at = ordered.indexOf(key)
      const to = event.key in MOVES ? at + MOVES[event.key] : event.key === 'Home' ? 0 : event.key === 'End' ? ordered.length - 1 : null
      if (to !== null) {
        event.preventDefault()
        event.stopPropagation()
        setRover(to, true)
        return
      }
    }
    if (event.key !== 'Enter' && event.key !== ' ') return
    if (!key || event.repeat) return
    event.preventDefault()
    event.stopPropagation()
    const note = Number(key.dataset.note)
    const token = onDown(note)
    key.classList.add('is-down')
    const up = () => {
      key.removeEventListener('keyup', up)
      key.removeEventListener('blur', up)
      key.classList.remove('is-down')
      onUp(token)
    }
    key.addEventListener('keyup', up)
    key.addEventListener('blur', up)
  }

  el.addEventListener('pointerdown', press)
  el.addEventListener('pointerup', release)
  el.addEventListener('pointercancel', release)
  el.addEventListener('keydown', keyPress)
  // A click from the keyboard arrives as Enter/Space; from a pointer it is already played.
  el.addEventListener('click', (event) => event.preventDefault())

  build(octave)

  return {
    el,
    setOctave(next) {
      if (next === octave) return
      octave = next
      this.releaseAll()
      build(octave)
    },
    setDown(note, down) {
      keysByNote.get(note)?.classList.toggle('is-down', down)
    },
    releaseAll() {
      for (const [id, entry] of held) {
        held.delete(id)
        onUp(entry.token)
      }
      for (const key of keysByNote.values()) key.classList.remove('is-down')
    },
  }
}
