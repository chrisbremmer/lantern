// Exploration: what a user can reach on #library and #play-hello-lantern.
//   node scripts/browser.js run tests/ui/review-library-player/explore.mjs
import { controls, focused, shot } from './kit.mjs'

export default async (page) => {
  page.allowErrors()
  await page.goto('#library')
  await page.wait(1500)
  console.log('LIBRARY CONTROLS\n' + (await controls(page)).join('\n'))
  const order = []
  for (let i = 0; i < 14; i++) {
    await page.key('Tab')
    order.push(await focused(page))
  }
  console.log('TAB ORDER\n' + order.join('\n'))
  await shot(page, 'x-lib-focus')

  await page.goto('#play-hello-lantern')
  await page.wait(1000)
  console.log('PLAYER CONTROLS\n' + (await controls(page)).join('\n'))
  const order2 = []
  for (let i = 0; i < 16; i++) {
    await page.key('Tab')
    order2.push(await focused(page))
  }
  console.log('PLAYER TAB ORDER\n' + order2.join('\n'))
  console.log('ERRORS', JSON.stringify(page.errors()))
}
