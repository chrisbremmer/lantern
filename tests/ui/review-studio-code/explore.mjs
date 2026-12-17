// Review: first look at the studio as a new user (exploratory; prints what it finds).
import { openStudio, studioState } from '../studio/helpers.mjs'

const OUT = 'out/ui/review-studio-code'

export default async (page) => {
  page.allowErrors()
  await page.size(1280, 800)
  await openStudio(page, '#studio')
  await page.wait(600)
  console.log(JSON.stringify(await studioState(page), null, 1))
  await page.screenshot(`${OUT}/01-studio-fresh.png`)
  const info = await page.eval(() => ({
    code: document.querySelector('textarea')?.value.slice(0, 400),
    buttons: [...document.querySelectorAll('.studio button')].map((b) => (b.getAttribute('aria-label') || b.textContent.trim()) + (b.disabled ? ' [disabled]' : '')).slice(0, 60),
  }))
  console.log(JSON.stringify(info, null, 1))
  await openStudio(page, '#studio-hello-lantern')
  await page.wait(600)
  console.log(JSON.stringify(await studioState(page), null, 1))
  await page.screenshot(`${OUT}/02-hello.png`)
  console.log(JSON.stringify(page.errors()))
}
