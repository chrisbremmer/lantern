// The art director's survey: every route and every studio tool at two desktop sizes,
// and the library, player and manual on a phone, with a game running where there is a
// screen. Screenshots go to out/ui/art-direction/<size>-<name>.png.
//
//   node scripts/browser.js run tests/ui/art-direction/survey.mjs --timeout 300
//   node scripts/browser.js run tests/ui/art-direction/survey.mjs --timeout 300 -- 1280x800
//
// Pass sizes (or "phone") after "--" to survey only those.

const OUT = 'out/ui/art-direction'
const TOOLS = ['code', 'sprites', 'map', 'sound', 'debug']

async function mounted(page, view) {
  await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted' && document.querySelector('#view').dataset.view === '${view}'`, 8000)
  await page.frames(3)
}

async function startPlayer(page, hash) {
  await page.goto(hash)
  await mounted(page, 'play')
  await page.waitFor(`document.querySelector('.play')?.dataset.state === 'ready'`, 8000)
  await page.click('.play-power')
  await page.waitFor(`document.querySelector('.play')?.dataset.state === 'running'`, 4000)
  await page.frames(90)
}

async function desktop(page, w, h) {
  const tag = `${w}x${h}`
  const shot = (name) => page.screenshot(`${OUT}/${tag}-${name}.png`)
  await page.size(w, h)

  await page.goto('#library')
  await mounted(page, 'library')
  await page.wait(1200) // posters
  await shot('library')

  await startPlayer(page, '#play-hello-lantern')
  await shot('play-running')
  await page.eval(`document.querySelector('.play-controls [aria-label="Pause"]')?.click()`)
  await page.frames(4)
  await shot('play-paused')

  await page.goto('#studio-hello-lantern')
  await mounted(page, 'studio')
  await page.waitFor(`document.querySelector('.studio')?.dataset.state === 'ready'`, 8000)
  await page.eval(`document.querySelector('[data-action=run]')?.click()`)
  await page.frames(60)
  for (const tool of TOOLS) {
    await page.eval((id) => document.querySelector(`.lt-tab[data-id="${id}"]`)?.click(), tool)
    await page.wait(500)
    await page.frames(10)
    await shot(`studio-${tool}`)
  }

  await page.goto('#manual')
  await mounted(page, 'manual')
  await page.wait(400)
  await shot('manual')
  for (const p of ['tutorial', 'ref-graphics', 'machine']) {
    await page.goto(`#manual-${p}`)
    await mounted(page, 'manual')
    await page.wait(500)
    await shot(`manual-${p}`)
  }
  await page.goto('#kit')
  await mounted(page, 'kit')
  await page.wait(300)
  await page.screenshot(`${OUT}/${tag}-kit.png`, { fullPage: true })
}

async function phone(page) {
  await page.size(390, 844, { mobile: true, scale: 2 })
  const shot = (name) => page.screenshot(`${OUT}/phone-${name}.png`)
  await page.goto('#library')
  await mounted(page, 'library')
  await page.wait(1200)
  await shot('library')
  await startPlayer(page, '#play-hello-lantern')
  await shot('play-running')
  await page.goto('#manual')
  await mounted(page, 'manual')
  await page.wait(400)
  await shot('manual')
  await page.goto('#manual-wick')
  await mounted(page, 'manual')
  await page.wait(400)
  await shot('manual-wick')
  await page.goto('#studio')
  await mounted(page, 'studio')
  await page.wait(300)
  await shot('studio')
}

export default async (page, args = []) => {
  page.allowErrors('text', /AudioContext|autoplay/i)
  const wanted = args.length ? args : ['1280x800', '1680x1000', 'phone']
  for (const size of wanted) {
    if (size === 'phone') await phone(page)
    else {
      const [w, h] = size.split('x').map(Number)
      await desktop(page, w, h)
    }
  }
}
