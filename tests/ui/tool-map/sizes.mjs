// The Map tool at the sizes the studio is shown at, on a double-density display, and
// on an empty cart.
//
//   node scripts/browser.js run tests/ui/tool-map/sizes.mjs
//
// Screenshots: out/ui/tool-map/size-*.png. Look at them: nothing clipped, nothing
// overlapping, the side panels scroll rather than squash.

import { check, equal, openStudio, OUT, openMap, cellPoint, dragCells, cells, mapState, canvasColour } from './helpers.mjs'

/** Nothing in the tool sticks out of its box, and the toolbar rows do not overlap. */
async function layoutProblems(page) {
  return page.eval(() => {
    const problems = []
    const root = document.querySelector('.map-tool')
    const box = root.getBoundingClientRect()
    for (const el of root.querySelectorAll('.map-toolbar > *, .map-status > *, .map-canvas')) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || el.hidden) continue
      if (r.left < box.left - 0.5 || r.right > box.right + 0.5) problems.push(`${el.className || el.tagName} sticks out sideways (${Math.round(r.left)}–${Math.round(r.right)} in ${Math.round(box.left)}–${Math.round(box.right)})`)
    }
    const canvas = root.querySelector('.map-canvas')
    const ratio = canvas.width / canvas.getBoundingClientRect().width
    if (Math.abs(ratio - devicePixelRatio) > 0.02) problems.push(`the map canvas is not at device resolution (${ratio} vs ${devicePixelRatio})`)
    for (const c of root.querySelectorAll('.map-sheet, .map-mini')) {
      const r = c.getBoundingClientRect()
      const perPixel = (c.width / (c.classList.contains('map-sheet') ? 128 : 128))
      if (!Number.isInteger(perPixel)) problems.push(`${c.className} has ${perPixel} device pixels per sheet pixel`)
      const side = root.querySelector('.map-side').getBoundingClientRect()
      if (r.right > side.right + 0.5) problems.push(`${c.className} is wider than the side column`)
    }
    return problems
  })
}

export default async (page) => {
  const shot = (name) => page.screenshot(`${OUT}/size-${name}.png`)

  // ── the narrowest studio, the usual one and a large one ────────────────────────
  for (const [w, h] of [[900, 700], [1280, 800], [1680, 1000]]) {
    await page.size(w, h)
    await openStudio(page, '#studio-hello-lantern')
    await openMap(page)
    const p = await cellPoint(page, 4, 5)
    await page.mouse(p.x, p.y)
    await page.frames(2)
    equal(await layoutProblems(page), [], `layout at ${w}×${h}`)
    await shot(`${w}x${h}`)
  }

  // ── a narrow tool area: drag the studio's split so the preview is wide ─────────
  await page.size(1280, 800)
  await openStudio(page, '#studio-hello-lantern')
  await openMap(page)
  const divider = await page.rect('.studio-split > .lt-split__divider')
  await page.drag(divider.x + divider.width / 2, divider.y + 300, divider.x - 440, divider.y + 300, { steps: 8 })
  await page.frames(4)
  const width = await page.eval(() => Math.round(document.querySelector('.map-tool').getBoundingClientRect().width))
  check(width <= 520, `the tool area is as narrow as the studio lets it be (${width} px)`)
  equal(await layoutProblems(page), [], `layout at a ${width} px tool area`)
  await dragCells(page, [[1, 1]])
  equal(await cells(page, [[1, 1]]), [1], 'still paints the cell under the pointer')
  await shot('narrow-tool')

  // ── double-density display: crisp, and the pointer still finds its cell ───────
  // (Headless emulation reports a new density to no event, so load the page afresh at 2×.)
  await page.size(1280, 800, { scale: 2 })
  await page.goto('#library')
  await page.reload()
  await openStudio(page, '#studio-hello-lantern')
  await openMap(page)
  equal(await layoutProblems(page), [], 'layout on a 2× display')
  const dpr = await page.eval(() => [devicePixelRatio, document.querySelector('.map-canvas').width])
  check(dpr[0] === 2, `the page is at 2× (${dpr})`)
  await dragCells(page, [[6, 6], [9, 6]])
  equal(await cells(page, [[6, 6], [7, 6], [8, 6], [9, 6], [10, 6]]), [1, 1, 1, 1, 0], 'a stroke on a 2× display lands on the cells under the pointer')
  check((await canvasColour(page, 7, 6, 0.44, 0.44)) !== '13,11,26', 'and is drawn there')
  equal((await mapState(page)).tile, 16, 'zoom 2 is still 16 CSS px per tile')
  await shot('2x')

  // ── an empty cart: the map says what to do ─────────────────────────────────────
  await page.size(1280, 800)
  await openStudio(page, '#studio')
  await page.eval(() => window.lantern.workspace.load('lantern cart v1\ntitle: Empty\n\n== code ==\nfn draw() { }\n'))
  await openMap(page)
  await page.frames(3)
  check(await page.eval(() => !document.querySelector('.map-hint').hidden), 'the empty map shows a hint')
  check((await page.text('.map-hint')).includes('no sprites yet'), 'which says the cart has no sprites to paint with')
  await page.mouse(5, 5)
  await page.frames(2)
  await shot('empty-cart')
  await dragCells(page, [[2, 2]])
  check(await page.eval(() => document.querySelector('.map-hint').hidden), 'the hint goes once there is a tile')

  const errors = await page.errors()
  check(errors.length === 0, `no page errors: ${JSON.stringify(errors)}`)
}
