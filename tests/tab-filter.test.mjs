import assert from 'node:assert/strict'
import test from 'node:test'
import { filterTabs } from '../src/tab-filter.ts'

const groups = Object.freeze([
  Object.freeze({ id: 'travel', name: 'Côte d’Azur', color: 'Teal', collapsed: true }),
  Object.freeze({ id: 'media', name: 'Studio', color: 'Violet', collapsed: false }),
])

function tab(id, title, url, options = {}) {
  return Object.freeze({
    id,
    title,
    url,
    audible: false,
    muted: false,
    parked: false,
    pinned: false,
    ...options,
  })
}
const map = 'https://routes.test:8443/caf%C3%A9/guide?draft=private#unpublished'
const tabs = Object.freeze([
  tab(9, 'Playlist', 'https://radio.test/live', { pinned: true, audible: true }),
  tab(7, 'À vélo', map, { group: 'travel', parked: true }),
  tab(4, 'Vélo carnet', map, { group: 'travel' }),
  tab(1, 'is:recording', 'https://audio.test/mix', { muted: true, audible: true, group: 'media' }),
  tab(5, 'New Tab', ''),
])
const ids = (query) => filterTabs(tabs, groups, query).map((item) => item.id)

test('filtering preserves strip order, duplicate URLs and page references, including collapsed tabs', () => {
  const all = filterTabs(tabs, groups, ' \t  \n ')
  assert.equal(all.length, tabs.length)
  for (const [i, item] of all.entries()) assert.equal(item, tabs[i])
  const hits = filterTabs(tabs, groups, '  COTE  \n velo\tROUTES.test:8443/cafe  ')
  assert.deepEqual(
    hits.map((item) => item.id),
    [7, 4],
  )
  assert.equal(hits[0], tabs[1])
  assert.equal(hits[1], tabs[2])
  assert.deepEqual(ids('azur Ve\u0301lo carnet guide'), [4])
  assert.deepEqual(ids('azur playlist'), [])
  assert.deepEqual(ids('new tab'), [5])
})

test('only host and path contribute URL terms, including when a page title is the address', () => {
  const copy = tab(2, map, map)
  for (const word of ['draft', 'private', 'unpublished', 'https']) {
    assert.deepEqual(ids(word), [])
    assert.deepEqual(filterTabs([copy], groups, word), [])
  }
  assert.deepEqual(filterTabs([copy], groups, 'routes.test guide'), [copy])
  assert.deepEqual(ids('caf%c3%a9/guide'), [7, 4])
  const malformed = tab(3, 'With bad escapes', 'https://trail.test/%zz/guide')
  assert.deepEqual(filterTabs([malformed], groups, 'trail guide'), [malformed])
})

test('qualifiers combine with ordinary terms and respect current audio and parking state', () => {
  assert.deepEqual(ids('IS:PINNED'), [9])
  assert.deepEqual(ids('is:PLAYING'), [9])
  assert.deepEqual(ids('is:muted'), [1])
  assert.deepEqual(ids('is:muted is:playing'), [])
  assert.deepEqual(ids('is:grouped'), [7, 4, 1])
  assert.deepEqual(ids('is:sleeping is:grouped azur'), [7])
  assert.deepEqual(ids('is:pinned play is:playing'), [9])
  assert.deepEqual(ids('is:playing studio'), [])
  assert.deepEqual(ids('is:grouped is:sleeping is:muted'), [])
})

test('unrecognized status terms stay literal, and group names update with each snapshot', () => {
  assert.deepEqual(ids('is:recording STUDIO'), [1])
  assert.deepEqual(ids('is:closed'), [])
  assert.deepEqual(ids('constructor'), [])
  const renamed = [{ ...groups[0], name: 'Lyon' }]
  assert.deepEqual(filterTabs(tabs, renamed, 'azur'), [])
  assert.deepEqual(filterTabs(tabs, renamed, 'lyon is:sleeping'), [tabs[1]])
})
