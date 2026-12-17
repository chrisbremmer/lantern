// Review: keyboard-only walk, code tool commands, completion, find, narrow widths.
import { openStudio, studioState, modKey, dialogOpen, dialogButton, dialogsGone, clearToasts, paste } from '../studio/helpers.mjs'
import { activeElement } from '../shell/helpers.mjs'

const OUT = 'out/ui/review-studio-code'
const log = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))))

export default async (page) => {
  page.allowErrors()
  await page.size(1280, 800)
  await openStudio(page, '#studio-hello-lantern')
  const mod = await modKey(page)

  // keyboard walk from the top of the page
  await page.eval(() => document.activeElement?.blur())
  await page.eval(() => document.body.focus())
  const walk = []
  for (let i = 0; i < 30; i++) {
    await page.key('Tab')
    walk.push(await activeElement(page))
  }
  log('TAB WALK', walk)
  await page.screenshot(`${OUT}/30-tab-walk.png`)

  // code tool features
  await page.click('textarea.code-input')
  await page.key('g', { mods: [mod] })
  await page.wait(300)
  await page.screenshot(`${OUT}/31-goto.png`)
  log('goto ui', await activeElement(page))
  await page.type(null, '20')
  await page.key('Enter')
  await page.wait(300)
  log('after goto', await page.eval(() => document.querySelector('.code-status, .code-tool [class*=status]')?.textContent), await activeElement(page))
  await page.key('f', { mods: [mod] })
  await page.wait(200)
  await page.type(null, 'glow')
  await page.wait(300)
  await page.screenshot(`${OUT}/32-find.png`)
  log('find', await activeElement(page), await page.eval(() => document.querySelector('[class*=find] [class*=count]')?.textContent))
  await page.key('Escape')
  await page.wait(200)
  log('after esc', await activeElement(page))
  // completion
  await page.key('End')
  await page.type(null, '\nspr')
  await page.wait(400)
  await page.screenshot(`${OUT}/33-complete.png`)
  log('completion', await page.eval(() => [...document.querySelectorAll('[role=listbox] [role=option]')].map((o) => o.textContent).slice(0, 8)))
  await page.key('Escape')
  // undo it
  await page.key('z', { mods: [mod] })
  await page.wait(300)

  // narrow widths
  for (const [w, hgt] of [[1000, 700], [900, 700], [1440, 900]]) {
    await page.size(w, hgt)
    await page.wait(500)
    await page.screenshot(`${OUT}/34-size-${w}.png`)
    log('size', w, await page.eval(() => ({ over: document.documentElement.scrollWidth > innerWidth, view: document.querySelector('#view')?.dataset.view, studio: !!document.querySelector('.studio') })))
  }
}
