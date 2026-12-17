// What survives a reload (08-web.md §1): the hot-reload snapshot of the hosting page,
// the localStorage draft as the fallback, and nothing breaking when storage is refused.
//
//   node scripts/browser.js run tests/ui/shell/persist.mjs
//
// The hosting page's `window.claude.hot` does not exist in the harness, so this script
// installs a stand-in before the page's own scripts run: `snapshot(fn)` keeps the
// function, and `data` is whatever the script put in sessionStorage before reloading.

import { check, equal, mounted } from './helpers.mjs'

const HOT_STUB = `
  window.claude = { hot: {
    data: JSON.parse(sessionStorage.getItem('__hot') ?? 'null'),
    snapshot(fn) { window.__hotSnapshot = fn },
  } };
`
const NO_STORAGE = `
  Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('The operation is insecure.', 'SecurityError') } });
`

export default async (page) => {
  const title = () => page.eval(() => window.lantern.workspace.cart.meta.title)
  const rename = (name) => page.eval((text) => window.lantern.workspace.edit('meta', 'Rename cart', (cart) => void (cart.meta.title = text)), name)
  const reload = async (view) => {
    await page.eval(() => (window.__stale = true))
    await page.reload()
    await page.waitFor(`!window.__stale && document.querySelector('#view')?.dataset.state === 'mounted'`, 8000)
    if (view) await mounted(page, view)
  }
  const boot = async (hash, view) => {
    await page.goto(hash)
    await mounted(page, view)
  }

  // ── 1. localStorage: an edited cart is saved by itself and comes back ──────────
  await page.size(1280, 800)
  await boot('#studio', 'studio')
  const original = await title()
  check(await page.eval(() => window.lantern.workspace.dirty === false), 'a fresh workspace is not dirty')
  check(await page.eval(() => localStorage.getItem('lantern.draft') === null), 'nothing is saved before the first edit')
  check(await rename('Moth Light'), 'the rename changed the cart')
  await page.waitFor(`localStorage.getItem('lantern.draft') !== null`, 4000)
  equal(await page.eval(() => JSON.parse(localStorage.getItem('lantern.draft')).text.includes('title: Moth Light')), true, 'the draft holds the edited cart text')
  await reload('studio')
  equal(await title(), 'Moth Light', 'title after a reload (from localStorage)')
  check(await page.eval(() => window.lantern.workspace.dirty), 'a restored edited cart is still dirty')
  equal(await page.eval(() => location.hash), '#studio', 'the route survives a reload')

  // A reload that loses the hash goes back to the last route.
  await page.eval(() => {
    window.__stale = true
    history.replaceState(null, '', location.pathname)
    location.reload()
  })
  await page.waitFor(`!window.__stale && document.querySelector('#view')?.dataset.state === 'mounted'`, 8000)
  equal(await page.eval(() => location.hash), '#studio', 'a reload without a hash returns to the remembered route')

  // A first visit without a hash is the library, whatever was remembered.
  await page.goto('index.html')
  await mounted(page, 'library')

  // Leaving the page saves a dirty cart once more, so the next reload has the latest edit.
  await rename('Last Second')
  await reload('library')
  equal(await title(), 'Last Second', 'an edit made just before leaving is saved on the way out')

  // A draft that is not a cart: the app starts, says so, and keeps a usable cart.
  // (The workspace is marked clean so that leaving does not write over the planted draft.)
  await page.eval(() => {
    window.lantern.workspace.markClean()
    localStorage.setItem('lantern.draft', JSON.stringify({ v: 1, text: 'this is not a cart', slug: null, dirty: true }))
  })
  await reload('library')
  await page.waitFor(`document.querySelector('.lt-toast[data-kind=error]') !== null`, 3000)
  check((await page.text('.lt-toast[data-kind=error]')).includes('could not be restored'), 'a broken draft is reported')
  equal(await title(), original, 'with a broken draft the workspace holds the new cart')
  await page.eval(() => {
    window.lantern.workspace.markClean()
    localStorage.setItem('lantern.draft', '{broken json')
  })
  await reload('library')
  equal(await title(), original, 'text that is not JSON is ignored')
  await page.eval(() => localStorage.clear())

  // ── 2. the hot-reload snapshot wins over localStorage and carries the route ────
  const { identifier } = await page.send('Page.addScriptToEvaluateOnNewDocument', { source: HOT_STUB })
  await boot('#manual-wick', 'manual')
  await reload('manual') // a new document, so that the stand-in is there before the app starts
  check(await page.eval(() => typeof window.__hotSnapshot === 'function'), 'the app did not register claude.hot.snapshot')
  await rename('Hot Potato')
  const state = await page.eval(() => window.__hotSnapshot())
  equal([state.v, state.route, typeof state.draft.text, state.draft.text.includes('title: Hot Potato')], [1, '#manual-wick', 'string', true], 'the snapshot is the route and the cart text')
  check(JSON.stringify(state).length < 200_000, 'the snapshot is small')
  equal(JSON.parse(JSON.stringify(state)), state, 'the snapshot is plain JSON')
  // Reload the way the hosting page does: same document, state handed back, no hash kept.
  await page.eval((snapshot) => {
    sessionStorage.setItem('__hot', JSON.stringify(snapshot))
    window.lantern.workspace.markClean()
    localStorage.setItem('lantern.draft', JSON.stringify({ v: 1, text: snapshot.draft.text.replace('Hot Potato', 'Stale Copy'), slug: null, dirty: true }))
    localStorage.removeItem('lantern.route')
    history.replaceState(null, '', location.pathname)
  }, state)
  await reload('manual')
  equal(await title(), 'Hot Potato', 'the hot snapshot wins over the localStorage draft')
  equal(await page.eval(() => [location.hash, window.lantern.route.page]), ['#manual-wick', 'wick'], 'the hot snapshot restores the route')
  // A hash in the address beats the snapshot's route.
  await page.goto('#kit')
  await reload('kit')
  equal(await title(), 'Hot Potato', 'still the snapshot cart')
  // Snapshot data of the wrong shape is ignored.
  await page.eval(() => {
    window.lantern.workspace.markClean()
    sessionStorage.setItem('__hot', JSON.stringify({ route: 42, draft: 'nonsense', extra: [1, 2] }))
    localStorage.clear()
    history.replaceState(null, '', location.pathname)
  })
  await reload('library')
  equal(await title(), original, 'a malformed snapshot leaves the new cart')
  await page.eval(() => sessionStorage.clear())
  await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier })

  // ── 3. storage that throws: the app works, and says when it could not save ─────
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: NO_STORAGE })
  await boot('#kit', 'kit')
  await reload('kit')
  check(await page.eval(() => { try { return window.localStorage === null } catch { return true } }), 'the stand-in did not block localStorage')
  await page.goto('#studio')
  await mounted(page, 'studio')
  await rename('No Storage')
  equal(await page.eval(() => window.lantern.app.saveDraft({ quiet: true })), false, 'saveDraft reports that nothing was stored')
  const mod = (await page.eval(() => window.lantern.ui.keys.mac)) ? 'Meta' : 'Control'
  await page.key('s', { mods: [mod] })
  await page.waitFor(`document.querySelector('.lt-toast[data-kind=error]') !== null`, 3000)
  const refusal = await page.text('.lt-toast[data-kind=error] .lt-toast__text')
  check(/save|storage|draft/i.test(refusal), `mod+S without storage says "${refusal}"`)
  await page.screenshot('out/ui/shell/state-no-storage.png')
  // The kit's storage() still remembers values for the life of the page.
  equal(await page.eval(() => {
    const store = window.lantern.ui.storage('lantern.test')
    return [store.set({ a: 1 }), store.get(), window.lantern.ui.storage('lantern.test').get()]
  }), [false, { a: 1 }, { a: 1 }], 'storage() falls back to memory')
  for (const hash of ['#library', '#play', '#manual', '#kit']) {
    await page.goto(hash)
    await mounted(page, hash.slice(1))
  }
  console.log(`persist: all checks passed (refusal toast: "${refusal}")`)
}
