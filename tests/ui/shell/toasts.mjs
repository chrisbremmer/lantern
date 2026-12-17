// Toasts (ui.toast) cover no controls, and the same message twice is one toast.
//
//   node scripts/browser.js run tests/ui/shell/toasts.mjs
//
// For every view at 1280x800, 900x700 and a 390x844 phone (and every studio tool on
// the wide screens) it shows a few toasts and looks under each one, point by point,
// for a control: a button, link, field, tab, the split divider, a game or preview
// screen, the touch pad. Fixed chrome (tool bars, the Run bar, the player's deck, the
// pad) must never be under a toast. Controls in a page that scrolls (library cards,
// manual cards) may pass beneath a toast, because they can be scrolled out from under it.
//
// Screenshots: out/ui/shell/toasts-*.png.

import { check, equal, librarySlug } from './helpers.mjs'

const SIZES = [
  { w: 1280, h: 800, mobile: false },
  { w: 900, h: 700, mobile: false },
  { w: 390, h: 844, mobile: true },
]
const TOOLS = ['code', 'sprites', 'map', 'sound', 'debug']

const CONTROL = [
  'button',
  'a[href]',
  'input:not([type=hidden])',
  'select',
  'textarea',
  '[role=tab]',
  '[role=button]',
  '[tabindex]:not([tabindex="-1"])',
  '.lt-split__divider',
  '.lt-pixel-canvas',
  '.play-power',
  '[data-btn]',
  '[data-zone]',
].join(',')

/** Show as many toasts as can be on screen at once (four). Runs in the page. */
function showToasts() {
  const ui = window.lantern.ui
  for (const old of document.querySelectorAll('.lt-toast')) old.remove()
  ui.toast('Draft saved in this browser', 'ok', { duration: 0 })
  ui.toast('Build failed: 2 errors. The cart was not run.', 'error', { duration: 0, action: { label: 'Show', onClick() {} } })
  ui.toast('Copied to clipboard', 'info', { duration: 0 })
  ui.toast('Sprite cleared', 'info', { duration: 0, action: { label: 'Undo', onClick() {} } })
}

/** What lies under the toasts on screen, once they have slid in. Runs in the page. */
function probe(controlSelector) {
  const host = document.querySelector('.lt-toasts')
  const shown = [...host.children].filter((el) => el.getClientRects().length > 0)
  const rects = shown.map((el) => el.getBoundingClientRect())
  const describe = (el) =>
    `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/)[0] : ''} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}"`
  const scrolls = (el) => {
    for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node)
      if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1) return true
    }
    return document.scrollingElement.scrollHeight > innerHeight + 1
  }

  host.style.visibility = 'hidden'
  const fixed = new Set()
  const scrolling = new Set()
  for (const r of rects) {
    for (let y = r.top + 1; y < r.bottom; y += 4) {
      for (let x = r.left + 1; x < r.right; x += 4) {
        const control = document.elementFromPoint(x, y)?.closest(controlSelector)
        if (!control) continue
        ;(scrolls(control) ? scrolling : fixed).add(describe(control))
      }
    }
  }
  host.style.visibility = ''

  // The toasts' own buttons can be pressed: nothing sits on top of them.
  const reachable = [...host.querySelectorAll('.lt-toast__close')]
    .filter((b) => b.getClientRects().length > 0)
    .every((b) => {
      const r = b.getBoundingClientRect()
      return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
    })
  const inView = rects.every((r) => r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight)
  return { shown: shown.length, fixed: [...fixed], scrolling: [...scrolling], reachable, inView, rects: rects.map((r) => [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]) }
}

async function open(page, hash) {
  await page.goto(hash)
  await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted'`, 10000)
  if (hash.startsWith('#studio')) {
    await page.waitFor(`document.querySelector('.studio')?.dataset.state === 'ready' || document.querySelector('.shell-small') !== null`, 8000)
  }
  await page.wait(300)
}

export default async (page) => {
  const slug = librarySlug()

  // ── the same message twice is one toast ────────────────────────────────────────
  await page.size(1280, 800)
  await open(page, '#library')
  const same = await page.eval(() => {
    const ui = window.lantern.ui
    const first = ui.toast('Draft saved in this browser', 'ok')
    ui.toast('Copied to clipboard', 'ok')
    const second = ui.toast('Draft saved in this browser', 'ok')
    ui.toast('Draft saved in this browser', 'ok')
    const toasts = [...document.querySelectorAll('.lt-toast')]
    return {
      count: toasts.length,
      sameElement: first.el === second.el,
      last: toasts.at(-1).querySelector('.lt-toast__text').textContent,
      badge: toasts.at(-1).querySelector('.lt-toast__count').textContent,
      badgeShown: !toasts.at(-1).querySelector('.lt-toast__count').hidden,
      texts: toasts.map((t) => t.querySelector('.lt-toast__text').textContent),
    }
  })
  equal(same.count, 2, 'toasts on screen after "Draft saved" three times and "Copied" once')
  check(same.sameElement, 'a repeated message should return the toast already on screen')
  equal(same.last, 'Draft saved in this browser', 'the repeated toast moves to the front (last)')
  equal(same.badge, '×3', 'the repeated toast counts its repeats')
  check(same.badgeShown, 'the repeat count is shown')
  // The same text as an error is a different message.
  equal(await page.eval(() => (window.lantern.ui.toast('Draft saved in this browser', 'error'), document.querySelectorAll('.lt-toast').length)), 3, 'same text, other kind: a new toast')
  // A repeat starts the time again, and dismissing it lets the next one in.
  await page.eval(() => {
    for (const t of document.querySelectorAll('.lt-toast')) t.remove()
    window.__t = window.lantern.ui.toast('Once more', 'info', { duration: 400 })
  })
  await page.wait(300)
  await page.eval(() => window.lantern.ui.toast('Once more', 'info', { duration: 400 }))
  await page.wait(250)
  check(await page.eval(() => window.__t.el.isConnected && !window.__t.el.classList.contains('is-leaving')), 'a repeat should restart the toast’s time')
  await page.waitFor(`!window.__t.el.isConnected`, 2000)
  equal(await page.eval(() => (window.lantern.ui.toast('Once more', 'info'), document.querySelectorAll('.lt-toast').length)), 1, 'after it has gone the message is shown again')
  equal(await page.eval(() => document.querySelector('.lt-toast .lt-toast__count').hidden), true, 'a fresh toast has no count')

  // ── where they sit ─────────────────────────────────────────────────────────────
  const problems = []
  for (const { w, h, mobile } of SIZES) {
    await page.size(w, h, { mobile, touch: mobile })
    const routes = ['#library', `#play-${slug}`, '#play', '#manual', '#manual-wick', '#studio', '#kit']
    for (const hash of routes) {
      await open(page, hash)
      const wide = hash === '#studio' && (await page.exists('.studio'))
      for (const tool of wide ? TOOLS : [null]) {
        if (tool) {
          await page.eval((id) => document.querySelector(`.lt-tab[data-id=${id}]`)?.click(), tool)
          await page.waitFor(`document.querySelector('.studio')?.dataset.tool === '${tool}'`, 4000)
          await page.wait(200)
        }
        const where = `${w}x${h} ${hash}${tool ? ` (${tool})` : ''}`
        await page.eval(showToasts)
        await page.wait(400)
        const found = await page.eval(probe, CONTROL)
        console.log(`toasts: ${where}: ${found.shown} shown at ${JSON.stringify(found.rects)}${found.scrolling.length ? `; over scrolling content: ${found.scrolling.join(', ')}` : ''}`)
        if (found.shown < 1) problems.push(`${where}: no toast is visible`)
        if (!found.inView) problems.push(`${where}: a toast is partly off screen ${JSON.stringify(found.rects)}`)
        if (!found.reachable) problems.push(`${where}: something covers a toast's close button`)
        if (found.fixed.length) problems.push(`${where}: toasts cover ${found.fixed.join(', ')}`)
        await page.screenshot(`out/ui/shell/toasts-${w}-${hash.slice(1).replace(slug, 'slug')}${tool ? '-' + tool : ''}.png`)
      }
    }
  }
  await page.eval(() => {
    for (const t of document.querySelectorAll('.lt-toast')) t.remove()
  })
  if (problems.length) throw new Error(`toasts:\n  ${problems.join('\n  ')}`)
}
