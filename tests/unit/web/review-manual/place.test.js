// The reader's place in the manual (web/views/manual/place.js).

import test from 'node:test'
import assert from 'node:assert/strict'
import { readPlace, restoreTop } from '../../../../web/views/manual/place.js'

const pages = new Set(['start', 'tutorial'])
const exists = (id) => pages.has(id)

test('readPlace keeps a good place and tidies it', () => {
  assert.deepEqual(readPlace({ page: 'tutorial', top: 5938.4, section: '#manual-tutorial-5-catching-it', title: '5. Catching it' }, exists), {
    page: 'tutorial',
    top: 5938,
    section: '#manual-tutorial-5-catching-it',
    title: '5. Catching it',
  })
  assert.deepEqual(readPlace({ page: 'start', top: 0 }, exists), { page: 'start', top: 0, section: '', title: '' })
})

test('readPlace drops anything it cannot trust', () => {
  for (const bad of [null, undefined, 3, 'tutorial', [], { page: 'gone', top: 10 }, { page: '', top: 0 }, { page: 'start', top: -1 }, { page: 'start', top: Infinity }, { page: 'start', top: '10' }, { top: 10 }]) {
    assert.equal(readPlace(bad, exists), null, JSON.stringify(bad))
  }
})

test('restoreTop returns to the place only when the reader comes back to that page', () => {
  const place = { page: 'tutorial', top: 4000, section: '', title: '' }
  assert.equal(restoreTop({ place, pageId: 'tutorial', hasAnchor: false, returning: true }), 4000, 'Back, a reload, Continue reading')
  assert.equal(restoreTop({ place, pageId: 'tutorial', hasAnchor: false, returning: false }), null, 'a link inside the manual opens the top')
  assert.equal(restoreTop({ place, pageId: 'tutorial', hasAnchor: true, returning: true }), null, 'a link to a heading wins')
  assert.equal(restoreTop({ place, pageId: 'start', hasAnchor: false, returning: true }), null, 'another page opens at its top')
  assert.equal(restoreTop({ place, pageId: '', hasAnchor: false, returning: true }), null, 'the contents are not scrolled')
  assert.equal(restoreTop({ place, pageId: null, hasAnchor: false, returning: true }), null, 'nor is a missing page')
  assert.equal(restoreTop({ place: null, pageId: 'tutorial', hasAnchor: false, returning: true }), null, 'no place, no scrolling')
})
