// Review: drop a file on the studio; Play with a broken cart; library "Open in studio" after edits.
import { openStudio, studioState, modKey, dialogOpen, dialogButton, dialogsGone, clearToasts, tinyCart } from '../studio/helpers.mjs'

const OUT = 'out/ui/review-studio-code'
const log = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))))

async function drop(page, name, text) {
  await page.eval((n, t) => {
    const dt = new DataTransfer()
    dt.items.add(new File([t], n, { type: 'text/plain' }))
    const target = document.querySelector('.studio')
    for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }))
  }, name, text)
  await page.wait(600)
}

export default async (page) => {
  page.allowErrors()
  await page.size(1280, 800)
  await openStudio(page, '#studio')
  await drop(page, 'tiny.lantern', tinyCart('Dropped Cart'))
  log('drop clean', await studioState(page), await page.eval(() => [...document.querySelectorAll('.lt-toast')].map((t) => t.textContent)))
  await drop(page, 'notes.txt', 'just some notes')
  log('drop junk', await page.eval(() => [...document.querySelectorAll('.lt-backdrop:not(.is-leaving) .lt-dialog')].map((d) => d.textContent)))
  await page.screenshot(`${OUT}/70-drop-junk.png`)
  await page.key('Escape')
  await dialogsGone(page)
  // break, then Play
  await page.click('textarea.code-input')
  await page.type(null, 'zz')
  await page.wait(600)
  await page.click('a[href="#play"], [data-action=play]').catch((e) => log('play', e.message))
  await page.wait(1500)
  log('play broken', await page.eval(() => ({ hash: location.hash, text: document.querySelector('#view')?.innerText.slice(0, 300) })))
  await page.screenshot(`${OUT}/71-play-broken.png`)
}
