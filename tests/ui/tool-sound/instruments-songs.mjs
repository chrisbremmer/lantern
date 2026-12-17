// The Instruments and Songs areas in the real studio: wave picker, sliders and the
// drawn envelope, the on-screen and computer-key piano, undo; the order list typed in
// with digits, song start/end/loop, song playback with the playing order row lit; a
// cart load resetting the tool; reveal(); unmount on leaving the studio.
//
//   node scripts/browser.js run tests/ui/tool-sound/instruments-songs.mjs
//
// Screenshots: out/ui/tool-sound/inst-*.png, songs-*.png.

import { check, equal, openSound, showArea, modKey, OUT } from './helpers.mjs'

const audio = (page, at) => page.eval((i) => window.lantern.workspace.cart.audio[i], at)

/** A small hash of a canvas's pixels, to see that it was redrawn. */
const canvasHash = (page, selector) =>
  page.eval((sel) => {
    const c = document.querySelector(sel)
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
    let h = 0
    for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i] + d[i + 1] * 3 + d[i + 3] * 7) | 0
    return h
  }, selector)

export default async (page) => {
  await page.size(1280, 800)
  await openSound(page, '#studio-hello-lantern')
  const mod = await modKey(page)

  // ── instruments ──
  await showArea(page, 'instruments')
  await page.click('.sound-inst-list__item[data-instrument="1"]')
  await page.frames(2)
  equal(await page.eval(() => document.querySelector('.sound-inst-head .lt-stepper input').value), '1', 'instrument 1 selected')
  equal(await audio(page, 8), 2, 'instrument 1 is a square in hello-lantern')

  // Wave picker.
  await page.click('.sound-wave-row .lt-seg__item[data-id="4"], .sound-wave-row [data-id="4"]')
  await page.frames(2)
  equal(await audio(page, 8), 4, 'picking Saw writes wave 4')
  const waveLabel = await page.eval(() => document.querySelector('.sound-wave-row .sound-caption').textContent)
  equal(waveLabel, 'Saw', 'the wave picture is captioned')

  // Attack slider with the keyboard: one undo step per release.
  const envBefore = await canvasHash(page, '.sound-env')
  await page.click('.sound-slider[data-field=attack] input')
  for (let i = 0; i < 5; i++) await page.key('ArrowRight')
  await page.frames(2)
  const attack = await audio(page, 9)
  check(attack >= 5, `arrow keys on the Attack slider raise attack (now ${attack})`)
  const envAfter = await canvasHash(page, '.sound-env')
  check(envBefore !== envAfter, 'the envelope picture is redrawn')
  const caption = await page.eval(() => document.querySelector('.sound-figure--env .sound-caption').textContent)
  check(/ticks/.test(caption), `envelope caption: ${caption}`)
  await page.screenshot(`${OUT}/inst-edited.png`)

  // Undo goes back through the slider and the wave.
  await page.eval(() => document.querySelector('.sound-inst-list').focus())
  while ((await audio(page, 9)) !== 0) {
    await page.key('z', { mods: [mod] })
    await page.frames(1)
  }
  await page.key('z', { mods: [mod] })
  await page.frames(2)
  equal(await audio(page, 8), 2, 'undo brings back the square')
  equal(await page.eval(() => document.querySelector('.sound-wave-row [aria-checked=true], .sound-wave-row [aria-pressed=true], .sound-wave-row .is-active')?.dataset.id ?? null), '2', 'the wave picker follows the undo')

  // On-screen piano: press and hold, release.
  const key = '.sound-key[data-note="37"]'
  await page.eval((k) => document.querySelector(k).scrollIntoView({ block: 'center' }), key)
  await page.frames(2)
  const r = await page.rect(key)
  await page.mouse(r.x + r.width / 2, r.y + r.height - 20, { type: 'down' })
  await page.frames(4)
  let voice = await page.eval(() => document.querySelector('.sound').soundPlayer.audition.voices.find((v) => v.active && !v.released)?.note ?? null)
  equal(voice, 37, 'pressing the C-4 key sounds C-4')
  check(await page.eval((k) => document.querySelector(k).classList.contains('is-down'), key), 'the key shows pressed')
  await page.mouse(r.x + r.width / 2, r.y + r.height - 20, { type: 'up' })
  await page.frames(4)
  voice = await page.eval(() => document.querySelector('.sound').soundPlayer.audition.voices.some((v) => v.active && !v.released))
  equal(voice, false, 'letting go releases the note')

  // Computer keys while focus is in the instrument area.
  await page.eval(() => document.querySelector('.sound-inst-list').focus())
  await page.keyDown('KeyE') // E at octave 4 + 12 → E-5
  await page.frames(3)
  voice = await page.eval(() => document.querySelector('.sound').soundPlayer.audition.voices.find((v) => v.active && !v.released)?.note ?? null)
  equal(voice, 53, 'holding E plays E-5 (top row is an octave up)')
  await page.screenshot(`${OUT}/inst-key-down.png`)
  await page.keyUp('KeyE')
  await page.frames(3)
  voice = await page.eval(() => document.querySelector('.sound').soundPlayer.audition.voices.some((v) => v.active && !v.released))
  equal(voice, false, 'releasing the key releases the note')

  // ── songs ──
  await showArea(page, 'songs')
  await page.click('.sound-order .sound-ocell[data-row="1"][data-ch="0"]')
  await page.key('Digit0')
  await page.key('Digit1')
  await page.frames(2)
  equal(await audio(page, 0xce0 + 4), 1, 'typing 0 then 1 puts pattern 01 on order row 1, channel 0')
  await page.key('ArrowRight')
  await page.key('Digit4')
  await page.key('Digit7')
  await page.frames(1)
  equal(await audio(page, 0xce0 + 5), 47, 'typing 4 then 7 gives 47')
  await page.key('Delete')
  await page.frames(1)
  equal(await audio(page, 0xce0 + 5), 255, 'Delete makes it none')
  // Song 0 ends at row 1 now.
  await page.key('ArrowLeft')
  await page.key('e')
  await page.frames(2)
  equal(await audio(page, 0xde0 + 1), 1, 'E sets the end of song 0 to row 1')
  const marks = await page.eval(() => [...document.querySelectorAll('.sound-orow[data-row]')].slice(0, 3).map((r) => r.querySelector('.sound-ocell--mark').textContent))
  equal(marks, ['SL', 'E', ''], 'start, loop and end marks')

  // Play the song: the lit order row moves from 0 to 1.
  await page.click('[data-action=sound-play]')
  await page.waitFor(`document.querySelector('.sound').dataset.playing === 'song'`, 3000)
  await page.waitFor(`document.querySelector('.sound-order').dataset.playingRow === '0'`, 3000)
  await page.screenshot(`${OUT}/songs-playing.png`)
  await page.waitFor(`document.querySelector('.sound-order').dataset.playingRow === '1'`, 6000)
  const status = await page.eval(() => document.querySelector('.sound-songs .sound-status').textContent)
  check(/row 01/.test(status), `the status names the playing row: ${status}`)
  const peak = await page.eval(() => document.querySelector('.sound').soundPlayer.maxPeak)
  check(peak > 0.05, `the song is not silent (peak ${peak})`)
  await page.click('[data-action=sound-stop]')
  await page.waitFor(`document.querySelector('.sound').dataset.playing === ''`, 2000)

  // Steppers edit the song too.
  const loopToggle = await page.eval(() => {
    const t = [...document.querySelectorAll('.sound-song-head input[type=checkbox], .sound-song-head [role=switch]')][0]
    t.click()
    return window.lantern.workspace.cart.audio[0xde0 + 2]
  })
  equal(loopToggle, 255, 'switching Loop off writes loop = none')

  // Enter on an order cell opens its pattern.
  await page.click('.sound-order .sound-ocell[data-row="1"][data-ch="0"]')
  await page.key('Enter')
  await page.waitFor(`document.querySelector('.sound').dataset.area === 'patterns'`, 2000)
  equal(await page.eval(() => document.querySelector('.sound-patterns .sound-which input').value), '01', 'Enter opens pattern 01')

  // ── reveal from the frame ──
  const revealed = await page.eval(() => window.__soundCtx.app.reveal('sound', { song: 0 }))
  equal(revealed, true, 'ctx.app.reveal("sound", { song }) works')
  equal(await page.eval(() => document.querySelector('.sound').dataset.area), 'songs', 'reveal({ song }) shows Songs')
  await page.eval(() => window.__soundCtx.app.reveal('sound', { pattern: 1, row: 3 }))
  await page.frames(2)
  equal(await page.eval(() => document.querySelector('.sound-tracker').getAttribute('aria-activedescendant')), 'sound-cell-3-0', 'reveal({ pattern, row }) puts the cursor there')

  // ── a new cart resets the tool ──
  await page.eval(() => window.lantern.workspace.loadNew())
  await page.frames(3)
  equal(await page.eval(() => document.querySelector('.sound-patterns .sound-which input').value), '00', 'loading a cart goes back to pattern 00')
  await page.screenshot(`${OUT}/patterns-new-cart.png`)

  // ── leaving the studio unmounts and silences ──
  await page.eval(() => document.querySelector('.sound-tracker').focus())
  await page.key('KeyZ')
  await page.goto('#library')
  await page.waitFor(`document.querySelector('#view')?.dataset.view === 'library'`, 4000)
  equal(await page.eval(() => document.querySelector('.sound') === null), true, 'the tool is gone after leaving the studio')
}
