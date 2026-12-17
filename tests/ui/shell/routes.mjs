// The shell: every route renders, unknown routes fall back to the library, views are
// swapped cleanly, the studio gives way to a note on narrow screens, and the keyboard
// can reach everything.
//
//   node scripts/browser.js run tests/ui/shell/routes.mjs
//
// Screenshots go to out/ui/shell/route-*.png (desktop) and route-*-phone.png.
// The run fails on any console error, uncaught exception or failed request.

import { check, equal, mounted, librarySlug, activeElement, focusRing, LANTERN_RGB } from './helpers.mjs'

export default async (page) => {
  const slug = librarySlug()
  const state = () =>
    page.eval(() => ({
      hash: location.hash,
      view: document.querySelector('#view').dataset.view,
      state: document.querySelector('#view').dataset.state,
      pages: document.querySelectorAll('#view > .shell-page').length,
      pageView: document.querySelector('#view > .shell-page')?.dataset.view,
      filled: (document.querySelector('#view > .shell-page')?.childElementCount ?? 0) > 0,
      title: document.title,
      current: [...document.querySelectorAll('.shell-nav__link[aria-current="page"]')].map((a) => a.getAttribute('href')),
      placeholder: document.querySelector('#view [data-placeholder]')?.dataset.placeholder ?? null,
    }))

  // ── every route of 08-web.md §3 renders ────────────────────────────────────────
  const routes = [
    { hash: '', view: 'about', title: 'About', current: ['#about'] },
    { hash: '#about', view: 'about', title: 'About', current: ['#about'] },
    { hash: '#library', view: 'library', title: 'Library', current: ['#library'] },
    { hash: '#play', view: 'play', title: 'Play', current: [] },
    { hash: `#play-${slug}`, view: 'play', title: 'Play', current: [] },
    { hash: '#studio', view: 'studio', title: 'Studio', current: ['#studio'] },
    { hash: `#studio-${slug}`, view: 'studio', title: 'Studio', current: ['#studio'] },
    { hash: '#manual', view: 'manual', title: 'Manual', current: ['#manual'] },
    { hash: '#manual-wick', view: 'manual', title: 'Manual', current: ['#manual'] },
    { hash: '#kit', view: 'kit', title: 'Component kit', current: [] },
  ]
  await page.size(1280, 800)
  await page.goto('#library')
  await page.waitFor(`document.querySelector('#app').dataset.state === 'ready'`)
  check(await page.eval(() => typeof window.lantern?.app?.navigate === 'function'), 'window.lantern.app is not there after boot')
  check(await page.eval(() => !window.lantern.workspace.missing), 'the shell fell back to the stand-in workspace: web/lib/workspace.js did not load')

  for (const route of routes) {
    await page.goto(route.hash === '' ? 'index.html' : route.hash)
    await mounted(page, route.view)
    const now = await state()
    equal(now.pages, 1, `${route.hash || '(no hash)'}: number of mounted pages`)
    check(now.filled, `${route.hash || '(no hash)'}: the view rendered nothing`)
    equal(now.pageView, route.view, `${route.hash || '(no hash)'}: page data-view`)
    check(now.title.includes(route.title) && now.title.endsWith('Lantern'), `${route.hash || '(no hash)'}: title is "${now.title}"`)
    equal(now.current, route.current, `${route.hash || '(no hash)'}: nav links marked current`)
    const name = route.hash === '' ? 'none' : route.hash.slice(1).replace(slug, 'slug')
    await page.screenshot(`out/ui/shell/route-${name}.png`)
  }

  // ── a view gets the route's argument ───────────────────────────────────────────
  await page.goto(`#play-${slug}`)
  await mounted(page, 'play')
  equal(await page.eval(() => window.lantern.route.slug), slug, 'route.slug for #play-<slug>')
  await page.goto('#manual-cheat-sheet')
  await mounted(page, 'manual')
  equal(await page.eval(() => window.lantern.route.page), 'cheat-sheet', 'route.page for #manual-<page>')
  if ((await state()).placeholder === 'manual') {
    check((await page.text('.lt-placeholder__facts')).includes('cheat-sheet'), 'the manual placeholder did not receive the page through update()')
  }

  // ── unknown, malformed and reserved hashes fall back to the library ────────────
  for (const bad of ['#nope', '#settings', '#comment-12', '#studio-a_b', '#studio-', '#manual-a_b']) {
    await page.goto('#kit')
    await mounted(page, 'kit')
    await page.eval((hash) => (location.hash = hash), bad)
    await mounted(page, 'library')
    equal((await state()).hash, '#library', `${bad} should be replaced by #library`)
  }

  // ── #play-<anything not on the shelf> is the player's missing-cart card ────────
  // (it used to be the library for #play- and #play-NotASlug, but the card for
  // #play-no-such-game). A slug in the wrong case is the game, and the address is tidied.
  const missingCard = () =>
    page.eval(() => ({
      view: document.querySelector('#view').dataset.view,
      hash: location.hash,
      title: document.title,
      heading: document.querySelector('.play-fault__head [aria-label]')?.getAttribute('aria-label') ?? null,
      text: document.querySelector('.play-fault .play-card__text, .play-card__text')?.textContent ?? null,
    }))
  const cards = {}
  for (const hash of ['#play-no-such-game', '#play-', '#play-not_a_slug', '#play--x']) {
    await page.goto('#kit')
    await mounted(page, 'kit')
    await page.eval((h) => (location.hash = h), hash)
    await mounted(page, 'play')
    await page.waitFor(`document.querySelector('.play')?.dataset.state === 'error'`, 5000)
    const now = await missingCard()
    cards[hash] = now
    equal(now.view, 'play', `${hash}: view`)
    equal(now.hash, hash, `${hash}: the address is left as it was`)
    equal(now.heading, 'NO CART IN THE SLOT', `${hash}: the player's card`)
    check(/no such game/i.test(now.title), `${hash}: the title should say there is no such game, not "${now.title}"`)
    check(typeof now.text === 'string' && now.text.length > 0, `${hash}: the card says why`)
  }
  console.log(`routes: missing-cart cards: ${JSON.stringify(Object.fromEntries(Object.entries(cards).map(([k, v]) => [k, v.text])))}`)
  await page.goto('#kit')
  await mounted(page, 'kit')
  await page.eval((h) => (location.hash = h), `#play-${slug.toUpperCase()}`)
  await page.waitFor(`location.hash === '#play-${slug}'`, 5000)
  await mounted(page, 'play')
  equal(await page.eval(() => window.lantern.route.slug), slug, `#play-${slug.toUpperCase()} is the game ${slug}`)

  // ── leaving a view removes it and empties its part of the top bar ──────────────
  await page.goto('#manual')
  await mounted(page, 'manual')
  await page.eval(() => {
    window.__oldPage = document.querySelector('#view > .shell-page')
    const marker = document.createElement('span')
    marker.id = 'bar-marker'
    marker.textContent = 'from the manual'
    window.lantern.app.bar.appendChild(marker)
    window.lantern.app.setTitle('A page')
  })
  equal(await page.eval(() => document.title), 'A page — Lantern', 'app.setTitle')
  await page.eval(() => window.lantern.app.navigate({ view: 'play' }))
  await mounted(page, 'play')
  check(await page.eval(() => !window.__oldPage.isConnected), 'the old view element is still in the document')
  check(!(await page.exists('#bar-marker')), 'the top-bar slot was not emptied when the view changed')
  check((await page.eval(() => document.title)).startsWith('Play'), 'the title override survived a view change')
  equal(await page.eval(() => document.activeElement.id), 'view', 'focus should move to the view after a route change')

  // Quick hops: only the last view stays.
  await page.eval(() => {
    location.hash = '#manual'
    location.hash = '#kit'
    location.hash = '#library'
  })
  await mounted(page, 'library')
  await page.wait(300)
  equal((await state()).pages, 1, 'pages mounted after three quick route changes')
  equal((await state()).pageView, 'library', 'view after three quick route changes')

  // ── the studio needs a wide screen ─────────────────────────────────────────────
  await page.size(800, 700)
  await page.goto(`#studio-${slug}`)
  await mounted(page, 'studio')
  check(await page.exists('.shell-small'), 'below 900 px the studio should be replaced by the bigger-screen note')
  equal((await state()).pageView, 'studio-small', 'page kind on a narrow screen')
  equal(await page.eval(() => document.querySelector('.shell-small a.lt-btn--primary').getAttribute('href')), `#play-${slug}`, 'the note links to playing the same game')
  await page.screenshot('out/ui/shell/route-studio-narrow.png')
  await page.size(1280, 800)
  await page.waitFor(`document.querySelector('#view > .shell-page')?.dataset.view === 'studio'`)
  check(!(await page.exists('.shell-small')), 'the note should go away when the window becomes wide')
  await page.size(899, 700)
  await page.waitFor(`document.querySelector('#view > .shell-page')?.dataset.view === 'studio-small'`)
  await page.size(900, 700)
  await page.waitFor(`document.querySelector('#view > .shell-page')?.dataset.view === 'studio'`)
  await page.size(800, 700)
  await page.goto('#studio')
  await page.waitFor(`document.querySelector('.shell-small') !== null`)
  equal(await page.eval(() => document.querySelector('.shell-small a.lt-btn--primary').getAttribute('href')), '#play', 'without a slug the note links to #play')
  await page.click('.shell-small a.lt-btn--primary')
  await mounted(page, 'play')

  // ── keyboard: skip link, visible focus, the shortcuts dialog ───────────────────
  await page.size(1280, 800)
  await page.goto('#library')
  await mounted(page, 'library')
  // A fresh load, so that Tab starts from the top of the document.
  await page.eval(() => {
    window.__stale = true
    location.reload()
  })
  await page.waitFor(`!window.__stale && document.querySelector('#view')?.dataset.state === 'mounted'`)
  check(await page.eval(() => document.activeElement === document.body), 'a fresh load should not move focus')
  await page.key('Tab')
  check((await activeElement(page)).includes('Skip to content'), `the first Tab stop should be the skip link, got ${await activeElement(page)}`)
  check(await page.eval(() => document.activeElement.getBoundingClientRect().top >= 0), 'the focused skip link is off screen')
  await page.screenshot('out/ui/shell/focus-skip-link.png')
  await page.key('Tab')
  check((await activeElement(page)).includes('shell-brand'), `second Tab stop should be the wordmark, got ${await activeElement(page)}`)
  await page.key('Tab')
  check((await activeElement(page)).includes('shell-nav__link'), `third Tab stop should be a nav link, got ${await activeElement(page)}`)
  const ring = await focusRing(page)
  equal(ring.style, 'solid', 'focus ring style on a nav link')
  equal(ring.color, LANTERN_RGB, 'focus ring colour on a nav link')
  check(parseFloat(ring.width) >= 2, `focus ring is only ${ring.width} wide`)
  await page.screenshot('out/ui/shell/focus-nav.png')
  // Nav order: About, Library, Studio.
  await page.key('Tab')
  await page.key('Tab')
  await page.key('Enter')
  await page.waitFor(`location.hash === '#studio'`)
  await mounted(page, 'studio')

  await page.key('?', { mods: ['Shift'] })
  await page.waitFor(`document.querySelector('.lt-dialog') !== null`)
  check((await page.text('.lt-dialog')).includes('Save the cart as a draft'), 'the shortcuts dialog does not list mod+S')
  await page.wait(320)
  await page.screenshot('out/ui/shell/help-dialog.png')
  await page.key('Escape')
  await page.waitFor(`document.querySelector('.lt-backdrop') === null`)
  await page.click('.shell-bar__help')
  await page.waitFor(`document.querySelector('.lt-dialog') !== null`)
  await page.key('Enter')
  await page.waitFor(`document.querySelector('.lt-backdrop') === null`)
  check((await activeElement(page)).includes('Keyboard shortcuts'), `focus should return to the help button, got ${await activeElement(page)}`)

  // mod+S saves the draft and says so.
  await page.key('s', { mods: [(await page.eval(() => window.lantern.ui.keys.mac)) ? 'Meta' : 'Control'] })
  await page.waitFor(`document.querySelector('.lt-toast') !== null`)
  check((await page.text('.lt-toast')).includes('Draft saved'), `mod+S toast says "${await page.text('.lt-toast')}"`)
  check(await page.eval(() => typeof JSON.parse(localStorage.getItem('lantern.draft')).text === 'string'), 'mod+S did not store the cart text under lantern.draft')

  // ── phones: the shell, the library, the player and the note ────────────────────
  await page.waitFor(`document.querySelector('.lt-toast') === null`, 8000)
  await page.size(390, 844, { mobile: true, scale: 2 })
  for (const hash of ['#library', `#play-${slug}`, '#studio', '#manual', '#kit']) {
    await page.goto(hash)
    await mounted(page, hash.slice(1).split('-')[0])
    const wide = await page.eval(() => Math.max(document.documentElement.scrollWidth - innerWidth, document.querySelector('.shell-bar').scrollWidth - innerWidth))
    check(wide <= 0, `${hash}: the shell is ${wide}px wider than a 390 px phone`)
    const names = await page.eval(() => [...document.querySelectorAll('.shell-nav__link')].map((a) => a.textContent.trim()))
    equal(names, ['About', 'Library', 'Studio', 'Manual'], `${hash}: nav links keep their names on a phone`)
    await page.screenshot(`out/ui/shell/route-${hash.slice(1).replace(slug, 'slug')}-phone.png`)
  }
}
