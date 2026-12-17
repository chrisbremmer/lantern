// Review regressions for the Debug tool's panels:
//  1. the CPU graph's caption gives cycles out of the 500,000 budget (it said "0% · 813");
//  2. watches show a hint, not zeros, while the console is off;
//  3. the memory region menu names the region on show (it said PROGRAM over VRAM), and
//     follows scrolling;
//  4. the sound table's wave column fits ("triang…" was cut).
import { OUT, check, equal, openStudioHooked, tool, setSource } from './helpers.mjs'
import { SOURCE } from './debug-task.mjs'

const panelTab = (name) => `[...document.querySelectorAll('.debug .lt-tab')].find((t) => t.textContent.trim() === '${name}').click()`

export default async (page) => {
  await openStudioHooked(page)
  await setSource(page, SOURCE)
  await page.wait(600)
  await tool(page, 'debug')

  // 1. Caption before any frame, then while running.
  equal(await page.text('.debug-cpu__readout'), 'CPU per frame: no frames yet', 'caption before the first frame')
  // 2. Watches with the console off.
  await page.eval(panelTab('Watch'))
  await page.type('.debug-panel--watch input', 'speed\n')
  await page.frames(2)
  equal(await page.eval(() => document.querySelector('.debug-panel--watch .debug-tree__value')?.textContent), 'run the cart to see its value', 'a watch with the console off')
  await page.screenshot(`${OUT}/95-watch-off.png`)

  await page.click('.debug-btn[data-action=run]')
  await page.frames(30)
  const caption = await page.text('.debug-cpu__readout')
  check(/^[\d,]+ of 500,000 cycles · (<1|\d+)%$/.test(caption), `caption while running: "${caption}"`)
  equal(await page.eval(() => document.querySelector('.debug-panel--watch .debug-tree__value')?.textContent), '1.5', 'the watch shows the value once the cart runs')
  await page.click('.debug-btn[data-action=pause]')
  await page.frames(3)
  await page.screenshot(`${OUT}/96-cpu-caption.png`)

  // 3. Memory: the menu matches the view, follows scrolling, and jumps to a region's top.
  await page.eval(panelTab('Memory'))
  await page.frames(3)
  const menu = () => page.eval(() => {
    const s = document.querySelector('.debug-panel--mem select')
    return s.options[s.selectedIndex].textContent.trim().split(/\s+/)[0]
  })
  const firstRow = () => page.eval(() => {
    const rows = [...document.querySelectorAll('.debug-panel--mem .debug-mem__row')]
    const pane = document.querySelector('.debug-panel--mem .debug-vlist').getBoundingClientRect()
    const top = rows.filter((r) => r.getBoundingClientRect().top >= pane.top - 1).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0]
    return top?.querySelector('.debug-mem__addr')?.textContent
  })
  equal([await menu(), await firstRow()], ['VRAM', '0000'], 'the menu names the region at the top of the view')
  await page.eval(() => { const v = document.querySelector('.debug-panel--mem .debug-vlist'); v.scrollTop = (0x8000 / 8) * 18 })
  await page.frames(3)
  equal(await menu(), 'PROGRAM', 'scrolling to 0x8000 by hand updates the menu')
  await page.eval(() => {
    const s = document.querySelector('.debug-panel--mem select')
    const i = [...s.options].findIndex((o) => /^VRAM/.test(o.textContent.trim()))
    s.selectedIndex = i
    s.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.frames(3)
  equal([await menu(), await firstRow()], ['VRAM', '0000'], 'choosing a region puts its start at the top')
  await page.screenshot(`${OUT}/97-memory-menu.png`)

  // 4. Sound table: no cut-off wave names.
  await page.eval(panelTab('Sound'))
  await page.frames(3)
  const cut = await page.eval(() => [...document.querySelectorAll('.debug-snd__row:not(.debug-snd__head) > span:nth-child(5)')].filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.textContent))
  equal(cut, [], 'wave names cut off in the sound table')
  await page.screenshot(`${OUT}/98-sound-table.png`)
}
