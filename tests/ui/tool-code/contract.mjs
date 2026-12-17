// The Code tool and the studio frame (docs/studio-tools.md): reveal with good, odd and
// impossible targets, ctx.app.reveal from another tool, a different cart arriving
// through workspace.load, unmount leaving nothing behind, and the narrow layouts.
//
//   node scripts/browser.js run tests/ui/tool-code/contract.mjs
//
// Screenshots: out/ui/tool-code/contract-*.png.

import { check, equal, openStudio, codeReady, editorState, setCaret } from './helpers.mjs'

export default async (page) => {
  await page.size(1280, 800)
  const shot = (name) => page.screenshot(`out/ui/tool-code/contract-${name}.png`)

  // Wrap the real module so the test can reach its handle and ctx.
  await page.goto('#library')
  await page.eval(() => {
    window.codeMounts = []
    window.lanternStudioTools = {
      code: () =>
        import('./web/tools/code.js').then((m) => ({
          mount(el, ctx) {
            const handle = m.mount(el, ctx)
            window.codeMounts.push({ handle, ctx, input: el.querySelector('.code-input') })
            return handle
          },
        })),
    }
  })
  await openStudio(page, '#studio-hello-lantern')
  await codeReady(page)
  equal(await page.eval(() => window.codeMounts.length), 1, 'the real tool was mounted through the wrapper')
  await page.eval(() => (window.helloText = window.lantern.workspace.toText()))

  // ── reveal: good targets ───────────────────────────────────────────────────────
  let s = await editorState(page)
  const target = s.value.split('\n').findIndex((l) => l.startsWith('  let x = 92')) + 1
  await page.eval((line) => window.codeMounts[0].handle.reveal({ line, col: 7, message: 'a test message', code: 'W_TEST' }), target)
  await page.frames(2)
  s = await editorState(page)
  equal(s.where, `Ln ${target}, Col 8 (1 selected)`, 'reveal selects the word at line and column')
  check(s.focused, 'reveal takes the keyboard')
  const hover = await page.eval(() => [document.querySelector('.code-note').textContent, document.querySelector('.code-note').dataset.severity, document.querySelector('.code-note').hidden])
  equal(hover, ['a test message (W_TEST)', 'warning', false], 'reveal shows the message, as a warning for a W_ code')

  // ── reveal: places that do not exist must not throw ───────────────────────────
  const odd = await page.eval(() => {
    const out = []
    for (const target of [{ line: 99999 }, { line: 3, col: 9999 }, {}, null, undefined, { line: -4, col: 'x' }, { line: 2.5 }]) {
      try {
        window.codeMounts[0].handle.reveal(target)
        out.push(document.querySelector('.code-status__where').textContent)
      } catch (error) {
        out.push(`threw: ${error.message}`)
      }
    }
    return out
  })
  const lines = (await editorState(page)).value.split('\n').length
  check(odd.every((w) => !w.startsWith('threw')), `reveal never throws: ${JSON.stringify(odd)}`)
  check(odd[0].startsWith(`Ln ${lines},`), `a line past the end goes to the last line (${odd[0]})`)
  check(odd[1].startsWith('Ln 3,'), `a column past the end of the line stays on the line (${odd[1]})`)
  check(odd.slice(2).every((w) => w.startsWith('Ln 1,')), `targets without a usable line go to line 1 (${odd.slice(2)})`)

  // ── ctx.app.reveal from another tool, while the Code tab is hidden ────────────
  await page.click('.lt-tab[data-id=map]')
  await page.waitFor(`document.querySelector('.studio').dataset.tool === 'map'`, 3000)
  const revealed = await page.eval(() => window.codeMounts[0].ctx.app.reveal('code', { line: 20 }))
  equal(revealed, true, 'ctx.app.reveal("code", …) resolves true')
  await page.frames(2)
  s = await editorState(page)
  equal([await page.eval(() => document.querySelector('.studio').dataset.tool), s.where.split(',')[0], s.focused], ['code', 'Ln 20', true], 'it switches to the Code tab and lands on the line')

  // ── A long line: reveal scrolls sideways, and back ─────────────────────────────
  await page.eval(() =>
    window.lantern.workspace.edit('code', 'Add a long line', (cart) => {
      cart.code += '\n// ' + 'a long comment '.repeat(30) + 'END'
    })
  )
  const longLine = (await editorState(page)).value.split('\n').length
  await page.eval((line) => window.codeMounts[0].handle.reveal({ line, col: 460 }), longLine)
  await page.frames(2)
  s = await editorState(page)
  check(s.scrollLeft > 2000, `reveal of a far column scrolls sideways (${s.scrollLeft})`)
  const endVisible = await page.eval(() => {
    const el = [...document.querySelectorAll('.code-line')].find((e) => e.textContent.endsWith('END'))
    const r = el.getBoundingClientRect()
    const box = document.querySelector('.code-scroll').getBoundingClientRect()
    return r.right > box.left + 60 && r.right <= box.right + 4
  })
  check(endVisible, 'the end of the long line is on screen and clear of the gutter')
  await shot('1-long-line')
  await page.eval(() => window.codeMounts[0].handle.reveal({ line: 1 }))
  await page.frames(2)
  equal((await editorState(page)).scrollLeft, 0, 'going back to the start of a line scrolls back')

  // ── A different cart arrives: everything starts over ───────────────────────────
  await setCaret(page, 40)
  await page.type(null, 'nosuch(1)\n')
  await page.waitFor(`document.querySelector('.code-number[data-severity]')`, 3000)
  await page.eval(() => window.lantern.workspace.load('lantern cart v1\ntitle: Small\n\n== code ==\nfn draw() {\n  clear(2)\n}\n'))
  await page.waitFor(`document.querySelector('.code-status__check').textContent === 'No problems'`, 3000)
  s = await editorState(page)
  equal([s.value, s.start, s.scrollTop, s.scrollLeft, s.marked, s.problems], ['fn draw() {\n  clear(2)\n}', 0, 0, 0, [], []], 'a loaded cart shows from the top with no old markers')
  check(/^Code \d+ B/.test(s.sizes), `and its own sizes: ${s.sizes}`)
  await shot('2-loaded')

  // A failed build keeps the last good sizes, marked as such.
  await setCaret(page, 11)
  await page.type(null, '\n  oops(')
  await page.waitFor(`document.querySelector('.code-status__check').dataset.kind === 'error'`, 3000)
  s = await editorState(page)
  check(s.sizes.startsWith('Last good build: Code'), `the sizes of the last good build stay, labelled: ${s.sizes}`)
  await shot('3-unfinished')

  // ── Leave: unmount removes every listener ──────────────────────────────────────
  await page.goto('#library')
  await page.waitFor(`document.querySelector('#view').dataset.view === 'library'`, 4000)
  const after = await page.eval(() => {
    const old = window.codeMounts[0].input
    const before = old.value
    window.lantern.workspace.edit('code', 'After leaving', (cart) => (cart.code = 'fn draw() { clear(5) }\n'))
    window.lantern.workspace.undo()
    window.lantern.workspace.build()
    return { same: old.value === before, attached: old.isConnected }
  })
  equal(after, { same: true, attached: false }, 'after unmount the old editor hears nothing from the workspace')

  // ── Keyboard: the toolbar is one Tab stop, and Tab walks past the editor ──
  await page.eval(() => window.lantern.workspace.load(window.helloText))
  await openStudio(page, '#studio')
  await codeReady(page)
  const focusName = () =>
    page.eval(() => {
      const el = document.activeElement
      return el?.classList.contains('code-input') ? 'editor' : (el?.getAttribute('aria-label') ?? el?.textContent.trim() ?? '')
    })
  await page.eval(() => document.querySelector('.studio-tool[data-tool=code] .code-bar button').focus())
  await page.key('Tab', { mods: ['Shift'] })
  await page.key('Tab')
  const walk = [await focusName()]
  await page.key('ArrowRight')
  walk.push(await focusName())
  await page.key('End')
  walk.push(await focusName())
  await page.key('Tab')
  walk.push(await focusName())
  const before = await page.eval(() => window.lantern.workspace.cart.code)
  await page.key('Tab')
  walk.push(await focusName())
  equal(walk.slice(0, 4), ['Find', 'Go to line', 'Indent', 'editor'], 'Tab enters the toolbar once and the arrow keys move inside it')
  check(walk[4] !== 'editor', `Tab arriving by keyboard moves on past the editor (went to ${walk[4]})`)
  equal(await page.eval(() => window.lantern.workspace.cart.code), before, 'and indents nothing')
  await page.key('Tab', { mods: ['Shift'] })
  equal(await focusName(), 'editor', 'Shift+Tab comes back to the editor')
  await page.key('ArrowDown')
  await page.key('Tab')
  equal([await focusName(), (await page.eval(() => window.lantern.workspace.cart.code)).split('\n')[1]], ['editor', '  //'], 'once working in the editor, Tab indents')
  await page.eval(() => window.lantern.workspace.undo())
  await page.click('.code-input')
  await page.key('Tab')
  equal(await focusName(), 'editor', 'arriving by a click, Tab indents too')
  await page.eval(() => window.lantern.workspace.undo())
  await page.key('Escape')
  await page.key('Tab')
  check((await focusName()) !== 'editor', 'Escape, then Tab, leaves')

  // ── Narrow: the preview dragged to its widest, then the smallest studio window ──
  const measure = () =>
    page.eval(() => {
      const tool = document.querySelector('.studio-tool[data-tool=code]').getBoundingClientRect()
      const over = [...document.querySelectorAll('.code-find *, .code-bar *, .code-status *')].filter((e) => {
        const r = e.getBoundingClientRect()
        return r.width > 0 && r.right > tool.right + 1
      })
      return { width: Math.round(tool.width), overflowing: over.map((e) => e.className) }
    })
  const findKey = (await page.eval(() => window.lantern.ui.keys.mac)) ? 'Meta' : 'Control'
  await page.eval(() => window.lantern.workspace.load(window.helloText))
  await openStudio(page, '#studio')
  await codeReady(page)
  await page.click('.code-input')
  await page.key('f', { mods: [findKey] })
  await page.waitFor(`!document.querySelector('.code-find').hidden`, 2000)
  await page.type(null, 'glow')
  const divider = await page.rect('.studio-split > .lt-split__divider')
  await page.drag(divider.x + divider.width / 2, divider.y + 200, divider.x - 700, divider.y + 200, { steps: 12 })
  await page.frames(3)
  let fit = await measure()
  console.log(`narrowest tool on a 1280 px window: ${fit.width} px`)
  check(fit.width < 480, `the preview was dragged wide (tool ${fit.width} px)`)
  equal(fit.overflowing, [], `nothing sticks out of the tool at ${fit.width} px`)
  await shot('4-narrowest')
  // Put the split back for the next check (it is remembered).
  await page.eval(() => localStorage.removeItem('lantern.split.studio.preview'))

  await page.size(900, 700)
  await page.reload()
  await page.waitFor(`document.querySelector('#view')?.dataset.view === 'studio'`, 8000)
  await codeReady(page)
  await page.click('.code-input')
  await page.key('f', { mods: [findKey] })
  await page.waitFor(`!document.querySelector('.code-find').hidden`, 2000)
  await page.type(null, 'glow')
  fit = await measure()
  console.log(`tool on a 900 px window: ${fit.width} px`)
  equal(fit.overflowing, [], `nothing sticks out of the tool at ${fit.width} px`)
  await shot('5-900')
}
