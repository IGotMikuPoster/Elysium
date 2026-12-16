import assert from 'node:assert/strict'
import test from 'node:test'
import { browseBookmarks } from '../src/bookmark-browse.ts'

const first = {
  title: 'Sky map',
  url: 'https://stargazing.test/',
  folder: ['A/B', 'Atlas'],
  note: 'Lumière',
  favorite: true,
}
const second = { title: 'Targets', url: 'https://example.test/plan', folder: ['A', 'B'] }
const third = { title: 'Forecast', url: 'https://weather.test/', favorite: true }
const fourth = { title: 'Notes', url: 'https://example.test/notes', folder: ['A/B'] }
const library = {
  bookmarks: [first, second, third, fourth],
  bookmarkFolders: [['Empty'], ['A/B'], ['A/B', 'Atlas'], ['A'], ['A', 'B']],
}

test('bookmark flyout counts descendants while listing only direct children and unfiled links', () => {
  assert.deepEqual(browseBookmarks(library, 'all', [], '  '), {
    entries: [{ path: ['A'], count: 1 }, { path: ['A/B'], count: 2 }, { path: ['Empty'], count: 0 }, third],
    total: 4,
  })
  assert.deepEqual(browseBookmarks(library, 'all', ['A/B'], ''), {
    entries: [{ path: ['A/B', 'Atlas'], count: 1 }, fourth],
    total: 2,
  })
  assert.deepEqual(browseBookmarks(library, 'all', ['Empty'], ''), { entries: [], total: 0 })
})

test('folder search checks descendant titles, URLs, paths and notes without widening scope', () => {
  assert.deepEqual(browseBookmarks(library, 'all', ['A/B'], '  star   Map  atlas lumiere '), {
    entries: [first],
    total: 2,
  })
  assert.deepEqual(browseBookmarks(library, 'all', ['A'], 'sky'), { entries: [], total: 1 })
})

test('favorites stay flat in library order with or without a search', () => {
  assert.deepEqual(browseBookmarks(library, 'favorites', [], ''), { entries: [first, third], total: 2 })
  assert.deepEqual(browseBookmarks(library, 'favorites', [], 'Atlas'), { entries: [first], total: 2 })
  assert.deepEqual(browseBookmarks(library, 'favorites', [], 'example'), { entries: [], total: 2 })
})
