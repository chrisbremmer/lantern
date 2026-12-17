// The player on a phone (390 × 844, touch): everything fits without scrolling, the pad
// drives the game, and two fingers work at once.
//
//   node scripts/browser.js run tests/ui/libplay/phone.mjs
//
// Screenshots: out/ui/libplay/phone-*.png

import { check, equal, note, report, shot, mounted, playState, centre, canvasHash, loadWorkspace, waitHeld, noDialog, SCREEN, PADS_CART, FAULT_CART, BROKEN_CART } from './lib.mjs'

const BIT = { LEFT: 1, RIGHT: 2, UP: 4, DOWN: 8, A: 16, B: 32, START: 64 }
const part = (name) => `.play-pad [data-btn="${name}"]`
const heldParts = (page) => page.eval(`[...document.querySelectorAll('.play-pad .is-held')].map((el) => el.dataset.btn).sort()`)

/** Nothing on the page scrolls, sideways or down. */
async function fits(page, what) {
  const m = await page.eval(`(() => { const v = document.querySelector('#view'); const d = document.documentElement; return { vw: innerWidth, vh: innerHeight, dw: d.scrollWidth, dh: d.scrollHeight, sw: v.scrollWidth, cw: v.clientWidth, sh: v.scrollHeight, ch: v.clientHeight } })()`)
  check(m.dw <= m.vw && m.dh <= m.vh, `${what}: the page does not scroll (${m.dw} × ${m.dh} in ${m.vw} × ${m.vh})`)
  check(m.sw <= m.cw && m.sh <= m.ch, `${what}: the view does not scroll (${m.sw} × ${m.sh} in ${m.cw} × ${m.ch})`)
  return m
}

/** Every part of the pad is on screen and big enough for a thumb. */
async function padOnScreen(page, what, viewport) {
  for (const name of Object.keys(BIT)) {
    const r = await page.rect(part(name))
    check(r.width > 0 && r.x >= 0 && r.y >= 0 && r.x + r.width <= viewport[0] && r.y + r.height <= viewport[1], `${what}: ${name} is on screen (${JSON.stringify(r)})`)
    if (name !== 'START') check(r.width >= 44 && r.height >= 44, `${what}: ${name} is at least 44 px (${r.width} × ${r.height})`)
  }
}

/** A synthetic pointer event sent straight to the pad, for what the harness cannot do. */
function pointer(page, type, id, x, y) {
  return page.eval(
    (kind, pointerId, clientX, clientY) => {
      const pad = document.querySelector('.play-pad')
      const target = document.elementFromPoint(clientX, clientY) ?? pad
      const event = new PointerEvent(kind, { pointerId, pointerType: 'touch', clientX, clientY, bubbles: true, cancelable: true, isPrimary: pointerId === 11 })
      ;(pad.contains(target) ? target : pad).dispatchEvent(event)
    },
    type,
    id,
    x,
    y
  )
}

export default async (page) => {
  await page.size(390, 844, { mobile: true, scale: 2 })

  // ── a library game ──────────────────────────────────────────────────────────────
  await page.goto('#play-hello-lantern')
  await mounted(page, 'play')
  await playState(page, 'ready')
  equal(await page.eval(`[document.querySelector('.play').dataset.touch, document.querySelector('.play').dataset.pad]`), ['true', 'true'], 'a touch device gets the pad')
  const screen = await page.rect(SCREEN)
  equal([screen.width, screen.height], [384, 256], 'the screen is 2× on a 390 px phone')
  await fits(page, 'ready')
  await padOnScreen(page, 'portrait', [390, 844])
  const pad = await page.rect('.play-pad')
  check(pad.y >= screen.y + screen.height, 'the pad is under the screen, not over it')
  const buttons = await page.eval(`[...document.querySelectorAll('.play-controls .lt-btn')].filter((b) => b.getClientRects().length).map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), r.left >= 0 && r.right <= innerWidth] })`)
  check(buttons.length >= 6 && buttons.every(([w, hgt, inside]) => w >= 44 && hgt >= 44 && inside), `the controls are 44 px and on screen: ${JSON.stringify(buttons)}`)
  await shot(page, 'phone-01-ready')

  await page.touch(...(await centre(page, '.play-power')), 'tap')
  await playState(page, 'running')
  const first = await canvasHash(page, SCREEN)
  await page.frames(20)
  check(first !== (await canvasHash(page, SCREEN)), 'the game runs after a tap')
  await fits(page, 'running')
  note('phone: 390 × 844 — screen 384 × 256, pad below it, nothing scrolls; a tap starts the game')

  // ── the pad, with a cart that shows what the machine sees ───────────────────────
  await loadWorkspace(page, PADS_CART)
  await page.goto('#play')
  await playState(page, 'ready')
  await page.touch(...(await centre(page, '.play-power')), 'tap')
  await playState(page, 'running')
  await waitHeld(page, 0, 'nothing touched')

  // Each part alone.
  for (const [name, bit] of Object.entries(BIT)) {
    const [x, y] = await centre(page, part(name))
    await page.touch(x, y, 'start', { id: 0 })
    await waitHeld(page, bit, `a finger on ${name}`)
    equal(await heldParts(page), [name], `${name} lights up while held`)
    await page.touch(x, y, 'end', { id: 0 })
    await waitHeld(page, 0, `the finger off ${name}`)
  }
  equal(await heldParts(page), [], 'nothing stays lit')

  // Two fingers: hold LEFT, then press A as well.
  const left = await centre(page, part('LEFT'))
  const a = await centre(page, part('A'))
  const b = await centre(page, part('B'))
  await page.touch(...left, 'start', { id: 0 })
  await waitHeld(page, BIT.LEFT, 'LEFT held')
  await page.touch(...a, 'start', { id: 1 })
  await waitHeld(page, BIT.LEFT | BIT.A, 'LEFT held and A pressed with a second finger')
  equal(await heldParts(page), ['A', 'LEFT'], 'both light up')
  await shot(page, 'phone-02-left-and-a')
  // The second finger slides from A to B without lifting; LEFT stays held.
  await page.touch((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 'move', { id: 1 })
  await page.touch(...b, 'move', { id: 1 })
  await waitHeld(page, BIT.LEFT | BIT.B, 'sliding the second finger from A to B')
  // The first finger rolls from LEFT to UP-LEFT to UP.
  const dpad = await page.rect('.play-pad__dpad')
  await page.touch(dpad.x + dpad.width * 0.2, dpad.y + dpad.height * 0.2, 'move', { id: 0 })
  await waitHeld(page, BIT.LEFT | BIT.UP | BIT.B, 'the corner of the d-pad is a diagonal')
  await page.touch(dpad.x + dpad.width * 0.5, dpad.y + dpad.height * 0.12, 'move', { id: 0 })
  await waitHeld(page, BIT.UP | BIT.B, 'rolling the thumb round to UP')
  await page.touch(...b, 'end', { id: 1 })
  await page.touch(dpad.x + dpad.width * 0.5, dpad.y + dpad.height * 0.12, 'end', { id: 0 })
  await waitHeld(page, 0, 'both fingers lifted')
  equal(await heldParts(page), [], 'nothing stays lit after both fingers lift')
  note('phone: each pad part reaches the game; LEFT + A with two fingers, a slide from A to B, and a roll round the d-pad all work')

  // Lifting ONE of two fingers (the harness cannot do this with real touches, so the
  // pad is sent pointer events directly).
  await pointer(page, 'pointerdown', 11, ...left)
  await pointer(page, 'pointerdown', 12, ...a)
  await waitHeld(page, BIT.LEFT | BIT.A, 'two synthetic fingers')
  await pointer(page, 'pointerup', 12, ...a)
  await waitHeld(page, BIT.LEFT, 'A released while LEFT stays held')
  await pointer(page, 'pointerdown', 12, ...a)
  await waitHeld(page, BIT.LEFT | BIT.A, 'A pressed again')
  await pointer(page, 'pointercancel', 11, ...left)
  await waitHeld(page, BIT.A, 'a cancelled touch releases its button and no other')
  await pointer(page, 'pointerup', 12, ...a)
  await waitHeld(page, 0, 'all released')
  // A finger that lands between the parts presses nothing.
  await pointer(page, 'pointerdown', 13, 195, pad.y + 6)
  await page.frames(4)
  await waitHeld(page, 0, 'a touch on the bare pad presses nothing')
  await pointer(page, 'pointerup', 13, 195, pad.y + 6)
  note('phone: releasing one of two fingers, and a cancelled touch, release only their own button')

  // Pausing lets go of everything.
  await page.touch(...a, 'start', { id: 0 })
  await waitHeld(page, BIT.A, 'A held before pausing')
  await page.eval(`document.querySelector('.play-controls [aria-label="Pause"]').click()`)
  await playState(page, 'paused')
  equal(await heldParts(page), [], 'pausing releases the pad')
  await page.touch(...a, 'end', { id: 0 })
  await shot(page, 'phone-03-paused')
  await page.touch(...(await centre(page, '.play-paused')), 'tap')
  await playState(page, 'running')
  await waitHeld(page, 0, 'nothing held after resuming')

  // ── the legend, with the pad switch ─────────────────────────────────────────────
  await page.touch(...(await centre(page, '.play-controls [aria-label="Controls"]')), 'tap')
  await page.waitFor(`document.querySelector('.play-legend__toggle')`, 3000)
  await page.wait(400)
  await shot(page, 'phone-04-legend')
  const dialog = await page.rect('.lt-dialog')
  check(dialog.x >= 0 && dialog.x + dialog.width <= 390 && dialog.y >= 0 && dialog.y + dialog.height <= 844, `the legend fits the phone (${JSON.stringify(dialog)})`)
  await page.eval(`document.querySelector('.play-legend__toggle input, .play-legend__toggle [role="switch"], .play-legend__toggle button').click()`)
  equal(await page.eval(`document.querySelector('.play').dataset.pad`), 'false', 'the switch puts the pad away')
  await page.key('Escape')
  await noDialog(page)
  await page.frames(4)
  const tall = await page.rect(SCREEN)
  equal([tall.width, tall.height], [384, 256], 'without the pad the screen is still 2×')
  await fits(page, 'pad hidden')
  await shot(page, 'phone-05-no-pad')
  equal(await page.eval(`JSON.parse(localStorage.getItem('lantern.play.prefs')).pad`), false, 'the choice is remembered')
  await page.touch(...(await centre(page, '.play-controls [aria-label="Controls"]')), 'tap')
  await page.waitFor(`document.querySelector('.play-legend__toggle')`, 3000)
  await page.eval(`document.querySelector('.play-legend__toggle input, .play-legend__toggle [role="switch"], .play-legend__toggle button').click()`)
  equal(await page.eval(`document.querySelector('.play').dataset.pad`), 'true', 'and brings it back')
  await page.key('Escape')
  await noDialog(page)

  // ── the fault screen on a phone ─────────────────────────────────────────────────
  await page.goto('#library')
  await mounted(page, 'library')
  await loadWorkspace(page, FAULT_CART)
  await page.goto('#play')
  await mounted(page, 'play')
  await playState(page, 'ready')
  await page.touch(...(await centre(page, '.play-power')), 'tap')
  await playState(page, 'fault', 8000)
  await page.wait(400)
  const fault = await page.rect('.play-fault')
  check(fault.x >= 0 && fault.x + fault.width <= 390, `the fault screen is on screen (${JSON.stringify(fault)})`)
  check(await page.eval(`(() => { const el = document.querySelector('.play-fault'); return el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1 })()`), 'the whole fault screen is readable without scrolling it')
  const text = await page.text('.play-fault')
  check(text.includes('divided a number by zero') && text.includes('In share, code line 5') && text.includes('return 100 / n'), 'name, message and source line are all there')
  const again = await page.rect('.play-fault .lt-btn')
  check(again.height >= 44, `the fault screen's buttons are 44 px tall (${again.height})`)
  check(again.y + again.height <= fault.y + fault.height, 'and inside the card')
  await fits(page, 'fault')
  await shot(page, 'phone-06-fault')
  note('phone: the fault screen shows name, sentence, place, source line and message without scrolling')

  await page.goto('#library')
  await mounted(page, 'library')
  await loadWorkspace(page, BROKEN_CART)
  await page.goto('#play')
  await mounted(page, 'play')
  await playState(page, 'error')
  await fits(page, 'build errors')
  await shot(page, 'phone-07-build-errors')

  // ── on its side ─────────────────────────────────────────────────────────────────
  await page.goto('#library')
  await mounted(page, 'library')
  await loadWorkspace(page, PADS_CART)
  await page.size(844, 390, { mobile: true, scale: 2 })
  await page.goto('#play')
  await mounted(page, 'play')
  await playState(page, 'ready')
  await page.frames(6)
  const wide = await page.rect(SCREEN)
  check(wide.width >= 192 && wide.width % 96 === 0, `landscape: a whole-device-pixel scale (${wide.width} × ${wide.height})`)
  await fits(page, 'landscape')
  await padOnScreen(page, 'landscape', [844, 390])
  const dl = await page.rect('.play-pad__dpad')
  const bl = await page.rect('.play-pad__buttons')
  check(dl.x + dl.width <= wide.x && bl.x >= wide.x + wide.width, 'landscape: the d-pad is left of the screen and the buttons right of it')
  await shot(page, 'phone-08-landscape-ready')
  await page.touch(...(await centre(page, '.play-power')), 'tap')
  await playState(page, 'running')
  const l2 = await centre(page, part('LEFT'))
  const a2 = await centre(page, part('A'))
  await page.touch(...l2, 'start', { id: 0 })
  await page.touch(...a2, 'start', { id: 1 })
  await waitHeld(page, BIT.LEFT | BIT.A, 'landscape: LEFT and A with two thumbs')
  await shot(page, 'phone-09-landscape-playing')
  await page.touch(...a2, 'end', { id: 1 })
  await page.touch(...l2, 'end', { id: 0 })
  await waitHeld(page, 0, 'landscape: released')
  const s2 = await centre(page, part('START'))
  await page.touch(...s2, 'start', { id: 0 })
  await waitHeld(page, BIT.START, 'landscape: START')
  await page.touch(...s2, 'end', { id: 0 })
  note(`phone: on its side (844 × 390) the screen is ${wide.width} × ${wide.height} between the d-pad and the buttons, and two thumbs work`)

  await page.size(1280, 800)
  report('phone')
}
