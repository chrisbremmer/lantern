// The player (docs/spec/08-web.md §6): the console's screen as large as a whole-number
// scale allows, the glow it throws on the wall, and a strip of controls underneath.
//
//   #play-<slug>   runs a game from the library
//   #play          runs the cart in the workspace
//
// Sound may only start from a click, so the console waits behind "Press to start".
// A cart that stops with a fault gets a screen that says what happened and where.
//
//   web/views/play/fault.js        the words on the fault screen (no DOM)
//   web/views/play/pad-core.js     fingers → buttons (no DOM)
//   web/views/play/pad.js          the on-screen pad
//   web/views/play/screenshot.js   the screenshot dialog

import { library } from '../lib/library.js'
import { ConsoleRuntime, CONTROLS } from '../lib/runtime.js'
import { describeFault, buildErrorLines } from './play/fault.js'
import { touchPad } from './play/pad.js'
import { showScreenshot } from './play/screenshot.js'

/** What the wall is lit with while the fault screen is up: wine. */
const FAULT_GLOW = [156, 47, 74]

function matches(query) {
  try {
    return typeof matchMedia === 'function' && matchMedia(query).matches
  } catch {
    return false
  }
}

/** Can this device be touched at all? Then the on-screen pad is on offer. */
function isTouchDevice() {
  try {
    return matches('(any-pointer: coarse)') || 'ontouchstart' in globalThis || (globalThis.navigator?.maxTouchPoints ?? 0) > 0
  } catch {
    return false
  }
}

/** Is touch the main way in (a phone, a tablet)? Then the pad shows without being asked. */
function isTouchFirst() {
  return matches('(pointer: coarse)') || matches('(hover: none)')
}

/**
 * @param {HTMLElement} el
 * @param {{ workspace: any, ui: typeof import('../lib/ui.js'), route: { slug: string | null }, app: any }} ctx
 */
export function mount(el, ctx) {
  const { ui, app, workspace } = ctx
  const { h } = ui
  const games = library
  const touch = isTouchDevice()
  const size = touch ? 'lg' : 'md'

  const prefs = ui.storage('lantern.play.prefs')
  const saved = prefs.get({}) ?? {}
  let volume = Number.isFinite(saved.volume) ? Math.max(0, Math.min(100, Math.round(saved.volume))) : 80
  let muted = saved.muted === true
  let padShown = touch && (typeof saved.pad === 'boolean' ? saved.pad : isTouchFirst())
  const savePrefs = () => prefs.set({ volume, muted, pad: padShown })

  // ── the screen ────────────────────────────────────────────────────────────────
  const screen = ui.screenFrame({ label: 'Game screen' })
  const canvas = screen.canvas
  // It takes the keyboard, so it is more than a picture.
  canvas.setAttribute('role', 'application')
  canvas.setAttribute('aria-label', 'Game screen. Arrow keys or W A S D move, Z is button A, X is button B, Enter is START.')
  const overlay = h('div.play-overlay')
  const flash = h('div.play-flash', { 'aria-hidden': 'true' })
  canvas.parentElement.append(flash, overlay)
  const stage = h('div.play-stage', null, screen.el)

  const runtime = new ConsoleRuntime({ canvas })
  runtime.volume = volume / 100
  runtime.muted = muted

  // ── the deck: title and controls ──────────────────────────────────────────────
  const titleEl = h('h1.play-title__name')
  const byEl = h('p.play-title__by')
  const setTitle = (title, by) => {
    titleEl.textContent = ''
    titleEl.setAttribute('aria-label', title)
    titleEl.appendChild(ui.pixelText(title, { scale: 2, color: 'paper', decorative: true }))
    byEl.textContent = by
    byEl.hidden = by === ''
    // "Play" comes first: the shell's own checks (tests/ui/shell/routes.mjs) look for it there.
    app.setTitle(`Play · ${title}`)
  }

  const pauseButton = ui.iconButton({ icon: 'pause', label: 'Pause', shortcut: 'p', pressed: false, size, onClick: (event) => act(event, togglePause) })
  const resetButton = ui.iconButton({ icon: 'reset', label: 'Reset the game', size, onClick: (event) => act(event, reset) })
  const muteButton = ui.iconButton({ icon: muted ? 'mute' : 'volume', label: 'Mute', shortcut: 'm', pressed: muted, size, onClick: (event) => act(event, toggleMute) })
  const volumeSlider = ui.slider({
    label: 'Volume',
    hideLabel: true,
    min: 0,
    max: 100,
    step: 5,
    value: volume,
    showValue: false,
    format: (n) => `${n}%`,
    class: 'play-volume',
    onInput: (next) => {
      volume = next
      runtime.volume = volume / 100
      if (muted && volume > 0) setMuted(false)
    },
    onChange: () => savePrefs(),
  })
  const shotButton = ui.iconButton({ icon: 'camera', label: 'Screenshot', size, onClick: (event) => screenshot(event) })
  const fullButton = ui.iconButton({ icon: 'fullscreen', label: 'Full screen', shortcut: 'f', pressed: false, size, onClick: (event) => act(event, toggleFullscreen) })
  const legendButton = ui.iconButton({ icon: 'keyboard', label: 'Controls', size, onClick: (event) => showLegend(event) })
  // Two spellings of one link: with its name where there is room, the icon alone on a phone.
  const studioButton = ui.button({ label: 'Open in studio', icon: 'studio', size, href: '#studio', class: 'play-controls__studio' })
  const studioIcon = ui.iconButton({ icon: 'studio', label: 'Open in studio', size, href: '#studio', class: 'play-controls__studio-icon' })
  const canFullscreen = typeof (el.requestFullscreen ?? el.webkitRequestFullscreen) === 'function'
  fullButton.hidden = !canFullscreen

  // The kit's separator with a name of our own, so that the phone layout can drop it.
  const separator = () => {
    const sep = ui.separator()
    sep.classList.add('play-controls__sep')
    return sep
  }
  const studioSeparator = separator()
  const toolbar = ui.toolbar(
    { label: 'Console controls', class: 'play-controls' },
    pauseButton,
    resetButton,
    separator(),
    muteButton,
    volumeSlider.el,
    separator(),
    shotButton,
    fullButton,
    legendButton,
    studioSeparator,
    studioButton,
    studioIcon
  )

  const focusHint = h('span.play-keys__hint', null, 'Click the screen to use the keyboard')
  const keysLine = h(
    'div.play-keys',
    { 'aria-hidden': 'true' },
    h('span.play-keys__group', null, h('span.play-keys__name', null, 'Move'), keycap('←'), keycap('↑'), keycap('↓'), keycap('→')),
    h('span.play-keys__group', null, h('span.play-keys__name', null, 'A'), keycap('Z')),
    h('span.play-keys__group', null, h('span.play-keys__name', null, 'B'), keycap('X')),
    h('span.play-keys__group', null, h('span.play-keys__name', null, 'Start'), keycap('Enter')),
    focusHint
  )

  const deck = h('div.play-deck', null, h('div.play-title', null, titleEl, byEl), keysLine, toolbar)

  // ── the on-screen pad ─────────────────────────────────────────────────────────
  const pad = touchPad({ onChange: (bits) => runtime.setTouchButtons(bits) })

  const root = h('div.play', { dataset: { state: 'loading', pad: String(padShown), touch: String(touch), focus: 'false' } }, stage, deck, pad.el)
  el.appendChild(root)

  function keycap(text) {
    return h('kbd.lt-kbd', null, h('span.lt-kbd__key', null, text))
  }

  // ── what is loaded ────────────────────────────────────────────────────────────
  let alive = true
  let token = 0
  /** @type {{ title: string, code: string | null } | null} */
  let cart = null
  /** @type {{ heading: string, text: string, lines?: string[], more?: number, studio: string | null } | null} */
  let problem = null
  let mode = ''

  /** The mode the screen is in: what the overlay shows. */
  const currentMode = () => {
    if (problem) return 'error'
    if (!cart) return 'loading'
    const state = runtime.state
    if (state === 'off') return 'ready'
    // A tab in the background pauses by itself and carries on by itself: not "paused".
    if (state === 'paused') return runtime.pauseReason === 'hidden' ? 'running' : 'paused'
    return state
  }

  /** The shell's scrolling element: it has the focus after a route change. */
  const shellView = el.closest('.shell-view')

  const focusScreen = () => {
    try {
      canvas.focus({ preventScroll: true })
    } catch {
      // Nothing to do: the keyboard then needs a click on the screen.
    }
  }

  /** Run a control's action; a mouse click hands the keyboard back to the game. */
  function act(event, fn) {
    fn()
    if (event && event.detail > 0 && runtime.state === 'running') focusScreen()
  }

  // ── actions ───────────────────────────────────────────────────────────────────
  const powerOn = () => {
    if (!cart || problem) return
    if (!runtime.start()) return
    flash.classList.remove('is-on')
    void flash.offsetWidth // restart the flicker
    flash.classList.add('is-on')
    focusScreen()
  }

  function togglePause() {
    if (runtime.state === 'running') runtime.pause()
    else if (runtime.state === 'paused') {
      runtime.resume()
      focusScreen()
    }
  }

  function reset() {
    if (!cart || problem || runtime.state === 'off') return
    runtime.reset()
    if (runtime.state === 'paused') runtime.resume()
    render()
    focusScreen()
  }

  function setMuted(next) {
    muted = next
    runtime.muted = muted
    ui.setPressed(muteButton, muted)
    muteButton.replaceChildren(ui.icon(muted ? 'mute' : 'volume'))
    savePrefs()
  }

  function toggleMute() {
    setMuted(!muted)
    // Unmuting a silent console should make a sound.
    if (!muted && volume === 0) {
      volume = 50
      volumeSlider.set(volume)
      runtime.volume = 0.5
      savePrefs()
    }
  }

  const fullscreenElement = () => document.fullscreenElement ?? document.webkitFullscreenElement ?? null

  function toggleFullscreen() {
    try {
      if (fullscreenElement() === root) {
        const leaving = (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document)
        leaving?.catch?.(() => {})
        return
      }
      const request = root.requestFullscreen ?? root.webkitRequestFullscreen
      if (typeof request !== 'function') throw new Error('unsupported')
      const entering = request.call(root)
      entering?.catch?.(() => ui.toast('Full screen is not available here.', 'info'))
    } catch {
      ui.toast('Full screen is not available here.', 'info')
    }
  }
  const onFullscreenChange = () => {
    const on = fullscreenElement() === root
    ui.setPressed(fullButton, on)
    root.dataset.fullscreen = String(on)
    screen.refit()
  }
  document.addEventListener('fullscreenchange', onFullscreenChange)
  document.addEventListener('webkitfullscreenchange', onFullscreenChange)

  function setPad(next) {
    padShown = next
    root.dataset.pad = String(padShown)
    if (!padShown) pad.release()
    savePrefs()
    screen.refit()
  }

  /**
   * Hold the game still while a dialog is open, and carry on afterwards. After a mouse
   * click the keyboard goes back to the game; after a key press it stays on the button.
   */
  async function whilePaused(event, work) {
    const wasRunning = runtime.state === 'running'
    const byPointer = Boolean(event && event.detail > 0)
    if (wasRunning) runtime.pause()
    try {
      await work()
    } finally {
      if (alive && wasRunning && runtime.state === 'paused') {
        runtime.resume()
        if (byPointer) focusScreen()
      }
    }
  }

  function screenshot(event) {
    if (!cart) return
    const frame = runtime.screenshot()
    return whilePaused(event, () => showScreenshot({ frame, title: cart.title }))
  }

  function showLegend(event) {
    const row = (name, keys, gamepad) =>
      h('tr', null, h('th', { scope: 'row' }, name), h('td', null, keys.map((key, i) => [i > 0 && h('span.play-legend__or', null, 'or'), keycap(key)])), h('td.play-legend__pad', null, gamepad))
    const table = h(
      'table.play-legend',
      null,
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Button'), h('th', { scope: 'col' }, 'Keyboard'), h('th', { scope: 'col' }, 'Gamepad'))),
      h(
        'tbody',
        null,
        CONTROLS.map((control) => row(control.button, control.keys, control.gamepad))
      )
    )
    const extras = h(
      'p.play-legend__extras',
      null,
      keycap('P'),
      ' pauses, ',
      keycap('M'),
      ' mutes, ',
      keycap('F'),
      ' fills the screen. The keys reach the game while the screen has the focus: click it, or Tab to it.'
    )
    // Where there is a touch screen, the pad under the screen can be put away (a
    // keyboard or a gamepad is plugged in) and brought back.
    const padToggle = touch && h('div.play-legend__toggle', null, ui.toggle({ label: 'On-screen pad', checked: padShown, onChange: (on) => setPad(on) }).el)
    return whilePaused(event, () =>
      ui.dialog({ title: 'Controls', icon: 'gamepad', size: 'md', body: [table, extras, padToggle], actions: [{ label: 'Got it', kind: 'primary', value: null }] })
    )
  }

  // ── the overlay on the screen ─────────────────────────────────────────────────
  const overlays = {
    loading: () => h('div.play-wait', null, ui.loading('Loading the cart')),

    ready: () =>
      h(
        'button.play-power',
        { type: 'button', onClick: powerOn, 'aria-label': `Press to start ${cart.title}` },
        h('span.play-power__lamp', { 'aria-hidden': 'true' }, ui.pixelArt(ui.LANTERN_ART, { scale: 4 })),
        h('span.play-power__label', null, ui.pixelText('PRESS TO START', { scale: 2, color: 'lantern', decorative: true })),
        h('span.play-power__hint', { 'aria-hidden': 'true' }, touch ? 'Tap the screen' : 'Click, or press Enter')
      ),

    paused: () =>
      h(
        'button.play-paused',
        { type: 'button', onClick: (event) => act(event, togglePause), 'aria-label': 'Paused. Press to continue.' },
        h(
          'span.play-paused__plate',
          { 'aria-hidden': 'true' },
          ui.pixelText('PAUSED', { scale: 2, color: 'paper', decorative: true }),
          h('span.play-power__hint', null, touch ? 'Tap to continue' : 'Click, or press P, to continue')
        )
      ),

    halted: () =>
      h(
        'div.play-card',
        { role: 'status' },
        ui.pixelText('THE GAME HAS ENDED', { scale: 2, color: 'paper', label: 'The game has ended' }),
        h('p.play-card__text', null, 'The program switched itself off.'),
        h('div.play-card__actions', null, ui.button({ label: 'Play again', icon: 'reset', kind: 'primary', size, class: 'play-card__action', onClick: (event) => act(event, reset) }))
      ),

    fault: () => {
      const view = describeFault(runtime.machine, cart.code)
      if (!view) return null
      const source =
        view.text !== null &&
        h(
          'pre.play-fault__code',
          { 'aria-label': `Code line ${view.line}: ${view.text}` },
          h('span.play-fault__ln', null, String(view.line)),
          h('span.play-fault__src', null, view.text, view.caret > 0 && h('span.play-fault__caret', { 'aria-hidden': 'true' }, '\n' + ' '.repeat(view.caret - 1) + '^'))
        )
      const callers = view.stack.filter((frame) => frame.fn).map((frame) => (frame.line > 0 ? `${frame.fn} (line ${frame.line})` : frame.fn))
      return h(
        'div.play-card.play-fault',
        { role: 'alert' },
        h('div.play-fault__head', null, ui.icon('bug'), ui.pixelText(view.name, { scale: 2, color: 'flame', label: `Fault: ${view.name}` })),
        h('p.play-card__text', null, h('strong', null, 'The game stopped. '), view.plain),
        view.where !== '' && h('p.play-fault__where', null, view.where.charAt(0).toUpperCase() + view.where.slice(1), callers.length > 0 && `, called from ${callers.join(', from ')}`),
        source,
        h('p.play-fault__message', null, view.message),
        h(
          'div.play-card__actions',
          null,
          ui.button({ label: 'Run again', icon: 'reset', size, class: 'play-card__action', onClick: (event) => act(event, reset) }),
          ui.button({ label: 'Open in studio', icon: 'studio', kind: 'primary', size, class: 'play-card__action', href: studioHref() })
        )
      )
    },

    error: () =>
      h(
        'div.play-card.play-error',
        { role: 'alert' },
        h('div.play-fault__head', null, ui.icon('warning'), ui.pixelText(problem.heading, { scale: 2, color: 'flame', label: problem.heading })),
        h('p.play-card__text', null, problem.text),
        problem.lines && problem.lines.length > 0 && h('ul.play-error__list', null, problem.lines.map((line) => h('li', null, line)), problem.more > 0 && h('li', null, `…and ${problem.more} more`)),
        h(
          'div.play-card__actions',
          null,
          problem.studio && ui.button({ label: 'Open in studio', icon: 'studio', kind: 'primary', size, class: 'play-card__action', href: problem.studio }),
          ui.button({ label: 'Library', icon: 'library', size, class: 'play-card__action', href: '#library' })
        )
      ),
  }

  const studioHref = () => (slug ? `#studio-${slug}` : '#studio')

  function render() {
    const next = currentMode()
    const changed = next !== mode
    mode = next
    root.dataset.state = mode

    const live = mode === 'running' || mode === 'paused'
    pauseButton.disabled = !live
    ui.setPressed(pauseButton, mode === 'paused')
    resetButton.disabled = !(live || mode === 'fault' || mode === 'halted')
    shotButton.disabled = !(live || mode === 'fault' || mode === 'halted')

    if (mode === 'fault') {
      // setGlow eases towards a colour; off and on again makes the alarm immediate.
      screen.setGlow(null)
      screen.setGlow(FAULT_GLOW)
    } else if (mode === 'ready' || mode === 'loading' || mode === 'error') {
      screen.setGlow(null)
    }

    if (!changed) return
    // A game that is not running holds no buttons: nothing is still pressed when it resumes.
    if (mode !== 'running') pad.release()
    const active = document.activeElement
    // The keyboard follows the action only when it was in the game (on the screen, or
    // on the overlay that is about to go). A control the user tabbed to keeps it, and
    // so does the view itself, where the shell puts the focus after a route change:
    // from there Enter starts the game (see the key bindings below).
    const inGame = active === canvas || overlay.contains(active)
    const atRest = active === null || active === document.body || active === shellView
    const content = overlays[mode]?.() ?? null
    ui.replaceChildren(overlay, content)
    overlay.dataset.kind = content ? (content.classList.contains('play-card') ? 'card' : 'cover') : 'none'
    if (ui.isLayerOpen()) return
    if (mode === 'running') {
      if (inGame || atRest) focusScreen()
    } else if (inGame) {
      // An overlay without a control (the loading cover) keeps the keyboard on the
      // screen, so that it is still "in the game" when the next overlay arrives.
      const target = overlay.querySelector('button, a[href]')
      if (target) target.focus({ preventScroll: true })
      else focusScreen()
    }
  }

  // ── loading a cart ────────────────────────────────────────────────────────────
  let slug = ctx.route.slug ?? null

  async function open(nextSlug) {
    const mine = ++token
    slug = nextSlug ?? null
    runtime.stop()
    pad.release()
    cart = null
    problem = null
    studioButton.setAttribute('href', studioHref())
    studioIcon.setAttribute('href', studioHref())
    setStudioLinks(true)
    setTitle(slug ? 'Loading' : cartTitle(), '')
    render()

    if (slug) {
      const game = await games.game(slug)
      if (!alive || mine !== token) return
      if (!game.ok) {
        const missing = game.stage === 'index' || game.stage === 'fetch'
        const errors = buildErrorLines(game.errors)
        setTitle(game.entry?.title ?? 'No such game', '')
        // There is nothing to open in the studio: the cart is not there.
        if (missing) setStudioLinks(false)
        problem = {
          heading: missing ? 'NO CART IN THE SLOT' : 'THE CART HAS ERRORS',
          text: missing ? game.message : `${game.entry?.title ?? 'This game'} cannot run until ${game.errors.length === 1 ? 'this is' : 'these are'} fixed:`,
          lines: missing ? [] : errors.lines,
          more: errors.more,
          studio: !missing && typeof game.text === 'string' ? `#studio-${slug}` : null,
        }
        render()
        return
      }
      setTitle(game.entry.title, game.entry.author ? `by ${game.entry.author}` : '')
      load(game.rom, { title: game.entry.title, code: game.cart?.code ?? null }, slug)
      return
    }

    // The workspace cart. Building can take a moment: let "Loading" paint first.
    await new Promise((resolve) => requestAnimationFrame(() => resolve()))
    if (!alive || mine !== token) return
    let built
    try {
      built = workspace.build()
    } catch (error) {
      built = { ok: false, errors: [{ stage: 'cart', line: 0, message: error instanceof Error ? error.message : String(error) }] }
    }
    const title = cartTitle()
    const author = workspace.cart?.meta?.author
    setTitle(title, author ? `by ${author}` : 'The cart in the studio')
    if (!built.ok) {
      const errors = buildErrorLines(built.errors)
      problem = {
        heading: 'THE CART HAS ERRORS',
        text: `${title} cannot run until ${(built.errors?.length ?? 0) === 1 ? 'this is' : 'these are'} fixed:`,
        lines: errors.lines,
        more: errors.more,
        studio: '#studio',
      }
      render()
      return
    }
    load(built.rom, { title, code: workspace.cart?.code ?? null }, workspace.slug ? `${workspace.slug}.draft` : 'draft')
  }

  function setStudioLinks(on) {
    studioButton.hidden = !on
    studioIcon.hidden = !on
    studioSeparator.hidden = !on
  }

  function cartTitle() {
    try {
      return workspace.cart?.meta?.title || 'Untitled cart'
    } catch {
      return 'Untitled cart'
    }
  }

  function load(rom, info, saveKey) {
    try {
      runtime.load(rom, { saveKey })
    } catch (error) {
      problem = {
        heading: 'THE CART IS DAMAGED',
        text: `${info.title} could not be put in the console: ${error instanceof Error ? error.message : String(error)}`,
        studio: studioHref(),
      }
      render()
      return
    }
    cart = info
    render()
  }

  // ── wiring ────────────────────────────────────────────────────────────────────
  const glow = [0, 0, 0]
  const onFrame = () => screen.setGlow(runtime.averageColor(glow))
  const onState = () => render()
  runtime.addEventListener('frame', onFrame)
  runtime.addEventListener('state', onState)

  // A screen at less than 2× has no room for more than the words of an overlay.
  const sizeObserver =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          root.dataset.small = String(screen.scale < 2)
        })
      : null
  sizeObserver?.observe(canvas)

  const onFocusChange = () => {
    root.dataset.focus = String(document.activeElement === canvas)
  }
  canvas.addEventListener('focus', onFocusChange)
  canvas.addEventListener('blur', onFocusChange)
  // A click beside the screen still means "I want to play".
  const onStageDown = (event) => {
    if (event.target === stage || event.target === screen.el) {
      event.preventDefault()
      if (runtime.state === 'running') focusScreen()
    }
  }
  stage.addEventListener('pointerdown', onStageDown)

  // Bound to the whole page while the player is open: after a route change the focus
  // is on the shell's view, after a fresh load on nothing at all, and the keys should
  // work in both cases, before anything in the player has been clicked.
  const keyScope = document
  const unbind = [
    ui.keys.bind(keyScope, 'p', () => {
      if (mode !== 'running' && mode !== 'paused') return false
      togglePause()
    }),
    ui.keys.bind(keyScope, 'm', () => toggleMute()),
    ui.keys.bind(keyScope, 'f', () => toggleFullscreen()),
    // Enter on the page itself (not on a button, and not on the game's screen, where it is START).
    ui.keys.bind(keyScope, 'enter', (event) => {
      if (event.target !== shellView && event.target !== document.body) return false
      if (mode === 'ready') powerOn()
      else if (mode === 'paused') togglePause()
      else return false
    }),
  ]

  open(slug)

  return {
    update(route) {
      return open(route.slug ?? null)
    },
    unmount() {
      alive = false
      token++
      for (const off of unbind) off()
      document.removeEventListener('fullscreenchange', onFullscreenChange)
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange)
      runtime.removeEventListener('frame', onFrame)
      runtime.removeEventListener('state', onState)
      if (fullscreenElement() === root) {
        try {
          ;(document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document)?.catch?.(() => {})
        } catch {
          // Leaving full screen is best effort.
        }
      }
      sizeObserver?.disconnect()
      pad.destroy()
      runtime.destroy()
      screen.destroy()
      root.remove()
    },
  }
}
