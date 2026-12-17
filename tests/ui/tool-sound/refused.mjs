// When the browser refuses sound: the tool says so once, playback still runs silently
// with the row cursor moving, and nothing throws. Then: leaving the studio stops the
// private player and lets go of the output.
//
//   node scripts/browser.js run tests/ui/tool-sound/refused.mjs
//
// Screenshot: out/ui/tool-sound/refused.png.

import { check, equal, openSound, showArea, OUT } from './helpers.mjs'
import { clearToasts } from '../studio/helpers.mjs'

export default async (page) => {
  await page.size(1280, 800)
  await openSound(page, '#studio-hello-lantern')
  await showArea(page, 'patterns')

  // From now on the browser will not give us an AudioContext.
  await page.eval(() => {
    const refuse = function () {
      throw new DOMException('The AudioContext was not allowed to start.', 'NotAllowedError')
    }
    window.AudioContext = refuse
    window.webkitAudioContext = refuse
  })

  await page.click('[data-action=sound-play]')
  await page.waitFor(`[...document.querySelectorAll('.lt-toast')].some((t) => /Sound did not start/.test(t.textContent))`, 3000)
  const lamp = await page.eval(() => document.querySelector('.sound-lamp').textContent)
  equal(lamp, 'No sound', 'the lamp says there is no sound')
  equal(await page.eval(() => document.querySelector('.sound').dataset.playing), 'pattern', 'the pattern plays anyway')
  const rows = new Set()
  for (let i = 0; i < 30; i++) {
    await page.frames(3)
    const r = await page.eval(() => document.querySelector('.sound-tracker').dataset.playingRow)
    if (r) rows.add(r)
  }
  check(rows.size >= 3, `the row cursor still moves without sound: ${[...rows].join(', ')}`)
  const level = await page.eval(() => document.querySelector('.sound').soundPlayer.maxPeak)
  check(level > 0.05, `the level is still measured (peak ${level})`)
  await page.screenshot(`${OUT}/refused.png`)

  // A second Play does not repeat the warning. (The kit's toast sits over the bar.)
  await clearToasts(page)
  await page.click('[data-action=sound-stop]')
  await page.click('[data-action=sound-play]')
  await page.frames(10)
  const toasts = await page.eval(() => [...document.querySelectorAll('.lt-toast')].filter((t) => /Sound did not start/.test(t.textContent)).length)
  equal(toasts, 0, 'the refusal is reported once, not on every Play')

  // Leaving the studio while playing: the player stops and lets go of the output.
  await page.eval(() => (window.__player = document.querySelector('.sound').soundPlayer))
  await page.goto('#library')
  await page.waitFor(`document.querySelector('#view')?.dataset.view === 'library'`, 4000)
  await page.frames(5)
  const after = await page.eval(() => ({ running: window.__player.running, mode: window.__player.mode, ticks: window.__player.ticks }))
  await page.frames(20)
  const later = await page.eval(() => window.__player.ticks)
  equal([after.running, after.mode], [false, null], 'the player is stopped after unmount')
  equal(later, after.ticks, 'and it does not tick any more')
}
