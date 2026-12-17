// Shared by the review run-scripts in this folder. Screenshots go to
// out/ui/review-library-player/ (not committed); open them and look.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
export const OUT = path.join(ROOT, 'out/ui/review-library-player')
fs.mkdirSync(OUT, { recursive: true })

const failures = []

/** Record a failed expectation; the script throws at the end with all of them. */
export function expect(condition, message) {
  if (!condition) {
    failures.push(message)
    console.log(`FAIL ${message}`)
  } else {
    console.log(`ok   ${message}`)
  }
}

/** Throw if any expectation failed. */
export function finish() {
  if (failures.length) throw new Error(`${failures.length} check(s) failed:\n- ${failures.join('\n- ')}`)
}

export async function shot(page, name, options) {
  const file = path.join(OUT, `${name}.png`)
  await page.screenshot(file, options)
  console.log(`shot ${path.relative(ROOT, file)}`)
}

/** Describe the focused element in a few words. */
export async function focused(page) {
  return page.eval(() => {
    const el = document.activeElement
    if (!el || el === document.body) return 'body'
    const label = el.getAttribute('aria-label') || el.title || el.textContent.trim().slice(0, 40)
    return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.split(/\s+/).join('.') : ''} "${label}"`
  })
}

/** List the visible interactive elements with their names and boxes. */
export async function controls(page, scope = 'body') {
  return page.eval((scope) => {
    const root = document.querySelector(scope) || document.body
    const out = []
    for (const el of root.querySelectorAll('a,button,input,select,textarea,[tabindex],[role=button]')) {
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height) continue
      const name = (el.getAttribute('aria-label') || el.title || el.textContent || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 40)
      out.push(`${el.tagName.toLowerCase()}${el.disabled ? '[disabled]' : ''} "${name}" @${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)} tab=${el.tabIndex}`)
    }
    return out
  }, scope)
}
