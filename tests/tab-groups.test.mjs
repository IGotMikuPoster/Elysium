import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assignGroup,
  groupName,
  readTabGroups,
  reorderGrouped,
  siteGroups,
  tidyGroups,
} from '../src/tab-groups.ts'

const group = (id) => ({ id, name: id, color: 'Teal', collapsed: false })
const page = (id, membership, pinned = false) => ({
  id,
  pinned,
  url: 'https://notes.test/' + id,
  ...(membership ? { group: membership } : {}),
})
const ids = (items) => items.map((item) => item.id)

test('names normalize spacing and reject empty, overlong, control and bidi formatting input', () => {
  assert.equal(groupName('  Field\u00a0  notes  '), 'Field notes')
  assert.equal(groupName('旅行 🌸'), '旅行 🌸')
  assert.equal(groupName('A'.repeat(36)), 'A'.repeat(36))
  for (const value of [null, 1, [], {}, '', '  ', 'A'.repeat(37), 'A\x00B', 'A\x7fB', 'A\u202eB', 'A\u2069B'])
    assert.equal(groupName(value), '')
})

test('only the first valid definition of each ID survives and only true collapses a group', () => {
  for (const value of [undefined, null, {}, 'bad']) assert.deepEqual(readTabGroups(value), [])
  const first = { ...group('notes-1'), name: '  My   notes ', collapsed: true, extra: true }
  const last = { ...group('x'.repeat(64)), name: 'Weekend', color: 'Slate' }
  const restored = readTabGroups([
    null,
    'invalid',
    {},
    { ...first, color: 'teal' },
    first,
    { ...first, name: 'Replacement' },
    ...['', 'a/b', 'A', 'x'.repeat(65), '__proto__', 2].map(group),
    { ...group('music'), collapsed: 'true' },
    { ...group('empty'), name: ' ' },
    last,
  ])
  assert.deepEqual(restored, [
    { ...group('notes-1'), name: 'My notes', collapsed: true },
    group('music'),
    last,
  ])
  assert.notEqual(restored[2], last)
})

test('tidying repairs split clusters, moves pins to the front and preserves every live page reference', () => {
  const pages = [
    page(1, 'b'),
    page(2, 'a', true),
    page(3),
    page(4, 'a'),
    page(5, 'b'),
    page(6, 'unknown'),
    page(7, 'a'),
    page(8, undefined, true),
  ]
  const groups = [group('empty'), group('a'), group('b')]
  const original = [...pages]
  const metadata = [...groups]
  for (let pass = 0; pass < 2; pass++) {
    tidyGroups(pages, groups)
    assert.deepEqual(ids(pages), [2, 8, 1, 5, 3, 4, 7, 6])
    assert.deepEqual(ids(groups), ['b', 'a'])
    for (const item of pages) assert.equal(item, original[item.id - 1])
    assert.equal(groups[0], metadata[2])
    assert.equal(groups[1], metadata[1])
    for (const item of [original[1], original[5]]) assert.ok(!Object.hasOwn(item, 'group'))
  }
})

test('a new group starts at the first selected tab and follows strip order even for reverse selections', () => {
  const pages = [page(1), page(2), page(3), page(4, 'old'), page(5, 'old'), page(6)]
  const groups = [group('old'), group('new')]
  assert.equal(assignGroup(pages, groups, [6, 4, 2], 'new'), true)
  assert.deepEqual(ids(pages), [1, 2, 4, 6, 3, 5])
  assert.deepEqual(ids(groups), ['new', 'old'])
  assert.deepEqual(ids(pages.filter((p) => p.group === 'new')), [2, 4, 6])
  assert.equal(assignGroup(pages, groups, [5], 'new'), true)
  assert.deepEqual(ids(pages), [1, 2, 4, 6, 5, 3])
  assert.deepEqual(ids(groups), ['new'])
})

test('assigning earlier tabs appends to a cluster without reordering selected existing members', () => {
  const pages = [page(1), page(2), page(3, 'a'), page(4, 'a'), page(5, 'a'), page(6), page(7)]
  const original = [...pages]
  const groups = [{ ...group('a'), collapsed: true }]
  assert.equal(assignGroup(pages, groups, [7, 4, 1], 'a'), true)
  assert.deepEqual(ids(pages), [2, 3, 4, 5, 1, 7, 6])
  assert.deepEqual(ids(pages.filter((p) => p.group === 'a')), [3, 4, 5, 1, 7])
  for (const item of pages) assert.equal(item, original[item.id - 1])
  assert.equal(groups[0].collapsed, true)
})

test('releasing tabs keeps them behind their own group and prunes the final empty group', () => {
  const pages = [page(1, 'a'), page(2, 'a'), page(3, 'a'), page(4), page(5, 'b'), page(6, 'b'), page(7, 'c')]
  const groups = [group('a'), group('b'), group('c')]
  assert.equal(assignGroup(pages, groups, [7, 5, 4, 3, 1]), true)
  assert.deepEqual(ids(pages), [2, 1, 3, 4, 6, 5, 7])
  assert.deepEqual(ids(groups), ['a', 'b'])
  for (const item of pages) {
    if (item.id === 2 || item.id === 6) continue
    assert.ok(!Object.hasOwn(item, 'group'))
  }
  assert.equal(assignGroup(pages, groups, [6, 2]), true)
  assert.deepEqual(groups, [])
  assert.deepEqual(ids(pages), [2, 1, 3, 4, 6, 5, 7])
})

test('invalid or stale multi-selections fail atomically without pruning any pending group', () => {
  const pages = [page(1, undefined, true), page(2, 'a'), page(3)]
  const groups = [group('a'), group('pending')]
  const before = structuredClone({ pages, groups })
  for (const selection of [null, {}, [], [2, 1], [2, 999], [2, 2], [2, '3'], [NaN], [3, 2, 1, 4]]) {
    assert.equal(assignGroup(pages, groups, selection, 'pending'), false)
    assert.equal(assignGroup(pages, groups, selection), false)
  }
  for (const target of [null, '', 'missing', 2])
    assert.equal(assignGroup(pages, groups, [2, 3], target), false)
  assert.deepEqual({ pages, groups }, before)
})

test('dragging a tab into, within and away from a cluster matches the existing drop index behavior', () => {
  const pages = [page(1), page(2, 'a'), page(3, 'a'), page(4), page(5, 'b')]
  const original = [...pages]
  const groups = [group('a'), group('b')]
  reorderGrouped(pages, groups, 1, 2)
  assert.deepEqual(ids(pages), [2, 1, 3, 4, 5])
  assert.equal(original[0].group, 'a')
  reorderGrouped(pages, groups, 3, 2)
  assert.deepEqual(ids(pages), [3, 2, 1, 4, 5])
  reorderGrouped(pages, groups, 5, 2)
  assert.deepEqual(ids(pages), [3, 5, 2, 1, 4])
  assert.equal(original[4].group, 'a')
  assert.deepEqual(ids(groups), ['a'])
  reorderGrouped(pages, groups, 5, 4)
  assert.deepEqual(ids(pages), [3, 2, 1, 4, 5])
  assert.ok(!Object.hasOwn(original[4], 'group'))
  for (const item of pages) assert.equal(item, original[item.id - 1])
})

test('dragging respects the pinned boundary and ignores missing or identical IDs', () => {
  const pages = [page(1, undefined, true), page(2, undefined, true), page(3, 'a'), page(4, 'a')]
  const groups = [group('a')]
  reorderGrouped(pages, groups, 1, 4)
  reorderGrouped(pages, groups, 4, 1)
  reorderGrouped(pages, groups, 3, 3)
  reorderGrouped(pages, groups, 3, 999)
  reorderGrouped(pages, groups, 999, 3)
  assert.deepEqual(ids(pages), [2, 1, 4, 3])
  assert.deepEqual(ids(pages.filter((p) => p.pinned)), [2, 1])
  assert.deepEqual(ids(pages.filter((p) => p.group)), [3])
})

test('site suggestions use exact hostnames in first-seen order and leave existing groups and pins alone', () => {
  const pages = [
    { ...page(1), url: 'http://NOTES.test:8080/a#draft' },
    { ...page(2), url: 'https://www.notes.test/' },
    { ...page(3), url: 'https://www.notes.test/b' },
    page(4, 'a'),
    page(5, undefined, true),
    { ...page(6), home: true },
    { ...page(7), url: 'https://research.notes.test/' },
    { ...page(8), url: '' },
    { ...page(9), url: 'file:///notes' },
    { ...page(10), url: 'invalid' },
    { ...page(11), url: 'https://notes.test/?a=b' },
    { ...page(12), url: 'https://someone@notes.test/' },
  ]
  const before = structuredClone(pages)
  assert.deepEqual(siteGroups(pages), [
    { host: 'notes.test', ids: [1, 11] },
    { host: 'www.notes.test', ids: [2, 3] },
  ])
  assert.deepEqual(pages, before)
})
