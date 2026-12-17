// The library: a shelf of cartridges (docs/spec/08-web.md §6).
//
// Every card's picture is the game itself: the cart is built in the page and run with
// no screen and no sound to its poster tick, a few milliseconds per frame, when the
// card comes into view. The card under the pointer (or holding the focus, or in the
// middle of a phone's screen) plays on for a few seconds.
//
//   web/views/library/shelf.js       sizes and wording (no DOM)
//   web/views/library/scheduler.js   background work in slices (no DOM)
//   web/views/library/poster-job.js  load → build → boot → run to the poster (no DOM)
//   web/views/library/card.js        one cartridge

import { library, LibraryError } from '../lib/library.js'
import { TickClock } from '../lib/runtime/clock.js'
import { FrameScheduler } from './library/scheduler.js'
import { posterJob } from './library/poster-job.js'
import { gameCard, newCartCard } from './library/card.js'
import { shelfLayout, shelfCount, PREVIEW_TICKS } from './library/shelf.js'

/** Cards this far outside the visible part of the page are built ahead of time. */
const AHEAD = '240px'

/** Priorities for the scheduler: lower runs first. */
const PRIORITY_LIT = -1
const PRIORITY_OFFSCREEN = 100000

/**
 * Where the shelf was left: coming back to it (Back from a game, or the Library tab)
 * finds the same place, and the keyboard on the card that was opened. Kept for the
 * life of the page only.
 */
const shelfMemory = { slug: /** @type {string | null} */ (null), scrollTop: 0, width: 0 }

function matches(query) {
  try {
    return typeof matchMedia === 'function' && matchMedia(query).matches
  } catch {
    return false
  }
}

/**
 * @param {HTMLElement} el
 * @param {{ workspace: any, ui: typeof import('../lib/ui.js'), route: object, app: any }} ctx
 */
export function mount(el, ctx) {
  const { ui, app, workspace } = ctx
  const { h } = ui
  const games = library

  // Thumb-sized buttons where there is a touch screen.
  const size = matches('(any-pointer: coarse)') ? 'lg' : 'md'
  const count = h('p.library-shelf__count', { role: 'status' }, 'Opening the shelf…')
  const shelf = h('ul.library-shelf', { role: 'list' })
  const notice = h('div.library-notice')
  const root = h(
    'div.library',
    null,
    h(
      'header.library-hero',
      null,
      h('h1.library-hero__mark', { 'aria-label': 'Lantern' }, ui.wordmark({ scale: 4 })),
      h(
        'p.library-hero__text',
        null,
        'A fantasy console that fits in a browser tab: 192 by 128 pixels, sixteen colours, four voices. Pick a cartridge and play, or open it in the studio and take it apart.'
      ),
      h(
        'nav.library-hero__links',
        { 'aria-label': 'Make and learn' },
        ui.button({ label: 'Open the studio', icon: 'studio', size, href: '#studio' }),
        ui.button({ label: 'Read the manual', icon: 'book', size, href: '#manual' })
      )
    ),
    h('section.library-games', { 'aria-label': 'Games' }, h('div.library-shelf__head', null, ui.heading('Cartridges', { level: 2, scale: 2 }), count), notice, shelf)
  )
  el.appendChild(root)

  let alive = true
  /** @type {import('./library/card.js').GameCard[]} */
  let cards = []
  /** @type {Map<Element, import('./library/card.js').GameCard>} */
  const cardOf = new Map()
  let layout = null
  const reducedMotion = matches('(prefers-reduced-motion: reduce)')
  const noHover = matches('(hover: none)')

  const scheduler = new FrameScheduler({
    onError: (slug, error) => {
      const card = cards.find((c) => c.slug === slug)
      console.warn(`Lantern library: the poster of "${slug}" failed.`, error)
      if (card && card.state !== 'ready') card.setBroken({ stage: 'boot', message: `${card.entry.title} could not be shown (${error instanceof Error ? error.message : String(error)}).` })
    },
  })

  // ── the new-cart card ─────────────────────────────────────────────────────────
  const blank = newCartCard({
    size,
    onNew: async () => {
      if (workspace.dirty) {
        const title = workspace.cart?.meta?.title || 'your cart'
        const ok = await ui.confirmDialog({
          title: 'Start a new cart?',
          body: `The studio holds unsaved changes to ${title}. A new cart replaces them. Export the cart first if you want to keep it.`,
          confirmLabel: 'Replace it',
          cancelLabel: 'Keep my cart',
          danger: true,
        })
        if (!ok || !alive) return
      }
      try {
        if (typeof workspace.loadNew === 'function') workspace.loadNew()
        else workspace.load('')
      } catch (error) {
        ui.toast(error instanceof Error ? error.message : String(error), 'error')
        return
      }
      app.navigate('#studio')
    },
  })

  // ── layout ────────────────────────────────────────────────────────────────────
  const applyLayout = () => {
    const style = getComputedStyle(root)
    const width = root.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    if (!(width > 0)) return
    const next = shelfLayout({ width, dpr: globalThis.devicePixelRatio, cards: cards.length + 1 })
    if (layout && next.scale === layout.scale && next.columns === layout.columns && next.gap === layout.gap) return
    layout = next
    shelf.style.setProperty('--cart-w', `${next.cardWidth}px`)
    shelf.style.setProperty('--poster-w', `${next.posterW}px`)
    shelf.style.setProperty('--poster-h', `${next.posterH}px`)
    shelf.style.setProperty('--shelf-gap', `${next.gap}px`)
    shelf.style.setProperty('--shelf-columns', String(next.columns))
    shelf.dataset.columns = String(next.columns)
    for (const card of cards) card.setLayout(next)
    blank.setLayout(next)
  }
  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => applyLayout()) : null
  resizeObserver?.observe(root)

  // ── posters ───────────────────────────────────────────────────────────────────
  const priorityOf = (card) => (card === lit ? PRIORITY_LIT : card.visible ? card.index : PRIORITY_OFFSCREEN + card.index)

  /** Queue the work that gives a card its picture (or winds its game back to the poster). */
  const queue = (card) => {
    if (scheduler.has(card.slug)) {
      scheduler.setPriority(card.slug, priorityOf(card))
      return
    }
    if (card.state === 'idle') card.setLoading()
    scheduler.add(
      card.slug,
      posterJob({
        load: () => games.game(card.slug),
        tick: card.entry.poster,
        demo: card.entry.demo,
        title: card.entry.title,
        done: (result) => {
          if (!alive) return
          if (!result.ok) {
            card.setBroken(result.failure)
            return
          }
          const first = card.state !== 'ready'
          if (first) card.setReady(result.run)
          else card.run = result.run
          // Off screen a card keeps its picture but not its machine.
          if (!card.visible && card !== lit) card.run = null
          if (card === lit) startPreview(card)
          else if (first) spotlight()
        },
      }),
      priorityOf(card)
    )
  }

  const observer =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              const card = cardOf.get(entry.target)
              if (!card) continue
              card.visible = entry.isIntersecting
              if (card.visible) {
                if (card.state === 'idle') queue(card)
                else if (scheduler.has(card.slug)) scheduler.setPriority(card.slug, priorityOf(card))
              } else {
                if (scheduler.has(card.slug)) scheduler.setPriority(card.slug, priorityOf(card))
                if (card !== lit) card.run = null
              }
            }
            spotlight()
          },
          { root: el.closest('.shell-view'), rootMargin: AHEAD }
        )
      : null

  // ── the lit card plays ────────────────────────────────────────────────────────
  /** @type {import('./library/card.js').GameCard | null} */
  let lit = null
  let previewFrame = 0
  let previewLeft = 0
  const clock = new TickClock()

  const stopPreview = (card) => {
    if (previewFrame) cancelAnimationFrame(previewFrame)
    previewFrame = 0
    card.setPlaying(false)
    // A game that has played on is no longer at its poster: show the poster again and
    // let go of the machine. The next visit winds a fresh one forward.
    if (card.run && card.run.tick !== card.readyTick) {
      card.run = null
      card.drawPoster()
    }
  }

  const startPreview = (card) => {
    if (reducedMotion || card.state !== 'ready' || previewFrame) return
    if (!card.run) {
      queue(card)
      return
    }
    if (!card.run.alive) return
    previewLeft = PREVIEW_TICKS
    clock.reset()
    card.setPlaying(true)
    const frame = (time) => {
      previewFrame = 0
      const run = card.run
      if (!alive || lit !== card || !run) return
      const before = run.pixels
      const ticks = Math.min(previewLeft, clock.advance(time))
      if (ticks > 0) previewLeft -= run.advance(ticks)
      if (run.pixels !== before) card.draw(run.pixels, run.palette)
      if (previewLeft > 0 && run.alive) previewFrame = requestAnimationFrame(frame)
      else card.setPlaying(false) // the last frame stays until the card stops being lit
    }
    previewFrame = requestAnimationFrame(frame)
  }

  const light = (card) => {
    if (lit === card) return
    if (lit) {
      const previous = lit
      lit = null
      previous.setLit(false)
      stopPreview(previous)
      if (scheduler.has(previous.slug)) scheduler.setPriority(previous.slug, priorityOf(previous))
    }
    lit = card
    if (!card) return
    card.setLit(true)
    if (card.state === 'idle' || scheduler.has(card.slug)) queue(card)
    else startPreview(card)
  }

  let hovered = null
  let focused = null
  const onLit = (card, on, how) => {
    if (how === 'pointer') hovered = on ? card : hovered === card ? null : hovered
    else focused = on ? card : focused === card ? null : focused
    light(on ? card : (hovered ?? focused))
    if (!on && !hovered && !focused) spotlight()
  }

  // Where nothing hovers (a phone), the card nearest the middle of the screen is lit.
  let spotlightTimer = 0
  const spotlight = () => {
    if (!noHover || reducedMotion || hovered || focused) return
    clearTimeout(spotlightTimer)
    spotlightTimer = setTimeout(() => {
      if (!alive || hovered || focused) return
      const view = el.closest('.shell-view') ?? document.documentElement
      const box = view.getBoundingClientRect()
      const middle = box.top + box.height / 2
      let best = null
      let bestDistance = Infinity
      for (const card of cards) {
        if (!card.visible || card.state !== 'ready') continue
        const rect = card.el.getBoundingClientRect()
        if (rect.bottom < box.top || rect.top > box.bottom) continue
        const distance = Math.abs(rect.top + rect.height / 2 - middle)
        if (distance < bestDistance) {
          best = card
          bestDistance = distance
        }
      }
      if (best && best !== lit) light(best)
    }, 250)
  }
  const scroller = el.closest('.shell-view')
  const onScroll = () => spotlight()
  if (noHover) scroller?.addEventListener('scroll', onScroll, { passive: true })

  // ── coming back ───────────────────────────────────────────────────────────────
  // The card whose Play or Open in studio was used is the one to come back to.
  const onShelfClick = (event) => {
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null
    const card = link && cardOf.get(link.closest('.library-cart'))
    if (card) shelfMemory.slug = card.slug
  }
  shelf.addEventListener('click', onShelfClick)

  let restored = false
  const restorePlace = () => {
    if (restored) return
    restored = true
    const { slug, scrollTop, width } = shelfMemory
    shelfMemory.slug = null
    const card = slug ? cards.find((c) => c.slug === slug) : null
    if (scroller) {
      // The same width lays the shelf out the same way; otherwise find the card itself.
      if (width === root.clientWidth && scrollTop > 0) scroller.scrollTop = scrollTop
      else if (card) card.el.scrollIntoView({ block: 'center' })
    }
    if (!card) return
    // After the shell has put the focus on the view (it does so once mount returns).
    requestAnimationFrame(() => {
      const active = document.activeElement
      if (!alive || !(active === null || active === document.body || active === scroller)) return
      card.el.querySelector('.library-cart__play')?.focus({ preventScroll: true })
    })
  }

  // ── the shelf ─────────────────────────────────────────────────────────────────
  const retry = (card) => {
    games.forget(card.slug)
    card.state = 'idle'
    queue(card)
  }

  const showShelf = (entries) => {
    for (const card of cards) card.destroy()
    cardOf.clear()
    observer?.disconnect()
    cards = entries.map((entry, index) => gameCard({ entry, index, size, onLit, onRetry: retry }))
    ui.replaceChildren(shelf, cards.map((card) => card.el), blank.el)
    count.textContent = shelfCount(cards.length)
    layout = null
    applyLayout()
    for (const card of cards) {
      cardOf.set(card.el, card)
      if (observer) observer.observe(card.el)
      else {
        card.visible = true
        queue(card)
      }
    }
    const problems = games.indexProblems ?? []
    ui.replaceChildren(
      notice,
      cards.length === 0 &&
        h('p.library-notice__text', null, 'There are no games on the shelf yet. Make the first one: the blank cartridge opens the studio with a small game that already runs.'),
      problems.length > 0 &&
        h(
          'p.library-notice__text',
          null,
          `${problems.length === 1 ? 'One entry' : `${problems.length} entries`} in games/index.json could not be read and ${problems.length === 1 ? 'is' : 'are'} not shown: ${problems.join('; ')}.`
        )
    )
    root.dataset.state = 'ready'
    restorePlace()
  }

  const showFailure = (error) => {
    const message = error instanceof LibraryError || error instanceof Error ? error.message : String(error)
    cards = []
    ui.replaceChildren(shelf, blank.el)
    count.textContent = 'No games to show'
    layout = null
    applyLayout()
    ui.replaceChildren(
      notice,
      ui.emptyState({
        icon: 'warning',
        title: 'The shelf could not be opened',
        text: [message, ' You can still make a cart of your own.'],
        actions: ui.button({ label: 'Try again', icon: 'reset', size, onClick: () => open() }),
        compact: true,
        class: 'library-notice__failure',
      })
    )
    root.dataset.state = 'failed'
  }

  const open = async () => {
    root.dataset.state = 'loading'
    count.textContent = 'Opening the shelf…'
    try {
      const entries = await games.index()
      if (alive) showShelf(entries)
    } catch (error) {
      if (alive) showFailure(error)
    }
  }

  // The blank cartridge is there from the first paint; the games join it.
  shelf.appendChild(blank.el)
  applyLayout()
  open()

  return {
    unmount() {
      if (root.dataset.state === 'ready' && scroller) {
        shelfMemory.scrollTop = scroller.scrollTop
        shelfMemory.width = root.clientWidth
      }
      alive = false
      clearTimeout(spotlightTimer)
      if (previewFrame) cancelAnimationFrame(previewFrame)
      scheduler.destroy()
      observer?.disconnect()
      resizeObserver?.disconnect()
      scroller?.removeEventListener('scroll', onScroll)
      shelf.removeEventListener('click', onShelfClick)
      for (const card of cards) card.destroy()
      cards = []
      cardOf.clear()
      root.remove()
    },
  }
}
