// Review regressions for the Sound tool:
//  1. the audition piano is one Tab stop (it was 24, whites then blacks); arrows move
//     along the keys in pitch order and Enter plays the focused key;
//  2. a transpose that does not fit is refused with a message, and records no undo step;
//  3. an untouched song is not labelled "not set": music(n) on it loops order row 0.
import { OUT, check, equal, openStudioHooked, tool, area, patternBytes, modKey } from './helpers.mjs'

const focused = (page) => page.eval(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName)

export default async (page) => {
  await openStudioHooked(page)
  const M = await modKey(page)
  await tool(page, 'sound')
  await area(page, 'instruments')

  // 1. The piano: Tab in, arrows, Tab out.
  await page.eval(() => document.querySelector('.sound-main .lt-stepper__input').focus())
  let guard = 0
  while (!(await page.eval(() => !!document.activeElement?.closest('.sound-piano'))) && guard++ < 30) await page.key('Tab')
  equal(await focused(page), 'C-4, computer key Z', 'Tab reaches the piano on its first key')
  equal(await page.eval(() => [...document.querySelectorAll('.sound-piano .sound-key')].filter((k) => k.tabIndex === 0).length), 1, 'keys in the Tab order')
  await page.key('ArrowRight')
  equal(await focused(page), 'C#4, computer key S', 'ArrowRight goes to the next semitone (a black key)')
  await page.key('ArrowRight')
  equal(await focused(page), 'D-4, computer key X', 'then the next white key')
  await page.key('End')
  equal(await focused(page), 'B-5, computer key U', 'End goes to the top key')
  await page.key('ArrowLeft')
  equal(await focused(page), 'A#5, computer key 7', 'ArrowLeft goes down a semitone')
  // Enter plays the focused key in the tool's private APU.
  await page.keyDown('Enter')
  await page.frames(3)
  check(await page.eval(() => document.querySelector('.sound-key[aria-label^="A#5"]').classList.contains('is-down')), 'Enter holds the focused key down')
  await page.keyUp('Enter')
  await page.screenshot(`${OUT}/93-piano-focus.png`)
  await page.key('Tab')
  check(!(await page.eval(() => !!document.activeElement?.closest('.sound-piano'))), `one Tab leaves the piano (focus is on ${await focused(page)})`)
  await page.key('Tab', { mods: ['Shift'] })
  equal(await focused(page), 'A#5, computer key 7', 'Shift+Tab comes back to the key last used')
  // The octave stepper rebuilds the keys; the Tab stop stays on the same semitone.
  await page.click('.sound-main [aria-label="Decrease Octave"]')
  await page.frames(2)
  equal(await page.eval(() => [...document.querySelectorAll('.sound-piano .sound-key')].filter((k) => k.tabIndex === 0).map((k) => k.getAttribute('aria-label'))), ['A#4, computer key 7'], 'Tab stop after changing the octave')

  // 2. Transpose that does not fit.
  await area(page, 'patterns')
  await page.eval(() => document.querySelector('.sound-tracker').focus())
  await page.key('Home', { mods: [M] })
  // Octave 8 (the + key raises the octave) then Z: C-8 on row 0; up an octave cannot fit.
  for (let i = 0; i < 8; i++) await page.key('+') // up to the top octave, 8
  await page.type(null, 'z')
  await page.frames(2)
  const before = await patternBytes(page, 0)
  equal(before.rows[0][0], 85, 'row 0 holds C-8')
  const undoBefore = await page.eval(() => window.lantern.workspace.canUndo && document.querySelector('[data-action=undo]')?.title)
  await page.key('a', { mods: [M] })
  await page.eval(() => [...document.querySelectorAll('.sound-patterns button')].find((b) => b.textContent.trim() === '+12').click())
  await page.frames(2)
  equal((await patternBytes(page, 0)).rows.slice(0, 8), before.rows.slice(0, 8), 'nothing moved')
  const status = await page.eval(() => (document.querySelector('.sound-patterns .sound-status')?.textContent ?? '').replace(/\u2011/g, '-'))
  check(/Cannot move the selection up: C-8 would go above B-8/.test(status), `the refusal says why (status: "${status}")`)
  equal(await page.eval(() => window.lantern.workspace.canUndo && document.querySelector('[data-action=undo]')?.title), undoBefore, 'no undo step for a refused transpose')
  await page.screenshot(`${OUT}/94-transpose-refused.png`)

  // 3. Songs list wording.
  await area(page, 'songs')
  const subs = await page.eval(() => [...document.querySelectorAll('.sound-song-list [role=option]')].map((o) => o.textContent))
  check(subs.every((t) => !/not set/.test(t)), `no song says "not set" (${subs.join(' | ')})`)
  check(/untouched: loops row 00/.test(subs[3]), `song 3 says what it does: ${subs[3]}`)
  await page.screenshot(`${OUT}/99-songs-list.png`)
}
