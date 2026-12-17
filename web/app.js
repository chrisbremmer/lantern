// Lantern's application shell: boot, the top bar, hash routing, view switching, global
// shortcuts and keeping the workspace across reloads. Contract: docs/spec/08-web.md
// §1 (hosting constraints) and §3 (routes). How views use it: docs/web-style-guide.md.
//
// A view is a module that exports
//
//   mount(el, ctx) → { unmount(), update?(route) }
//
// `el` is an empty element under the top bar. `ctx` is
//
//   { workspace, ui, route, app: { navigate, run, stop, bar, setTitle, saveDraft, showHelp, route } }
//
// The shell owns exactly one Workspace for the life of the page.

import * as ui from './lib/ui.js'
import { parseRoute, routeTitle, formatRoute } from './lib/router.js'

const { h } = ui

/** Below this width the studio is replaced by a note (08-web.md §4). */
export const STUDIO_MIN_WIDTH = 900

/** Where the draft of the workspace cart is kept (the workspace module's DRAFT_KEY). */
const DRAFT_KEY = 'lantern.draft'

/** View name → loader. Dynamic imports keep the first paint small. */
const VIEW_MODULES = {
  about: () => import('./views/about.js'),
  library: () => import('./views/library.js'),
  play: () => import('./views/play.js'),
  studio: () => import('./views/studio.js'),
  manual: () => import('./views/manual.js'),
  kit: () => import('./lib/ui/kit.js'),
}

const NAV = [
  { view: 'about', label: 'About', icon: 'info' },
  { view: 'library', label: 'Library', icon: 'library' },
  { view: 'studio', label: 'Studio', icon: 'studio' },
  { view: 'manual', label: 'Manual', icon: 'book' },
]

/**
 * Stands in for the Workspace when web/lib/workspace.js cannot be loaded, so the
 * library, player and manual still work.
 */
class MissingWorkspace extends EventTarget {
  cart = null
  slug = null
  dirty = false
  canUndo = false
  canRedo = false
  missing = true
  load() {
    throw new Error('The workspace module (web/lib/workspace.js) could not be loaded, so carts cannot be opened.')
  }
  edit() {
    throw new Error('The workspace module (web/lib/workspace.js) could not be loaded, so carts cannot be edited.')
  }
  undo() {}
  redo() {}
  build() {
    return { ok: false, errors: [{ stage: 'cart', line: 0, message: 'The workspace module could not be loaded.' }] }
  }
  toText() {
    return ''
  }
}

async function loadWorkspaceModule() {
  try {
    return await import('./lib/workspace.js')
  } catch (error) {
    console.warn('Lantern: web/lib/workspace.js could not be loaded; the studio will not work.', error)
    return null
  }
}

/** The state the hosting page saved before it reloaded us, if any. */
function hotData() {
  try {
    const data = globalThis.claude?.hot?.data
    return data && typeof data === 'object' ? data : null
  } catch {
    return null
  }
}

async function boot() {
  const root = document.getElementById('app') ?? document.body.appendChild(h('div#app.shell'))
  const workspaceModule = await loadWorkspaceModule()
  const workspace = workspaceModule ? new workspaceModule.Workspace() : new MissingWorkspace()
  const draftStore = ui.storage(DRAFT_KEY)
  const lastRoute = ui.storage('lantern.route')

  // ── restore: the hot-reload snapshot first, then localStorage ──────────────────
  const hot = hotData()
  const restoreProblem = restoreWorkspace(workspace, workspaceModule, hot, draftStore)

  // ── the page ────────────────────────────────────────────────────────────────────
  const barSlot = h('div.shell-bar__slot', { id: 'shell-bar-slot' })
  const navLinks = new Map()
  const nav = h(
    'nav.shell-nav',
    { 'aria-label': 'Lantern' },
    NAV.map((item) => {
      const link = h('a.shell-nav__link', { href: '#' + item.view }, ui.icon(item.icon), h('span.shell-nav__label', null, item.label))
      navLinks.set(item.view, link)
      return link
    })
  )
  const viewEl = h('main.shell-view', { id: 'view', tabIndex: -1 })
  const helpButton = ui.iconButton({ icon: 'help', label: 'Keyboard shortcuts', shortcut: '?', onClick: () => showHelp(), class: 'shell-bar__help' })
  const bar = h(
    'header.shell-bar',
    null,
    h('a.shell-brand', { href: '#about', 'aria-label': 'Lantern: about this console' }, ui.wordmark({ scale: 2 })),
    nav,
    barSlot,
    helpButton
  )
  // A button, not a link: '#view' is not a route.
  const skip = h('button.shell-skip', { type: 'button', onClick: () => viewEl.focus() }, 'Skip to content')

  root.textContent = ''
  root.append(skip, bar, viewEl)

  // ── routing and the view lifecycle ──────────────────────────────────────────────
  /** @type {{ route: import('./lib/router.js').Route, kind: string, handle: any, page: HTMLElement } | null} */
  let current = null
  let sequence = 0
  let titleOverride = null
  const wide = typeof matchMedia === 'function' ? matchMedia(`(min-width: ${STUDIO_MIN_WIDTH}px)`) : null

  const app = {
    /**
     * Go to a route: '#studio', 'play-glow-worm', or { view: 'play', slug: 'glow-worm' }.
     * @param {string | { view: string, slug?: string | null, page?: string | null }} target
     */
    navigate(target) {
      const hash = typeof target === 'string' ? parseRoute(target).hash : formatRoute(target)
      if (location.hash === hash) showRoute()
      else location.hash = hash
    },
    /** Run the workspace cart. Outside the studio that means the player. */
    run() {
      app.navigate('#play')
    },
    /** Stop the running cart. The studio gives its tools a real one. */
    stop() {},
    /** The part of the top bar that belongs to the current view. Emptied when the view goes. */
    bar: barSlot,
    /** Set the browser-tab title for the current view ("Glow Worm" → "Glow Worm — Lantern"). */
    setTitle(text) {
      titleOverride = text
      document.title = text ? `${text} — Lantern` : 'Lantern'
    },
    /**
     * Save the workspace cart as the draft that survives a reload.
     * @param {{ quiet?: boolean }} [options] quiet: no toast
     * @returns {boolean} true when it reached storage
     */
    saveDraft({ quiet = false } = {}) {
      const result = saveWorkspace(workspace, workspaceModule, draftStore)
      if (!quiet) {
        if (result.ok) ui.toast('Draft saved in this browser', 'ok')
        else ui.toast(result.message, 'error')
      }
      return result.ok
    },
    showHelp: () => showHelp(),
    /** The route being shown. */
    get route() {
      return current?.route ?? parseRoute(location.hash)
    },
  }

  const makeCtx = (route) => ({ workspace, ui, route, app })

  async function showRoute() {
    const route = parseRoute(location.hash)
    if (route.fallback) {
      // An unknown or malformed hash: show the library and tidy the address.
      try {
        location.replace('#library')
        return
      } catch {
        // Carry on and render the library under the odd hash.
      }
    }
    if (!route.missing && location.hash !== route.hash && location.hash.toLowerCase() === route.hash) {
      // #play-Glow-Worm: slugs are lower case. Show the address the way it is looked up.
      try {
        location.replace(route.hash)
        return
      } catch {
        // Carry on: the route is right even if the address is not tidied.
      }
    }
    const tooSmall = route.view === 'studio' && wide !== null && !wide.matches
    const kind = tooSmall ? 'studio-small' : route.view

    for (const [view, link] of navLinks) {
      if (view === route.view) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
    }
    // A link to a game that is not there is not worth coming back to.
    if (!route.missing) lastRoute.set(route.hash)

    // Same view, new argument: let the view move by itself if it knows how.
    if (current && current.kind === kind && current.route.hash !== route.hash && typeof current.handle?.update === 'function') {
      current.route = route
      titleOverride = null
      document.title = `${routeTitle(route)} — Lantern`
      try {
        await current.handle.update(route)
      } catch (error) {
        console.error(`Lantern: the ${kind} view failed in update().`, error)
      }
      return
    }
    if (current && current.kind === kind && current.route.hash === route.hash) return

    const token = ++sequence
    unmountCurrent()
    titleOverride = null
    document.title = `${routeTitle(route)} — Lantern`
    root.dataset.view = route.view
    viewEl.dataset.view = route.view
    viewEl.dataset.state = 'loading'
    viewEl.scrollTop = 0
    ui.hideTooltip()

    const page = h('div.shell-page', { dataset: { view: kind } })
    viewEl.appendChild(page)
    const slow = setTimeout(() => {
      if (token === sequence && viewEl.dataset.state === 'loading') page.appendChild(h('div.shell-page__loading', null, ui.loading('Loading')))
    }, 250)

    let handle = null
    try {
      if (tooSmall) {
        handle = mountNeedsBiggerScreen(page, route)
      } else {
        const module = await VIEW_MODULES[route.view]()
        if (token !== sequence) {
          clearTimeout(slow)
          page.remove()
          return
        }
        if (typeof module.mount !== 'function') throw new Error(`web/views/${route.view}.js does not export mount(el, ctx).`)
        page.textContent = ''
        handle = await module.mount(page, makeCtx(route))
      }
    } catch (error) {
      clearTimeout(slow)
      if (token !== sequence) {
        page.remove()
        return
      }
      console.error(`Lantern: the ${route.view} view failed to start.`, error)
      page.textContent = ''
      page.appendChild(viewFailed(route, error))
      current = { route, kind, handle: null, page }
      viewEl.dataset.state = 'error'
      return
    }
    clearTimeout(slow)
    if (token !== sequence) {
      // The user moved on while this view was starting.
      try {
        handle?.unmount?.()
      } catch (error) {
        console.error(`Lantern: the ${route.view} view failed in unmount().`, error)
      }
      page.remove()
      return
    }
    page.querySelector(':scope > .shell-page__loading')?.remove()
    current = { route, kind, handle, page }
    viewEl.dataset.state = 'mounted'
    if (moveFocusOnNextView) viewEl.focus({ preventScroll: true })
    moveFocusOnNextView = true
  }

  function unmountCurrent() {
    if (!current) return
    const { handle, page, route } = current
    current = null
    try {
      handle?.unmount?.()
    } catch (error) {
      console.error(`Lantern: the ${route.view} view failed in unmount().`, error)
    }
    page.remove()
    viewEl.textContent = ''
    barSlot.textContent = ''
  }

  // The first view should not steal focus from the address bar; later ones move focus
  // to the content so keyboard and screen-reader users land in the new view.
  let moveFocusOnNextView = false

  window.addEventListener('hashchange', () => showRoute())
  wide?.addEventListener('change', () => {
    if (parseRoute(location.hash).view === 'studio') showRoute()
  })

  // ── keeping the cart ────────────────────────────────────────────────────────────
  registerHotSnapshot(() => ({
    v: 1,
    route: location.hash,
    draft: draftOf(workspace, workspaceModule),
  }))

  let saveTimer = 0
  // A change that makes the cart clean again (undo back to the loaded cart) must be
  // saved too, or a reload brings back the edits that were undone.
  let changedSinceSave = false
  const saveNow = () => {
    clearTimeout(saveTimer)
    if (workspace.dirty || changedSinceSave) saveWorkspace(workspace, workspaceModule, draftStore)
    changedSinceSave = false
  }
  const autosave = (event) => {
    if (event?.type === 'change') changedSinceSave = true
    clearTimeout(saveTimer)
    saveTimer = setTimeout(saveNow, 800)
  }
  workspace.addEventListener('change', autosave)
  workspace.addEventListener('load', autosave)
  window.addEventListener('pagehide', saveNow)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveNow()
  })

  // ── global shortcuts ────────────────────────────────────────────────────────────
  ui.keys.bind(document, 'mod+s', () => {
    app.saveDraft()
  })
  ui.keys.bind(document, '?', () => showHelp())
  ui.keys.bind(document, 'f1', () => showHelp())

  let helpOpen = false
  async function showHelp() {
    if (helpOpen) return
    helpOpen = true
    try {
      await ui.dialog({ title: 'Keyboard shortcuts', icon: 'keyboard', size: 'md', body: helpBody(), actions: [{ label: 'Close', kind: 'primary', value: null }] })
    } finally {
      helpOpen = false
    }
  }

  // ── go ──────────────────────────────────────────────────────────────────────────
  root.dataset.state = 'ready'
  // After a reload that lost the hash, go back to where the user was.
  const reloaded = (() => {
    try {
      return performance.getEntriesByType('navigation')[0]?.type === 'reload'
    } catch {
      return false
    }
  })()
  const remembered = typeof hot?.route === 'string' ? hot.route : reloaded ? lastRoute.get(null) : null
  const back = typeof remembered === 'string' && remembered !== '' ? parseRoute(remembered) : null
  if (!location.hash && back && !back.fallback && !back.missing && back.view !== 'library' && back.view !== 'about') {
    location.replace(back.hash)
  }
  await showRoute()
  if (restoreProblem) ui.toast(restoreProblem, 'error')

  // For tests and for poking at the app from the console.
  globalThis.lantern = { app, workspace, ui, get route() { return app.route } }
}

/**
 * Bring the workspace back after a reload. Returns a message for the user when a saved
 * draft exists but could not be restored, else null.
 */
function restoreWorkspace(workspace, module, hot, draftStore) {
  if (!module) return null
  try {
    if (hot?.draft) {
      const result = applyDraftTo(workspace, module, hot.draft)
      if (result.ok) return null
    }
    const saved = draftStore.get(null)
    if (saved === null) return null
    const result = applyDraftTo(workspace, module, saved)
    if (result.ok || result.reason === 'none') return null
    return `Your saved draft could not be restored: ${result.message}`
  } catch (error) {
    console.warn('Lantern: restoring the saved draft failed.', error)
    return 'Your saved draft could not be restored.'
  }
}

function applyDraftTo(workspace, module, draft) {
  if (typeof module.applyDraft === 'function') return module.applyDraft(workspace, draft)
  // A workspace module without the draft helpers: load the text directly.
  const text = typeof draft === 'string' ? draft : draft?.text
  if (typeof text !== 'string') return { ok: false, reason: 'unreadable', message: 'The saved draft is not readable.' }
  try {
    workspace.load(text, { slug: typeof draft?.slug === 'string' ? draft.slug : null })
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: 'invalid', message: error instanceof Error ? error.message : String(error) }
  }
}

/** The workspace's cart as a small JSON value, or null when it cannot be written. */
function draftOf(workspace, module) {
  try {
    if (module && typeof module.draftOf === 'function') return module.draftOf(workspace)
    const text = workspace.toText()
    return text ? { v: 1, text, slug: workspace.slug ?? null, dirty: Boolean(workspace.dirty) } : null
  } catch {
    return null
  }
}

function saveWorkspace(workspace, module, draftStore) {
  if (!module) return { ok: false, message: 'There is no cart to save.' }
  try {
    if (typeof module.saveDraft === 'function') return module.saveDraft(workspace, draftStore)
    const draft = draftOf(workspace, module)
    if (!draft) return { ok: false, message: 'The cart cannot be saved as it is.' }
    return draftStore.set(draft) ? { ok: true } : { ok: false, message: 'The browser refused to save the draft. Use Export to copy the cart instead.' }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

/** Hand the hosting page a function that returns our state before it reloads us. */
function registerHotSnapshot(getState) {
  try {
    globalThis.claude?.hot?.snapshot?.(() => {
      try {
        return getState()
      } catch {
        return null
      }
    })
  } catch {
    // No hot-reload host: localStorage is the fallback.
  }
}

/** The studio on a narrow screen (08-web.md §4). */
function mountNeedsBiggerScreen(page, route) {
  const playHash = route.slug ? `#play-${route.slug}` : '#play'
  const note = ui.emptyState({
    icon: 'screen',
    title: 'The studio needs\na bigger screen',
    text: `The editors sit side by side with the console, and that takes about ${STUDIO_MIN_WIDTH} pixels of width. On this screen you can still play.`,
    actions: [
      ui.button({ label: route.slug ? 'Play this game' : 'Play the cart', icon: 'play', kind: 'primary', size: 'lg', href: playHash }),
      ui.button({ label: 'Library', icon: 'library', size: 'lg', href: '#library' }),
    ],
    class: 'shell-small',
  })
  page.appendChild(note)
  return { unmount() { note.remove() } }
}

/** What the user sees when a view module throws while loading or mounting. */
function viewFailed(route, error) {
  const message = error instanceof Error ? error.message : String(error)
  return ui.emptyState({
    icon: 'bug',
    title: 'This page did not start',
    text: [h('span', null, `Something went wrong while opening ${routeTitle(route).toLowerCase()}.`), h('code.shell-error', null, message)],
    actions: [
      ui.button({ label: 'Try again', icon: 'reset', kind: 'primary', onClick: () => location.reload() }),
      route.view !== 'library' && ui.button({ label: 'Library', icon: 'library', href: '#library' }),
    ],
    class: 'shell-failed',
  })
}

function helpBody() {
  const row = (chords, text) => h('tr', null, h('th', { scope: 'row' }, chords.map((chord, index) => [index > 0 && h('span.shell-help__or', null, 'or'), typeof chord === 'string' ? ui.kbd(chord) : chord])), h('td', null, text))
  const keycap = (text) => h('kbd.lt-kbd', null, h('span.lt-kbd__key', null, text))
  const group = (title, rows) => [h('h3.shell-help__group', null, title), h('table.shell-help__table', null, h('tbody', null, rows))]
  return h(
    'div.shell-help',
    null,
    group('Everywhere', [row(['?'], 'Show this list'), row(['mod+s'], 'Save the cart as a draft in this browser'), row(['escape'], 'Close a dialog or menu')]),
    group('Playing', [
      row([keycap('← ↑ ↓ →'), keycap('W A S D')], 'Move'),
      row(['z', 'k', 'space'], 'Button A'),
      row(['x', 'l'], 'Button B'),
      row(['enter'], 'START'),
    ]),
    group('Studio', [row(['mod+enter'], 'Run the cart'), row(['mod+z'], 'Undo'), row(['mod+shift+z'], 'Redo')])
  )
}

boot().catch((error) => {
  console.error('Lantern could not start.', error)
  const root = document.getElementById('app')
  if (root) {
    root.dataset.state = 'failed'
    root.textContent = ''
    const box = document.createElement('div')
    box.className = 'shell-boot'
    box.setAttribute('role', 'alert')
    const line = document.createElement('p')
    line.textContent = 'Lantern could not start. Reload the page to try again.'
    const detail = document.createElement('code')
    detail.className = 'shell-error'
    detail.textContent = error instanceof Error ? error.message : String(error)
    box.append(line, detail)
    root.appendChild(box)
  }
})
