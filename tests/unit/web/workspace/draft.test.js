import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  Workspace,
  DRAFT_KEY,
  draftOf,
  applyDraft,
  saveDraft,
  restoreDraft,
  clearDraft,
  hasDraft,
  draftStore,
} from '../../../../web/lib/workspace.js'

const HELLO = fs.readFileSync(new URL('../../../../games/hello-lantern.lantern', import.meta.url), 'utf8')

/** What `storage(key)` in web/lib/ui.js promises: one JSON value, never throwing. */
function valueStore(initial = null) {
  let value = initial
  const store = {
    get: () => (value === null ? null : JSON.parse(value)),
    set: (v) => {
      value = JSON.stringify(v)
    },
    remove: () => {
      value = null
    },
    raw: () => value,
  }
  return store
}

/** A Web Storage look-alike. */
function webStorage() {
  const items = new Map()
  return {
    getItem: (k) => (items.has(k) ? items.get(k) : null),
    setItem: (k, v) => void items.set(k, String(v)),
    removeItem: (k) => void items.delete(k),
    items,
  }
}

/** An edited workspace on the hello cart. */
function edited() {
  const ws = new Workspace({ cart: HELLO, slug: 'hello-lantern' })
  ws.edit('code', 'Type', (c) => (c.code += '\n// my change'))
  ws.edit('sprites', 'Paint', (c) => (c.sprites[77] = 0x3c))
  ws.edit('meta', 'Rename', (c) => (c.meta.title = 'My Lantern'))
  return ws
}

describe('draftOf and applyDraft', () => {
  test('a draft is a small JSON object with the cart text, slug and dirty flag', () => {
    const ws = edited()
    const draft = draftOf(ws)
    assert.deepEqual(draft, { v: 1, text: ws.toText(), slug: 'hello-lantern', dirty: true })
    assert.deepEqual(JSON.parse(JSON.stringify(draft)), draft)

    const clean = new Workspace({ cart: HELLO })
    assert.deepEqual(draftOf(clean), { v: 1, text: clean.toText(), slug: null, dirty: false })
  })

  test('a draft restores the cart, the slug and the dirty flag into another workspace', () => {
    const ws = edited()
    const other = new Workspace()
    const events = []
    other.addEventListener('load', (e) => events.push(e.detail))
    const result = applyDraft(other, JSON.parse(JSON.stringify(draftOf(ws))))
    assert.deepEqual(result, { ok: true, slug: 'hello-lantern', warnings: [] })
    assert.deepEqual(other.cart, ws.cart)
    assert.equal(other.toText(), ws.toText())
    assert.equal(other.slug, 'hello-lantern')
    assert.equal(other.dirty, true)
    assert.equal(other.canUndo, false, 'history does not survive a reload')
    assert.deepEqual(events, [{ slug: 'hello-lantern' }])

    const clean = new Workspace({ cart: HELLO, slug: 'hello-lantern' })
    applyDraft(other, draftOf(clean))
    assert.equal(other.dirty, false)
  })

  test('bare cart text is accepted and counts as edited work', () => {
    const ws = new Workspace()
    assert.deepEqual(applyDraft(ws, HELLO), { ok: true, slug: null, warnings: [] })
    assert.equal(ws.cart.meta.title, 'Hello Lantern')
    assert.equal(ws.dirty, true)
    assert.equal(applyDraft(ws, { text: HELLO }).ok, true)
    assert.equal(ws.dirty, true)
  })

  test('nothing, nonsense and drafts from a newer version are refused without touching the workspace', () => {
    const ws = edited()
    const before = ws.toText()
    const cases = [
      [null, 'none'],
      [undefined, 'none'],
      [42, 'unreadable'],
      [{}, 'unreadable'],
      [{ v: 1, text: 7 }, 'unreadable'],
      [{ v: 2, text: HELLO }, 'unreadable'],
      [{ v: 1, text: 'this is not a cart' }, 'invalid'],
      ['lantern cart v1\n== nonsense ==\n', 'invalid'],
    ]
    for (const [draft, reason] of cases) {
      const result = applyDraft(ws, draft)
      assert.equal(result.ok, false, JSON.stringify(draft))
      assert.equal(result.reason, reason, JSON.stringify(draft))
      assert.equal(typeof result.message, 'string')
      assert.ok(result.message.length > 10)
    }
    assert.ok(applyDraft(ws, 'nope').errors.length > 0, 'an invalid cart comes with its errors')
    assert.equal(ws.toText(), before)
    assert.equal(ws.canUndo, true)
    assert.equal(ws.slug, 'hello-lantern')
  })

  test('a cart that cannot be written has no draft', () => {
    const ws = edited()
    ws.edit('code', 'Type', (c) => (c.code += '\n== code =='))
    assert.equal(draftOf(ws), null)
  })
})

describe('saveDraft and restoreDraft', () => {
  test('round trip through a { get, set, remove } store', () => {
    const store = valueStore()
    const ws = edited()
    assert.equal(hasDraft(store), false)
    assert.deepEqual(restoreDraft(new Workspace(), store).reason, 'none')

    assert.deepEqual(saveDraft(ws, store), { ok: true, size: ws.toText().length })
    assert.equal(hasDraft(store), true)
    assert.deepEqual(JSON.parse(store.raw()), { v: 1, text: ws.toText(), slug: 'hello-lantern', dirty: true })

    const other = new Workspace()
    assert.deepEqual(restoreDraft(other, store), { ok: true, slug: 'hello-lantern', warnings: [] })
    assert.deepEqual(other.cart, ws.cart)
    assert.equal(other.dirty, true)

    assert.equal(clearDraft(store), true)
    assert.equal(hasDraft(store), false)
    assert.equal(restoreDraft(other, store).reason, 'none')
  })

  test('round trip through a Web Storage object, under DRAFT_KEY', () => {
    const storage = webStorage()
    const ws = edited()
    assert.equal(saveDraft(ws, storage).ok, true)
    assert.deepEqual([...storage.items.keys()], [DRAFT_KEY])
    assert.equal(DRAFT_KEY, 'lantern.draft')
    assert.equal(JSON.parse(storage.items.get(DRAFT_KEY)).text, ws.toText())
    assert.equal(hasDraft(storage), true)

    const other = new Workspace()
    assert.equal(restoreDraft(other, storage).ok, true)
    assert.equal(other.toText(), ws.toText())
    assert.equal(clearDraft(storage), true)
    assert.equal(storage.items.size, 0)
  })

  test('saving again replaces the draft', () => {
    const store = valueStore()
    const ws = edited()
    saveDraft(ws, store)
    ws.edit('flags', 'Flag', (c) => (c.flags[9] = 1))
    saveDraft(ws, store)
    const other = new Workspace()
    restoreDraft(other, store)
    assert.equal(other.cart.flags[9], 1)
  })

  test('missing storage is reported, not thrown', () => {
    const ws = edited()
    for (const nothing of [undefined, null, 5, {}, { get() {} }]) {
      const saved = saveDraft(ws, nothing)
      assert.equal(saved.ok, false)
      assert.equal(saved.reason, 'storage')
      assert.match(saved.message, /Export/)
      assert.equal(restoreDraft(ws, nothing).reason, 'storage')
      assert.equal(hasDraft(nothing), false)
      assert.equal(clearDraft(nothing), false)
      assert.equal(draftStore(nothing), null)
    }
  })

  test('storage that throws is reported, not thrown', () => {
    const angry = {
      getItem() {
        throw new Error('SecurityError')
      },
      setItem() {
        throw new Error('QuotaExceededError')
      },
      removeItem() {
        throw new Error('SecurityError')
      },
    }
    const ws = edited()
    const before = ws.toText()
    assert.deepEqual(saveDraft(ws, angry).reason, 'storage')
    assert.deepEqual(restoreDraft(ws, angry).reason, 'unreadable')
    assert.equal(hasDraft(angry), false)
    assert.equal(clearDraft(angry), false)
    assert.equal(ws.toText(), before)
  })

  test('a store that quietly keeps nothing is noticed', () => {
    const forgetful = { get: () => null, set: () => {}, remove: () => {} }
    assert.equal(saveDraft(edited(), forgetful).reason, 'storage')
    const refusing = { get: () => null, set: () => false, remove: () => false }
    assert.equal(saveDraft(edited(), refusing).reason, 'storage')
    assert.equal(clearDraft(refusing), false)
  })

  test('a corrupt stored draft is refused and the workspace keeps its cart', () => {
    const storage = webStorage()
    const ws = edited()
    const before = ws.toText()

    storage.setItem(DRAFT_KEY, '{ not json')
    assert.equal(restoreDraft(ws, storage).reason, 'unreadable')
    assert.equal(hasDraft(storage), false)

    storage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, text: 'lantern cart v1\n== sprites ==\n# 999\n', slug: null }))
    const result = restoreDraft(ws, storage)
    assert.equal(result.reason, 'invalid')
    assert.ok(result.errors.length > 0)
    assert.equal(hasDraft(storage), true, 'hasDraft does not parse the cart')

    assert.equal(ws.toText(), before)
  })

  test('a cart that cannot be written is not saved, and the old draft is kept', () => {
    const store = valueStore()
    const ws = edited()
    saveDraft(ws, store)
    const kept = store.raw()
    ws.edit('code', 'Type', (c) => (c.code += '\n== map =='))
    const result = saveDraft(ws, store)
    assert.equal(result.ok, false)
    assert.equal(result.reason, 'invalid')
    assert.match(result.message, /section line/)
    assert.equal(store.raw(), kept)
  })
})
