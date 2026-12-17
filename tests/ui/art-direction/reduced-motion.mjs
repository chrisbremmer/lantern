// With prefers-reduced-motion: reduce, nothing in the app moves on its own: no CSS
// animation or transition runs with a duration, on any route, through power-on, a
// toast, a dialog and a tab change. (The game itself still runs: that is content.)
//
//   node scripts/browser.js run tests/ui/art-direction/reduced-motion.mjs

async function mounted(page, view) {
  await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted' && document.querySelector('#view').dataset.view === '${view}'`, 8000)
  await page.frames(3)
}

/** Every running Web Animation (CSS animations and transitions) that has a duration. */
const moving = (page) =>
  page.eval(() =>
    document
      .getAnimations()
      .filter((a) => a.playState === 'running' && (a.effect?.getComputedTiming().duration ?? 0) > 0)
      .map((a) => `${a.constructor.name} ${a.animationName ?? a.transitionProperty ?? ''} on ${a.effect?.target?.className ?? a.effect?.target?.tagName}`)
  )

export default async (page) => {
  page.allowErrors('text', /AudioContext|autoplay/i)
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await page.size(1280, 800)
  const seen = []
  const look = async (where) => {
    const list = await moving(page)
    if (list.length) seen.push(`${where}: ${list.join('; ')}`)
  }

  await page.goto('#library')
  await mounted(page, 'library')
  const card = await page.rect('.library-cart__window')
  await page.mouse(card.x + 20, card.y + 20)
  await page.frames(2)
  await look('library, hovering a card')
  const poster = await page.eval(() => document.querySelector('.library-cart')?.dataset.preview ?? null)

  await page.goto('#play-hello-lantern')
  await mounted(page, 'play')
  await page.waitFor(`document.querySelector('.play')?.dataset.state === 'ready'`, 8000)
  await look('player, waiting')
  await page.click('.play-power')
  await page.frames(2)
  await look('player, power-on')

  await page.goto('#studio-hello-lantern')
  await mounted(page, 'studio')
  await page.waitFor(`document.querySelector('.studio')?.dataset.state === 'ready'`, 8000)
  await page.click('.lt-tab[data-id="sprites"]')
  await page.frames(2)
  await look('studio, tab change')
  await page.eval(() => window.lantern.ui.toast('Draft saved in this browser', 'ok'))
  await page.frames(2)
  await look('studio, toast')
  await page.eval(() => document.querySelector('[data-action=export]').click())
  await page.frames(2)
  await look('studio, dialog')
  await page.key('Escape')

  await page.goto('#manual-tutorial')
  await mounted(page, 'manual')
  await page.frames(4)
  await look('manual')

  await page.screenshot('out/ui/art-direction/reduced-motion-manual.png')
  if (seen.length) throw new Error(`things still move with reduced motion:\n${seen.join('\n')}`)
  console.log(`nothing moves with reduced motion (library poster preview state: ${poster})`)
}
