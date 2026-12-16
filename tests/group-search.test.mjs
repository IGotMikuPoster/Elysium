import assert from 'node:assert/strict'
import test from 'node:test'
import { defaults } from '../src/shared.ts'
import { suggestions } from '../src/suggestions.ts'

const group = { id: 'notes', name: 'Café sketches', color: 'Teal', collapsed: true }
const guide = { id: 2, group: group.id, title: 'Field guide', url: 'https://studio.test/guide?draft=7#map' }
const state = {
  active: 1,
  space: 'personal',
  prefs: { ...defaults, links: false },
  tabGroups: [group],
  tabs: [
    { id: 1, title: 'Current', url: 'https://current.test/', group: group.id },
    guide,
    { id: 3, title: 'Blank', url: '', group: group.id },
    { id: 4, title: 'Archive', url: 'https://archive.test/' },
  ],
}
const remote = {
  id: 5,
  title: 'Colour wheel',
  url: 'https://print.test/pigments',
  spaceName: 'Design',
  groupName: 'Palettes',
}
const data = { otherTabs: [remote], history: [] }

test('local @tabs matches a collapsed group, ignoring the active and blank tabs', () => {
  const rows = suggestions('@TABS CAFE sketch', state, data)
  assert.deepEqual(rows, [
    {
      kind: 'tab',
      id: guide.id,
      title: guide.title,
      badge: 'Switch · Café sketches',
      value: guide.url,
      caption: 'studio.test/guide',
    },
  ])
  assert.deepEqual(suggestions('@tabs field café studio', state, data), rows)
  assert.deepEqual(suggestions('@tabs café archive', state, data), [])
  assert.deepEqual(suggestions('@tabs café draft', state, data), [])
  assert.deepEqual(suggestions('@history café', state, data), [])
  assert.deepEqual(suggestions('@bookmarks café', state, data), [])
})

test('other Spaces match combined group, Space and page terms and identify the destination Space', () => {
  const rows = suggestions('@tabs design PALETTES wheel', state, data)
  assert.deepEqual(
    rows.map((item) => item.id),
    [remote.id],
  )
  assert.equal(rows[0].badge, 'Switch · Design')
  assert.deepEqual(suggestions('@tabs palettes', state, data), rows)
  assert.deepEqual(suggestions('@tabs palettes guide', state, data), [])
  assert.deepEqual(suggestions('@tabs design sketches', state, data), [])
})

test('Private can find its own groups and ignores regular Space names even with stale search data', () => {
  const privateState = {
    ...state,
    space: 'private',
    tabGroups: [{ ...group, name: 'Outing' }],
  }
  const hits = suggestions('@tabs outing', privateState, data)
  assert.deepEqual(
    hits.map((item) => item.id),
    [guide.id],
  )
  assert.equal(hits[0].badge, 'Switch · Outing')
  for (const word of ['sketches', 'palettes', 'design', 'pigments']) {
    assert.deepEqual(suggestions('@tabs ' + word, privateState, data), [])
    assert.equal(
      suggestions(word, privateState, data).some((item) => item.kind === 'tab'),
      false,
    )
  }
})

test('ordinary suggestions deduplicate URLs while @tabs preserves each matching tab ID', () => {
  const duplicated = { ...state, tabs: [...state.tabs, { ...guide, id: 6 }] }
  const index = {
    ...data,
    otherTabs: [{ ...remote, url: guide.url, groupName: group.name }],
    bookmarks: [{ title: 'Old sketches', url: guide.url }],
    history: [{ title: 'More sketches', url: guide.url }],
  }
  const scoped = suggestions('@tabs sketches', duplicated, index)
  assert.deepEqual(
    scoped.map((item) => item.id),
    [guide.id, 6, remote.id],
  )
  assert.equal(
    scoped.every((item) => item.kind === 'tab' && item.value === guide.url),
    true,
  )
  const plain = suggestions('sketches', duplicated, index).filter((item) => item.value === guide.url)
  assert.deepEqual(plain, [scoped[0]])
})

test('renaming and dissolving groups replaces previous matches and badges on the next search', () => {
  const search = (word, context = state, index = data) => suggestions('@tabs ' + word, context, index)
  assert.equal(search('sketches')[0].id, guide.id)
  const renamed = { ...state, tabGroups: [{ ...group, name: 'Portraits' }] }
  assert.deepEqual(search('sketches', renamed), [])
  assert.equal(search('portraits', renamed)[0].badge, 'Switch · Portraits')
  // A tab with a stale group ID should still match by its title.
  const dissolved = { ...renamed, tabGroups: [] }
  assert.deepEqual(search('portraits', dissolved), [])
  assert.equal(search('field', dissolved)[0].badge, 'Switch tab')
  const next = { ...data, otherTabs: [{ ...remote, groupName: 'Watercolours' }] }
  assert.deepEqual(search('palettes', state, next), [])
  assert.equal(search('watercolours', state, next)[0].id, remote.id)
  const removed = { ...data, otherTabs: [{ ...remote, groupName: undefined }] }
  assert.deepEqual(search('watercolours', state, removed), [])
  assert.equal(search('wheel', state, removed)[0].badge, 'Switch · Design')
})
