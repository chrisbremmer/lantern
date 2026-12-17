import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createStorage, clearMemoryStorage } from '../../../../web/lib/ui/storage-core.js'

/** A Web Storage stand-in backed by a Map. */
function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => void map.set(key, String(value)),
    removeItem: (key) => void map.delete(key),
  }
}

beforeEach(() => clearMemoryStorage())

test('values round-trip as JSON under the key', () => {
  const backend = fakeStorage()
  const store = createStorage('lantern.test', () => backend)
  assert.equal(store.key, 'lantern.test')
  assert.equal(store.get(), undefined)
  assert.equal(store.set({ a: 1, list: [1, 2, 3], text: 'héllo' }), true)
  assert.equal(backend.map.get('lantern.test'), '{"a":1,"list":[1,2,3],"text":"héllo"}')
  assert.deepEqual(store.get(), { a: 1, list: [1, 2, 3], text: 'héllo' })
  for (const value of [0, false, '', null, 'text', [1], 12.5]) {
    store.set(value)
    assert.deepEqual(store.get('fallback'), value === null ? null : value)
  }
})

test('get returns the fallback when nothing is stored', () => {
  const store = createStorage('lantern.none', () => fakeStorage())
  assert.equal(store.get(), undefined)
  assert.equal(store.get(7), 7)
  assert.deepEqual(store.get({ split: 320 }), { split: 320 })
})

test('remove forgets the value', () => {
  const backend = fakeStorage()
  const store = createStorage('lantern.gone', () => backend)
  store.set(5)
  store.remove()
  assert.equal(backend.map.has('lantern.gone'), false)
  assert.equal(store.get('none'), 'none')
})

test('text that is not JSON reads as the fallback', () => {
  const store = createStorage('lantern.bad', () => fakeStorage({ 'lantern.bad': '{not json' }))
  assert.equal(store.get('fallback'), 'fallback')
})

test('two handles on one key see the same value; different keys do not mix', () => {
  const backend = fakeStorage()
  const a = createStorage('lantern.a', () => backend)
  const again = createStorage('lantern.a', () => backend)
  const b = createStorage('lantern.b', () => backend)
  a.set('one')
  assert.equal(again.get(), 'one')
  assert.equal(b.get(), undefined)
})

test('missing storage: values live in memory for the page', () => {
  for (const missing of [() => null, () => undefined]) {
    clearMemoryStorage()
    const store = createStorage('lantern.memory', missing)
    assert.equal(store.get('x'), 'x')
    assert.equal(store.set({ kept: true }), false, 'set reports that it did not persist')
    assert.deepEqual(store.get(), { kept: true })
    assert.deepEqual(createStorage('lantern.memory', missing).get(), { kept: true }, 'another handle sees it')
    store.remove()
    assert.equal(store.get(), undefined)
  }
})

test('storage whose getter throws (sandboxed page) never breaks the caller', () => {
  const store = createStorage('lantern.sandbox', () => {
    throw new Error('SecurityError: access is denied')
  })
  assert.doesNotThrow(() => store.get())
  assert.equal(store.set(3), false)
  assert.equal(store.get(), 3)
  assert.doesNotThrow(() => store.remove())
  assert.equal(store.get(), undefined)
})

test('storage whose methods throw (quota, disabled) falls back to memory', () => {
  const broken = {
    getItem() {
      throw new Error('denied')
    },
    setItem() {
      throw new Error('QuotaExceededError')
    },
    removeItem() {
      throw new Error('denied')
    },
  }
  const store = createStorage('lantern.broken', () => broken)
  assert.equal(store.get('fallback'), 'fallback')
  assert.equal(store.set([1, 2]), false)
  assert.deepEqual(store.get(), [1, 2])
  assert.doesNotThrow(() => store.remove())
  assert.equal(store.get(), undefined)
})

test('a value that only reached memory is replaced once storage works again', () => {
  let backend = null
  const store = createStorage('lantern.recover', () => backend)
  store.set('in memory')
  backend = fakeStorage()
  assert.equal(store.get(), 'in memory', 'still readable')
  assert.equal(store.set('persisted'), true)
  backend = null
  assert.equal(store.get(), undefined, 'the memory copy was dropped when the real save worked')
})

test('values JSON cannot write are refused without throwing', () => {
  const backend = fakeStorage()
  const store = createStorage('lantern.cycle', () => backend)
  const cycle = {}
  cycle.self = cycle
  assert.equal(store.set(cycle), false)
  assert.equal(store.get('none'), 'none')
  store.set(1)
  assert.equal(store.set(undefined), false, 'undefined removes the value')
  assert.equal(store.get('none'), 'none')
  assert.equal(store.set(() => 1), false, 'a function is not JSON')
})

test('a key is required', () => {
  assert.throws(() => createStorage('', () => null), /non-empty string key/)
  assert.throws(() => createStorage(/** @type {any} */ (undefined), () => null), /non-empty string key/)
})
