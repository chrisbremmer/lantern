// The Sound tool (docs/spec/08-web.md §6): instruments, a pattern tracker, and the
// order list with the songs. Contract with the studio: docs/studio-tools.md.
//
//   mount(el, ctx) → { unmount(), activate(), deactivate(), reveal(target) }
//
// Every change to the cart goes through workspace.edit('audio', …), so the studio's
// undo and redo work; the tool redraws on the workspace's 'change' and 'load' events.
// Playback uses a private sound chip over a copy of the cart's audio bytes, played
// through web/lib/audio-out.js (see web/tools/sound/player.js). Sound starts only from
// a click or key press, and the browser may refuse it: playback then runs silently.

import { AudioOut } from '../lib/audio-out.js'
import { SoundPlayer } from './sound/player.js'
import { instrumentsView } from './sound/instruments-view.js'
import { patternsView } from './sound/patterns-view.js'
import { songsView } from './sound/songs-view.js'
import { patternLength } from './sound/audio-data.js'
import { noteNumber } from './sound/notes.js'

const PREFS_KEY = 'lantern.tool.sound'
const AREAS = ['instruments', 'patterns', 'songs']

/**
 * What the three areas share.
 * @typedef {object} SoundContext
 * @property {any} ui                       web/lib/ui.js
 * @property {any} workspace
 * @property {() => Uint8Array} audio        the cart's sound bytes (read only)
 * @property {(label: string, fn: (audio: Uint8Array) => void, opts?: { merge?: boolean }) => boolean} edit
 * @property {{ get(): any, set(changes: object): void }} prefs
 * @property {{ noteOn(note: number, instrument: number, volume?: number, opts?: { ticks?: number }): number, noteOff(token: number): void }} sound
 * @property {{ toggle(): void, contextChanged(): void }} transport
 * @property {(area: string, target?: object) => void} showArea
 */

/**
 * @param {HTMLElement} el
 * @param {{ workspace: any, runtime: any, ui: any, app: any }} ctx
 */
export function mount(el, ctx) {
  const { workspace, runtime, ui } = ctx
  const { h } = ui
  const store = ui.storage(PREFS_KEY)
  let prefs = { area: 'patterns', ...(store.get({}) ?? {}) }
  if (!AREAS.includes(prefs.area)) prefs.area = 'patterns'
  let area = prefs.area
  let active = false
  let warnedRefused = false
  let warnedSuspended = false
  const timers = new Set()

  // ── sound ──
  const player = new SoundPlayer({
    audioOut: new AudioOut(),
    onFrame: () => follow(),
    onStop: () => {
      follow()
      paintTransport()
    },
  })
  player.load(workspace.cart.audio)

  function later(fn, ms) {
    const id = setTimeout(() => {
      timers.delete(id)
      fn()
    }, ms)
    timers.add(id)
  }

  /** Bring the sound card up from a click or key press; tell the person once if it is refused. */
  function ensureSound() {
    const out = player.audioOut
    if (out) {
      out.muted = Boolean(runtime?.muted)
      if (typeof runtime?.volume === 'number') out.volume = runtime.volume
    }
    const ok = player.unlock()
    if (!ok && !warnedRefused) {
      warnedRefused = true
      ui.toast('Sound did not start: the browser refused it. Playback runs silently; the rows still light up.', 'error')
    } else if (ok && player.soundState !== 'running') {
      later(() => {
        if (player.soundState !== 'running' && !warnedSuspended && active) {
          warnedSuspended = true
          ui.toast('The browser is holding the sound back. Click Play once more to let it start.', 'info')
        }
        paintTransport()
      }, 800)
    }
    paintTransport()
  }

  // ── the context the areas share ──
  /** @type {SoundContext} */
  const S = {
    ui,
    workspace,
    audio: () => workspace.cart.audio,
    edit(label, fn, opts) {
      try {
        return workspace.edit('audio', label, (cart) => fn(cart.audio), opts)
      } catch (error) {
        console.error('Lantern sound tool:', error)
        ui.toast(`That change could not be made (${label}): ${error.message}`, 'error')
        return false
      }
    },
    prefs: {
      get: () => prefs,
      set(changes) {
        prefs = { ...prefs, ...changes }
        store.set(prefs)
      },
    },
    sound: {
      noteOn(note, instrument, volume = 15, opts) {
        ensureSound()
        const token = player.noteOn(note, instrument, volume, opts)
        paintTransport()
        return token
      },
      noteOff(token) {
        player.noteOff(token)
      },
    },
    transport: {
      toggle: () => (player.mode !== null ? stop() : play()),
      contextChanged: () => paintTransport(),
    },
    showArea: (id, target) => showArea(id, target, true),
  }

  const views = {
    instruments: instrumentsView(S),
    patterns: patternsView(S),
    songs: songsView(S),
  }

  // ── the bar: areas on the left, transport on the right ──
  const areaTabs = ui.tabs({
    label: 'Sound editor areas',
    size: 'sm',
    active: area,
    items: [
      { id: 'instruments', label: 'Instruments', icon: 'wave-triangle' },
      { id: 'patterns', label: 'Patterns', icon: 'grid' },
      { id: 'songs', label: 'Songs', icon: 'loop' },
    ],
    onChange: (id) => showArea(id, undefined, false),
  })
  areaTabs.el.classList.add('sound-tabs')

  const playButton = ui.button({ label: 'Play', icon: 'play', kind: 'primary', size: 'sm', onClick: () => play() })
  playButton.dataset.action = 'sound-play'
  const stopButton = ui.button({ label: 'Stop', icon: 'stop', size: 'sm', onClick: () => stop() })
  stopButton.dataset.action = 'sound-stop'
  let looping = prefs.loop !== false
  const loopButton = ui.iconButton({
    icon: 'loop',
    label: 'Loop the pattern',
    size: 'sm',
    pressed: looping,
    onClick: () => {
      looping = !looping
      ui.setPressed(loopButton, looping)
      S.prefs.set({ loop: looping })
      if (player.mode === 'pattern') player.loop = looping
    },
  })
  loopButton.dataset.action = 'sound-loop'
  const meter = ui.meter({ label: 'Level', max: 1, segments: 12, format: (v) => `${Math.round(v * 100)}%`, hideLabel: true, showValue: false })
  meter.el.classList.add('sound-level')
  const lamp = h('span.sound-lamp', { role: 'status' })
  const where = h('span.sound-where.lt-mono', { 'aria-live': 'off' })

  const bar = ui.toolbar(
    { label: 'Sound', class: 'sound-bar', wrap: true, strip: true },
    areaTabs.el,
    ui.spacer(),
    where,
    meter.el,
    lamp,
    loopButton,
    stopButton,
    playButton
  )

  const areas = h('div.sound-areas', null, views.instruments.el, views.patterns.el, views.songs.el)
  const root = h('div.sound', { dataset: { area, playing: '' } }, bar, areas)
  el.append(root)
  // For run-scripts and the curious: the private player, read-only use.
  Object.defineProperty(root, 'soundPlayer', { value: player, enumerable: false })

  // ── playback ──
  function play() {
    ensureSound()
    const audio = workspace.cart.audio
    player.load(audio)
    if (area === 'instruments') {
      const inst = views.instruments.selected
      player.noteOn(noteNumber(4, 0), inst, prefs.auditionVolume ?? 15, { ticks: 60 })
    } else if (area === 'patterns') {
      const p = views.patterns.pattern
      if (patternLength(audio, p) === 0) {
        ui.toast(`Pattern ${p} is empty: enter some notes first.`, 'info')
      } else {
        player.playPattern(p, { loop: looping })
      }
    } else {
      const s = views.songs.song
      if (!player.playSong(s)) ui.toast(`Song ${s} has no pattern on its start row, so there is nothing to play.`, 'info')
    }
    paintTransport()
    follow()
  }

  function stop() {
    player.stop()
    paintTransport()
    follow()
  }

  function paintTransport() {
    const mode = player.mode
    root.dataset.playing = mode ?? ''
    const what = area === 'instruments' ? `Try instrument ${views.instruments.selected.toString(16).toUpperCase()}` : area === 'patterns' ? `Play pattern ${String(views.patterns.pattern).padStart(2, '0')}` : `Play song ${views.songs.song}`
    const label = playButton.querySelector('.lt-btn__label')
    if (label) label.textContent = what
    else playButton.setAttribute('aria-label', what)
    stopButton.disabled = !player.running && mode === null
    loopButton.hidden = area !== 'patterns'
    const state = player.soundState
    const muted = Boolean(runtime?.muted)
    lamp.dataset.state = muted ? 'muted' : state === 'running' ? 'on' : state === 'none' ? 'idle' : 'off'
    lamp.textContent = muted ? 'Muted' : state === 'running' ? 'Sound on' : state === 'none' ? 'Sound off' : state === 'failed' ? 'No sound' : 'Sound waiting'
    lamp.title = muted ? 'The preview is muted: unmute it to hear the sound tool.' : state === 'failed' ? 'The browser refused to start sound.' : state === 'running' ? 'Sound output is on: what you play is heard through the speakers.' : 'Sound starts the first time you play something.'
  }

  /** Move the row cursors to what can be heard now. */
  function follow() {
    const pos = player.running || player.mode !== null ? player.audible() : null
    meter.set(player.running ? player.peak : 0)
    views.patterns.showPosition(pos)
    views.songs.showPosition(pos)
    if (pos && pos.mode) {
      const ch = pos.channels[0]
      where.textContent = pos.mode === 'song' ? `row ${String(pos.orderRow).padStart(2, '0')}` : ch.pattern !== 255 ? `${String(ch.pattern).padStart(2, '0')}:${String(ch.row).padStart(2, '0')}` : ''
      root.dataset.position = pos.mode === 'song' ? `song ${pos.orderRow}` : `pattern ${ch.pattern} ${ch.row}`
    } else {
      where.textContent = ''
      root.dataset.position = ''
    }
    root.dataset.playing = player.mode ?? ''
  }

  // ── areas ──
  function showArea(id, target, focus) {
    if (!AREAS.includes(id)) return
    if (id !== area) views[area].releaseKeys?.()
    area = id
    S.prefs.set({ area: id })
    areaTabs.setActive(id)
    root.dataset.area = id
    for (const name of AREAS) views[name].el.hidden = name !== id
    const view = views[id]
    view.render()
    if (target) {
      if (id === 'instruments' && Number.isInteger(target.instrument)) view.select(target.instrument)
      else if (id === 'patterns') view.reveal(target)
      else if (id === 'songs') view.reveal(target)
    }
    if (focus) view.focus()
    paintTransport()
  }

  // ── workspace ──
  const onChange = (event) => {
    if (event.detail?.section !== 'audio') return
    player.load(workspace.cart.audio)
    for (const name of AREAS) {
      if (name === area && active) views[name].render()
    }
    paintTransport()
  }
  const onLoad = () => {
    player.stop()
    player.load(workspace.cart.audio)
    for (const name of AREAS) views[name].reset()
    S.prefs.set({ instrument: 0, pattern: 0, song: 0 })
    if (active) views[area].render()
    paintTransport()
  }
  workspace.addEventListener('change', onChange)
  workspace.addEventListener('load', onLoad)
  const onRuntimeState = () => paintTransport()
  runtime?.addEventListener?.('state', onRuntimeState)

  // Canvases follow the size of the tool.
  let resizeFrame = 0
  const resize = new ResizeObserver(() => {
    if (resizeFrame || !active || area !== 'instruments') return
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0
      views.instruments.render()
    })
  })
  resize.observe(root)

  for (const name of AREAS) views[name].el.hidden = name !== area
  paintTransport()

  return {
    activate() {
      active = true
      views[area].render()
      paintTransport()
    },
    deactivate() {
      active = false
      for (const name of AREAS) views[name].releaseKeys?.()
      player.stop()
      paintTransport()
    },
    reveal(target = {}) {
      const t = target ?? {}
      if (Number.isInteger(t.instrument)) showArea('instruments', t, true)
      else if (Number.isInteger(t.pattern) || Number.isInteger(t.row)) showArea('patterns', t, true)
      else if (Number.isInteger(t.song)) showArea('songs', t, true)
      else showArea(area, undefined, true)
    },
    unmount() {
      active = false
      workspace.removeEventListener('change', onChange)
      workspace.removeEventListener('load', onLoad)
      runtime?.removeEventListener?.('state', onRuntimeState)
      resize.disconnect()
      if (resizeFrame) cancelAnimationFrame(resizeFrame)
      for (const id of timers) clearTimeout(id)
      timers.clear()
      for (const name of AREAS) views[name].releaseKeys?.()
      player.destroy()
      root.remove()
    },
    /** For run-scripts: the private player (state only; drive the tool through its UI). */
    get player() {
      return player
    },
  }
}
