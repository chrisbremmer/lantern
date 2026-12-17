import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SAVE_BYTES,
  SAVE_PREFIX,
  safeStorage,
  encodeSave,
  decodeSave,
  saveStorageKey,
  readSave,
  writeSave,
} from '../../../../web/lib/runtime/storage.js'

/** A Storage-like object backed by a Map. */
function fakeStore() {
  const map = new Map()
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
  }
}

/** A Storage whose every method throws, like a sandboxed page's. */
function hostileStore() {
  const boom = () => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  }
  return { getItem: boom, setItem: boom, removeItem: boom }
}

function pattern() {
  return Uint8Array.from({ length: SAVE_BYTES }, (_, i) => (i * 37 + 5) & 0xff)
}

test('64 SAVE bytes under lantern.save.<saveKey>', () => {
  assert.equal(SAVE_BYTES, 64)
  assert.equal(SAVE_PREFIX, 'lantern.save.')
  assert.equal(saveStorageKey('glow-worm'), 'lantern.save.glow-worm')
  assert.equal(saveStorageKey(null), null)
  assert.equal(saveStorageKey(undefined), null)
  assert.equal(saveStorageKey(''), null)
})

test('encodeSave writes 128 hex digits as a JSON string; decodeSave reads them back', () => {
  const bytes = pattern()
  const text = encodeSave(bytes)
  assert.match(text, /^"[0-9a-f]{128}"$/)
  assert.equal(JSON.parse(text).length, 128)
  assert.deepEqual(decodeSave(text), bytes)
  assert.deepEqual(decodeSave(JSON.parse(text)), bytes, 'bare hex is accepted too')
})

test('decodeSave refuses anything that is not a save', () => {
  for (const bad of [null, undefined, '', '""', '"abc"', 'x'.repeat(128), '"' + 'zz'.repeat(64) + '"', '[1,2,3]', '0'.repeat(127), '0'.repeat(130), 42]) {
    assert.equal(decodeSave(bad), null, `decodeSave(${JSON.stringify(bad)})`)
  }
})

test('safeStorage passes through to a working store', () => {
  const store = fakeStore()
  const s = safeStorage(store)
  assert.equal(s.persistent, true)
  assert.equal(s.get('a'), null)
  assert.equal(s.set('a', 'one'), true)
  assert.equal(store.map.get('a'), 'one')
  assert.equal(s.get('a'), 'one')
  assert.equal(s.remove('a'), true)
  assert.equal(s.get('a'), null)
})

test('safeStorage never throws on a store that always does, and remembers values in memory', () => {
  const s = safeStorage(hostileStore())
  assert.equal(s.get('a'), null)
  assert.equal(s.set('a', 'one'), false, 'false: it will not survive a reload')
  assert.equal(s.get('a'), 'one')
  assert.equal(s.remove('a'), false)
  assert.equal(s.get('a'), null)
})

test('safeStorage works with no store at all', () => {
  const s = safeStorage(null)
  assert.equal(s.persistent, false)
  assert.equal(s.set('k', 'v'), false)
  assert.equal(s.get('k'), 'v')
  s.remove('k')
  assert.equal(s.get('k'), null)
})

test('safeStorage survives a quota error on write, and recovers when writes work again', () => {
  const store = fakeStore()
  let full = true
  const flaky = {
    getItem: store.getItem,
    removeItem: store.removeItem,
    setItem: (k, v) => {
      if (full) throw new DOMException('quota', 'QuotaExceededError')
      store.setItem(k, v)
    },
  }
  const s = safeStorage(flaky)
  assert.equal(s.set('k', 'first'), false)
  assert.equal(s.get('k'), 'first')
  full = false
  assert.equal(s.set('k', 'second'), true)
  assert.equal(store.map.get('k'), 'second')
  assert.equal(s.get('k'), 'second')
})

test('safeStorage ignores non-string values a broken store hands back', () => {
  const s = safeStorage({ getItem: () => 42, setItem() {}, removeItem() {} })
  assert.equal(s.get('k'), null)
})

test('two wrappers do not share their in-memory fallback', () => {
  const a = safeStorage(null)
  const b = safeStorage(null)
  a.set('k', 'v')
  assert.equal(b.get('k'), null)
})

test('safeStorage() with no argument does not throw where there is no localStorage', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new DOMException('denied', 'SecurityError')
    },
  })
  try {
    const s = safeStorage()
    assert.equal(s.persistent, false)
    assert.equal(s.set('k', 'v'), false)
    assert.equal(s.get('k'), 'v')
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
    else delete globalThis.localStorage
  }
})

test('writeSave and readSave round-trip through storage', () => {
  const store = fakeStore()
  const s = safeStorage(store)
  const bytes = pattern()
  assert.equal(writeSave(s, 'my-game', bytes), true)
  assert.deepEqual([...store.map.keys()], ['lantern.save.my-game'])
  assert.deepEqual(readSave(s, 'my-game'), bytes)
})

test('readSave gives 64 zero bytes for a missing or damaged save, or no key', () => {
  const store = fakeStore()
  const s = safeStorage(store)
  const zeros = new Uint8Array(64)
  assert.deepEqual(readSave(s, 'nothing-here'), zeros)
  store.map.set('lantern.save.bad', '{"not":"a save"}')
  assert.deepEqual(readSave(s, 'bad'), zeros)
  assert.deepEqual(readSave(s, null), zeros)
  assert.deepEqual(readSave(safeStorage(hostileStore()), 'x'), zeros)
})

test('writeSave without a key stores nothing', () => {
  const store = fakeStore()
  assert.equal(writeSave(safeStorage(store), null, pattern()), false)
  assert.equal(store.map.size, 0)
})
