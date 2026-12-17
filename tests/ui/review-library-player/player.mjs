// Review: the player at 1280x800, driven as a user would.
//   node scripts/browser.js run tests/ui/review-library-player/player.mjs
import { controls, expect, finish, focused, shot } from './kit.mjs'

const state = (page) => page.eval(() => document.querySelector('main [data-state]')?.dataset.state ?? null)
const litPixels = (page) =>
  page.eval(() => {
    const c = document.querySelector('canvas.lt-screen__canvas')
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
    let n = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 120) n++
    return n
  })
const frameHash = (page) =>
  page.eval(() => {
    const c = document.querySelector('canvas.lt-screen__canvas')
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
    let h = 0
    for (let i = 0; i < data.length; i += 4) h = (h * 31 + data[i] + data[i + 1] * 3 + data[i + 2] * 7) | 0
    return h
  })

export default async (page) => {
  await page.goto('#play-hello-lantern')
  await page.waitFor(() => document.querySelector('main [data-state]'), 5000)
  console.log('state on load', await state(page), 'focus', await focused(page))

  // Power on with Enter from wherever focus is.
  await page.key('Enter')
  await page.waitFor(() => document.querySelector('main [data-state]')?.dataset.state === 'running', 3000).catch(() => {})
  expect((await state(page)) === 'running', 'Enter powers the console on')
  console.log('focus after power on', await focused(page))
  await page.frames(60)
  expect((await litPixels(page)) > 50, 'the game draws something after power on')
  const glow = await page.eval(() => {
    const out = []
    for (const el of document.querySelectorAll('main *')) {
      const cs = getComputedStyle(el)
      if (cs.boxShadow !== 'none' && /rgb/.test(cs.boxShadow) && el.getBoundingClientRect().width > 300) out.push(el.className + ' :: ' + cs.boxShadow.slice(0, 80))
      if (/--glow/.test(el.getAttribute('style') || '')) out.push('style: ' + el.getAttribute('style'))
    }
    return out
  })
  console.log('glow candidates', glow)
  expect(glow.length > 0, 'the screen casts a glow')
  await shot(page, 'p-running')

  // Arrow keys must not scroll the page while the game has focus.
  const scrollBefore = await page.eval(() => [scrollY, document.querySelector('main').scrollTop])
  await page.key('ArrowDown')
  await page.key(' ')
  const scrollAfter = await page.eval(() => [scrollY, document.querySelector('main').scrollTop])
  expect(JSON.stringify(scrollBefore) === JSON.stringify(scrollAfter), 'arrow/space do not scroll the page while playing')

  // Pause / continue.
  await page.click('button[aria-label="Pause"]')
  await page.frames(3)
  expect((await state(page)) === 'paused', 'Pause pauses')
  const h1 = await frameHash(page)
  await page.frames(20)
  expect(h1 === (await frameHash(page)), 'the picture holds while paused')
  await shot(page, 'p-paused')
  console.log('focus after pause click', await focused(page))
  console.log(await controls(page, 'main'))
  // Continue with the same button (its name should now say continue/resume).
  const resumeName = await page.eval(() => [...document.querySelectorAll('main button')].map((b) => b.getAttribute('aria-label')).filter(Boolean))
  console.log('buttons while paused', resumeName)
  await page.key('Enter') // focus is on the pause button
  await page.frames(3)
  console.log('state after Enter on focused pause button', await state(page))

  // Fast repeated clicks on pause: must end in a sane, consistent state.
  for (let i = 0; i < 9; i++) await page.click('.play-controls button:nth-of-type(1)', { force: true }).catch((e) => console.log('click err', e.message))
  await page.frames(3)
  const s9 = await state(page)
  console.log('state after 9 pause clicks', s9)
  expect(s9 === 'paused' || s9 === 'running', 'nine fast pause clicks leave a sane state')

  // Reset.
  await page.eval(() => document.querySelector('[aria-label="Reset the game"]').click())
  await page.frames(5)
  console.log('state after reset', await state(page))

  // Mute and volume.
  await page.click('button[aria-label="Mute"]')
  await page.frames(2)
  const muteLabel = await page.eval(() => [...document.querySelectorAll('.play-controls button, main button')].map((b) => b.getAttribute('aria-label') + ':' + b.getAttribute('aria-pressed')).join(' | '))
  console.log('after mute', muteLabel)
  const slider = await page.eval(() => {
    const s = document.querySelector('main input[type=range]')
    const label = s.labels?.[0]?.textContent || s.getAttribute('aria-label') || s.getAttribute('aria-labelledby')
    return { value: s.value, label, disabled: s.disabled }
  })
  console.log('slider', slider)
  expect(!!slider.label, 'the volume slider has an accessible name')

  // Screenshot button.
  await page.eval(() => { window.copied = []; })
  await page.click('button[aria-label="Screenshot"]')
  await page.wait(400)
  await shot(page, 'p-screenshot')
  const afterShot = await page.eval(() => ({
    dialog: !!document.querySelector('dialog[open], [role=dialog]'),
    toast: [...document.querySelectorAll('[role=status], .lt-toast, [class*=toast]')].map((e) => e.textContent.trim()).filter(Boolean),
  }))
  console.log('after screenshot', afterShot)
  await page.key('Escape')
  await page.wait(200)
  console.log('focus after closing screenshot', await focused(page))

  // Controls legend.
  await page.click('button[aria-label="Controls"]')
  await page.wait(300)
  await shot(page, 'p-legend')
  await page.key('Escape')
  await page.wait(200)
  console.log('focus after legend', await focused(page), 'state', await state(page))

  // Full screen (may be refused in headless; must fail quietly).
  await page.click('button[aria-label="Full screen"]')
  await page.wait(400)
  await shot(page, 'p-fullscreen')
  console.log('fullscreen element', await page.eval(() => document.fullscreenElement?.className ?? null))
  await page.eval(() => document.fullscreenElement && document.exitFullscreen())
  await page.wait(300)

  // Leave mid-game and come back.
  await page.goto('#library')
  await page.wait(500)
  const runningAway = await page.eval(() => document.querySelector('main [data-state]')?.dataset.state ?? 'gone')
  console.log('player state while on library', runningAway)
  await page.goto('#play-hello-lantern')
  await page.wait(500)
  console.log('state on return', await state(page))
  await shot(page, 'p-return')

  // Reload mid-game.
  await page.key('Enter')
  await page.frames(10)
  await page.reload()
  await page.wait(800)
  console.log('after reload: hash', await page.eval(() => location.hash), 'state', await state(page))

  // Resize: the scale must stay an integer and the screen must fit.
  for (const [w, hgt] of [[1920, 1080], [1024, 700], [800, 600], [700, 420]]) {
    await page.size(w, hgt)
    await page.wait(300)
    const geo = await page.eval(() => {
      const c = document.querySelector('canvas.lt-screen__canvas')
      const r = c.getBoundingClientRect()
      return { w: r.width, h: r.height, scaleX: r.width / 192, scaleY: r.height / 128, bottom: r.bottom, vh: innerHeight, docH: document.documentElement.scrollHeight, rendering: getComputedStyle(c).imageRendering }
    })
    console.log(w, hgt, JSON.stringify(geo))
    expect(Number.isInteger(geo.scaleX) && geo.scaleX === geo.scaleY, `integer scale at ${w}x${hgt}`)
    expect(geo.docH <= geo.vh + 1, `no page scroll at ${w}x${hgt}`)
    await shot(page, `p-size-${w}x${hgt}`)
  }
  await page.size(1280, 800)

  // Unknown slug, odd hashes.
  for (const hash of ['#play-no-such-game', '#play-', '#play-HELLO-LANTERN', '#play-hello-lantern-']) {
    await page.goto(hash)
    await page.wait(700)
    const text = await page.eval(() => document.querySelector('main')?.innerText.replace(/\s+/g, ' ').slice(0, 200))
    console.log(hash, '=>', text)
    await shot(page, `p-hash-${hash.slice(1).replace(/[^a-zA-Z0-9-]/g, '_') || 'empty'}`)
  }
  console.log('errors', JSON.stringify(page.errors()))
  page.allowErrors()
  finish()
}
