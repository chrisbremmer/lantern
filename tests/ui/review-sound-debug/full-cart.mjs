// Review: a cart with every instrument, pattern, order row and song in use, and a long
// program, loaded the way Import loads text. The Sound tool must show it all and play it;
// the debugger must stop deep in the long program and keep the line in view.
import { OUT, check, equal, openStudioHooked, tool, area, preview } from './helpers.mjs'

export default async (page) => {
  await openStudioHooked(page)
  const timing = await page.eval(async () => {
    const { emptyCart, serializeCart } = await import('./src/cart/text.js')
    const cart = emptyCart()
    const a = cart.audio
    for (let i = 0; i < 16; i++) a.set([i % 6, i, 15 - i, i, 15 - i, i % 8, i, (i % 5) - 2 & 0xff], i * 8)
    for (let p = 0; p < 48; p++) {
      const at = 0x80 + p * 66
      a[at] = 1 + (p % 8)
      a[at + 1] = 32
      for (let r = 0; r < 32; r++) {
        a[at + 2 + r * 2] = r === 31 ? 97 : 1 + ((p + r * 5) % 96)
        a[at + 3 + r * 2] = r === 31 ? 0 : ((r % 16) << 4) | (15 - (r % 16))
      }
    }
    for (let o = 0; o < 64; o++) for (let c = 0; c < 4; c++) a[0x7ee0 - 0x7200 + o * 4 + c] = (o + c * 7) % 48
    for (let s = 0; s < 8; s++) a.set([s * 8, s * 8 + 7, s * 8], 0x7fe0 - 0x7200 + s * 4)
    const lines = ['var n = 0', 'fn init() {', '  music(0)', '}']
    for (let f = 0; f < 300; f++) lines.push(`fn f${f}(x: int) -> int {`, `  return x + ${f}`, '}')
    lines.push('fn update() {', '  n = f299(n)', '}', 'fn draw() {', '  clear(0)', '}')
    cart.code = lines.join('\n')
    cart.meta.title = 'Full'
    const t0 = performance.now()
    window.lantern.workspace.load(serializeCart(cart))
    return { load: performance.now() - t0, lines: lines.length }
  })
  await page.frames(5)
  await tool(page, 'sound')
  await area(page, 'patterns')
  const t1 = await page.eval(() => {
    const t0 = performance.now()
    document.querySelector('.sound-tracker').focus()
    return performance.now() - t0
  })
  await page.screenshot(`${OUT}/100-full-patterns.png`)
  await area(page, 'instruments')
  equal(await page.eval(() => [...document.querySelectorAll('.sound-inst-list [role=option]')].filter((o) => /empty/.test(o.textContent)).length), 0, 'no instrument reads as empty')
  await page.screenshot(`${OUT}/101-full-instruments.png`)
  await area(page, 'songs')
  equal(await page.eval(() => [...document.querySelectorAll('.sound-song-list [role=option]')].filter((o) => /not set/.test(o.textContent)).length), 0, 'no song reads as not set')
  await page.screenshot(`${OUT}/102-full-songs.png`)

  // Play the song from the Songs area, then in the cart.
  await page.click('.sound .lt-btn--primary')
  await page.wait(500)
  check(await page.eval(() => document.querySelector('.sound')?.dataset.playing === 'song'), 'the song plays')
  await page.click('.sound .lt-btn--primary')

  await tool(page, 'debug')
  await page.eval(() => [...document.querySelectorAll('.debug .lt-tab')].find((t) => t.textContent.trim() === 'Breakpoints').click())
  await page.type('.debug-panel--bps input', '903\n')
  await page.frames(2)
  await page.click('.debug-btn[data-action=run]')
  await page.waitFor(`document.querySelector('.debug')?.dataset.state === 'paused'`, 5000)
  await page.frames(3)
  const cur = await page.eval(() => {
    const pane = document.querySelector('.debug-source').getBoundingClientRect()
    const row = document.querySelector('.debug-source .debug-line.is-current')
    const b = row?.getBoundingClientRect()
    return { line: row?.dataset.line, inView: !!b && b.top >= pane.top - 0.5 && b.bottom <= pane.bottom + 0.5 }
  })
  equal(cur, { line: '903', inView: true }, 'the current line deep in a long program is shown')
  const pv = await preview(page)
  check(pv.ch.some((c) => c.pattern !== 255), 'music(0) is playing in the cart')
  equal(await page.eval(() => document.querySelector('.debug-panel--watch .debug-panel-empty button')?.textContent.trim()), 'Watch n', 'one global: the empty state offers it by name, not "Watch all 1"')
  await page.screenshot(`${OUT}/103-full-debug.png`)
  if (process.env.REVIEW_LOG) console.log(JSON.stringify({ timing, t1 }))
}
