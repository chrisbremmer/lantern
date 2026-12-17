// The studio at the sizes people use: 1280×800, 1680×1000, the narrowest it is shown
// at (900 wide), and the bigger-screen note below that (a tablet and a phone).
//
//   node scripts/browser.js run tests/ui/studio/sizes.mjs
//
// Screenshots go to out/ui/studio/size-*.png. Look at them: this script can only
// check that nothing overflows or overlaps.

import { check, equal, mounted, openStudio } from './helpers.mjs'

/** Layout facts that must hold at every size the studio is shown at. */
async function layout(page) {
  return page.eval(() => {
    const box = (selector) => {
      const el = document.querySelector(selector)
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) }
    }
    const inside = (inner, outer) => inner.left >= outer.left - 1 && inner.right <= outer.right + 1 && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1
    const overlaps = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1
    const rects = (selector) => [...document.querySelectorAll(selector)].filter((el) => el.getClientRects().length > 0).map((el) => el.getBoundingClientRect())
    const barItems = rects('.studio-bar > *, .studio-bar__group > *')
    const clipped = [...document.querySelectorAll('.studio-bar .lt-btn, .studio-preview__controls .lt-btn, .studio-work__tabs .lt-tab, .studio-status__text, .studio-lamp__text')]
      .filter((el) => el.getClientRects().length > 0 && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1))
      .map((el) => el.className + ':' + el.textContent.trim())
    const canvas = box('.studio-preview__canvas')
    const preview = box('.studio-preview')
    return {
      window: [innerWidth, innerHeight],
      pageScrolls: document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight,
      studio: box('.studio'),
      work: box('.studio-work'),
      preview,
      canvas,
      scale: Number(document.querySelector('.studio-preview').dataset.scale),
      canvasInside: inside(canvas, box('.studio-preview__stage')),
      readoutInside: inside(box('.studio-meters'), preview) && inside(box('.studio-status'), preview),
      metersBelowStage: box('.studio-meters').top >= box('.studio-preview__stage').bottom,
      barInside: barItems.every((r) => r.left >= 0 && r.right <= innerWidth + 1),
      barOverlap: barItems.some((a, i) => barItems.slice(i + 1).some((b) => overlaps(a, b) && !(a.width > b.width ? a.left <= b.left && a.right >= b.right : b.left <= a.left && b.right >= a.right))),
      barWithinShell: inside(box('.studio-bar'), box('#shell-bar-slot') ?? { left: 0, top: 0, right: innerWidth, bottom: innerHeight }),
      clipped,
      tabsFit: [...document.querySelectorAll('.studio-work__tabs .lt-tab')].every((tab) => tab.getBoundingClientRect().right <= document.querySelector('.studio-work').getBoundingClientRect().right + 1),
      labels: ['import', 'export', 'play'].map((id) => document.querySelector(`.studio-bar [data-action=${id}]`).textContent.trim()),
      names: ['import', 'export', 'play'].map((id) => {
        const el = document.querySelector(`.studio-bar [data-action=${id}]`)
        return el.getAttribute('aria-label') ?? el.textContent.trim()
      }),
    }
  })
}

export default async (page) => {
  const sizes = [
    [1280, 800, 2],
    [1680, 1000, 3],
    [1440, 900, 2],
    [1024, 768, 2],
    [900, 700, 1],
  ]
  for (const [width, height, wantScale] of sizes) {
    await page.size(width, height)
    await page.eval(() => {
      try {
        localStorage.clear()
        window.lantern?.workspace.markClean()
      } catch {}
    }).catch(() => {})
    await page.goto('#library')
    await mounted(page, 'library')
    await openStudio(page, '#studio-hello-lantern')
    await page.click('.studio-preview [data-action=run]')
    await page.waitFor(`document.querySelector('.studio-preview').dataset.state === 'running'`)
    await page.frames(40)
    await page.eval(() => document.querySelector('.studio-preview [data-action=run]').blur())
    const l = await layout(page)
    const at = `at ${width}×${height}`
    check(!l.pageScrolls, `${at} the page does not scroll`)
    equal(l.studio.right, width, `${at} the studio fills the width`)
    equal(l.studio.bottom, height, `${at} and the height`)
    equal(l.scale, wantScale, `${at} the screen is ${wantScale}×`)
    equal([l.canvas.width, l.canvas.height], [192 * wantScale, 128 * wantScale], `${at} the canvas is a whole-number scale`)
    check(l.canvasInside && l.readoutInside && l.metersBelowStage, `${at} the preview's parts are inside it and in order: ${JSON.stringify(l)}`)
    check(l.barInside && !l.barOverlap && l.barWithinShell, `${at} the top bar's controls fit side by side: ${JSON.stringify(l)}`)
    equal(l.clipped, [], `${at} no label is clipped`)
    check(l.work.width >= 560, `${at} the tool area is at least 560 px wide (${l.work.width})`)
    check(l.tabsFit, `${at} all five tabs are visible`)
    if (width >= 1240) equal(l.labels, ['Import', 'Export', 'Play'], `${at} the bar's actions have their labels`)
    else equal(l.labels, ['', '', ''], `${at} the bar's actions are icons (with tooltips)`)
    check(l.names.every((name, i) => name.startsWith(['Import', 'Export', 'Play'][i])), `${at} and their accessible names either way: ${JSON.stringify(l.names)}`)
    await page.screenshot(`out/ui/studio/size-${width}x${height}.png`)

    // With problems listed, the list scrolls inside the preview instead of pushing the meters out.
    await page.eval(() => {
      const lines = Array.from({ length: 30 }, (_, i) => `  nothing${i}()`)
      window.lantern.workspace.edit('code', 'Type', (cart) => void (cart.code = `fn draw() {\n${lines.join('\n')}\n}`))
    })
    await page.waitFor(`document.querySelector('.studio-preview').dataset.build === 'error'`, 4000)
    await page.frames(2)
    const p = await layout(page)
    check(p.readoutInside && p.metersBelowStage && !p.pageScrolls, `${at} thirty errors stay inside the preview`)
    check(await page.eval(() => {
      const scroll = document.querySelector('.studio-problems__scroll')
      return scroll.scrollHeight > scroll.clientHeight && scroll.getBoundingClientRect().bottom <= document.querySelector('.studio-meters').getBoundingClientRect().top + 1
    }), `${at} the problem list scrolls above the meters`)
    equal((await page.eval(() => document.querySelector('.lt-tab[data-id=code] .lt-tab__badge').textContent)), '30', `${at} the Code tab counts them`)
    await page.screenshot(`out/ui/studio/size-${width}x${height}-errors.png`)
    await page.eval(() => {
      window.lantern.workspace.undo()
      window.lantern.workspace.markClean()
    })
    await page.click('.studio-preview [data-action=stop]')
  }

  // Keyboard focus is visible on the studio's own controls.
  await page.size(1280, 800)
  await page.goto('#library')
  await mounted(page, 'library')
  await openStudio(page, '#studio-hello-lantern')
  // (Start one stop later and step back, so that the browser treats focus as keyboard focus.)
  await page.eval(() => document.querySelector('[data-action=details]').focus())
  await page.key('Tab', { mods: ['Shift'] })
  const rings = []
  // The Code tool has a few stops of its own (toolbar, editor, divider, problems) before
  // Tab reaches the preview on the right.
  for (let i = 0; i < 20; i++) {
    const stop = await page.eval(() => {
      /** A ring people can see: a solid-ish outline at least 2 px wide in a colour that is not transparent. */
      const ringOn = (el) => {
        const style = getComputedStyle(el)
        const alpha = style.outlineColor.match(/rgba?\(([^)]+)\)/)?.[1].split(/[\s,/]+/).filter(Boolean)[3]
        const r = el.getBoundingClientRect()
        return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2 && (alpha === undefined || parseFloat(alpha) > 0) && r.width > 0 && r.height > 0
      }
      const frame = document.querySelector('.code-editor')
      const el = document.activeElement
      // Past the last stop focus leaves the page for a moment: not a stop of ours.
      if (el === document.body || el === null) return { what: '(end of page)', ring: true, frameRing: frame ? ringOn(frame) : false }
      // The code editor's textarea sits under a highlighted mirror and draws no ring
      // itself: its ring is drawn on the editor's frame around both (web/styles/tool-code.css).
      if (el.classList.contains('code-input')) {
        const editor = el.closest('.code-editor')
        return { what: 'code-input', ring: editor !== null && ringOn(editor), editor: true }
      }
      return { what: el.dataset.action ?? el.dataset.id ?? el.className, ring: ringOn(el), frameRing: frame ? ringOn(frame) : false }
    })
    rings.push(stop)
    if (i === 1) await page.screenshot('out/ui/studio/focus-title.png')
    if (i === 9) await page.screenshot('out/ui/studio/focus-run.png')
    if (stop.editor) await page.screenshot('out/ui/studio/focus-code.png')
    await page.key('Tab')
  }
  check(rings.every((r) => r.ring), `every stop has a focus ring: ${JSON.stringify(rings)}`)
  // The editor's frame stands in for its textarea only: it is reached by Tab, and its
  // ring comes and goes with the textarea's focus instead of being drawn all the time.
  check(rings.some((r) => r.editor), `Tab reaches the code editor: ${rings.map((r) => r.what).join(', ')}`)
  check(rings.every((r) => r.editor || !r.frameRing), `the editor's frame shows a ring only while the editor has focus: ${JSON.stringify(rings)}`)
  const order = rings.map((r) => r.what)
  equal(order.slice(0, 6), ['back', 'details', 'redo', 'import', 'export', 'play'], 'Tab goes along the top bar (undo is disabled here, and skipped)')
  check(order.includes('run') && order.includes('mute'), `Tab reaches the preview's controls: ${order.join(', ')}`)

  // ── below about 900 px: the bigger-screen note, and no studio ──────────────────
  for (const [width, height, mobile] of [[800, 1000, false], [390, 844, true]]) {
    await page.size(width, height, { mobile })
    await page.goto('#library')
    await mounted(page, 'library')
    await page.goto('#studio-hello-lantern')
    await page.waitFor(`document.querySelector('.shell-small') !== null`, 6000)
    await page.frames(3)
    const note = await page.eval(() => ({
      view: document.querySelector('#view > .shell-page')?.dataset.view,
      studio: document.querySelectorAll('.studio').length,
      text: document.querySelector('.shell-small').textContent.replace(/\s+/g, ' ').trim(),
      scrollsSideways: document.documentElement.scrollWidth > innerWidth,
      bar: document.querySelectorAll('.studio-bar').length,
    }))
    equal([note.view, note.studio, note.bar], ['studio-small', 0, 0], `at ${width}×${height} the shell shows its note and the studio is not mounted`)
    check(/900 pixels/.test(note.text) && /play/i.test(note.text), `the note explains what the studio needs and offers to play: "${note.text}"`)
    check(!note.scrollsSideways, `at ${width}×${height} nothing scrolls sideways`)
    await page.screenshot(`out/ui/studio/size-${width}x${height}${mobile ? '-mobile' : ''}.png`)
  }

  // Growing the window brings the studio back, with the cart intact.
  await page.size(1280, 800)
  await page.waitFor(`document.querySelector('.studio') !== null && document.querySelector('.shell-small') === null`, 6000)
  check(await page.exists('.studio-preview__canvas'), 'the studio mounts when the window is wide enough again')
}
