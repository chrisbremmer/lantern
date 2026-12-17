// The Sprites tool's life in the studio frame: the starter cart, reveal(), the keyboard
// alone, a new cart loaded while mounted, the animation only running while shown,
// settings kept across a remount, and every listener removed on unmount.
//
//   node scripts/browser.js run tests/ui/tool-sprites/lifecycle.mjs
//
// Screenshots: out/ui/tool-sprites/lifecycle-*.png

import { OUT, check, equal, openSprites, modKey, spriteRows, pickSprite, pickColor, focusEditor, clearSprites } from './helpers.mjs'
import { mounted } from '../shell/helpers.mjs'

/** Wrap the real tool so the script can reach its ctx and handle, and count listeners. */
async function instrument(page) {
  await page.eval(() => {
    window.__listeners = new Map()
    let next = 0
    const add = EventTarget.prototype.addEventListener
    const remove = EventTarget.prototype.removeEventListener
    const watched = (t) => t === document || t === window || t === window.lantern?.workspace
    EventTarget.prototype.addEventListener = function (type, fn, opts) {
      if (watched(this) && /tools\/sprites/.test(new Error().stack ?? '')) {
        fn.__id ??= ++next
        window.__listeners.set(`${fn.__id}:${type}`, this === document ? 'document' : this === window ? 'window' : 'workspace')
      }
      return add.call(this, type, fn, opts)
    }
    EventTarget.prototype.removeEventListener = function (type, fn, opts) {
      if (fn?.__id) window.__listeners.delete(`${fn.__id}:${type}`)
      return remove.call(this, type, fn, opts)
    }
    window.__sprites = { mounts: 0, unmounts: 0 }
    window.lanternStudioTools = {
      sprites: () =>
        import('./web/tools/sprites.js').then((m) => ({
          mount(el, ctx) {
            window.__sprites.ctx = ctx
            window.__sprites.mounts++
            const handle = m.mount(el, ctx)
            window.__sprites.handle = handle
            const unmount = handle.unmount
            handle.unmount = () => {
              window.__sprites.unmounts++
              unmount()
            }
            return handle
          },
        })),
    }
  })
}

const debug = (page) => page.eval(() => window.__sprites.handle.debug)

export default async (page) => {
  await page.size(1280, 800)
  const shot = (name) => page.screenshot(`${OUT}/lifecycle-${name}.png`)

  await page.goto('#library')
  await mounted(page, 'library')
  await instrument(page)

  // ── 1. the starter cart at #studio ─────────────────────────────────────────
  await openSprites(page, '#studio')
  const mod = await modKey(page)
  equal(await page.eval(() => window.__sprites.mounts), 1, 'mounted once')
  check((await page.eval(() => window.__listeners.size)) > 0, 'the tool listens to the workspace and document')
  await shot('starter')
  const d0 = await debug(page)
  equal([d0.active, d0.prefs.sprite, d0.prefs.size, d0.prefs.tool], [true, 1, 1, 'pencil'], 'starts active on sprite 1, 1 × 1, pencil')

  // ── 2. reveal from another tool ───────────────────────────────────────────
  await page.click('.lt-tab[data-id=code]')
  await page.waitFor(`document.querySelector('.studio').dataset.tool === 'code'`, 5000)
  equal((await debug(page)).active, false, 'deactivated when another tab shows')
  const revealed = await page.eval(() => window.__sprites.ctx.app.reveal('sprites', { sprite: 42 }))
  equal(revealed, true, 'reveal resolves true')
  equal(await page.text('.sprites-flags__title'), 'Sprite 42', 'reveal selects the sprite')
  equal(await page.eval(() => document.activeElement?.classList.contains('sprites-editor__canvas')), true, 'and gives the editor the keyboard')
  equal(await page.eval(() => window.__sprites.ctx.app.reveal('sprites', { sprite: 999 })), true, 'a sprite that does not exist is ignored without throwing')
  equal(await page.text('.sprites-flags__title'), 'Sprite 42', 'and changes nothing')

  // ── 3. the keyboard alone ─────────────────────────────────────────────────
  await clearSprites(page, [42, 43, 59])
  await pickColor(page, 6)
  await pickColor(page, 12, 'secondary')
  await page.eval(() => document.querySelector('.sprites-sheet__canvas').focus())
  await page.key('ArrowRight')
  await page.key('ArrowDown')
  equal(await page.text('.sprites-flags__title'), 'Sprite 59', 'arrow keys on the sheet pick sprites (right, then down a row)')
  await page.key('ArrowUp')
  await page.key('ArrowLeft')
  await page.key('Enter')
  equal(await page.eval(() => document.activeElement?.classList.contains('sprites-editor__canvas')), true, 'Enter on the sheet goes to the editor')
  await page.key('b')
  await page.key('ArrowRight')
  await page.key('ArrowRight')
  await page.key('ArrowDown')
  await page.key(' ')
  await page.key('x') // swap: draw in the secondary colour next
  await page.key('ArrowRight')
  await page.key(' ')
  const rows = await spriteRows(page, 42)
  equal(rows[1], '..6c....', 'Space draws at the keyboard cursor; x swaps the colours')
  await page.key('x')
  for (let i = 0; i < 3; i++) await page.key('ArrowLeft')
  for (let i = 0; i < 6; i++) await page.key('ArrowDown')
  await page.key('f')
  await page.key(' ')
  equal((await spriteRows(page, 42))[7], '66666666', 'f then Space fills from the cursor')
  await page.key(']')
  equal(await page.text('.sprites-flags__title'), 'Sprite 43', '] is the next sprite')
  await page.key('[')
  await page.key('2')
  equal((await debug(page)).prefs.size, 2, '2 edits 2 × 2')
  await page.key('g')
  equal((await debug(page)).prefs.grid, false, 'g turns the grid off')
  await page.key('g')
  // Tab reaches the controls in order and shows the focus ring
  await focusEditor(page)
  await page.key('Tab')
  const after = await page.eval(() => [document.activeElement?.className, getComputedStyle(document.activeElement).outlineStyle])
  check(after[1] !== 'none', `the next control after the canvas shows a focus ring (${after[0]})`)

  // ── 4. the animation runs only while the tab is shown ──────────────────────
  const caption = () => page.text('.sprites-anim__caption')
  await page.eval(() => {
    const w = window.lantern.workspace
    w.edit('sprites', 'Test set-up', (cart) => {
      for (const n of [42, 44, 46, 48]) cart.sprites[(n >> 4) * 8 * 64 + (n % 16) * 4] = n
    })
  })
  const seen = new Set()
  for (let i = 0; i < 12; i++) {
    seen.add(await caption())
    await page.wait(60)
  }
  check(seen.size >= 3, `the animation steps through frames while shown (saw ${[...seen].join(' | ')})`)
  await shot('anim-2x2')
  await page.click('.lt-tab[data-id=map]')
  await page.waitFor(`document.querySelector('.studio').dataset.tool === 'map'`, 5000)
  const frozen = await caption()
  await page.wait(500)
  equal(await caption(), frozen, 'and stops while hidden')
  await page.click('.lt-tab[data-id=sprites]')
  await page.waitFor(`document.querySelector('.studio').dataset.tool === 'sprites'`, 5000)

  // ── 5. a new cart while mounted ────────────────────────────────────────────
  await focusEditor(page)
  await page.key('a', { mods: [mod] })
  await page.key('h')
  equal((await debug(page)).floating, true, 'pixels float')
  const hello = await page.eval(() => fetch('games/hello-lantern.lantern').then((r) => r.text()))
  await page.eval((text) => window.lantern.workspace.load(text, { slug: 'hello-lantern' }), hello)
  await page.frames(2)
  const d1 = await debug(page)
  equal([d1.floating, d1.marquee], [false, null], 'a load drops the floating pixels and the selection')
  equal((await spriteRows(page, 1))[0], '..6666..', 'and the editor shows the new cart')
  equal(await page.eval(() => window.lantern.workspace.canUndo), false, 'without making an undo step')

  // ── 6. leave and come back: settings kept, listeners gone ─────────────────
  await page.key('o')
  await pickSprite(page, 17)
  await page.goto('#library')
  await mounted(page, 'library')
  equal(await page.eval(() => window.__sprites.unmounts), 1, 'leaving the studio unmounts the tool')
  equal(await page.eval(() => [...window.__listeners.entries()]), [], 'every workspace, document and window listener is removed')
  await page.goto('#studio')
  await mounted(page, 'studio')
  await page.waitFor(`document.querySelector('.studio-tool[data-tool=sprites]')?.dataset.state === 'ready'`, 8000)
  await page.frames(3)
  const d2 = await debug(page)
  equal([d2.prefs.sprite, d2.prefs.size, d2.prefs.tool, d2.prefs.grid], [17, 2, 'ellipse', true], 'sprite, size, tool and grid come back from storage')

  // ── 7. sprite numbers on a 2× display ─────────────────────────────────────
  await page.size(1279, 800, { scale: 2 })
  await page.frames(4)
  await page.eval(() => document.querySelector('.sprites-panel .lt-switch input, .sprites-panel input[type=checkbox]')?.click())
  await page.frames(2)
  equal((await debug(page)).prefs.numbers, true, 'the Numbers switch turns sprite numbers on')
  await page.eval(() => document.querySelector('.sprites-sheet__canvas').scrollIntoView({ block: 'start' }))
  await page.frames(2)
  await page.screenshot(`${OUT}/lifecycle-numbers.png`, { selector: '.sprites-panel' })
}
