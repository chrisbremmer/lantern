// The highlighted mirror must sit exactly under the textarea's own text. This script
// paints the textarea's text red with the mirror hidden, then the mirror's text red
// with the textarea's text hidden, screenshots both and compares them pixel by pixel:
// at the top, scrolled down, scrolled to the far right of long lines, with tabs at
// every column, and after typing.
//
//   node scripts/browser.js run tests/ui/tool-code/align.mjs
//
// Screenshots: out/ui/tool-code/align-*.png (the -a and -b pairs should look the same).

import { check, openStudio } from './helpers.mjs'
import { codeReady } from './helpers.mjs'
import { readPng, comparePng, inkDrift } from './png.mjs'

const TEXTAREA_INK = `.code-input { color: rgb(255, 0, 0) !important; caret-color: transparent !important }
  .code-lines { visibility: hidden !important }
  .code-current, .code-flash { display: none !important }`
const MIRROR_INK = `.code-input { caret-color: transparent !important }
  .code-line, .code-line * { color: rgb(255, 0, 0) !important; font-style: normal !important; text-decoration: none !important; background: none !important; box-shadow: none !important }
  .code-current, .code-flash { display: none !important }`

function program() {
  const lines = ['// Alignment test: tabs, long lines, every kind of token', 'fn draw() {']
  for (let i = 0; i < 8; i++) lines.push('\t'.repeat(i % 3) + 'x'.repeat(i) + '\tv\t= ' + i + '\t// tab at column ' + i)
  lines.push('  var long = 1' + ' + sprite(1, 2, 3)'.repeat(40) + ' // the end of a long line')
  for (let i = 0; i < 150; i++) {
    lines.push(`  let v${i} = "str ${i}" + 'c' + 0x${(i * 37).toString(16)} + 1.5 * BTN_A /* c */ // line ${i}` + (i % 10 === 0 ? ' and then some more text to make it wider than the view'.repeat(3) : ''))
  }
  lines.push('}')
  return lines.join('\n')
}

export default async (page) => {
  await page.size(1280, 800)
  await openStudio(page, '#studio-hello-lantern')
  await codeReady(page)
  await page.eval((code) => {
    window.lantern.workspace.edit('code', 'Alignment test', (cart) => {
      cart.code = code
    })
    const style = document.createElement('style')
    style.id = 'align-style'
    document.head.appendChild(style)
    const ta = document.querySelector('.code-input')
    ta.setSelectionRange(0, 0)
  }, program())
  await page.frames(3)

  const compare = async (name) => {
    await page.eval((css) => (document.getElementById('align-style').textContent = css), TEXTAREA_INK)
    await page.frames(2)
    const a = await page.screenshot(`out/ui/tool-code/align-${name}-a.png`, { selector: '.code-editor' })
    await page.eval((css) => (document.getElementById('align-style').textContent = css), MIRROR_INK)
    await page.frames(2)
    const b = await page.screenshot(`out/ui/tool-code/align-${name}-b.png`, { selector: '.code-editor' })
    await page.eval(() => (document.getElementById('align-style').textContent = ''))
    const pa = readPng(a.file)
    const pb = readPng(b.file)
    const pixels = comparePng(pa, pb)
    const drift = inkDrift(pa, pb)
    console.log(`align ${name}: ${drift.clusters} glyph clusters, largest shift ${drift.dx.toFixed(2)} px across, ${drift.dy.toFixed(2)} px down; ${drift.missing} clusters with ink on one side only; ${pixels.differing} of ${pixels.inked} inked pixels differ by anti-aliasing`)
    check(drift.clusters > 100, `${name}: there is text to compare (${drift.clusters} glyph clusters)`)
    check(drift.missing === 0, `${name}: every piece of text is drawn in both layers (${drift.missing} clusters differ)`)
    check(drift.dx < 0.5 && drift.dy < 0.5, `${name}: the mirror sits under the textarea's text (shift ${drift.dx.toFixed(2)}, ${drift.dy.toFixed(2)} px)`)
  }

  const scroll = (top, left) =>
    page.eval(
      (t, l) => {
        const sc = document.querySelector('.code-scroll')
        sc.scrollTop = t
        sc.scrollLeft = l === 'end' ? sc.scrollWidth : l
        return [sc.scrollTop, sc.scrollLeft]
      },
      top,
      left
    )

  await compare('top')
  await scroll(1400, 0)
  await compare('middle')
  const [, left] = await scroll(0, 'end')
  check(left > 1000, `long lines scroll sideways (${left} px)`)
  await compare('right')
  await scroll(2600, 1200)
  await compare('bottom-wide')

  // Type on a line with tabs and check again: the mirror follows edits.
  await scroll(0, 0)
  await page.eval(() => {
    const ta = document.querySelector('.code-input')
    const at = ta.value.indexOf('\tv\t=')
    ta.focus()
    ta.setSelectionRange(at, at)
  })
  await page.type(null, 'qz\tq')
  await page.frames(2)
  await compare('typed')
}
