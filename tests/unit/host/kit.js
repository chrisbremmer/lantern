// Shared by the host tests: small carts and a scratch folder under out/host/.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
export const HELLO_PATH = path.join(REPO, 'examples/hello.lantern')
export const HELLO = fs.readFileSync(HELLO_PATH, 'utf8')

/** Wrap Wick source in a minimal cart. Code line n is cart line n + 6. */
export function cartWith(code, title = 'Test') {
  return `lantern cart v1\ntitle: ${title}\nauthor: tests\ndesc: a test cart\n\n== code ==\n${code}\n`
}
export const CODE_START = 7

/** A fresh scratch folder (git-ignored); remove it with `fs.rmSync(dir, { recursive: true })`. */
export function scratchDir(name) {
  const base = path.join(REPO, 'out/host')
  fs.mkdirSync(base, { recursive: true })
  return fs.mkdtempSync(path.join(base, `${name}-`))
}

/** Colour index at (x, y) of a 192-wide front buffer. */
export const at = (front, x, y) => front[y * 192 + x]
