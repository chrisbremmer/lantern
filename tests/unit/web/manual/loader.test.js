// The manual's loader keeps a good load and forgets a failed one, so that the error
// card's "Try again" fetches again (it used to keep showing "Failed to fetch").

import test from 'node:test'
import assert from 'node:assert/strict'
import { manualLoader } from '../../../../web/views/manual/book.js'
import { manualFiles } from '../../../../web/manual/index.js'
import { readManualFile } from './helpers.js'

/** A fetch that fails for `failures` whole loads (one file each), then reads the disk. */
function flakyReader(failures) {
  const calls = { files: 0, failed: 0 }
  let failuresLeft = failures
  const read = async (file) => {
    calls.files++
    if (failuresLeft > 0 && file === manualFiles()[0]) {
      failuresLeft--
      calls.failed++
      throw new TypeError('Failed to fetch')
    }
    return readManualFile(file)
  }
  return { read, calls }
}

test('a load that failed is tried again on the next call, and then succeeds', async () => {
  const { read, calls } = flakyReader(1)
  const open = manualLoader(read, (manual) => ({ manual, extra: 42 }))
  await assert.rejects(open(), /Failed to fetch/)
  const book = await open()
  assert.equal(book.extra, 42)
  assert.ok(book.manual.byId.size > 0, 'the manual has pages')
  assert.equal(calls.failed, 1)
  assert.equal(calls.files, manualFiles().length * 2, 'the second call fetched every file again')
})

test('it keeps failing while the network does, and recovers when it is back', async () => {
  const { read } = flakyReader(3)
  const open = manualLoader(read)
  for (let i = 0; i < 3; i++) await assert.rejects(open(), /Failed to fetch/)
  assert.ok((await open()).byId.size > 0)
})

test('a good load is shared: no second fetch, the same object', async () => {
  const { read, calls } = flakyReader(0)
  const open = manualLoader(read)
  const [a, b] = await Promise.all([open(), open()])
  const c = await open()
  assert.equal(a, b)
  assert.equal(a, c)
  assert.equal(calls.files, manualFiles().length)
})

test('callers that asked during a failed load all see that failure; the next one retries', async () => {
  const { read, calls } = flakyReader(1)
  const open = manualLoader(read)
  const first = open()
  const second = open()
  assert.equal(first, second, 'one load in flight at a time')
  await assert.rejects(first)
  await assert.rejects(second)
  assert.ok((await open()).byId.size > 0)
  assert.equal(calls.failed, 1)
})

test('a broken manual file is reported and also not kept', async () => {
  let broken = true
  const open = manualLoader(async (file) => (broken && file === manualFiles()[0] ? '' : readManualFile(file)))
  await assert.rejects(open())
  broken = false
  assert.ok((await open()).byId.size > 0)
})
