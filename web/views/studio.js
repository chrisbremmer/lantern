// The studio: the frame the five tools live in (docs/spec/08-web.md §6, "Studio").
//
//   top bar   back to the library · cart title (details) · undo/redo · Import · Export · Play
//   left      the active tool, switched by tabs: Code, Sprites, Map, Sound, Debug
//   right     the preview console: Run / Stop / Reset, build status, CPU and memory
//
// What a tool can rely on is written down in docs/studio-tools.md. The pieces:
//   studio/deck.js      which tools exist and their lifecycle (no DOM)
//   studio/preview.js   the preview console and its ConsoleRuntime
//   studio/bar.js       the studio's controls in the top bar
//   studio/dialogs.js   cart details, import, export, "replace?" and "leave?"
//   studio/status.js, meta.js, cart-io.js   the logic behind them (no DOM)
//
// The shell only mounts this view on screens at least 900 px wide; below that it shows
// the "needs a bigger screen" note itself (web/app.js).

import { library } from '../lib/library.js'
import { ToolDeck, TOOLS, DEFAULT_TOOL, isToolId, toolForSection } from './studio/deck.js'
import { createPreview } from './studio/preview.js'
import { createBar } from './studio/bar.js'
import { metaDialog, importDialog, exportCartDialog, replaceDialog, leaveDialog } from './studio/dialogs.js'
import { applyMeta, metaChanged, displayTitle } from './studio/meta.js'
import { readCartText, hasUnexportedWork } from './studio/cart-io.js'

/** Each tool is fetched the first time its tab is shown. */
const TOOL_MODULES = {
  code: () => import('../tools/code.js'),
  sprites: () => import('../tools/sprites.js'),
  map: () => import('../tools/map.js'),
  sound: () => import('../tools/sound.js'),
  debug: () => import('../tools/debug.js'),
}

/** The tool area's width that the first layout protects (the tabs need about 520 px). */
const MIN_TOOL_WIDTH = 568

/** The first tool is given this long to start before the studio is shown without it. */
const FIRST_TOOL_WAIT_MS = 1500

/**
 * @param {HTMLElement} el
 * @param {{ workspace: import('../lib/workspace.js').Workspace, ui: typeof import('../lib/ui.js'), route: import('../lib/router.js').Route, app: any }} ctx
 */
export async function mount(el, ctx) {
  const { ui, workspace, app } = ctx
  const { h } = ui
  const prefs = ui.storage('lantern.studio.prefs')

  let gone = false
  /** The cart text the user last copied or saved from the Export dialog. */
  let exportedText = null
  const isUnexported = () => hasUnexportedWork(workspace, exportedText)

  // ── "#studio-<slug>": load that game first ─────────────────────────────────────
  // When the workspace already holds that game (the page was reloaded with edits)
  // nothing is loaded. When it holds other work that was not exported, the studio is
  // shown first and then asks.

  /**
   * Fetch a library game's cart text. A game whose code does not compile still
   * counts: the studio is where it gets fixed.
   * @param {string} slug
   * @returns {Promise<{ ok: true, text: string, title: string } | { ok: false, message: string }>}
   */
  async function fetchGame(slug) {
    const game = await library.game(slug)
    const text = game.ok || game.stage === 'compile' ? game.text : undefined
    if (typeof text !== 'string') return { ok: false, message: game.ok ? `${slug} could not be read.` : game.message }
    return { ok: true, text, title: game.entry?.title ?? slug }
  }

  /**
   * Put a fetched library game in the workspace and keep it across a reload.
   * @param {string} slug
   * @param {string} text
   * @returns {{ ok: true } | { ok: false, message: string }}
   */
  function putGame(slug, text) {
    try {
      workspace.load(text, { slug })
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
    exportedText = null
    app.saveDraft({ quiet: true })
    return { ok: true }
  }

  let pendingSlug = null
  let startProblem = null
  const firstSlug = ctx.route.slug
  if (firstSlug && workspace.slug !== firstSlug) {
    if (isUnexported()) {
      pendingSlug = firstSlug
    } else {
      const game = await fetchGame(firstSlug)
      const loaded = game.ok ? putGame(firstSlug, game.text) : game
      if (!loaded.ok) startProblem = loaded.message
    }
  }

  // ── the tool area ──────────────────────────────────────────────────────────────
  const remembered = prefs.get({})?.tool
  const firstTool = isToolId(remembered) ? remembered : DEFAULT_TOOL
  const tabs = ui.tabs({ label: 'Studio tools', items: TOOLS.map(({ id, label, icon }) => ({ id, label, icon })), active: firstTool, onChange: (id) => showTool(id) })
  const stage = h('div.studio-stage')
  const work = h('div.studio-work', null, h('div.studio-work__tabs', null, tabs.el), stage)

  // ── the preview console ────────────────────────────────────────────────────────
  const preview = createPreview({ ui, workspace, onReveal: (target) => reveal(target) })
  preview.onBuild((summary) => tabs.setBadge('code', summary.codeErrors > 0 ? summary.codeErrors : null, 'error'))

  // ── the layout ─────────────────────────────────────────────────────────────────
  // The preview starts just wide enough for a 2× screen (3× on a wide window), but
  // never so wide that the tool area falls below the width its five tabs need.
  const windowWidth = globalThis.innerWidth ?? 1280
  const startWidth = windowWidth >= 1560 ? 624 : Math.max(288, Math.min(432, windowWidth - MIN_TOOL_WIDTH))
  const layout = ui.split({
    first: work,
    second: preview.el,
    fixed: 'second',
    size: startWidth,
    min: 288,
    max: 864,
    storageKey: 'lantern.split.studio.preview',
    label: 'Resize the tool and the preview',
    class: 'studio-split',
  })
  const root = h('div.studio', { dataset: { state: 'ready', tool: firstTool } }, layout.el)

  // ── the tools ──────────────────────────────────────────────────────────────────
  const deckView = {
    createHost(tool) {
      const tab = tabs.tab(tool.id)
      const host = h('div.studio-tool', { role: 'tabpanel', id: `studio-panel-${tool.id}`, hidden: true, dataset: { tool: tool.id, state: 'idle' } })
      if (tab) {
        if (!tab.id) tab.id = `studio-tab-${tool.id}`
        tab.setAttribute('aria-controls', host.id)
        host.setAttribute('aria-labelledby', tab.id)
      }
      stage.appendChild(host)
      return host
    },
    setVisible(host, visible) {
      host.hidden = !visible
    },
    showLoading(host, tool) {
      ui.replaceChildren(host, h('div.studio-tool__loading', null, ui.loading(`Loading the ${tool.label} tool`)))
    },
    clear(host) {
      host.textContent = ''
    },
    showFailure(host, failure) {
      const detail = failure.error instanceof Error ? failure.error.message || failure.error.name : String(failure.error)
      host.appendChild(
        ui.emptyState({
          icon: 'bug',
          title: `The ${failure.label} tool\n${failure.phase === 'load' ? 'could not be loaded' : 'did not start'}`,
          text: [
            h('span', null, 'The rest of the studio still works, and your cart is unharmed. What the tool said:'),
            h('code.studio-tool__error', null, detail),
          ],
          actions: ui.button({ label: 'Try again', icon: 'reset', onClick: () => retryTool(failure.id) }),
          class: 'studio-tool__failure',
        })
      )
    },
  }

  /** What every tool's `mount(el, ctx)` receives (08-web.md §5; extras in docs/studio-tools.md). */
  const toolCtx = Object.freeze({
    workspace,
    runtime: preview.runtime,
    ui,
    app: Object.freeze({
      navigate: (hash) => app.navigate(hash),
      run: (options) => preview.run({ focus: options?.focus === true, quiet: options?.quiet === true }),
      stop: () => preview.stop(),
      reset: () => preview.reset(),
      showTool: (id) => showTool(id).then((handle) => handle !== null),
      reveal: (id, target) => reveal({ ...(target ?? {}), tool: id }),
      get activeTool() {
        return deck.active
      },
    }),
  })

  // A test can swap a tool for a stand-in before the studio mounts (tests/ui/studio/).
  const overrides = globalThis.lanternStudioTools && typeof globalThis.lanternStudioTools === 'object' ? globalThis.lanternStudioTools : {}
  const deck = new ToolDeck({
    tools: TOOLS,
    load: (id) => (typeof overrides[id] === 'function' ? overrides[id]() : TOOL_MODULES[id]()),
    ctx: toolCtx,
    view: deckView,
    onState(id, state) {
      const host = deck.host(id)
      if (host) host.dataset.state = state
      if (state === 'failed') tabs.setBadge(id, '!', 'error')
      else if (id !== 'code') tabs.setBadge(id, null)
      else tabs.setBadge('code', preview.summary.codeErrors > 0 ? preview.summary.codeErrors : null, 'error')
    },
    onFailure(failure) {
      console.error(`Lantern studio: ${failure.message}`, failure.error)
      // A tool that failed to start says so in its own area; anything later needs a toast.
      if (!gone && failure.phase !== 'load' && failure.phase !== 'mount' && failure.phase !== 'unmount') ui.toast(failure.message, 'error')
    },
  })

  /**
   * Switch to a tool's tab.
   * @param {string} id
   * @returns {Promise<object | null>} the tool's handle, or null if it is not running
   */
  function showTool(id) {
    if (!isToolId(id) || gone) return Promise.resolve(null)
    tabs.setActive(id)
    root.dataset.tool = id
    prefs.set({ ...prefs.get({}), tool: id })
    return deck.show(id)
  }

  function retryTool(id) {
    tabs.setActive(id)
    return deck.retry(id)
  }

  /**
   * Go to a place in the cart: switch to the tool and call its `reveal(target)`.
   * A target without a tool is about the cart's header and opens the cart details.
   * @param {import('./studio/status.js').RevealTarget | null} target
   * @returns {Promise<boolean>}
   */
  async function reveal(target) {
    if (!target || gone) return false
    if (!isToolId(target.tool)) {
      openDetails()
      return true
    }
    const { tool, ...place } = target
    tabs.setActive(tool)
    root.dataset.tool = tool
    prefs.set({ ...prefs.get({}), tool })
    return deck.reveal(tool, place)
  }

  // ── cart details ───────────────────────────────────────────────────────────────
  let detailsOpen = false
  async function openDetails() {
    if (detailsOpen || gone) return
    detailsOpen = true
    try {
      const values = await metaDialog(ui, workspace.cart)
      if (!values || gone || !metaChanged(workspace.cart, values)) return
      try {
        workspace.edit('meta', 'Edit cart details', (cart) => applyMeta(cart, values))
      } catch (error) {
        ui.toast(error instanceof Error ? error.message : String(error), 'error')
      }
    } finally {
      detailsOpen = false
    }
  }

  // ── export, import, replace, leave ─────────────────────────────────────────────
  let exportOpen = false
  /** @returns {Promise<boolean>} true when the user took a copy */
  async function exportCart() {
    if (exportOpen || gone) return false
    exportOpen = true
    try {
      const { exported, text } = await exportCartDialog(ui, workspace)
      if (exported && text !== null) {
        exportedText = text
        if (!gone) bar.refresh()
      }
      return exported
    } finally {
      exportOpen = false
    }
  }

  /**
   * Before the workspace cart is replaced: ask, unless there is nothing to lose.
   * @param {string} incoming  what replaces it, as it reads after "Loading …"
   * @returns {Promise<boolean>} true to go ahead
   */
  async function askBeforeReplacing(incoming) {
    while (isUnexported()) {
      const answer = await replaceDialog(ui, { title: displayTitle(workspace.cart), incoming })
      if (gone || answer === 'keep') return false
      if (answer === 'replace') return true
      await exportCart()
      if (gone) return false
    }
    return true
  }

  /** Put checked cart text into the workspace and keep it across a reload. */
  function loadCartText(text, source) {
    try {
      workspace.load(text)
    } catch (error) {
      ui.toast(error instanceof Error ? error.message : String(error), 'error')
      return false
    }
    exportedText = null
    app.saveDraft({ quiet: true })
    ui.toast(`Loaded “${displayTitle(workspace.cart)}”${source ? ` from ${source}` : ''}`, 'ok')
    // The address may still name a library game; the workspace no longer holds it.
    settleRoute()
    return true
  }

  let importOpen = false
  async function importCart() {
    if (importOpen || gone) return
    importOpen = true
    try {
      const result = await importDialog(ui, { beforeLoad: (cart) => askBeforeReplacing(`“${displayTitle(cart)}”`) })
      if (result && !gone) loadCartText(result.text, result.source)
    } finally {
      importOpen = false
    }
  }

  /** A file dropped on the studio. */
  async function importFile(file) {
    if (gone || importOpen) return
    let raw
    try {
      raw = await file.text()
    } catch {
      ui.toast(`"${file.name}" could not be read.`, 'error')
      return
    }
    if (gone) return
    const read = readCartText(raw, { source: file.name })
    if (!read.ok) {
      await ui.dialog({
        title: 'That file was not loaded',
        icon: 'warning',
        size: 'md',
        class: 'studio-dialog-refused',
        body: h('p.studio-prewrap', null, read.message),
        actions: [{ label: 'OK', kind: 'primary', value: null }],
      })
      return
    }
    if (!(await askBeforeReplacing(`“${displayTitle(read.cart)}” from ${file.name}`)) || gone) return
    loadCartText(read.text, file.name)
  }

  async function goBack() {
    if (gone) return
    while (isUnexported()) {
      const draftSaved = app.saveDraft({ quiet: true })
      const answer = await leaveDialog(ui, { title: displayTitle(workspace.cart), draftSaved })
      if (gone || answer === 'stay') return
      if (answer === 'leave') break
      await exportCart()
      if (gone) return
    }
    app.navigate('#library')
  }

  // ── the route ──────────────────────────────────────────────────────────────────
  /** When the address names a library game the workspace does not hold, make it plain '#studio'. */
  function settleRoute() {
    setTimeout(() => {
      if (gone) return
      const route = app.route
      if (route.view === 'studio' && route.slug && route.slug !== workspace.slug) app.navigate('#studio')
    }, 0)
  }

  /**
   * "#studio-<slug>" when the workspace already holds that game with edits keeps the
   * edits (a reload must not lose them), which left no way back to the game as the
   * library has it. Say which copy is on screen, and offer to start over.
   * @param {string} slug
   */
  function offerStartOver(slug) {
    if (gone || workspace.slug !== slug || !workspace.dirty) return
    ui.toast(`Your edited copy of “${displayTitle(workspace.cart)}”`, 'info', {
      duration: 8000,
      action: { label: 'Start over', onClick: () => void startOver(slug) },
    })
  }

  /** Put the library's copy of the game back in the workspace, after asking. */
  async function startOver(slug) {
    if (gone || workspace.slug !== slug) return
    const game = await fetchGame(slug)
    if (gone || workspace.slug !== slug) return
    if (!game.ok) return void ui.toast(`${game.message} The studio is still showing your copy.`, 'error')
    if (!(await askBeforeReplacing(`“${game.title}” from the library`)) || gone) return
    const loaded = putGame(slug, game.text)
    ui.toast(loaded.ok ? `Started over from the library’s “${game.title}”` : loaded.message, loaded.ok ? 'ok' : 'error')
  }

  let slugRequest = 0
  /** Open a library game in the studio that is already on screen. */
  async function openSlug(slug) {
    if (!slug || gone) return
    if (workspace.slug === slug) return offerStartOver(slug)
    const request = ++slugRequest
    const stale = () => gone || request !== slugRequest
    const refuse = (message) => {
      ui.toast(`${message} The studio is still showing “${displayTitle(workspace.cart)}”.`, 'error')
      settleRoute()
    }
    // Fetch before asking: there is no point in a question about a game that is not there.
    root.dataset.state = 'loading'
    const game = await fetchGame(slug)
    if (stale()) return
    root.dataset.state = 'ready'
    if (!game.ok) return refuse(game.message)
    const agreed = await askBeforeReplacing(`“${game.title}” from the library`)
    if (stale()) return
    if (!agreed) return settleRoute()
    const loaded = putGame(slug, game.text)
    if (!loaded.ok) refuse(loaded.message)
  }

  // ── the top bar ────────────────────────────────────────────────────────────────
  const undo = () => workspace.canUndo && workspace.undo()
  const redo = () => workspace.canRedo && workspace.redo()
  const bar = createBar({
    ui,
    workspace,
    isUnexported,
    actions: { back: goBack, details: openDetails, undo, redo, importCart, exportCart },
  })
  app.bar.appendChild(bar.el)

  const showTitle = () => app.setTitle(`${displayTitle(workspace.cart)} · Studio`)

  // ── following the workspace ────────────────────────────────────────────────────
  /** @type {{ dismiss(): void } | null} */
  let historyToast = null
  const onChange = (event) => {
    bar.refresh()
    const detail = event.detail ?? {}
    if (detail.section === 'meta') showTitle()
    // An undo or redo of something the tool on screen does not show would go unseen.
    if ((detail.kind === 'undo' || detail.kind === 'redo') && detail.section === detail.sections?.[0]) {
      const visible = (detail.sections ?? []).some((section) => toolForSection(section) === deck.active)
      if (!visible) {
        // One note at a time: holding mod+Z must not pile them up.
        historyToast?.dismiss()
        historyToast = ui.toast(`${detail.kind === 'undo' ? 'Undid' : 'Redid'}: ${detail.label}`, 'info', { duration: 2000 })
      }
    }
  }
  const onLoad = () => {
    exportedText = null
    bar.refresh()
    showTitle()
  }
  workspace.addEventListener('change', onChange)
  workspace.addEventListener('load', onLoad)

  // ── shortcuts ──────────────────────────────────────────────────────────────────
  // Bound on the document while the studio is mounted, so that they also work when
  // focus is in the top bar or nowhere. A tool's own binding of the same chord wins
  // while focus is inside the tool. mod+S (save a draft) belongs to the shell.
  const unbind = [
    ui.keys.bind(document, 'mod+enter', () => {
      preview.run()
    }),
    ui.keys.bind(document, 'mod+z', () => {
      undo()
    }),
    ui.keys.bind(document, 'mod+shift+z', () => {
      redo()
    }),
  ]

  const stopDrops = ui.dropTarget(root, { onFiles: (files) => importFile(files[0]) })

  // ── go ─────────────────────────────────────────────────────────────────────────
  el.appendChild(root)
  showTitle()
  bar.refresh()
  await Promise.race([showTool(firstTool), new Promise((resolve) => setTimeout(resolve, FIRST_TOOL_WAIT_MS))])

  if (startProblem) {
    ui.toast(`${startProblem} The studio is showing “${displayTitle(workspace.cart)}”.`, 'error')
    settleRoute()
  }
  if (pendingSlug) openSlug(pendingSlug)
  else if (firstSlug) offerStartOver(firstSlug)

  return {
    unmount() {
      if (gone) return
      gone = true
      closeLayers()
      for (const off of unbind) off()
      stopDrops()
      workspace.removeEventListener('change', onChange)
      workspace.removeEventListener('load', onLoad)
      deck.destroy()
      preview.destroy()
      bar.destroy()
      root.remove()
    },
    /** '#studio' ↔ '#studio-<slug>' while the studio is open. */
    update(route) {
      // The shell has just set the route's generic title; the cart's name belongs in it.
      showTitle()
      if (route.slug) openSlug(route.slug)
    },
  }
}

/** Dismiss any dialog or menu that is still open, as Escape would. */
function closeLayers() {
  for (let i = 0; i < 8; i++) {
    const layers = document.querySelectorAll('[data-lt-layer]:not(.is-leaving)')
    const top = layers[layers.length - 1]
    if (!top) return
    top.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    // A layer that Escape does not close is not ours to tear down.
    if (top.isConnected && !top.classList.contains('is-leaving')) return
  }
}
