// Review: a user makes an instrument and a pattern from scratch and hears it in a cart.
import { OUT, check, equal, openStudioHooked, tool, area, setSource, preview, instrumentBytes, patternBytes } from './helpers.mjs'

export default async (page) => {
  const log = []
  await openStudioHooked(page)
  await tool(page, 'sound')
  await area(page, 'instruments')

  // Pick the empty instrument 2 from the list and make it a saw with a quick attack.
  const opts = await page.eval(() => [...document.querySelectorAll('.sound-inst-list [role=option]')].map((o) => o.textContent.trim().slice(0, 30)))
  log.push(['options', opts.length, opts[2]])
  await page.click('.sound-inst-list [role=option]:nth-child(3)')
  await page.frames(2)
  log.push(['stepper after picking 2', await page.text('.sound-main .lt-stepper__input')])
  await page.click('.lt-seg__item:nth-child(5)') // Saw
  await page.frames(2)
  log.push(['inst2 after saw', await instrumentBytes(page, 2)])
  // Keyboard on a slider: attack slider is the first range input.
  await page.eval(() => document.querySelectorAll('.sound-main input[type=range]')[0].focus())
  await page.key('ArrowRight'); await page.key('ArrowRight'); await page.key('ArrowRight')
  await page.frames(2)
  log.push(['inst2 after attack +3', await instrumentBytes(page, 2)])
  await page.eval(() => document.querySelectorAll('.sound-main input[type=range]')[2].focus())
  await page.key('End')
  await page.frames(2)
  log.push(['inst2 after sustain End', await instrumentBytes(page, 2)])
  log.push(['undo label', await page.eval(() => document.querySelector('[data-action=undo]')?.title)])
  await page.screenshot(`${OUT}/10-instrument-2.png`)

  // Audition through the piano and the Try button.
  await page.click('.sound-key--white:nth-child(1)')
  await page.frames(6)
  log.push(['bar after key', await page.eval(() => document.querySelector('.sound-bar, .sound-transport, .sound-head')?.textContent)])
  await page.screenshot(`${OUT}/11-audition.png`)

  // Patterns: pattern 02, instrument 2, enter C E G C with the computer keyboard.
  await area(page, 'patterns')
  const cells = await page.eval(() => [...document.querySelectorAll('.sound-picker [role=option], .sound-picker button, .sound-picker [data-pattern]')].length)
  log.push(['picker cells', cells])
  await page.eval(() => {
    const el = [...document.querySelectorAll('.sound-picker *')].find((e) => e.children.length === 0 && e.textContent.trim() === '02')
    el.click()
  })
  await page.frames(2)
  log.push(['pattern stepper', await page.eval(() => [...document.querySelectorAll('.sound-patterns .lt-stepper__input')].map((i) => i.value))])
  // The instrument picked in the Instruments area carries over to note entry.
  const steppers = await page.eval(() => [...document.querySelectorAll('.sound-patterns .lt-stepper__input')].map((i) => i.value))
  equal(steppers[0], '02', 'pattern stepper after picking 02')
  equal(steppers[4], '2', 'note-entry instrument follows the instrument picked earlier')
  await page.eval(() => document.querySelector('.sound-tracker').focus())
  await page.type(null, 'zcbq')
  await page.frames(2)
  const pat = await patternBytes(page, 2)
  log.push(['pattern 2', { speed: pat.speed, length: pat.length, rows: pat.rows.slice(0, 6) }])
  equal(pat.rows.slice(0, 4), [[37, 0x2f], [41, 0x2f], [44, 0x2f], [49, 0x2f]], 'C-4 E-4 G-4 C-5 with instrument 2 at volume F')
  check(pat.length >= 4, `typing notes into an empty pattern gives it rows (length ${pat.length})`)
  await page.screenshot(`${OUT}/12-pattern-2.png`)

  // Play the pattern and see the row cursor move.
  await page.key(' ')
  await page.wait(400)
  const rows1 = await page.eval(() => [...document.querySelectorAll('.sound-trow.is-playing')].map((r) => r.dataset.row))
  await page.wait(500)
  const rows2 = await page.eval(() => [...document.querySelectorAll('.sound-trow.is-playing')].map((r) => r.dataset.row))
  log.push(['playing rows', rows1, rows2])
  check(rows1.length === 1 && rows2.length === 1 && rows1[0] !== rows2[0], `the row cursor follows playback (${rows1} then ${rows2})`)
  await page.screenshot(`${OUT}/13-pattern-playing.png`)
  await page.key(' ')

  // Hear it in a cart.
  await tool(page, 'code')
  await setSource(page, `var t = 0\nfn init() {\n  play(2)\n}\nfn update() {\n  t = t + 1\n  if pressed(BTN_A) { play(2, 0) }\n}\nfn draw() {\n  clear(1)\n  print("t", 4, 4, 7)\n}\n`)
  await page.wait(700)
  log.push(['problems', await page.eval(() => document.querySelector('.studio-status__text')?.textContent)])
  await page.click('.studio-preview [aria-label^=Run], .studio-preview .lt-btn--primary')
  await page.frames(10)
  const pv = await preview(page)
  log.push(['preview', pv])
  equal([pv.state, pv.ch[3].pattern, pv.ch[3].inst], ['running', 2, 2], 'the cart plays pattern 2 with instrument 2 on channel 3')
  check(pv.ch[3].level > 0, 'the voice is audible in the running cart')
  await page.screenshot(`${OUT}/14-cart-running.png`)
  if (process.env.REVIEW_LOG) console.log(JSON.stringify(log))
}
