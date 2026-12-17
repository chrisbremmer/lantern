// The Instruments area: the 16 instruments in a list, and the one selected: waveform,
// envelope (sliders and the curve), vibrato and sweep, and a keyboard to try it.

import { h } from '../../lib/ui.js'
import { readInstrument, instrumentUsed, setInstrumentField, copyInstrument, INSTRUMENT_COUNT, WAVES } from './audio-data.js'
import { drawEnvelope, drawWave } from './draw.js'
import { ticksText } from './envelope.js'
import { PIANO_KEYS, noteNumber, OCTAVE_MIN, OCTAVE_MAX } from './notes.js'
import { piano as makePiano } from './piano.js'

const hex = (n) => n.toString(16).toUpperCase()

/** One line summing up an instrument for the list. */
function summary(inst) {
  return `A${inst.attack} D${inst.decay} S${inst.sustain} R${inst.release}`
}

/**
 * @param {import('../sound.js').SoundContext} S
 */
export function instrumentsView(S) {
  const { ui } = S
  let selected = S.prefs.get().instrument ?? 0
  let stale = true

  // ── the list ──
  const items = []
  const list = h('div.lt-list.sound-inst-list', { role: 'listbox', 'aria-label': 'Instruments', tabIndex: 0 })
  for (let n = 0; n < INSTRUMENT_COUNT; n++) {
    const wave = ui.icon('wave-square', { scale: 1 })
    const name = h('span.sound-inst-list__name', null, `Instrument ${hex(n)}`)
    const sub = h('span.sound-inst-list__sub.lt-dim')
    const item = h(
      'div.lt-list__item.sound-inst-list__item',
      { role: 'option', id: `sound-inst-${n}`, dataset: { instrument: n }, onClick: () => select(n, true) },
      h('span.sound-inst-list__num.lt-mono', null, hex(n)),
      wave,
      h('span.sound-inst-list__text', null, name, sub)
    )
    items.push({ item, wave, sub })
    list.append(item)
  }
  list.addEventListener('keydown', (event) => {
    let next = null
    if (event.key === 'ArrowDown') next = Math.min(INSTRUMENT_COUNT - 1, selected + 1)
    else if (event.key === 'ArrowUp') next = Math.max(0, selected - 1)
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = INSTRUMENT_COUNT - 1
    if (next === null) return
    event.preventDefault()
    select(next, false)
  })

  // ── the editor ──
  const which = ui.stepper({ label: 'Instrument', min: 0, max: INSTRUMENT_COUNT - 1, value: selected, inline: true, format: hex, parse: (t) => parseInt(t, 16), onChange: (v) => select(v, false) })
  which.el.classList.add('sound-which')
  const waveCanvas = h('canvas.sound-wave', { 'aria-hidden': 'true' })
  const waveName = h('span.sound-caption.lt-dim')
  const wavePicker = ui.segmented({
    label: 'Waveform',
    hideLabel: true,
    size: 'sm',
    items: WAVES.map((w) => ({ id: String(w.id), label: w.id < 2 ? w.name.replace('Pulse ', '') : w.name, icon: w.icon })),
    value: '2',
    onChange: (id) => setField('wave', Number(id), 'Change waveform', false),
  })

  const sliders = {}
  // Read-outs are monospace: pad each group's to one width so the slider tracks line up.
  const slider = (key, label, min, max, format, width) => {
    const s = ui.slider({
      label,
      min,
      max,
      value: 0,
      format: (v) => format(v).padStart(width, '\u00a0'),
      onInput: (v) => setField(key, v, `Set ${label.toLowerCase()}`, true),
      onChange: () => S.workspace.breakMerge(),
    })
    s.el.classList.add('sound-slider')
    s.el.dataset.field = key
    sliders[key] = s
    return s.el
  }
  const level = (v) => `${v} of 15`
  const signed = (v) => (v === 0 ? 'off' : `${v > 0 ? '+' : ''}${v} /16 st`)

  const envCanvas = h('canvas.sound-env', { 'aria-hidden': 'true' })
  const envCaption = h('span.sound-caption.lt-dim')

  const octave = ui.stepper({
    label: 'Octave',
    min: OCTAVE_MIN,
    max: OCTAVE_MAX - 1,
    value: Math.min(OCTAVE_MAX - 1, S.prefs.get().octave ?? 4),
    inline: true,
    onChange: (v) => {
      S.prefs.set({ octave: v })
      keyboard.setOctave(v)
    },
  })
  const volume = ui.stepper({
    label: 'Volume',
    min: 0,
    max: 15,
    value: S.prefs.get().auditionVolume ?? 15,
    inline: true,
    format: hex,
    parse: (t) => parseInt(t, 16),
    onChange: (v) => S.prefs.set({ auditionVolume: v }),
  })

  /** Computer keys held down: code → audition token. */
  const heldKeys = new Map()
  const keyboard = makePiano({
    octave: octave.value,
    onDown: (note) => S.sound.noteOn(note, selected, volume.value),
    onUp: (token) => S.sound.noteOff(token),
  })

  const copyFrom = ui.select({
    label: 'Copy from',
    hideLabel: true,
    options: [{ value: -1, label: 'Copy from…' }, ...Array.from({ length: INSTRUMENT_COUNT }, (_, n) => ({ value: n, label: `Instrument ${hex(n)}` }))],
    value: -1,
    onChange: (from) => {
      copyFrom.set(-1)
      if (from < 0 || from === selected) return
      S.edit(`Copy instrument ${hex(from)} to ${hex(selected)}`, (audio) => copyInstrument(audio, from, selected))
    },
  })
  copyFrom.el.classList.add('sound-copy-from')

  const tryButton = ui.button({
    label: 'Try C-4',
    icon: 'play',
    size: 'sm',
    title: 'Play the instrument for one second',
    onClick: () => S.sound.noteOn(noteNumber(4, 0), selected, volume.value, { ticks: 60 }),
  })

  const editor = h(
    'div.sound-inst-editor',
    null,
    h('div.sound-inst-head', null, which.el, ui.spacer(), tryButton, copyFrom.el),
    h(
      'section.sound-group',
      { 'aria-label': 'Waveform' },
      h('div.sound-group__label', null, 'Waveform'),
      h('div.sound-wave-row', null, wavePicker.el, h('div.sound-figure', null, waveCanvas, waveName))
    ),
    h(
      'section.sound-group',
      { 'aria-label': 'Envelope' },
      h('div.sound-group__label', null, 'Envelope'),
      h(
        'div.sound-env-row',
        null,
        h(
          'div.sound-sliders',
          null,
          slider('attack', 'Attack', 0, 255, ticksText, 18),
          slider('decay', 'Decay', 0, 255, ticksText, 18),
          slider('sustain', 'Sustain', 0, 15, level, 18),
          slider('release', 'Release', 0, 255, ticksText, 18)
        ),
        h('div.sound-figure.sound-figure--env', null, envCanvas, envCaption)
      )
    ),
    h(
      'section.sound-group',
      { 'aria-label': 'Pitch' },
      h('div.sound-group__label', null, 'Pitch'),
      h(
        'div.sound-sliders.sound-sliders--three',
        null,
        slider('vibrato', 'Vibrato depth', 0, 255, (v) => (v === 0 ? 'off' : `${v} /16 st`), 11),
        slider('vibspeed', 'Vibrato speed', 0, 255, String, 11),
        slider('sweep', 'Sweep', -128, 127, signed, 11)
      )
    ),
    h(
      'section.sound-group',
      { 'aria-label': 'Try it' },
      h('div.sound-group__label', null, 'Try it', h('span.lt-dim.sound-hint', null, ' — click the keys, or play Z S X … and Q 2 W … on your keyboard')),
      h('div.lt-row.lt-row--wrap', null, octave.el, volume.el),
      keyboard.el
    )
  )

  const el = h(
    'div.sound-area.sound-instruments',
    { dataset: { area: 'instruments' } },
    h('div.sound-side', null, h('div.sound-side__title', null, 'Instruments'), ui.scrollArea({ class: 'sound-side__scroll' }, list)),
    ui.scrollArea({ class: 'sound-main', label: 'Instrument editor' }, editor)
  )

  // Computer keys play the selected instrument while focus is in this area.
  const onKeyDown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || ui.isTypingTarget(event.target)) return
    const semis = PIANO_KEYS[event.code]
    if (semis === undefined) return
    event.preventDefault()
    if (event.repeat || heldKeys.has(event.code)) return
    const note = noteNumber(octave.value + Math.floor(semis / 12), semis % 12)
    if (!note) return
    heldKeys.set(event.code, { token: S.sound.noteOn(note, selected, volume.value), note })
    keyboard.setDown(note, true)
  }
  const onKeyUp = (event) => {
    const entry = heldKeys.get(event.code)
    if (!entry) return
    heldKeys.delete(event.code)
    keyboard.setDown(entry.note, false)
    S.sound.noteOff(entry.token)
  }
  const releaseKeys = () => {
    for (const entry of heldKeys.values()) {
      keyboard.setDown(entry.note, false)
      S.sound.noteOff(entry.token)
    }
    heldKeys.clear()
    keyboard.releaseAll()
  }
  el.addEventListener('keydown', onKeyDown)
  el.addEventListener('keyup', onKeyUp)
  el.addEventListener('focusout', (event) => {
    if (!el.contains(/** @type {Node} */ (event.relatedTarget))) releaseKeys()
  })

  function setField(key, value, label, merge) {
    S.edit(`${label} of instrument ${hex(selected)}`, (audio) => setInstrumentField(audio, selected, key, value), { merge })
  }

  function select(n, focusList) {
    selected = n
    S.prefs.set({ instrument: n })
    render()
    if (focusList) list.focus({ preventScroll: true })
    items[n].item.scrollIntoView({ block: 'nearest' })
  }

  function render() {
    if (el.hidden || !el.isConnected) {
      stale = true
      return
    }
    stale = false
    const shared = S.prefs.get()
    if (Number.isInteger(shared.instrument) && shared.instrument !== selected) selected = shared.instrument
    if (Number.isInteger(shared.octave) && shared.octave <= OCTAVE_MAX - 1 && shared.octave !== octave.value) {
      octave.set(shared.octave)
      keyboard.setOctave(shared.octave)
    }
    const audio = S.audio()
    for (let n = 0; n < INSTRUMENT_COUNT; n++) {
      const inst = readInstrument(audio, n)
      const used = instrumentUsed(audio, n)
      const row = items[n]
      row.item.setAttribute('aria-selected', String(n === selected))
      row.item.classList.toggle('is-unused', !used)
      row.sub.textContent = used ? `${WAVES[inst.wave]?.short ?? '?'} · ${summary(inst)}` : 'empty'
      const icon = ui.icon(WAVES[inst.wave]?.icon ?? 'wave-square', { scale: 1 })
      row.wave.replaceWith(icon)
      row.wave = icon
    }
    list.setAttribute('aria-activedescendant', `sound-inst-${selected}`)
    const inst = readInstrument(audio, selected)
    which.set(selected)
    wavePicker.set(String(inst.wave))
    for (const key of Object.keys(sliders)) sliders[key].set(inst[key])
    waveName.textContent = WAVES[inst.wave]?.name ?? `wave ${inst.wave}`
    drawWave(waveCanvas, inst.wave)
    const shown = drawEnvelope(envCanvas, inst)
    envCaption.textContent = `Held ${ticksText(shown.hold)}, then released; ${ticksText(shown.total)} in all`
  }

  return {
    el,
    name: 'instruments',
    render,
    /** Draw again if something changed while hidden, or the size changed. */
    refresh() {
      render()
    },
    get stale() {
      return stale
    },
    get selected() {
      return selected
    },
    select(n) {
      if (n >= 0 && n < INSTRUMENT_COUNT) select(n, false)
    },
    focus() {
      list.focus({ preventScroll: true })
    },
    releaseKeys,
    reset() {
      releaseKeys()
      selected = 0
    },
  }
}
