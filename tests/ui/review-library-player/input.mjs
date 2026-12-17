// Review: the spec's input mapping, seen through the game (Hello Lantern rings a yellow
// halo while the chime sounds, so "A reached the game" is visible in the pixels).
//   node scripts/browser.js run tests/ui/review-library-player/input.mjs
import { expect, finish } from './kit.mjs'

// Count lantern-yellow pixels (the halo) on the game canvas.
const yellow = (page) =>
  page.eval(() => {
    const c = document.querySelector('canvas.lt-screen__canvas')
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height / 2)
    let n = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 1] > 180 && data[i + 2] < 140) n++
    return n
  })

async function quiet(page) {
  // The halo fades in about a second; wait for it to go.
  for (let i = 0; i < 40; i++) {
    if ((await yellow(page)) < 40) return true
    await page.wait(100)
  }
  return false
}

export default async (page) => {
  await page.goto('#play-hello-lantern')
  await page.waitFor(() => document.querySelector('main .play'))
  // A stub gamepad the runtime will poll.
  await page.eval(() => {
    const pad = { index: 0, id: 'review pad', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), timestamp: 0 }
    window.__pad = pad
    navigator.getGamepads = () => [pad, null, null, null]
  })
  await page.key('Enter')
  await page.waitFor(() => document.querySelector('main .play')?.dataset.state === 'running')
  await quiet(page)
  const base = await yellow(page)
  console.log('baseline yellow', base)

  for (const key of ['z', 'k', ' ', 'Z']) {
    expect(await quiet(page), `halo faded before ${JSON.stringify(key)}`)
    await page.key(key, { hold: 80 })
    await page.frames(6)
    const n = await yellow(page)
    expect(n > base + 40, `key ${JSON.stringify(key)} is button A (yellow ${n})`)
  }
  for (const key of ['x', 'l', 'ArrowLeft']) {
    await quiet(page)
    await page.key(key, { hold: 80 })
    await page.frames(6)
    const n = await yellow(page)
    expect(n < base + 40, `key ${JSON.stringify(key)} is not button A (yellow ${n})`)
  }

  // Gamepad button 0 is A.
  await quiet(page)
  await page.eval(() => { window.__pad.buttons[0] = { pressed: true, value: 1 }; window.__pad.timestamp++; const e = new Event('gamepadconnected'); e.gamepad = window.__pad; window.dispatchEvent(e) })
  await page.frames(11)
  const g = await yellow(page)
  await page.eval(() => { window.__pad.buttons[0] = { pressed: false, value: 0 }; window.__pad.timestamp++ })
  expect(g > base + 40, `gamepad button 0 is button A (yellow ${g})`)

  // With the focus elsewhere (the Mute button), Z does not reach the game.
  await quiet(page)
  await page.eval(() => document.querySelector('[aria-label="Open in studio"], .play-controls__studio').focus())
  await page.key('z', { hold: 80 })
  await page.frames(6)
  const off = await yellow(page)
  expect(off < base + 40, `Z with the focus outside the screen does not press A (yellow ${off})`)
  finish()
}
