// Probe: keyboard-only use of the Sprites and Map tools.
import { openStudio } from '../studio/helpers.mjs'
import { spriteRows } from '../tool-sprites/helpers.mjs'

const OUT = 'out/ui/review-sprites-map'
const log = (...a) => console.log('[probe]', ...a)
const focused = (page) => page.eval(() => {
  const el = document.activeElement
  const r = el.getBoundingClientRect()
  const s = getComputedStyle(el)
  return `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}" outline=${s.outlineStyle}/${s.outlineWidth} box=${s.boxShadow !== 'none'} @${Math.round(r.x)},${Math.round(r.y)}`
})

export default async (page) => {
  page.allowErrors()
  await page.size(1280, 800)
  await openStudio(page, '#studio')
  // Reach the Sprites tab with the keyboard: focus the active tab and arrow right.
  await page.eval(() => document.querySelector('.lt-tab[aria-selected=true]').focus())
  await page.key('ArrowRight')
  await page.key('Enter')
  await page.frames(5)
  log('tool after keyboard tab', await page.eval(() => document.querySelector('.studio')?.dataset.tool))
  const seen = []
  for (let i = 0; i < 40; i++) {
    await page.key('Tab')
    seen.push(await focused(page))
    if (i === 3 || i === 12 || i === 20) await page.screenshot(`${OUT}/50-keys-tab${i}.png`)
  }
  log('tab order\n' + seen.join('\n'))

  // Sheet: focus, arrow keys pick sprite.
  await page.eval(() => document.querySelector('.sprites-sheet__canvas').focus())
  await page.key('ArrowRight')
  await page.key('ArrowRight')
  await page.key('ArrowDown')
  await page.frames(2)
  log('sheet picked', await page.eval(() => document.querySelector('.sprites-flags__title')?.textContent))
  // Editor: arrows + Space draw with pencil.
  await page.eval(() => document.querySelector('.sprites-editor__canvas').focus())
  await page.key(' ')
  await page.key('ArrowRight')
  await page.key(' ')
  await page.key('ArrowDown')
  await page.key(' ')
  await page.frames(2)
  log('sprite 19 rows', JSON.stringify(await spriteRows(page, 19)))
  await page.screenshot(`${OUT}/51-keys-editor.png`)
  // Tool shortcuts? try letters
  for (const k of ['e', 'f', 'l', 'r', 'o', 's', 'i', 'p', 'b', 'g']) {
    await page.key(k)
    log('key', k, '->', await page.eval(() => document.querySelector('.sprites-toolbox .lt-seg__item[aria-pressed=true], .sprites-toolbox .lt-seg__item[aria-checked=true], .sprites-toolbox .is-active')?.getAttribute('aria-label')))
  }
  // Map keyboard
  await page.eval(() => document.querySelector('.lt-tab[data-id=map]').click())
  await page.waitFor(`document.querySelector('.map-canvas')?.dataset.tile`, 8000)
  await page.frames(3)
  await page.eval(() => document.querySelector('.map-sheet').focus())
  await page.key('ArrowRight')
  await page.key('ArrowRight')
  await page.key('ArrowRight', { mods: ['Shift'] })
  await page.frames(2)
  log('map brush via keys', await page.eval(() => document.querySelector('.map-tool').dataset.brush))
  await page.eval(() => document.querySelector('.map-canvas').focus())
  for (let i = 0; i < 3; i++) await page.key('ArrowRight')
  for (let i = 0; i < 2; i++) await page.key('ArrowDown')
  await page.key('Enter')
  await page.frames(2)
  log('map cells at (3,2),(4,2)', await page.eval(() => [window.lantern.workspace.cart.map[2 * 128 + 3], window.lantern.workspace.cart.map[2 * 128 + 4]]))
  await page.screenshot(`${OUT}/52-keys-map.png`)
  const mseen = []
  for (let i = 0; i < 25; i++) {
    await page.key('Tab')
    mseen.push(await focused(page))
  }
  log('map tab order\n' + mseen.join('\n'))
};
