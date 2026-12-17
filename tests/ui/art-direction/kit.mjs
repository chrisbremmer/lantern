// The component kit (#kit) as one tall picture, cut into parts:
// out/ui/art-direction/kit-<n>.png
export default async (page) => {
  await page.size(1280, 800)
  await page.goto('#kit')
  await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted'`, 8000)
  const height = await page.eval(() => Math.max(...[...document.querySelectorAll('#view *')].map((el) => el.scrollHeight)))
  const parts = Math.ceil(height / 1000)
  await page.size(1280, Math.min(parts * 1000 + 48, 12000))
  await page.wait(500)
  await page.screenshot('out/ui/art-direction/kit-tall.png')
  return parts
}
