// The manual (docs/spec/08-web.md §6): quick start, tutorial, language guide, the
// generated built-in reference, hardware, cart format and cheat sheet.
//
//   #manual                    the contents
//   #manual-<page>             a page:            #manual-wick
//   #manual-<page>-<section>   a section of it:   #manual-wick-loops
//   #manual-fn-<name>          a built-in:        #manual-fn-tile-set
//   #manual-const-<name>       a constant:        #manual-const-btn-a
//
// The content is data under web/manual/ (text files and two small modules); the
// modules in web/views/manual/ parse it, generate the reference tables from src/spec/,
// index it for the search and turn it into DOM. This file is the view: layout,
// navigation, search box, "Try it".

import { manualLoader } from './manual/book.js'
import { buildIndex, search } from './manual/search.js'
import { renderBlocks, anchorId } from './manual/render.js'
import { createPictures } from './manual/pictures.js'
import { exampleCartText } from './manual/examples.js'
import { readPlace, restoreTop } from './manual/place.js'

const MANUAL_URL = new URL('../manual/', import.meta.url)

/** Words of a mistyped address that say nothing about what was meant. */
const FILLER = new Set(['the', 'and', 'for', 'not', 'such', 'page', 'manual', 'with', 'how'])

/**
 * The manual, fetched and parsed once per page load and shared by every mount. A load
 * that failed is not kept: the next call fetches again.
 */
const fetchManual = manualLoader(
  async (file) => {
    const response = await fetch(new URL(file, MANUAL_URL))
    if (!response.ok) throw new Error(`web/manual/${file} could not be loaded (HTTP ${response.status}).`)
    return response.text()
  },
  (manual) => ({ manual, index: buildIndex(manual) })
)

/** Where the reader was (web/views/manual/place.js); also kept in storage for reloads. */
const PLACE_KEY = 'lantern.manual.place'
/** @type {import('./manual/place.js').Place | null} */
let readingPlace = null

/**
 * @param {HTMLElement} el
 * @param {{ workspace: any, ui: typeof import('../lib/ui.js'), route: any, app: any }} ctx
 */
export function mount(el, ctx) {
  const { ui, app } = ctx
  const { h } = ui
  let alive = true
  let route = ctx.route
  /** @type {{ manual: any, index: any[] } | null} */
  let book = null
  /** The page id being shown: '' is the contents, null a page that does not exist. */
  let shownPage = /** @type {string | null | undefined} */ (undefined)
  let shownColumns = 0
  let query = ''
  let pictures = null
  const cleanups = []
  const placeStore = ui.storage(PLACE_KEY)
  /** The first page shown since this mount, or "Continue reading", returns to the reader's place. */
  let returning = true
  let placeTimer = 0

  // ── the frame ───────────────────────────────────────────────────────────────
  const searchField = ui.textField({
    label: 'Search the manual',
    hideLabel: true,
    icon: 'search',
    type: 'search',
    placeholder: 'Search the manual',
    class: 'manual-search__field',
    onInput: (value) => setQuery(value),
    onEnter: () => openResult(0),
  })
  searchField.input.setAttribute('aria-controls', 'manual-results')
  const searchHint = h('span.manual-search__hint', { 'aria-hidden': 'true' }, ui.kbd('/'))
  const contentsLink = ui.button({ label: 'Contents', icon: 'book', href: '#manual', size: 'md', class: 'manual-contents-link' })
  const navEl = h('nav.manual-nav', { 'aria-label': 'Manual contents' })
  const side = h('div.manual-side', null, h('div.manual-search', { role: 'search' }, contentsLink, searchField.el, searchHint), navEl)

  const article = h('article.manual-article.lt-prose')
  const results = h('section.manual-results', { id: 'manual-results', 'aria-label': 'Search results', hidden: true })
  const main = h('div.manual-main', { tabIndex: -1 }, article, results)
  const outline = h('nav.manual-outline', { 'aria-label': 'On this page' })
  const root = h('div.manual', { dataset: { state: 'loading' } }, side, main, outline)
  el.appendChild(root)

  article.appendChild(h('div.manual-wait', null, ui.loading('Opening the manual')))

  // ── keys ────────────────────────────────────────────────────────────────────
  cleanups.push(
    ui.keys.bind(document, '/', () => {
      searchField.focus()
    })
  )
  searchField.input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && query !== '') {
      event.preventDefault()
      event.stopPropagation()
      clearSearch()
    } else if (event.key === 'ArrowDown') {
      const first = /** @type {HTMLElement | null} */ (results.querySelector('a.manual-result'))
      if (first) {
        event.preventDefault()
        first.focus()
      }
    }
  })
  results.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Escape') return
    const links = /** @type {HTMLElement[]} */ ([...results.querySelectorAll('a.manual-result')])
    const at = links.indexOf(/** @type {HTMLElement} */ (document.activeElement))
    event.preventDefault()
    if (event.key === 'Escape') {
      clearSearch()
      searchField.focus()
    } else if (event.key === 'ArrowDown') links[Math.min(links.length - 1, at + 1)]?.focus()
    else if (at <= 0) searchField.focus()
    else links[at - 1].focus()
  })

  // A link to the address that is already showing changes no hash: handle it here, so
  // that a search result or an outline entry for the current place still works.
  root.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const link = /** @type {HTMLElement | null} */ (event.target instanceof Element ? event.target.closest('a[href^="#manual"]') : null)
    if (!link) return
    const hadQuery = query !== ''
    if (hadQuery) clearSearch()
    if (link.getAttribute('href') === location.hash) {
      event.preventDefault()
      show({ moveFocus: hadQuery })
    }
  })

  // The outline follows the reading position.
  let spyFrame = 0
  const onScroll = () => {
    if (spyFrame) return
    spyFrame = requestAnimationFrame(() => {
      spyFrame = 0
      markCurrentSection()
      notePlace()
      reading = readingBlock()
    })
  }
  main.addEventListener('scroll', onScroll, { passive: true })

  // The block at the top of the reading column, so that a change of width (a resized
  // window, a phone turned round) keeps the reader on the same text. The browser's own
  // scroll anchoring stands aside when the column itself changes size.
  /** @type {{ index: number, offset: number } | null} */
  let reading = null

  // Headings in the console font are canvases and cannot re-wrap by themselves.
  let resizeTimer = 0
  const resizeObserver =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          holdReadingBlock()
          clearTimeout(resizeTimer)
          resizeTimer = setTimeout(() => {
            if (!alive || !book || shownPage === undefined) return
            if (columnsNow() !== shownColumns) renderPage({ keepScroll: true })
          }, 120)
        })
      : null
  resizeObserver?.observe(main)

  /** Fetch the manual (again, after a failure) and show the page or the error card. */
  function open() {
    root.dataset.state = 'loading'
    article.replaceChildren(h('div.manual-wait', null, ui.loading('Opening the manual')))
    fetchManual().then(onOpened, onFailed)
  }

  function onOpened(loaded) {
    if (!alive) return
    book = loaded
    readingPlace = readPlace(readingPlace ?? placeStore.get(), (id) => book.manual.byId.has(id))
    root.dataset.state = 'ready'
    pictures = createPictures(book.manual.assetsText, main)
    renderNav()
    show({ moveFocus: false })
  }

  function onFailed(error) {
    if (!alive) return
    console.error('Lantern: the manual could not be loaded.', error)
    root.dataset.state = 'failed'
    // Try again fetches in place: navigating to the same address would change nothing.
    const retry = ui.button({ label: 'Try again', icon: 'reset', class: 'manual-retry', onClick: () => open() })
    article.replaceChildren(
      ui.emptyState({
        icon: 'error',
        title: 'The manual did not open',
        text: String(error?.message ?? error),
        actions: retry,
      })
    )
    if (main.contains(document.activeElement) || document.activeElement === document.body) retry.focus({ preventScroll: true })
  }

  open()

  // ── what the address means ──────────────────────────────────────────────────
  function target() {
    if (!book) return null
    return book.manual.resolve(route.page ?? null)
  }

  const href = (to) => (to.startsWith('#') ? to : `#manual-${to}`)

  /** How many characters of the console font fit across the article at scale 1. */
  function columnsNow() {
    const style = getComputedStyle(article)
    const width = article.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    // Steps of four columns, so that a scroll bar appearing does not redraw the page.
    return Math.max(24, Math.floor(width / 24) * 4)
  }

  function show({ moveFocus = true } = {}) {
    if (!book) return
    const found = target()
    const pageId = found === null ? null : found.page ? found.page.id : ''
    if (pageId !== shownPage || pageId === null) {
      shownPage = pageId
      renderPage()
      markNav()
    }
    if (query !== '') return
    const anchor = found?.anchor ? article.querySelector(`#${CSS.escape(anchorId(found.anchor))}`) : null
    const back = restoreTop({ place: readingPlace, pageId, hasAnchor: Boolean(anchor), returning })
    returning = false
    if (anchor) {
      anchor.scrollIntoView({ block: 'start' })
      flash(/** @type {HTMLElement} */ (anchor))
    } else {
      main.scrollTop = back ?? 0
    }
    if (moveFocus) main.focus({ preventScroll: true })
    markCurrentSection()
    notePlace()
    reading = readingBlock()
  }

  /** Remember where the reader is on a page (not the contents, not a search). */
  function notePlace() {
    if (!book || !shownPage || query !== '') return
    const current = /** @type {HTMLElement | null} */ (outline.querySelector('a.manual-outline__link.is-current'))
    const atTop = main.scrollTop < 40
    readingPlace = {
      page: shownPage,
      top: Math.round(main.scrollTop),
      section: current && !atTop ? (current.getAttribute('href') ?? '') : '',
      title: current && !atTop ? (current.textContent ?? '') : '',
    }
    clearTimeout(placeTimer)
    placeTimer = setTimeout(() => placeStore.set(readingPlace), 400)
  }

  let flashTimer = 0
  function flash(node) {
    article.querySelector('.is-target')?.classList.remove('is-target')
    node.classList.add('is-target')
    clearTimeout(flashTimer)
    flashTimer = setTimeout(() => node.classList.remove('is-target'), 1600)
  }

  // ── the contents column ─────────────────────────────────────────────────────
  function renderNav() {
    navEl.replaceChildren(
      ...book.manual.nav.map((group) =>
        h(
          'div.manual-nav__group',
          null,
          h('div.manual-nav__title', null, group.title),
          h(
            'ul.manual-nav__list',
            null,
            group.pages.map((page) => h('li', null, h('a.manual-nav__link', { href: href(page.id), dataset: { page: page.id } }, page.label)))
          )
        )
      )
    )
  }

  function markNav() {
    for (const link of navEl.querySelectorAll('a.manual-nav__link')) {
      if (/** @type {HTMLElement} */ (link).dataset.page === shownPage) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
    }
    navEl.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
    root.dataset.page = shownPage === null ? 'missing' : shownPage === '' ? 'contents' : shownPage
  }

  // ── a page ──────────────────────────────────────────────────────────────────
  function renderPage({ keepScroll = false } = {}) {
    const top = main.scrollTop
    pictures?.clear()
    shownColumns = columnsNow()
    const env = { href, onTry: tryExample, picture: (canvas, block) => pictures?.add(canvas, block), columns: shownColumns }
    if (shownPage === null) renderMissing()
    else if (shownPage === '') renderContents(env)
    else renderManualPage(book.manual.byId.get(shownPage), env)
    if (keepScroll) {
      main.scrollTop = top
      holdReadingBlock()
      // The outline was drawn afresh: mark the section being read again.
      markCurrentSection()
    }
  }

  /** The first block of the page that shows at the top of the reading column. */
  function readingBlock() {
    if (article.hidden) return null
    const top = main.getBoundingClientRect().top
    const blocks = [...article.children]
    const index = blocks.findIndex((block) => block.getBoundingClientRect().bottom > top)
    return index < 0 ? null : { index, offset: blocks[index].getBoundingClientRect().top - top }
  }

  /** Scroll so that the block last seen at the top of the column is there again. */
  function holdReadingBlock() {
    const block = reading && !article.hidden ? article.children[reading.index] : null
    if (!block || main.scrollTop === 0) return
    main.scrollTop += block.getBoundingClientRect().top - main.getBoundingClientRect().top - reading.offset
  }

  function renderManualPage(page, env) {
    const sections = page.sections.filter((section) => section.level === 2 || (section.level === 3 && section.entry))
    const toc =
      sections.length > 1
        ? h(
            'details.manual-toc',
            null,
            h('summary', null, 'On this page'),
            h('ol.manual-toc__list', null, sections.map((section) => h('li', { class: section.level === 3 ? 'manual-toc__sub' : null }, h('a', { href: href(section.route) }, section.title))))
          )
        : null
    const nodes = renderBlocks(page.blocks, env)
    // The list of sections goes right under the page title.
    if (toc) nodes.splice(1, 0, toc)
    const { prev, next } = book.manual.neighbours(page.id)
    article.replaceChildren(
      h('p.manual-crumb', null, h('a', { href: '#manual' }, 'Manual'), h('span', { 'aria-hidden': 'true' }, ' / '), page.group),
      ...nodes,
      h(
        'nav.manual-pager',
        { 'aria-label': 'Previous and next page' },
        prev ? h('a.manual-pager__link', { href: href(prev.id), rel: 'prev' }, h('span.manual-pager__dir', null, ui.icon('arrow-left', { scale: 1 }), 'Before'), h('span.manual-pager__name', null, prev.label)) : h('span'),
        next ? h('a.manual-pager__link.manual-pager__link--next', { href: href(next.id), rel: 'next' }, h('span.manual-pager__dir', null, 'Next', ui.icon('arrow-right', { scale: 1 })), h('span.manual-pager__name', null, next.label)) : h('span')
      )
    )
    outline.replaceChildren(
      ...(sections.length > 1
        ? [
            h('div.manual-outline__title', null, 'On this page'),
            h('ul.manual-outline__list', null, sections.map((section) => h('li', null, h('a', { class: ['manual-outline__link', section.level === 3 && 'manual-outline__link--sub'], href: href(section.route), dataset: { section: section.id } }, section.title)))),
          ]
        : [])
    )
    app.setTitle(`${page.title} · Manual`)
  }

  function renderContents(env) {
    const manual = book.manual
    article.replaceChildren(
      ui.heading('The Lantern manual', { level: 1, scale: env.columns >= 84 ? 3 : 2, wrap: Math.floor(env.columns / (env.columns >= 84 ? 3 : 2)), color: 'paper', class: 'manual-h manual-h1' }),
      h(
        'p.manual-lead',
        null,
        'Lantern is a small imaginary game console that lives in this page: a 192 × 128 screen, sixteen colours, four sound channels and a language called Wick. This manual takes you from your first line of code to a finished game, and then tells you everything the machine can do.'
      ),
      h(
        'div.manual-start',
        null,
        ui.button({ label: 'Start here: your first program', icon: 'play', kind: 'primary', size: 'lg', href: href('start') }),
        ui.button({ label: 'Build a game step by step', icon: 'gamepad', size: 'lg', href: href('tutorial') })
      ),
      // replaceChildren() would print a null as the word "null": leave it out instead.
      ...[resumeLink()].filter(Boolean),
      ...manual.nav.map((group) =>
        h(
          'section.manual-group',
          null,
          h('h2.manual-group__title', null, group.title),
          h(
            'ul.manual-group__list',
            null,
            group.pages.map((page) => h('li', null, h('a.manual-card', { href: href(page.id) }, h('span.manual-card__name', null, page.label), h('span.manual-card__text', null, page.summary))))
          )
        )
      ),
      h('p.manual-foot', null, 'Looking for one thing? Press ', ui.kbd('/'), ' and type: the search covers every page and every built-in function.')
    )
    outline.replaceChildren()
    app.setTitle('Manual')
  }

  /** "Continue reading": back to the page and the place the reader left. */
  function resumeLink() {
    const page = readingPlace ? book.manual.byId.get(readingPlace.page) : null
    if (!page) return null
    const where = readingPlace.title ? `${page.label} · ${readingPlace.title}` : page.label
    return h(
      'p.manual-resume',
      null,
      h('span.manual-resume__label', null, 'Continue reading'),
      h(
        'a.manual-resume__link',
        {
          href: href(page.id),
          onClick: () => {
            returning = true
          },
        },
        ui.icon('arrow-right', { scale: 1 }),
        h('span', null, where)
      )
    )
  }

  function renderMissing() {
    // The words of the address, tried together and then one by one.
    const words = String(route.page ?? '').split('-').filter((word) => word.length > 2 && !FILLER.has(word))
    let near = search(book.index, words.join(' '), 6)
    if (near.length === 0) {
      const seen = new Set()
      near = words
        .flatMap((word) => search(book.index, word, 3))
        .filter((result) => !seen.has(result.route) && seen.add(result.route))
        .sort((x, y) => y.score - x.score)
        .slice(0, 6)
    }
    article.replaceChildren(
      ui.emptyState({
        icon: 'book',
        title: 'No such page',
        text: `The manual has no page at ${route.hash}. It may have been renamed.`,
        actions: ui.button({ label: 'Open the contents', icon: 'book', kind: 'primary', href: '#manual' }),
      }),
      ...(near.length > 0 ? [h('div.manual-near', null, h('h2.manual-group__title', null, 'Perhaps one of these'), resultList(near))] : [])
    )
    outline.replaceChildren()
    app.setTitle('Manual')
  }

  function markCurrentSection() {
    const links = /** @type {HTMLElement[]} */ ([...outline.querySelectorAll('a.manual-outline__link')])
    if (links.length === 0) return
    const line = main.getBoundingClientRect().top + 96
    let current = links[0]
    for (const link of links) {
      const heading = article.querySelector(`#${CSS.escape(anchorId(link.dataset.section ?? ''))}`)
      if (heading && heading.getBoundingClientRect().top <= line) current = link
    }
    for (const link of links) link.classList.toggle('is-current', link === current)
  }

  // ── search ──────────────────────────────────────────────────────────────────
  function setQuery(value) {
    query = value.trim()
    if (!book) return
    if (query === '') {
      showArticle()
      return
    }
    const found = search(book.index, query, 30)
    root.dataset.search = 'on'
    article.hidden = true
    results.hidden = false
    results.replaceChildren(
      h('p.manual-results__count', { role: 'status' }, found.length === 0 ? `Nothing in the manual matches "${query}".` : `${found.length === 30 ? 'The best 30 matches' : found.length === 1 ? '1 match' : `${found.length} matches`} for "${query}"`),
      found.length === 0
        ? ui.emptyState({
            icon: 'search',
            title: 'Nothing found',
            text: 'Try one word, or the start of one: "spri" finds sprite, "colo" finds colour.',
            actions: ui.button({ label: 'Clear the search', icon: 'close', onClick: () => clearSearch({ focus: true }) }),
            compact: true,
          })
        : resultList(found)
    )
    main.scrollTop = 0
  }

  function resultList(found) {
    return h(
      'ol.manual-results__list',
      null,
      found.map((result) =>
        h(
          'li',
          null,
          h(
            'a.manual-result',
            { href: href(result.route), dataset: { kind: result.kind } },
            h('span.manual-result__where', null, result.kind === 'page' ? 'Page' : result.pageTitle),
            h('span.manual-result__title', { class: result.kind === 'entry' ? 'manual-result__title--code' : null }, result.title),
            h('span.manual-result__text', null, result.snippet.map((part) => (part.hit ? h('mark', null, part.text) : part.text)))
          )
        )
      )
    )
  }

  function showArticle() {
    delete root.dataset.search
    results.hidden = true
    results.replaceChildren()
    article.hidden = false
  }

  function clearSearch({ focus = false } = {}) {
    query = ''
    searchField.set('')
    showArticle()
    if (focus) searchField.focus()
  }

  function openResult(n) {
    const link = /** @type {HTMLElement | undefined} */ (results.querySelectorAll('a.manual-result')[n])
    link?.click()
  }

  // ── Try it ──────────────────────────────────────────────────────────────────
  async function tryExample(block, button) {
    let text
    try {
      text = exampleCartText(block, book.manual.assetsText)
    } catch (error) {
      ui.toast(`This example could not be prepared: ${error?.message ?? error}`, 'error')
      return
    }
    const workspace = ctx.workspace
    if (workspace.dirty) {
      const title = workspace.cart?.meta?.title || 'Your cart'
      const replace = await ui.confirmDialog({
        title: 'Replace your cart?',
        body: `"${title}" has changes that are not saved to a file. Opening this example puts it in the workspace instead, and those changes are lost.`,
        confirmLabel: 'Open the example',
        cancelLabel: 'Keep my cart',
        danger: true,
        icon: 'warning',
      })
      if (!replace) {
        if (alive) button.focus()
        return
      }
      // The reader went elsewhere while the question was open: do not pull them back.
      if (!alive) return
    }
    try {
      workspace.load(text)
    } catch (error) {
      ui.toast(`The example could not be opened: ${error?.message ?? error}`, 'error')
      return
    }
    // So that a reload in the studio still has the example.
    app.saveDraft({ quiet: true })
    // The studio needs a wide window (docs/spec/08-web.md §6); on a phone the example
    // opens in the player instead.
    const wide = typeof matchMedia !== 'function' || matchMedia('(min-width: 900px)').matches
    if (!wide) ui.toast('Opened in the player: the studio needs a wider screen', 'info')
    app.navigate(wide ? '#studio' : '#play')
  }

  return {
    update(next) {
      route = next
      if (query !== '') clearSearch()
      show()
    },
    unmount() {
      alive = false
      for (const off of cleanups) off()
      main.removeEventListener('scroll', onScroll)
      resizeObserver?.disconnect()
      clearTimeout(resizeTimer)
      clearTimeout(flashTimer)
      cancelAnimationFrame(spyFrame)
      clearTimeout(placeTimer)
      if (readingPlace) placeStore.set(readingPlace)
      pictures?.clear()
      root.remove()
    },
  }
}
