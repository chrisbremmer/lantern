// A cartridge on the library shelf: the plastic, the window with the live poster, the
// label and the two actions. The library view (web/views/library.js) decides when a
// card loads, what it shows and when it plays; this module only draws.

import * as ui from '../../lib/ui.js'
import { blitFrame, SCREEN_W, SCREEN_H } from '../../lib/runtime/video.js'
import { byline, brokenCard, faultNote } from './shelf.js'

const { h } = ui

// One RGBA buffer for every card: a poster is converted into it and copied to the
// card's own canvas straight away.
let sharedImage = null
let sharedWords = null
const sharedLut = new Uint32Array(16)

function paint(ctx, pixels, palette) {
  if (!ctx) return
  if (sharedImage === null) {
    sharedImage = new ImageData(SCREEN_W, SCREEN_H)
    sharedWords = new Uint32Array(sharedImage.data.buffer)
  }
  blitFrame(pixels, palette, sharedWords, sharedLut)
  ctx.putImageData(sharedImage, 0, 0)
}

/** The top of a cartridge: the grip. */
function shoulder() {
  return h('div.library-cart__shoulder', { 'aria-hidden': 'true' })
}

/** The bottom of a cartridge: the edge connector with its contacts. */
function connector() {
  return h('div.library-cart__connector', { 'aria-hidden': 'true' })
}

/**
 * @typedef {'idle' | 'loading' | 'ready' | 'broken'} CardState
 *
 * @typedef {object} GameCard
 * @property {HTMLElement} el            the <li>
 * @property {string} slug
 * @property {object} entry              the library index entry
 * @property {number} index              position on the shelf
 * @property {CardState} state
 * @property {boolean} visible           in or near the viewport
 * @property {object | null} run         the headless game behind the poster (a PosterRun), when one is kept
 * @property {number} readyTick          the tick the poster frame was taken at
 * @property {(layout: import('./shelf.js').ShelfLayout) => void} setLayout
 * @property {() => void} setLoading
 * @property {(run: object) => void} setReady      show the run's frame as the poster and keep the run
 * @property {(failure: object) => void} setBroken
 * @property {(pixels: Uint8Array, palette: Uint8Array) => void} draw
 * @property {() => void} drawPoster     put the poster frame back
 * @property {(lit: boolean) => void} setLit
 * @property {(playing: boolean) => void} setPlaying
 * @property {() => void} destroy
 */

/**
 * @param {object} o
 * @param {object} o.entry   a library index entry
 * @param {number} o.index
 * @param {'md' | 'lg'} [o.size]  the size of the buttons: 'lg' where there is a touch screen
 * @param {(card: GameCard, lit: boolean, how: 'pointer' | 'focus') => void} o.onLit  the pointer or the focus came or went
 * @param {(card: GameCard) => void} o.onRetry
 * @returns {GameCard}
 */
export function gameCard({ entry, index, size = 'md', onLit, onRetry }) {
  const titleId = ui.uid('cart-title')
  const playHref = `#play-${entry.slug}`
  const studioHref = `#studio-${entry.slug}`

  const canvas = ui.pixelCanvas({ width: SCREEN_W, height: SCREEN_H, scale: 1, class: 'library-cart__poster' })
  canvas.el.setAttribute('aria-hidden', 'true')
  const status = h('div.library-cart__status', { role: 'status' })
  // The window is a second way to Play for a mouse or a finger; the keyboard has the button.
  const windowEl = h('a.library-cart__window', { href: playHref, tabIndex: -1, 'aria-label': `Play ${entry.title}` }, canvas.el, status)

  const lamp = h('span.library-cart__lamp', { 'aria-hidden': 'true' })
  const genre = h('span.library-cart__genre', null, entry.genre || 'Game')
  const titleEl = h('h3.library-cart__title', { id: titleId })
  const by = byline(entry)
  const note = h('p.library-cart__note', { hidden: true })
  const actions = h('div.library-cart__actions')

  const body = h(
    'div.library-cart__body',
    null,
    h('div.library-cart__head', null, genre, lamp),
    windowEl,
    h('div.library-cart__label', null, titleEl, by && h('p.library-cart__by', null, by), entry.desc && h('p.library-cart__desc', null, entry.desc), note),
    actions
  )
  const el = h('li.library-cart', { dataset: { slug: entry.slug, state: 'idle', lit: 'false' } }, h('article', { 'aria-labelledby': titleId }, shoulder(), body, connector()))

  /** @type {{ pixels: Uint8Array, palette: Uint8Array } | null} */
  let poster = null
  let wrap = 0
  let compact = null
  let broken = null
  let playButton = null

  const drawTitle = () => {
    titleEl.textContent = ''
    titleEl.setAttribute('aria-label', entry.title)
    titleEl.appendChild(ui.pixelText(entry.title, { scale: 2, color: 'paper', wrap: wrap || undefined, decorative: true }))
  }

  const drawActions = () => {
    playButton = null
    // Next to Play in a narrow cartridge there is only room for the icon.
    const studio = compact && !broken
      ? ui.iconButton({ icon: 'studio', label: `Open ${entry.title} in the studio`, kind: 'default', size, href: studioHref, class: 'library-cart__studio' })
      : ui.button({ label: 'Open in studio', icon: 'studio', size, href: studioHref, class: 'library-cart__studio' })
    if (broken) {
      const open = broken.canOpen ? studio : null
      const retry = broken.canRetry ? ui.button({ label: 'Try again', icon: 'reset', size, onClick: () => onRetry(card), class: 'library-cart__play' }) : null
      if (open) {
        open.classList.add('library-cart__play')
        open.setAttribute('aria-label', `Open ${entry.title} in the studio`)
      }
      ui.replaceChildren(actions, retry, open)
      return
    }
    playButton = ui.button({ label: 'Play', icon: 'play', size, href: playHref, class: 'library-cart__play' })
    playButton.setAttribute('aria-label', `Play ${entry.title}`)
    studio.setAttribute('aria-label', `Open ${entry.title} in the studio`)
    ui.replaceChildren(actions, playButton, studio)
    markPrimary()
  }

  // Lantern yellow is "the one thing to press": only the lit card's Play wears it.
  const markPrimary = () => {
    if (playButton) playButton.classList.toggle('lt-btn--primary', el.dataset.lit === 'true')
  }

  /** @type {GameCard} */
  const card = {
    el,
    slug: entry.slug,
    entry,
    index,
    state: 'idle',
    visible: false,
    run: null,
    readyTick: 0,

    setLayout(layout) {
      canvas.setScale(layout.scale)
      // "Open in studio" in words needs room that thumb-sized buttons do not leave on a phone.
      const nextCompact = layout.posterW < (size === 'lg' ? 400 : 280)
      if (layout.titleWrap !== wrap) {
        wrap = layout.titleWrap
        drawTitle()
      }
      if (nextCompact !== compact) {
        compact = nextCompact
        drawActions()
      }
    },

    setLoading() {
      card.state = 'loading'
      el.dataset.state = 'loading'
      if (!status.firstChild) ui.replaceChildren(status, ui.loading(`Building ${entry.title}`, { hideLabel: true }))
    },

    setReady(run) {
      card.state = 'ready'
      card.run = run
      card.readyTick = run.tick
      poster = { pixels: run.pixels, palette: run.palette }
      el.dataset.state = 'ready'
      status.textContent = ''
      paint(canvas.ctx, poster.pixels, poster.palette)
      const stopped = faultNote(run.fault, run.tick)
      note.hidden = stopped === ''
      note.textContent = stopped
      if (broken) {
        broken = null
        drawActions()
      }
    },

    setBroken(failure) {
      card.state = 'broken'
      card.run = null
      poster = null
      broken = brokenCard(failure)
      el.dataset.state = 'broken'
      ui.replaceChildren(
        status,
        ui.icon('error', { scale: 2 }),
        // Short enough for the smallest window: 16 characters of 12 px.
        ui.pixelText(broken.heading, { scale: 2, color: 'ember', label: `Broken cartridge: ${broken.heading.toLowerCase()}` })
      )
      note.hidden = false
      note.textContent = broken.text
      drawActions()
    },

    draw(pixels, palette) {
      paint(canvas.ctx, pixels, palette)
    },

    drawPoster() {
      if (poster) paint(canvas.ctx, poster.pixels, poster.palette)
    },

    setLit(lit) {
      el.dataset.lit = String(Boolean(lit))
      markPrimary()
    },

    setPlaying(playing) {
      if (playing) el.dataset.playing = 'true'
      else delete el.dataset.playing
    },

    destroy() {
      canvas.destroy()
      card.run = null
      poster = null
    },
  }

  // A mouse lights the card it is over; a finger does not hover, so touches are left
  // to the view (it lights the card in the middle of the screen).
  el.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'touch') onLit(card, true, 'pointer')
  })
  el.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'touch') onLit(card, false, 'pointer')
  })
  el.addEventListener('focusin', () => onLit(card, true, 'focus'))
  el.addEventListener('focusout', (event) => {
    if (!(event.relatedTarget instanceof Node) || !el.contains(event.relatedTarget)) onLit(card, false, 'focus')
  })

  if (canvas.ctx) {
    canvas.ctx.fillStyle = ui.resolveColor('night')
    canvas.ctx.fillRect(0, 0, SCREEN_W, SCREEN_H)
  }
  drawTitle()
  return card
}

/**
 * The blank cartridge at the end of the shelf.
 * @param {{ onNew: () => void, size?: 'md' | 'lg' }} o
 * @returns {{ el: HTMLElement, setLayout(layout: import('./shelf.js').ShelfLayout): void }}
 */
export function newCartCard({ onNew, size = 'md' }) {
  const titleId = ui.uid('cart-title')
  const titleEl = h('h3.library-cart__title', { id: titleId, 'aria-label': 'New cart' }, ui.pixelText('New cart', { scale: 2, color: 'paper', decorative: true }))
  const windowEl = h(
    'button.library-cart__window.library-cart__window--blank',
    { type: 'button', tabIndex: -1, 'aria-label': 'Start a new cart in the studio', onClick: onNew },
    h('span.library-cart__blank', { 'aria-hidden': 'true' }, ui.icon('plus', { scale: 4 }))
  )
  const el = h(
    'li.library-cart.library-cart--new',
    { dataset: { state: 'new', lit: 'false' } },
    h(
      'article',
      { 'aria-labelledby': titleId },
      shoulder(),
      h(
        'div.library-cart__body',
        null,
        h('div.library-cart__head', null, h('span.library-cart__genre', null, 'Blank'), h('span.library-cart__lamp', { 'aria-hidden': 'true' })),
        windowEl,
        h(
          'div.library-cart__label',
          null,
          titleEl,
          h('p.library-cart__desc', null, 'Start from a small game that already runs: a lantern, a room, a tune. Change anything.')
        ),
        h('div.library-cart__actions', null, ui.button({ label: 'New cart', icon: 'plus', size, onClick: onNew, class: 'library-cart__play' }))
      ),
      connector()
    )
  )
  const light = (lit) => {
    el.dataset.lit = String(lit)
  }
  el.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'touch') light(true)
  })
  el.addEventListener('pointerleave', () => light(el.contains(document.activeElement)))
  el.addEventListener('focusin', () => light(true))
  el.addEventListener('focusout', (event) => {
    if (!(event.relatedTarget instanceof Node) || !el.contains(event.relatedTarget)) light(false)
  })
  return {
    el,
    setLayout(layout) {
      windowEl.style.width = `${layout.posterW}px`
      windowEl.style.height = `${layout.posterH}px`
    },
  }
}
