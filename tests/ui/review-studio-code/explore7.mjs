// Review: gutter hover, save draft, exported mark, phone note.
import { openStudio, studioState, modKey, dialogOpen, dialogButton, dialogsGone, clearToasts, paste, reloadStudio } from '../studio/helpers.mjs'

const OUT = 'out/ui/review-studio-code'
const log = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))))

export default async (page) => {
  page.allowErrors()
  await page.size(1280, 800)
  await openStudio(page, '#studio')
  const mod = await modKey(page)
  await page.click('textarea.code-input')
  await page.key('End', { mods: [mod] })
  await page.type(null, '\nfn q() { nope() }')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.build === 'error'`, 4000)
  await page.wait(300)
  const marker = await page.eval(() => {
    const m = [...document.querySelectorAll('.code-gutter [class*=marker], [class*=gutter] [class*=mark]')].filter((e) => e.getBoundingClientRect().width > 0)
    const r = m[0]?.getBoundingClientRect()
    return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2, cls: m[0].className, title: m[0].getAttribute('title') } : null
  })
  log('marker', marker)
  if (marker) {
    await page.mouse(marker.x, marker.y)
    await page.wait(900)
    await page.screenshot(`${OUT}/50-gutter-hover.png`)
    log('tooltip', await page.eval(() => [...document.querySelectorAll('[role=tooltip]')].map((t) => t.textContent)))
  }
  await page.key('s', { mods: [mod] })
  await page.wait(300)
  log('toasts after mod+s', await page.eval(() => [...document.querySelectorAll('.lt-toast')].map((t) => t.textContent)))
  // export -> copy -> edited mark?
  await page.eval(() => { window.copied = []; navigator.clipboard.writeText = async (t) => { window.copied.push(t) } })
  await page.click('[data-action=export]')
  await dialogOpen(page, 'Export cart')
  await dialogButton(page, 'Copy to clipboard')
  await page.wait(500)
  log('after copy', await page.eval(() => window.copied.length), await studioState(page))
  await page.screenshot(`${OUT}/51-after-copy.png`)
  await dialogsGone(page).catch(async () => { log('export dialog still open'); await page.key('Escape') })
  await page.click('[data-action=back]')
  await page.wait(500)
  log('back after export', await studioState(page))
}
