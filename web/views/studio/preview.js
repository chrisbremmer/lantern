// The studio's preview console: the screen with its glow, Run / Stop / Reset, the
// build status line with the list of problems, a fault report, and the CPU and memory
// meters (docs/spec/08-web.md §6, "Studio").
//
// The preview owns the studio's ConsoleRuntime, the one every tool receives as
// `ctx.runtime`. It follows the workspace by itself: a little while after the cart
// stops changing it is built again, so the status line and the memory meters are never
// about an old cart. Running is always explicit (the Run button, mod+Enter, or a tool
// calling `ctx.app.run()`).

import { ConsoleRuntime } from '../../lib/runtime.js'
import { slugify } from '../../lib/router.js'
import { summarizeBuild, memoryUsage, describeFault, stateLabel, formatBytes, formatShare, fitPreview, CODE_LIMIT, RAM_LIMIT } from './status.js'
import { displayTitle } from './meta.js'

/** How long after the last change the cart is built again, in ms. */
const REBUILD_DELAY_MS = 350

/** The CPU meter is refreshed once per this many frames. */
const METER_EVERY_FRAMES = 6

/** Room left around the screen for the light it throws, in CSS pixels. */
const STAGE_PAD = 24

/** Height kept for the controls above the screen and the read-outs below it. */
const RESERVED_HEIGHT = 300

/**
 * @param {object} o
 * @param {typeof import('../../lib/ui.js')} o.ui
 * @param {import('../../lib/workspace.js').Workspace} o.workspace
 * @param {(target: import('./status.js').RevealTarget) => void} o.onReveal  a problem or the
 *   fault line was clicked
 * @returns {{ el: HTMLElement, runtime: ConsoleRuntime, run(options?: { focus?: boolean, quiet?: boolean }): boolean,
 *             stop(): void, reset(): boolean, focusScreen(): void, destroy(): void }}
 */
export function createPreview({ ui, workspace, onReveal }) {
  const { h } = ui
  const prefs = ui.storage('lantern.studio.preview')

  // ── the screen ────────────────────────────────────────────────────────────────
  const screen = ui.screenFrame({ label: 'Preview screen', max: 6 })
  screen.canvas.classList.add('studio-preview__canvas')
  const runtime = new ConsoleRuntime({ canvas: screen.canvas })
  runtime.muted = prefs.get({})?.muted === true

  const hint = h('div.studio-preview__hint', { 'aria-hidden': 'true' }, ui.pixelText('PRESS RUN', { scale: 2, color: 'lavender', decorative: true }))
  const stage = h('div.studio-preview__stage', null, screen.el, hint)

  // ── controls ──────────────────────────────────────────────────────────────────
  const runButton = ui.button({ label: 'Run', icon: 'play', kind: 'primary', shortcut: 'mod+enter', title: 'Build the cart and run it from the start', onClick: () => run({ focus: true }) })
  runButton.dataset.action = 'run'
  const stopButton = ui.iconButton({ icon: 'stop', label: 'Stop', kind: 'default', onClick: () => stop() })
  stopButton.dataset.action = 'stop'
  const resetButton = ui.iconButton({ icon: 'reset', label: 'Reset: start the running cart again', kind: 'default', onClick: () => reset() })
  resetButton.dataset.action = 'reset'
  const muteButton = ui.iconButton({
    icon: 'mute',
    label: 'Mute the preview',
    pressed: runtime.muted,
    onClick: () => {
      runtime.muted = !runtime.muted
      ui.setPressed(muteButton, runtime.muted)
      prefs.set({ muted: runtime.muted })
    },
  })
  muteButton.dataset.action = 'mute'

  const lampText = h('span.studio-lamp__text', null, 'Off')
  const lamp = h('div.studio-lamp', { role: 'status', dataset: { state: 'off' } }, h('i.studio-lamp__light', { 'aria-hidden': 'true' }), lampText)
  const controls = ui.toolbar({ label: 'Preview console', strip: true, class: 'studio-preview__controls' }, runButton, stopButton, resetButton, ui.spacer(), lamp, muteButton)

  // ── read-outs ─────────────────────────────────────────────────────────────────
  const statusIcon = h('span.studio-status__icon', { 'aria-hidden': 'true' })
  const statusText = h('span.studio-status__text', null, 'Not built yet')
  const status = h('div.studio-status', { role: 'status', dataset: { kind: 'none' } }, statusIcon, statusText)
  const note = h('p.studio-status__note', { hidden: true })

  const faultBox = h('div.studio-fault', { hidden: true, role: 'alert' })
  const problemList = h('ul.studio-problems', { 'aria-label': 'Problems' })
  const problemScroll = ui.scrollArea({ class: 'studio-problems__scroll' }, problemList)

  const cpu = ui.meter({ label: 'CPU', max: 500000, segments: 20, format: formatShare, class: 'studio-meter' })
  const code = ui.meter({ label: 'ROM', max: CODE_LIMIT, segments: 20, format: (v) => formatBytes(v, { compact: true }), class: 'studio-meter' })
  const ram = ui.meter({ label: 'RAM', max: RAM_LIMIT, segments: 20, format: (v) => formatBytes(v, { compact: true }), class: 'studio-meter' })
  cpu.el.dataset.meter = 'cpu'
  code.el.dataset.meter = 'rom'
  ram.el.dataset.meter = 'ram'
  ui.tooltip(cpu.el, 'The busiest tick of the last half second, out of 500,000 cycles')
  ui.tooltip(code.el, 'Bytecode the cart’s code builds to, out of 64 KB')
  ui.tooltip(ram.el, 'Program memory the cart’s variables and strings take, out of 32 KB')
  const meters = h('div.studio-meters', null, cpu.el, code.el, ram.el)

  const readout = h('div.studio-preview__readout', null, status, note, faultBox, problemScroll, meters)
  const el = h('section.studio-preview', { 'aria-label': 'Preview console', dataset: { state: 'off', build: 'none' } }, controls, stage, readout)

  // ── the stage keeps a whole-number scale ──────────────────────────────────────
  const fitStage = () => {
    const width = el.clientWidth
    const height = el.clientHeight
    if (!(width > 0) || !(height > 0)) return
    const fit = fitPreview(width, height, { padX: STAGE_PAD, padY: STAGE_PAD, reserve: RESERVED_HEIGHT, max: 6 })
    stage.style.height = `${fit.height}px`
    el.dataset.scale = String(fit.scale)
  }
  /** @type {ResizeObserver | null} */
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(fitStage) : null
  observer?.observe(el)

  // ── build status ──────────────────────────────────────────────────────────────
  /** The build result the read-outs show. */
  let shownResult = null
  /** @type {import('./status.js').BuildSummary} */
  let summary = summarizeBuild(null)

  const STATUS_ICONS = { none: 'info', ok: 'check', warn: 'warning', error: 'error' }

  const problemRow = (problem) => {
    const content = [
      h('span.studio-problem__icon', null, ui.icon(problem.severity === 'error' ? 'error' : 'warning', { scale: 1 })),
      h('span.studio-problem__where', null, problem.where),
      h('span.studio-problem__message', null, problem.message),
    ]
    const props = { class: ['studio-problem', `studio-problem--${problem.severity}`], dataset: { severity: problem.severity, line: String(problem.line), stage: problem.stage } }
    // A problem with somewhere to go is a button; one without is a plain line.
    if (problem.target) {
      const row = h('button', { ...props, type: 'button', title: problem.code || undefined, onClick: () => onReveal(problem.target) }, content)
      return h('li', null, row)
    }
    return h('li', null, h('div', props, content))
  }

  /** A line under the status: the build's own note, or that the screen is behind the code. */
  const showNote = () => {
    const live = runtime.state === 'running' || runtime.state === 'paused'
    const text = summary.kind === 'error' && live ? 'The screen still runs the cart as it was when it last built.' : summary.note
    note.hidden = !text
    note.textContent = text ?? ''
  }

  const showBuild = (result) => {
    if (result === shownResult) return
    shownResult = result
    summary = summarizeBuild(result)
    status.dataset.kind = summary.kind
    el.dataset.build = summary.kind
    if (summary.kind !== 'error') status.classList.remove('is-flashing')
    ui.replaceChildren(statusIcon, ui.icon(STATUS_ICONS[summary.kind], { scale: 1 }))
    statusText.textContent = summary.text
    showNote()
    ui.replaceChildren(problemList, summary.problems.map(problemRow))
    problemScroll.hidden = summary.problems.length === 0
    const memory = memoryUsage(result)
    if (memory) {
      code.set(memory.code, memory.codeLimit)
      ram.set(memory.ram, memory.ramLimit)
    }
    meters.dataset.stale = memory ? 'false' : 'true'
    listeners.onBuild?.(summary)
  }

  /** Callbacks the studio frame fills in. */
  const listeners = { /** @type {((summary: import('./status.js').BuildSummary) => void) | null} */ onBuild: null }

  let rebuildTimer = 0
  const scheduleBuild = (delay = REBUILD_DELAY_MS) => {
    clearTimeout(rebuildTimer)
    rebuildTimer = setTimeout(() => {
      rebuildTimer = 0
      // build() emits 'build', and the listener below shows it.
      if (!destroyed) workspace.build()
    }, delay)
  }
  const onWorkspaceBuild = (event) => showBuild(event.detail)
  const onWorkspaceChange = () => scheduleBuild()
  const onWorkspaceLoad = () => {
    // Another cart: what is running is no longer the cart on the bench, and the sizes
    // of the last good build belong to the cart that is gone.
    stop()
    code.set(0, CODE_LIMIT)
    ram.set(0, RAM_LIMIT)
    meters.dataset.stale = 'true'
    scheduleBuild(0)
    nameScreen()
  }
  const nameScreen = () => screen.canvas.setAttribute('aria-label', `Preview screen: ${displayTitle(workspace.cart)}`)
  workspace.addEventListener('build', onWorkspaceBuild)
  workspace.addEventListener('change', onWorkspaceChange)
  workspace.addEventListener('load', onWorkspaceLoad)

  // ── the console's state ───────────────────────────────────────────────────────
  const glow = [0, 0, 0]
  let frames = 0
  const onFrame = () => {
    screen.setGlow(runtime.averageColor(glow))
    if (++frames % METER_EVERY_FRAMES === 0) showCpu()
  }
  const showCpu = () => {
    const stats = runtime.stats
    // A console that is off uses nothing, whatever its last tick cost.
    cpu.set(runtime.state === 'off' ? 0 : Math.max(stats.peakCycles, stats.cycles), stats.budget)
    const fps = runtime.state === 'running' && stats.fps > 0 ? ` · ${stats.fps} fps` : ''
    const text = stateLabel(runtime.state, runtime.pauseReason) + fps
    if (lampText.textContent !== text) lampText.textContent = text
  }

  const showFault = () => {
    const report = runtime.state === 'fault' ? describeFault(runtime.machine.fault, runtime.machine.rom?.debug ?? null) : null
    faultBox.hidden = report === null
    if (!report) {
      faultBox.textContent = ''
      return
    }
    ui.replaceChildren(
      faultBox,
      h('div.studio-fault__head', null, ui.icon('bug', { scale: 1 }), h('strong.studio-fault__name', null, report.title), report.where && h('span.studio-fault__where', null, report.where)),
      h('p.studio-fault__message', null, report.message),
      report.target && ui.button({ label: `Go to line ${report.target.line}`, icon: 'code', size: 'sm', onClick: () => onReveal(report.target) })
    )
  }

  const onState = () => {
    const state = runtime.state
    el.dataset.state = state
    lamp.dataset.state = state
    hint.hidden = state !== 'off'
    stopButton.disabled = state === 'off'
    resetButton.disabled = runtime.machine.rom === null || state === 'off'
    screen.setGlow(state === 'off' ? null : runtime.averageColor(glow))
    showCpu()
    showFault()
    showNote()
  }
  runtime.addEventListener('frame', onFrame)
  runtime.addEventListener('state', onState)

  // Escape hands the keyboard back to whatever had it before the screen took it.
  /** @type {HTMLElement | null} */
  let focusBefore = null
  const onCanvasKey = (event) => {
    if (event.key !== 'Escape') return
    const back = focusBefore && focusBefore.isConnected ? focusBefore : runButton
    back.focus({ preventScroll: true })
  }
  screen.canvas.addEventListener('keydown', onCanvasKey)
  const focusScreen = () => {
    const active = document.activeElement
    if (active instanceof HTMLElement && active !== screen.canvas && active !== document.body) focusBefore = active
    screen.canvas.focus({ preventScroll: true })
  }

  // ── run, stop, reset ──────────────────────────────────────────────────────────
  let destroyed = false
  /** The "not run" note of the last refused Run, if it is still up. @type {{ dismiss(): void } | null} */
  let refusedToast = null

  /**
   * Build the cart and run it from the start.
   * @param {{ focus?: boolean, quiet?: boolean }} [options]  focus: give the screen the
   *   keyboard; quiet: no toast when the cart does not build
   * @returns {boolean} true when the cart is running
   */
  function run({ focus = false, quiet = false } = {}) {
    if (destroyed) return false
    clearTimeout(rebuildTimer)
    rebuildTimer = 0
    const result = workspace.build()
    showBuild(result)
    if (!result.ok) {
      flashStatus()
      if (!quiet) {
        const first = summary.problems.find((p) => p.target)
        // One note at a time: pressing Run again must not pile them up.
        refusedToast?.dismiss()
        refusedToast = ui.toast(`${summary.text}. The cart was not run.`, 'error', first ? { action: { label: 'Show', onClick: () => onReveal(first.target) } } : {})
      }
      return false
    }
    refusedToast?.dismiss()
    refusedToast = null
    try {
      runtime.load(result.rom, { saveKey: saveKey() })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      showBuild({ ok: false, errors: [{ stage: 'cart', code: 'E_ROM', section: '', line: 0, col: 1, cartLine: 0, message: `The console refused the built cart: ${message}` }], warnings: [] })
      flashStatus()
      if (!quiet) ui.toast('The console refused the built cart.', 'error')
      return false
    }
    frames = 0
    const started = runtime.start()
    if (started && focus) focusScreen()
    return started
  }

  /** The preview's battery is kept apart from the player's, per cart. */
  const saveKey = () => `studio-${workspace.slug ?? (slugify(displayTitle(workspace.cart)) || 'cart')}`

  function stop() {
    if (runtime.state !== 'off') runtime.stop()
  }

  function reset() {
    if (runtime.machine.rom === null || runtime.state === 'off') return false
    return runtime.reset()
  }

  let flashTimer = 0
  const flashStatus = () => {
    status.classList.remove('is-flashing')
    // Reading a layout property restarts the animation when the class comes back.
    void status.offsetWidth
    status.classList.add('is-flashing')
    clearTimeout(flashTimer)
    flashTimer = setTimeout(() => status.classList.remove('is-flashing'), 600)
  }

  // ── start ─────────────────────────────────────────────────────────────────────
  nameScreen()
  onState()
  showBuild(workspace.lastBuild)
  if (workspace.lastBuild === null) scheduleBuild(0)

  return {
    el,
    runtime,
    run,
    stop,
    reset,
    focusScreen,
    /** The summary of the build the read-outs show. */
    get summary() {
      return summary
    },
    /** @param {(summary: import('./status.js').BuildSummary) => void} fn called after every build that is shown */
    onBuild(fn) {
      listeners.onBuild = fn
      fn(summary)
    },
    /** Lay the stage out again (the pane was resized by something a ResizeObserver cannot see). */
    refit: fitStage,
    destroy() {
      if (destroyed) return
      destroyed = true
      clearTimeout(rebuildTimer)
      clearTimeout(flashTimer)
      observer?.disconnect()
      workspace.removeEventListener('build', onWorkspaceBuild)
      workspace.removeEventListener('change', onWorkspaceChange)
      workspace.removeEventListener('load', onWorkspaceLoad)
      runtime.removeEventListener('frame', onFrame)
      runtime.removeEventListener('state', onState)
      screen.canvas.removeEventListener('keydown', onCanvasKey)
      runtime.destroy()
      screen.destroy()
      el.remove()
    },
  }
}
