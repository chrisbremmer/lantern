// Close-ups at device scale 2 of the parts that must look like one family: the
// studio's tool bars, panel headers and sub-tabs. out/ui/art-direction/detail-*.png
const OUT = 'out/ui/art-direction'
async function mounted(page, view) {
  await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted' && document.querySelector('#view').dataset.view === '${view}'`, 8000)
  await page.frames(3)
}
export default async (page) => {
  await page.size(1280, 800, { scale: 2 })
  await page.goto('#studio-hello-lantern')
  await mounted(page, 'studio')
  await page.waitFor(`document.querySelector('.studio')?.dataset.state === 'ready'`, 8000)
  for (const tool of ['code', 'sprites', 'map', 'sound', 'debug']) {
    await page.eval((id) => document.querySelector(`.lt-tab[data-id="${id}"]`)?.click(), tool)
    await page.wait(400)
    await page.eval(() => window.scrollTo(0, 0))
    const r = await page.eval(() => { const el = document.querySelector('.studio-tool:not([hidden])'); const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width } })
    await page.eval((r) => { window.__clip = r }, r)
    await page.screenshot(`${OUT}/detail-${tool}-top.png`, { selector: '.studio-tool:not([hidden])' })
  }
  await page.screenshot(`${OUT}/detail-studio-bar.png`, { selector: '.shell-bar' })
}
