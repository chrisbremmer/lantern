// Shared by the manual's unit tests: the manual built from the files on disk.

import fs from 'node:fs'
import { buildManual } from '../../../../web/views/manual/book.js'
import { manualFiles } from '../../../../web/manual/index.js'

const root = new URL('../../../../web/manual/', import.meta.url)

/** The text of a manual file, by its path relative to web/manual/. */
export function readManualFile(file) {
  return fs.readFileSync(new URL(file, root), 'utf8')
}

/** Every manual file as { path: text }. */
export function manualTexts() {
  return Object.fromEntries(manualFiles().map((file) => [file, readManualFile(file)]))
}

let cached = null

/** The manual, built once per test process. */
export function manual() {
  cached ??= buildManual(manualTexts())
  return cached
}
