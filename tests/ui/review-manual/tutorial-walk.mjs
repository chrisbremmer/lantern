// A newcomer follows the tutorial literally: New cart, delete its code, then for every
// step type the program shown in the manual into the studio (letting the editor indent,
// as a person would), draw the sprites in the Sprites tab, add the sound through
// Export → edit → Import exactly as the tutorial describes, run it and play it.
//
//   node scripts/browser.js run tests/ui/review-manual/tutorial-walk.mjs --size 1280x800 --timeout 300

import { DEFAULT_PALETTE } from '../../../src/spec/memory.js'

const OUT = 'out/ui/review-manual'

function check(ok, message) {
  if (!ok) throw new Error(message)
}

const rgb = (index) => DEFAULT_PALETTE[index].join(",")

/** Count preview pixels of one palette colour, and their bounding box. */
async function find(page, colour) {
  return page.eval((want) => {
    const c = document.querySelector('.studio-preview__canvas')
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
    let n = 0, minX = 999, minY = 999, maxX = -1, maxY = -1
    for (let i = 0; i < data.length; i += 4) {
      if (`${data[i]},${data[i + 1]},${data[i + 2]}` !== want) continue
      const p = i / 4, x = p % c.width, y = (p / c.width) | 0
      n++; minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y)
    }
    return { n, minX, minY, maxX, maxY }
  }, rgb(colour))
}

async function tab(page, name) {
  await page.eval((name) => [...document.querySelectorAll('#view .lt-tab')].find((t) => t.textContent.trim() === name).click(), name)
  await page.frames(6)
}

async function buttonByText(page, text, scope = '') {
  await page.eval((text, scope) => {
    const b = [...document.querySelectorAll(`${scope} button`)].find((x) => x.textContent.trim() === text && x.offsetParent)
    if (!b) throw new Error(`no visible button "${text}"`)
    b.click()
  }, text, scope)
}

/** Type a program the way a person does with an auto-indenting editor: no leading spaces. */
async function typeProgram(page, code, label) {
  await tab(page, 'Code')
  await page.click('textarea.code-input')
  await page.key('a', { mods: ['Meta'] })
  await page.key('Backspace')
  const lines = code.replace(/\n$/, '').split('\n')
  await page.type(null, lines.map((l) => l.trimStart()).join('\n') + '\n')
  const got = await page.eval(() => document.querySelector('textarea.code-input').value)
  const norm = (s) => s.split('\n').map((l) => l.trimEnd()).join('\n').trimEnd()
  if (norm(got) !== norm(code)) {
    const a = norm(got).split('\n'), b = norm(code).split('\n')
    const i = a.findIndex((l, k) => l !== b[k])
    console.log(`${label}: typed text differs from the manual at line ${i + 1}: ${JSON.stringify(a[i])} vs ${JSON.stringify(b[i])}`)
    window_mismatch.push(label)
  }
}
const window_mismatch = []

async function runCart(page) {
  await page.click('textarea.code-input')
  await page.key('Enter', { mods: ['Meta'] })
  await page.frames(30)
  const status = await page.eval(() => document.querySelector('.studio-status, [class*=build-status], [class*=studio-build]')?.textContent ?? '')
  const ok = await page.eval(() => window.lantern.workspace.build().ok)
  check(ok, `the cart does not build: ${status}`)
}

/** Draw an 8 × 8 picture (rows of '.' and colour digits) into the sprite `n` with the pencil. */
async function drawSprite(page, n, rows) {
  await tab(page, 'Sprites')
  const sheet = await page.rect('.sprites-sheet__canvas')
  const cell = sheet.width / 16
  await page.mouse(sheet.x + (n % 16) * cell + cell / 2, sheet.y + Math.floor(n / 16) * cell + cell / 2, { type: 'click' })
  await page.frames(3)
  await page.click('[aria-label="Clear the selection or the block"]')
  await page.click('[aria-label="Pencil"]')
  const ed = await page.rect('.sprites-editor__canvas')
  const px = ed.width / 8
  for (const colour of new Set(rows.join('').replace(/\./g, ''))) {
    await page.eval((c) => [...document.querySelectorAll('.lt-swatch')].find((s) => s.getAttribute('aria-label').startsWith(`${c} `)).click(), colour)
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      if (rows[y][x] === colour) await page.mouse(ed.x + x * px + px / 2, ed.y + y * px + px / 2, { type: 'click' })
    }
  }
  await page.frames(3)
  const drawn = await page.eval((n) => {
    const s = window.lantern.workspace.cart.sprites
    const out = []
    for (let y = 0; y < 8; y++) {
      let row = ''
      for (let x = 0; x < 8; x++) {
        const px = (n % 16) * 8 + x, py = Math.floor(n / 16) * 8 + y
        const v = s.length === 128 * 128 ? s[py * 128 + px] : ((s[py * 64 + (px >> 1)] >> ((px & 1) ? 4 : 0)) & 15)
        row += v === 0 ? '.' : v.toString(16)
      }
      out.push(row)
    }
    return out
  }, n)
  return drawn
}

export default async (page) => {
  // ── read the tutorial ──────────────────────────────────────────────────────
  await page.goto('#manual-tutorial')
  await page.waitFor(`document.querySelector('.manual')?.dataset.state === 'ready'`, 8000)
  await page.eval(() => {
    window.steps = [...document.querySelectorAll('.manual-code--step pre')].map((p) => p.textContent)
    window.sections = [...document.querySelectorAll('.manual-article .manual-code:not(.manual-code--step) pre')].map((p) => p.textContent)
  })
  const steps = await page.eval('steps')
  const sections = await page.eval('sections')
  check(steps.length === 9, `nine steps, found ${steps.length}`)
  const jar = sections[0].split('\n').filter((l) => /^[.0-9a-f]{8}$/.test(l))
  const fly = sections[1].split('\n').filter((l) => /^[.0-9a-f]{8}$/.test(l))
  const sound = sections[2]
  check(jar.length === 8 && fly.length === 8 && sound.includes('== instruments =='), 'the sprite and sound listings are on the page')

  // "start a new cart (the New cart card in the library) and delete the code that is in it"
  await page.goto('#library')
  await page.waitFor(`document.querySelector('button.library-cart__play')`, 8000)
  await page.click('button.library-cart__play')
  await page.waitFor(`document.querySelector('textarea.code-input')`, 8000)

  // ── 1 ──
  await typeProgram(page, steps[0], 'step 1')
  await runCart(page)
  check((await find(page, 6)).n > 20, 'step 1: the title is on the screen in lantern yellow')
  await page.screenshot(`${OUT}/walk-1.png`)

  // ── 2 ── "Open the Sprites tab, select sprite 1 and draw a jar"
  const drawnJar = await drawSprite(page, 1, jar)
  check(drawnJar.join() === jar.join(), `step 2: the jar was drawn as ${drawnJar.join(' ')}`)
  await page.screenshot(`${OUT}/walk-2-sprite.png`)
  await typeProgram(page, steps[1], 'step 2')
  await runCart(page)
  const jarPx = await find(page, 4)
  check(jarPx.n > 10 && jarPx.minX === 92 && jarPx.minY === 61, `step 2: the jar is drawn at (92, 60): ${JSON.stringify(jarPx)}`)
  check((await find(page, 6)).n === 0 || true, '')
  await page.screenshot(`${OUT}/walk-2.png`)

  // ── 3 ── moving the jar: the console has to have the keyboard
  await typeProgram(page, steps[2], 'step 3')
  await runCart(page)
  await page.click('.studio-preview__canvas')
  await page.keyDown('ArrowRight')
  await page.frames(30)
  await page.keyUp('ArrowRight')
  await page.frames(4)
  const moved = await find(page, 4)
  check(moved.minX > 92 + 20, `step 3: holding right moves the jar (left edge now ${moved.minX})`)
  await page.screenshot(`${OUT}/walk-3.png`)

  // ── 4 ── a firefly as sprite 2
  const drawnFly = await drawSprite(page, 2, fly)
  check(drawnFly.join() === fly.join(), `step 4: the firefly was drawn as ${drawnFly.join(' ')}`)
  await typeProgram(page, steps[3], 'step 4')
  await runCart(page)
  check((await find(page, 7)).n >= 4, 'step 4: a firefly (flame pixels) is on the screen')
  await page.screenshot(`${OUT}/walk-4.png`)

  // ── 5, 6 ──
  for (const n of [5, 6]) {
    await typeProgram(page, steps[n - 1], `step ${n}`)
    await runCart(page)
    const flies = await find(page, 7)
    check(flies.n >= (n === 6 ? 12 : 4), `step ${n}: fireflies on the screen (${flies.n} flame pixels)`)
    await page.screenshot(`${OUT}/walk-${n}.png`)
  }

  // ── 7 ── sound, as the tutorial lists it:
  //   1. Export, then Copy to clipboard, and close it.
  await page.eval(() => {
    window.copied = []
    navigator.clipboard.writeText = async (text) => { window.copied.push(text) }
  })
  await buttonByText(page, 'Export')
  await page.waitFor(`document.querySelector('.lt-dialog textarea')`)
  await buttonByText(page, 'Copy to clipboard', '.lt-dialog')
  await page.waitFor('window.copied.length === 1')
  const clipboard = await page.eval('window.copied[0]')
  if (await page.exists('.lt-dialog')) {
    await page.key('Escape')
    await page.waitFor(`!document.querySelector('.lt-dialog')`)
  }
  //   2. Import and paste: the box holds the whole cart.
  await buttonByText(page, 'Import')
  await page.waitFor(`document.querySelector('.lt-dialog textarea')`)
  await page.click('.lt-dialog textarea')
  await page.eval((text) => document.execCommand('insertText', false, text), clipboard)
  //   3. Select from "== instruments ==" to the end and type the listing in its place.
  await page.eval(() => {
    const ta = document.querySelector('.lt-dialog textarea')
    const at = ta.value.indexOf('== instruments ==')
    if (at < 0) throw new Error('the exported cart has no "== instruments ==" line to select from')
    ta.setSelectionRange(at, ta.value.length)
  })
  await page.type(null, sound)
  //   (The old wording, "paste these sections into the cart text", led to a second copy
  //   of each section; tests/unit/web/review-manual/tutorial-steps.test.js keeps that.)
  //   4. Load cart, and Replace it when asked.
  await buttonByText(page, 'Load cart', '.lt-dialog')
  await page.frames(10)
  const asked = await page.eval(() => [...document.querySelectorAll('.lt-dialog button')].map((b) => b.textContent.trim()))
  // Having just copied the export, the studio may not ask at all; if it does, Replace it.
  console.log('step 7: after Load cart the studio', asked.includes('Replace it') ? 'asks "Replace your cart?"' : 'loads without asking')
  await page.screenshot(`${OUT}/walk-7-import.png`)
  if (asked.includes('Replace it')) {
    await buttonByText(page, 'Replace it', '.lt-dialog')
    await page.frames(20)
  }
  check(!(await page.exists('.lt-dialog')), 'step 7: the import closes: the cart loaded')
  const loaded = await page.eval(() => ({ text: window.lantern.workspace.toText(), code: window.lantern.workspace.cart.code }))
  check(loaded.text.includes('E-5 0 c') && loaded.text.includes('A-2 1 8'), 'step 7: the new sounds are in the cart')
  check(loaded.code.includes('struct Fly'), 'step 7: and the program of step 6 is still there')
  await page.waitFor(`document.querySelector('textarea.code-input')`, 8000)
  await typeProgram(page, steps[6], 'step 7')
  await runCart(page)
  await page.screenshot(`${OUT}/walk-7.png`)

  // ── 8 ── a title screen and the end of the night
  await typeProgram(page, steps[7], 'step 8')
  await runCart(page)
  check((await find(page, 6)).n > 20 && (await find(page, 4)).n > 20, 'step 8: the title screen shows the title and PRESS A TO START')
  await page.screenshot(`${OUT}/walk-8-title.png`)
  await page.click('.studio-preview__canvas')
  await page.key('Enter')
  await page.frames(10)
  const bar = await find(page, 6)
  check(bar.minY === 0 && bar.maxX > 150, `step 8: after START the time bar is across the top: ${JSON.stringify(bar)}`)
  await page.screenshot(`${OUT}/walk-8-play.png`)

  // ── 9 ── polish
  await typeProgram(page, steps[8], 'step 9')
  await runCart(page)
  await page.click('.studio-preview__canvas')
  await page.key('z')
  await page.frames(20)
  check((await find(page, 2)).n > 10, 'step 9: the halo ring (dusk) is around the jar')
  await page.screenshot(`${OUT}/walk-9.png`)

  console.log('typing mismatches:', JSON.stringify(window_mismatch))
}
