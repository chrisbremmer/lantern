// The app's other faces: power-on, a fault, a cart that does not build, dialogs, a
// toast and a tooltip. Screenshots: out/ui/art-direction/state-*.png
import { FAULT_CART, BROKEN_CART, loadWorkspace } from '../libplay/lib.mjs'

const OUT = 'out/ui/art-direction'
async function mounted(page, view) {
  await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted' && document.querySelector('#view').dataset.view === '${view}'`, 8000)
  await page.frames(3)
}

export default async (page) => {
  page.allowErrors('text', /AudioContext|autoplay/i)
  await page.size(1280, 800)
  const shot = (name) => page.screenshot(`${OUT}/state-${name}.png`)

  await page.goto('#play-hello-lantern')
  await mounted(page, 'play')
  await page.waitFor(`document.querySelector('.play')?.dataset.state === 'ready'`, 8000)
  await shot('play-power')

  // A fault, in the player.
  await page.goto('#library')
  await mounted(page, 'library')
  await loadWorkspace(page, FAULT_CART)
  await page.goto('#play')
  await mounted(page, 'play')
  await page.waitFor(`document.querySelector('.play')?.dataset.state === 'ready'`, 8000)
  await page.click('.play-power')
  await page.waitFor(`document.querySelector('.play')?.dataset.state === 'fault'`, 6000)
  await page.wait(300)
  await shot('play-fault')

  // A cart that does not build, in the studio.
  await loadWorkspace(page, BROKEN_CART)
  await page.goto('#studio')
  await mounted(page, 'studio')
  await page.waitFor(`document.querySelector('.studio')?.dataset.state === 'ready'`, 8000)
  await page.wait(800)
  await shot('studio-broken')
  await page.eval(`document.querySelector('.lt-tab[data-id="debug"]').click()`)
  await page.wait(500)
  await shot('studio-broken-debug')

  // The details dialog and the export dialog.
  await page.eval(`document.querySelector('[data-action=details]').click()`)
  await page.wait(400)
  await shot('dialog-details')
  await page.key('Escape')
  await page.waitFor(`!document.querySelector('.lt-backdrop')`, 3000)
  await page.eval(`document.querySelector('[data-action=export]').click()`)
  await page.wait(400)
  await shot('dialog-export')
  await page.key('Escape')
  await page.waitFor(`!document.querySelector('.lt-backdrop')`, 3000)
  await page.eval(`document.querySelector('[data-action=import]').click()`)
  await page.wait(400)
  await shot('dialog-import')
  await page.key('Escape')
  await page.waitFor(`!document.querySelector('.lt-backdrop')`, 3000)

  // A toast, a tooltip and the keyboard focus ring on the tool tabs.
  await page.eval(`window.lantern.ui.toast('Draft saved in this browser', 'ok')`)
  const r = await page.rect('[data-action=export]')
  await page.mouse(r.x + r.width / 2, r.y + r.height / 2)
  await page.wait(900)
  await page.eval(`document.querySelector('.lt-tab[data-id="code"]').focus()`)
  await page.key('ArrowRight')
  await page.wait(300)
  await shot('toast-tooltip-focus')

  // The narrowest studio.
  await page.size(900, 700)
  await page.wait(400)
  await shot('studio-900')
}
