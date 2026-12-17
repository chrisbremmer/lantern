// The player on a desktop: power-on, pixels that move and answer the keyboard, pause,
// reset, sound controls, full screen, screenshot, the controls legend, the fault
// screen, carts that cannot run, and "#play" for the workspace cart.
//
//   node scripts/browser.js run tests/ui/libplay/play.mjs
//
// Screenshots: out/ui/libplay/play-*.png

import { check, equal, note, report, shot, mounted, playState, centre, canvasHash, canvasColours, pixel, loadWorkspace, waitHeld, heldOnScreen, noDialog, SCREEN, MOSS, PADS_CART, FAULT_CART, BROKEN_CART } from './lib.mjs'

const state = (page) => page.eval(`document.querySelector('.play').dataset.state`)
const pressed = (page, label) => page.eval((name) => document.querySelector(`.play-controls [aria-label="${name}"]`).getAttribute('aria-pressed'), label)
const control = (label) => `.play-controls [aria-label="${label}"]`

export default async (page) => {
  await page.size(1280, 800)

  // ── a library game, started with a click ───────────────────────────────────────
  await page.goto('#play-hello-lantern')
  await mounted(page, 'play')
  await playState(page, 'ready')
  equal(await page.eval(`document.title`), 'Play · Hello Lantern — Lantern', 'the tab is named after the game')
  equal(await page.text('.play-title__by'), 'by Lantern', 'the author is shown')
  equal(await page.eval(`document.querySelector('.play-title__name').getAttribute('aria-label')`), 'Hello Lantern', 'the title is shown')
  const screen = await page.rect(SCREEN)
  equal([screen.width, screen.height], [768, 512], 'at 1280 × 800 the screen is 4×: the largest whole scale that fits')
  check(await page.exists('.play-power'), 'the console waits behind "Press to start"')
  equal(await page.eval(`document.activeElement === document.body`), true, 'a fresh load leaves the focus alone')
  equal(await page.eval(`document.querySelector('.play .lt-screen').dataset.lit`), 'false', 'no glow while the console is off')
  equal(await canvasColours(page, SCREEN), 1, 'the screen is dark before power-on')
  check(await page.eval(`document.querySelector('${control('Pause')}').disabled`), 'Pause is disabled before power-on')
  await shot(page, 'play-01-ready')

  await page.click('.play-power')
  await playState(page, 'running')
  await page.waitFor(`document.querySelector('.play .lt-screen').dataset.lit === 'true'`, 3000)
  equal(await page.eval(`document.activeElement === document.querySelector('${SCREEN}')`), true, 'after the click the keyboard belongs to the game')
  const first = await canvasHash(page, SCREEN)
  await page.frames(20)
  const second = await canvasHash(page, SCREEN)
  check(first !== second, 'the picture changes while the game runs')
  check((await canvasColours(page, SCREEN)) >= 5, 'the game is on the screen')
  const glow = await page.eval(`document.querySelector('.play .lt-screen').style.getPropertyValue('--glow')`)
  check(/^\d+ \d+ \d+$/.test(glow.trim()), `the glow has the frame's average colour (got "${glow}")`)
  const [gr, gg, gb] = glow.trim().split(' ').map(Number)
  check(gr > 30 && gr < 70 && gb > gr, `Hello Lantern is mostly plum, and so is its glow (got ${glow})`)
  note(`play: Hello Lantern starts with a click; the glow is rgb(${glow.trim()})`)

  // The game answers the keyboard: A rings the chime, which draws a ring of lantern yellow.
  const yellow = () =>
    page.eval((sel) => {
      const canvas = document.querySelector(sel)
      const { data } = canvas.getContext('2d').getImageData(0, 0, 192, 80)
      let n = 0
      for (let i = 0; i < data.length; i += 4) if (data[i] === 255 && data[i + 1] === 216 && data[i + 2] === 102) n++
      return n
    }, SCREEN)
  let quiet = 0
  for (let i = 0; i < 6; i++) {
    quiet = Math.max(quiet, await yellow())
    await page.frames(3)
  }
  await page.keyDown('z')
  await page.frames(4)
  await page.keyUp('z')
  let ring = 0
  for (let i = 0; i < 8; i++) {
    ring = Math.max(ring, await yellow())
    await page.frames(1)
  }
  check(ring > quiet + 15, `pressing Z (button A) draws the chime's ring: ${quiet} yellow pixels before, ${ring} after`)
  await page.wait(300)
  await shot(page, 'play-02-running')

  // ── pause, resume, reset ────────────────────────────────────────────────────────
  await page.click(control('Pause'))
  await playState(page, 'paused')
  equal(await pressed(page, 'Pause'), 'true', 'the Pause button shows that it is on')
  const frozen = await canvasHash(page, SCREEN)
  await page.frames(20)
  equal(await canvasHash(page, SCREEN), frozen, 'a paused game stands still')
  check(await page.exists('.play-paused'), 'the screen says PAUSED')
  await shot(page, 'play-03-paused')
  await page.click('.play-paused')
  await playState(page, 'running')
  equal(await page.eval(`document.activeElement === document.querySelector('${SCREEN}')`), true, 'after resuming with a click the keyboard is back on the game')
  await page.key('p')
  await playState(page, 'paused')
  equal(await page.eval(`document.activeElement?.className`), 'play-paused', 'P pauses and moves the keyboard to the overlay')
  await page.key('p')
  await playState(page, 'running')
  await page.key('Enter') // START for the game; must not reach any button
  await page.frames(3)
  equal(await state(page), 'running', 'Enter on the game is START, not a click on something')

  // ── sound ───────────────────────────────────────────────────────────────────────
  equal(await pressed(page, 'Mute'), 'false', 'sound is on to begin with')
  await page.click(control('Mute'))
  equal(await pressed(page, 'Mute'), 'true', 'Mute toggles on')
  equal(await page.eval(`document.querySelector('${control('Mute')} svg').dataset.icon`), 'mute', 'the icon shows a muted speaker')
  await page.key('m')
  equal(await pressed(page, 'Mute'), 'false', 'M toggles it back')
  equal(await page.eval(`document.querySelector('.play-volume input').value`), '80', 'the volume starts at 80%')
  await page.eval(() => {
    const input = document.querySelector('.play-volume input')
    input.value = '35'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  equal(await page.eval(`JSON.parse(localStorage.getItem('lantern.play.prefs')).volume`), 35, 'the volume is remembered')

  // ── full screen: allowed or refused, never an error ────────────────────────────
  await page.click(control('Full screen'))
  await page.wait(400)
  const full = await page.eval(`document.fullscreenElement?.className ?? null`)
  if (full) {
    equal(full, 'play', 'the player itself goes full screen, controls included')
    equal(await pressed(page, 'Full screen'), 'true', 'the button shows it')
    const big = await page.rect(SCREEN)
    check(big.width % 192 === 0 && big.height === (big.width / 192) * 128, `still a whole-number scale in full screen (${big.width} × ${big.height})`)
    await shot(page, 'play-04-fullscreen')
    await page.key('f')
    await page.waitFor(`document.fullscreenElement === null`, 3000)
    note('play: full screen was granted, and F leaves it')
  } else {
    check(await page.exists('.lt-toast'), 'a refused full screen says so in a toast')
    note('play: full screen was refused here; the refusal is caught and shown as a toast')
  }
  equal(await state(page), 'running', 'the game is still running after the full-screen trip')

  // ── screenshot ──────────────────────────────────────────────────────────────────
  await page.click(control('Screenshot'))
  await page.waitFor(`document.querySelector('.play-shot__stage canvas')`, 3000)
  equal(await state(page), 'paused', 'the game holds still while the screenshot dialog is open')
  await page.frames(4)
  check((await canvasColours(page, '.play-shot__stage canvas')) >= 5, 'the dialog shows the picture')
  const preview = await page.rect('.play-shot__stage canvas')
  equal([Math.round(preview.width), Math.round(preview.height)], [384, 256], 'the preview is the frame at 2×')
  await page.wait(400)
  await shot(page, 'play-05-screenshot')
  const button = (label) => page.eval((name) => [...document.querySelectorAll('.play-shot .lt-btn')].find((b) => b.textContent.trim() === name).click(), label)
  await button('Copy image')
  await page.waitFor(`/clipboard is not available/.test(document.querySelector('.play-shot__status').textContent)`, 3000)
  note('play: with the clipboard denied, Copy image explains how to copy the picture by hand')
  await page.eval(() => {
    window.copied = []
    navigator.clipboard.write = async (items) => {
      for (const item of items) window.copied.push({ types: item.types, size: (await item.getType('image/png')).size })
    }
  })
  await button('Copy image')
  await page.waitFor(`window.copied.length === 1`, 3000)
  const copied = await page.eval(`window.copied[0]`)
  equal(copied.types, ['image/png'], 'Copy image puts a PNG on the clipboard')
  check(copied.size > 300, `the PNG has content (${copied.size} bytes)`)
  await page.waitFor(`document.querySelector('.play-shot__status').textContent === 'Copied to the clipboard.'`, 3000)
  await button('Save file')
  await page.waitFor(`/hello-lantern\\.png/.test(document.querySelector('.play-shot__status').textContent)`, 3000)
  await button('Close')
  await playState(page, 'running')
  await noDialog(page)
  note(`play: screenshot dialog shows the frame, copies a ${copied.size}-byte PNG, offers Save file, and the game carries on after it`)

  // ── the controls legend ─────────────────────────────────────────────────────────
  await page.click(control('Controls'))
  await page.waitFor(`document.querySelector('.play-legend')`, 3000)
  const legend = await page.text('.lt-dialog')
  for (const word of ['Move', 'Arrow keys', 'W A S D', 'Space', 'Enter', 'Gamepad', 'pauses', 'mutes']) check(legend.includes(word), `the legend mentions "${word}"`)
  check(!(await page.exists('.play-legend__toggle')), 'no on-screen pad switch on a device without touch')
  await page.wait(400)
  await shot(page, 'play-06-legend')
  await page.key('Escape')
  await playState(page, 'running')
  await noDialog(page)

  equal(await page.eval(`document.querySelector('.play-controls__studio').getAttribute('href')`), '#studio-hello-lantern', '"Open in studio" opens this game')
  check(!(await page.eval(`getComputedStyle(document.querySelector('.play-pad')).display !== 'none'`)), 'no on-screen pad on a desktop')

  // ── the focus hint ──────────────────────────────────────────────────────────────
  await page.eval(`document.querySelector('${control('Mute')}').focus()`)
  await page.frames(2)
  check((await page.eval(`getComputedStyle(document.querySelector('.play-keys__hint')).display`)) !== 'none', 'with the focus elsewhere the deck says how to get the keyboard back')
  await shot(page, 'play-06b-focus-hint')
  const [sx, sy] = await centre(page, '.play-stage')
  await page.mouse(sx - 500, sy, { type: 'click' })
  equal(await page.eval(`document.activeElement === document.querySelector('${SCREEN}')`), true, 'a click beside the screen gives the keyboard to the game')

  // ── "#play": the workspace cart, and the same view moving to another cart ──────
  await loadWorkspace(page, PADS_CART)
  await page.eval(`window.playRoot = document.querySelector('.play')`)
  await page.goto('#play')
  await playState(page, 'ready')
  equal(await page.eval(`window.playRoot === document.querySelector('.play')`), true, 'going from one cart to another keeps the player (update, not remount)')
  equal(await page.eval(`document.querySelector('.play-title__name').getAttribute('aria-label')`), 'Pads', 'the workspace cart is in the slot')
  equal(await page.eval(`document.querySelector('.play-controls__studio').getAttribute('href')`), '#studio', '"Open in studio" goes to the workspace')
  equal(await page.eval(`document.activeElement?.className`), 'play-power', 'the keyboard was in the game, so it moves to "Press to start"')
  await page.key('Enter')
  await playState(page, 'running')
  equal(await page.eval(`document.activeElement === document.querySelector('${SCREEN}')`), true, 'Enter starts the game and gives it the keyboard')
  note('play: "#play" runs the workspace cart, started with Enter')

  // Every key of the legend reaches the machine as the right button.
  const KEYS = [
    ['ArrowLeft', 1], ['ArrowRight', 2], ['ArrowUp', 4], ['ArrowDown', 8],
    ['a', 1], ['d', 2], ['w', 4], ['s', 8],
    ['z', 16], ['k', 16], [' ', 16], ['x', 32], ['l', 32], ['Enter', 64],
  ]
  for (const [key, bit] of KEYS) {
    await page.keyDown(key)
    await waitHeld(page, bit, `holding ${JSON.stringify(key)}`)
    await page.keyUp(key)
    await waitHeld(page, 0, `releasing ${JSON.stringify(key)}`)
  }
  await page.keyDown('ArrowLeft')
  await page.keyDown('z')
  await waitHeld(page, 1 | 16, 'LEFT and A together')
  await shot(page, 'play-07-keys')
  await page.keyUp('z')
  await page.keyUp('ArrowLeft')
  await waitHeld(page, 0, 'all keys up')
  note('play: arrows, WASD, Z/K/Space, X/L and Enter each reach the game as the right button')

  // Reset starts the cart again: the bar that grows with time is short again.
  await page.waitFor(`(() => { const d = document.querySelector('${SCREEN}').getContext('2d').getImageData(40, 124, 1, 1).data; return d[0] === 63 && d[1] === 166 })()`, 8000)
  await page.click(control('Reset the game'))
  await page.frames(3)
  check((await pixel(page, SCREEN, 40, 124)) !== MOSS, 'Reset boots the cart again')
  equal(await state(page), 'running', 'and it keeps running')
  await page.click(control('Pause'))
  await playState(page, 'paused')
  await page.click(control('Reset the game'))
  await playState(page, 'running')
  note('play: Reset reboots a running game and a paused one')

  // ── a cart that faults ──────────────────────────────────────────────────────────
  await page.goto('#library')
  await mounted(page, 'library')
  await loadWorkspace(page, FAULT_CART)
  await page.goto('#play')
  await mounted(page, 'play')
  await playState(page, 'ready')
  equal(await page.eval(`document.activeElement?.id`), 'view', 'after a route change the focus is where the shell puts it: on the view')
  await page.key('Enter')
  await playState(page, 'running')
  equal(await page.eval(`document.activeElement === document.querySelector('${SCREEN}')`), true, 'Enter on the page starts the game and gives it the keyboard')
  await page.wait(500)
  await shot(page, 'play-08-before-fault')
  await playState(page, 'fault', 6000)
  const fault = await page.text('.play-fault')
  equal(await page.eval(`document.querySelector('.play-fault__head canvas').getAttribute('aria-label')`), 'Fault: DIV_ZERO', 'the fault screen names the fault')
  check(fault.includes('The game stopped.') && fault.includes('divided a number by zero'), 'it says what happened in plain words')
  check(fault.includes('division by zero at pc'), "it shows the machine's message")
  check(fault.includes('In share, code line 5') && fault.includes('called from update (line 11)'), `it says where: ${fault.replace(/\s+/g, ' ').slice(0, 200)}`)
  equal(await page.text('.play-fault__ln'), '5', 'the source line number')
  check((await page.text('.play-fault__src')).startsWith('return 100 / n'), 'the source line itself')
  equal(await page.eval(`document.querySelector('.play-fault').getAttribute('role')`), 'alert', 'the fault is announced')
  await page.waitFor(`document.querySelector('.play .lt-screen').style.getPropertyValue('--glow').trim().split(' ')[0] > 120`, 4000)
  check(await page.eval(`document.querySelector('${control('Pause')}').disabled`), 'Pause is disabled on a faulted console')
  const box = await page.rect('.play-fault')
  const stage = await page.rect('.play-stage')
  check(box.y >= stage.y && box.y + box.height <= stage.y + stage.height + 1, 'the fault screen is inside the stage')
  check(await page.eval(`(() => { const el = document.querySelector('.play-fault'); return el.scrollHeight <= el.clientHeight + 1 })()`), 'nothing on the fault screen is cut off')
  await page.wait(500)
  await shot(page, 'play-09-fault')
  equal(await page.eval(`[...document.querySelectorAll('.play-fault .lt-btn')].map((b) => b.textContent.trim() + (b.getAttribute('href') ?? ''))`), ['Run again', 'Open in studio#studio'], 'the fault screen offers Run again and Open in studio')
  await page.click('.play-fault .lt-btn')
  await playState(page, 'running')
  await playState(page, 'fault', 6000)
  note('play: a cart that divides by zero shows DIV_ZERO, the plain sentence, the machine message, "In share, code line 5, called from update (line 11)" and the source line; Run again runs (and faults) again')

  // ── carts that cannot run ───────────────────────────────────────────────────────
  await page.goto('#library')
  await mounted(page, 'library')
  await loadWorkspace(page, BROKEN_CART)
  await page.goto('#play')
  await mounted(page, 'play')
  await playState(page, 'error')
  const errors = await page.text('.play-error')
  check(errors.includes("Code line 2: unknown variable 'wobble'") && errors.includes("Code line 7: unknown variable 'nothing'"), `build errors are listed with their lines: ${errors.replace(/\s+/g, ' ')}`)
  equal(await page.eval(`document.querySelector('.play-error .lt-btn--primary').getAttribute('href')`), '#studio', 'the way out is the studio')
  await shot(page, 'play-10-build-errors')

  await page.goto('#play-no-such-game')
  await playState(page, 'error')
  check((await page.text('.play-error')).includes('There is no game called "no-such-game" in the library.'), 'an unknown game says so')
  check(!(await page.exists('.play-error .lt-btn--primary')), 'and offers only the way back to the library')
  await shot(page, 'play-11-unknown')

  // ── a program that switches itself off ─────────────────────────────────────────
  await loadWorkspace(page, PADS_CART)
  await page.eval(() => {
    // Wick has no halt(); put a HALT instruction at the start of update() by hand.
    const workspace = window.lantern.workspace
    const real = workspace.build.bind(workspace)
    workspace.build = (...args) => {
      const built = real(...args)
      const code = built.rom.code.slice()
      code[built.rom.entries.update] = 0
      return { ...built, rom: { ...built.rom, code } }
    }
  })
  await page.goto('#play')
  await playState(page, 'ready')
  await page.eval(`document.activeElement.blur()`)
  await page.key('Enter') // with the focus on nothing at all, as after a fresh load
  await playState(page, 'halted')
  check((await page.text('.play-card')).includes('The program switched itself off.'), 'a halted program says so')
  await shot(page, 'play-12-halted')
  await page.eval(`delete window.lantern.workspace.build`)
  await page.goto('#library')
  await mounted(page, 'library')

  // ── a narrow window without touch: still usable ────────────────────────────────
  await page.size(700, 500)
  await page.goto('#play-hello-lantern')
  await mounted(page, 'play')
  await playState(page, 'ready')
  const small = await page.rect(SCREEN)
  check(small.width % 192 === 0, `whole-number scale in a small window (${small.width} px wide)`)
  equal(await page.eval(`document.querySelector('#view').scrollHeight <= document.querySelector('#view').clientHeight`), true, 'nothing scrolls in a 700 × 500 window')
  const name = await page.rect('.play-title__name')
  const glyphs = await page.rect('.play-title__name canvas')
  check(glyphs.width <= name.width + 1, `the title is not cut off in a 700 px window (${glyphs.width} px of text in ${name.width} px)`)
  await shot(page, 'play-13-small-window')
  await page.size(400, 300)
  await page.frames(6)
  await shot(page, 'play-14-tiny-window')
  equal(await page.eval(`document.querySelector('.play').dataset.small`), 'true', 'a 1× screen drops the lamp and the hint from the overlay')
  await page.size(1280, 800)

  const held = await heldOnScreen(page).catch(() => 0)
  void held
  report('play')
}
