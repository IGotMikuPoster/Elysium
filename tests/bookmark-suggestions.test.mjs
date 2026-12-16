import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaults } from '../src/shared.ts'
import { suggestions } from '../src/suggestions.ts'

const link = { title: 'Field guide', url: 'https://guide.test/atlas?q=hidden#page' }
const state = {
  space: 'personal',
  active: 1,
  tabs: [{ id: 1, title: 'Here', url: 'https://here.test/' }],
  prefs: { ...defaults, bookmarks: [link], links: false },
}
const data = { history: [], otherTabs: [] }

test('focus data overrides preference bookmarks, including an empty snapshot in Private', () => {
  const fresh = { title: 'New page', url: 'https://new.test/' }
  assert.equal(suggestions('@bookmarks', state, data)[0].value, link.url)
  const snapshot = { ...data, bookmarks: [fresh] }
  assert.deepEqual(
    suggestions('@bookmarks', state, snapshot).map((item) => item.value),
    [fresh.url],
  )
  assert.deepEqual(suggestions('@bookmarks', { ...state, space: 'private' }, { ...data, bookmarks: [] }), [])
})

test('folder names and notes match alongside address and title without appearing in results', () => {
  const bookmark = { ...link, folder: ['Library', 'Café'], note: 'Read about\ncrème brûlée' }
  const snapshot = { ...data, bookmarks: [bookmark] }
  for (const query of ['@bookmarks guide library cafe creme atlas', 'brulee library/cafe']) {
    const results = suggestions(query, state, snapshot).filter((entry) => entry.kind === 'bookmark')
    assert.equal(results.length, 1)
    assert.equal(results[0].caption, 'guide.test/atlas')
    assert.equal(results[0].value, link.url)
    assert.equal(results[0].title, link.title)
    assert.equal(results[0].badge, 'Bookmark')
    assert.equal('note' in results[0], false)
  }
  assert.deepEqual(suggestions('@bookmarks hidden', state, snapshot), [])
  assert.deepEqual(suggestions('@history brulee', state, snapshot), [])
})

test('favorites win ties but preserve stronger title matches and equivalent open tabs', () => {
  const favorite = { ...link, favorite: true }
  const ordinary = { title: 'Field trip', url: 'https://trip.test/' }
  const exact = { title: 'Field', url: 'https://field.test/' }
  const snapshot = { ...data, bookmarks: [ordinary, favorite, exact] }
  const results = suggestions('@bookmarks field', state, snapshot)
  assert.deepEqual(
    results.map((item) => item.value),
    [exact.url, favorite.url, ordinary.url],
  )
  assert.equal(results[1].badge, 'Favorite')
  assert.equal(suggestions('@bookmarks', state, snapshot)[0].value, favorite.url)
  const tabs = [...state.tabs, { ...link, id: 2 }, { ...link, id: 3 }]
  const matches = suggestions('field', { ...state, tabs }, snapshot).filter(
    (entry) => entry.value === link.url,
  )
  assert.deepEqual(
    matches.map((item) => item.kind),
    ['tab'],
  )
  assert.deepEqual(
    suggestions('@tabs field', { ...state, tabs }, snapshot).map((item) => item.id),
    [2, 3],
  )
})

test('the ranked list keeps later, stronger results without duplicates or stale rows after edits', () => {
  const bookmarks = Array.from({ length: 10 }, (_, n) => ({
    title: 'A guide ' + n,
    url: 'https://place-' + n + '.test/',
  }))
  const snapshot = { ...data, bookmarks, history: [{ ...bookmarks[2], title: 'Guide' }] }
  const rows = suggestions('guide', state, snapshot)
  assert.deepEqual(
    rows.slice(1).map((entry) => entry.value),
    [2, 0, 1, 3, 4, 5].map((n) => bookmarks[n].url),
  )
  assert.equal(rows[1].kind, 'history')
  rows[2].title = 'Changed outside the index'
  assert.equal(suggestions('@bookmarks', state, snapshot)[0].title, bookmarks[0].title)
  const edited = { ...snapshot, bookmarks: [{ ...bookmarks[0], title: 'New page', note: 'Changed' }] }
  assert.deepEqual(suggestions('@bookmarks place-2', state, edited), [])
  assert.equal(suggestions('@bookmarks changed', state, edited)[0].title, 'New page')
})

test('20,000 bookmarks are indexed once per snapshot and Space, including the last favorite', () => {
  let visits = 0
  const bookmarks = Array.from({ length: 20000 }, (_, n) => ({
    title: 'Reading ' + n,
    url: 'https://reading.test/' + n,
    favorite: n === 19999,
    get note() {
      visits++
      return 'Astronomy'
    },
  }))
  const snapshot = { ...data, bookmarks }
  for (const query of ['a', 'as', 'astr', 'astro', 'astronomy']) {
    const rows = suggestions('@bookmarks ' + query, state, snapshot)
    assert.equal(rows.length, 7)
    assert.equal(rows[0].value, bookmarks.at(-1).url)
  }
  assert.equal(visits, bookmarks.length)
  const work = { ...state, space: 'work' }
  assert.equal(suggestions('@bookmarks 19999', work, snapshot).length, 1)
  assert.equal(visits, bookmarks.length * 2)
})
