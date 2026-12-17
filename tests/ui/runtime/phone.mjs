// The test page on a phone: layout at 390 × 844 and the on-screen pad with real touches.
//   node scripts/browser.js run tests/ui/runtime/phone.mjs --size 390x844 --mobile --scale 2
import { check, equal, note, report, open, shot } from './lib.mjs'

export default async (page) => {
  await page.size(390, 844, { mobile: true, scale: 2 })
  await open(page)

  // Nothing may stick out sideways.
  const overflow = await page.eval('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  equal(overflow, 0, 'horizontal overflow at 390 px')
  const screen = await page.rect('#screen')
  equal([screen.width, screen.height], [384, 256], 'the screen at 390 px wide is 2×, edge to edge')
  check(screen.x >= 0 && screen.x + screen.width <= 390, `the screen is inside the viewport (x ${screen.x})`)
  check(await page.eval('document.querySelector("#pad").classList.contains("shown")'), 'the on-screen pad shows by itself on a touch device')
  await shot(page, 'phone-01-off')

  // Power on with a tap, then play the pads cart with fingers.
  await page.eval('dev.load("pads")')
  const power = await page.rect('#power-on')
  await page.touch(power.x + power.width / 2, power.y + power.height / 2, 'tap')
  await page.waitFor('dev.runtime.state === "running"', 3000)
  await page.waitFor('dev.runtime.audio.state === "running"', 3000)
  note('phone: a tap on "Press to start" powers on and starts the AudioContext')

  const centre = async (selector) => {
    const r = await page.rect(selector)
    return [r.x + r.width / 2, r.y + r.height / 2]
  }
  const latched = (bits) => page.waitFor(`dev.runtime.machine.ram[0x7150] === ${bits}`, 3000)
  // Touch events reach the page with its next frame: wait for the effect.
  const held = async (bits, what) => {
    try {
      await page.waitFor(`dev.runtime.buttons === ${bits}`, 2000)
    } catch {
      throw new Error(`check failed: ${what}: expected buttons ${bits}, got ${await page.eval('dev.runtime.buttons')}`)
    }
  }
  const a = await centre('#pad [data-btn="A"]')
  const b = await centre('#pad [data-btn="B"]')
  const left = await centre('#pad [data-btn="LEFT"]')
  const up = await centre('#pad [data-btn="UP"]')
  const right = await centre('#pad [data-btn="RIGHT"]')
  const start = await centre('#pad [data-btn="START"]')

  await page.touch(...left, 'start', { id: 1 })
  await held(1, 'one finger on LEFT')
  await latched(1)
  await page.touch(...a, 'start', { id: 2 })
  await held(1 | 16, 'a second finger on A')
  await latched(1 | 16)
  await page.frames(2)
  await shot(page, 'phone-02-left-and-a')

  // Slide the first finger from LEFT over UP to RIGHT without lifting it.
  await page.touch(...up, 'move', { id: 1 })
  await held(4 | 16, 'the finger slid onto UP')
  await page.touch(...right, 'move', { id: 1 })
  await held(2 | 16, 'the finger slid on to RIGHT')
  // (Lifting one of two fingers cannot be checked here: through the harness Chrome
  // reports no release until the last finger is up; see notes/issues/web-runtime.md.)
  await page.touch(...a, 'end', { id: 2 })
  await page.touch(...right, 'end', { id: 1 })
  await held(0, 'all fingers up')
  await latched(0)

  // Quick taps are not lost between ticks.
  await page.eval('dev.events.length = 0')
  await page.touch(...b, 'tap')
  await page.waitFor('dev.events.some((e) => e[0] === "trace" && Number(e[1]) === 32)', 3000)
  await page.touch(...start, 'tap')
  await page.waitFor('dev.events.some((e) => e[0] === "trace" && Number(e[1]) === 64)', 3000)
  note('phone: touches on the pad set LEFT, A, slide to UP and RIGHT, and quick taps of B and START reach the cart')

  // A cancelled touch (a system gesture) lets go.
  await page.touch(...a, 'start', { id: 3 })
  await held(16, 'A held')
  await page.touch(...a, 'cancel', { id: 3 })
  await held(0, 'a cancelled touch releases the button')

  await page.eval('dev.load("heavy")')
  const power2 = await page.rect('#power-on')
  await page.touch(power2.x + power2.width / 2, power2.y + power2.height / 2, 'tap')
  await page.wait(1500)
  await shot(page, 'phone-03-heavy')
  await shot(page, 'phone-04-full', { fullPage: true })
  equal(await page.eval('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 0, 'horizontal overflow while running')
  report('phone')
}
