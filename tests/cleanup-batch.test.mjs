import assert from 'node:assert/strict'
import test from 'node:test'
import { archiveCleanup, forgetLayout, restoreCleanup } from '../src/cleanup-batch.ts'

function page(id, options) {
  return {
    id,
    title: 'Page ' + id,
    url: 'https://reader.test/' + id,
    home: false,
    pinned: false,
    muted: false,
    ...options,
  }
}

function space(pages = [page(1), page(2), page(3), page(4)]) {
  return { pages, active: pages[0], split: null, tabGroups: [], closed: [] }
}

function record({ id, title, url, parent, muted, pinned }) {
  return { id: String(id), title, url, parent, muted, pinned, time: id, count: 1 }
}

const order = (state) => state.pages.map(({ id }) => id)
const recent = (state) => state.closed.map(({ id }) => id)
const close = (state, ...ids) => archiveCleanup(state, new Set(ids), record)

test('children skip removed ancestors and recover their original parent links on undo', () => {
  const state = space([
    page(8),
    page(7, { parent: 8 }),
    page(6, { parent: 7 }),
    page(5, { parent: 6 }),
    page(4, { parent: 7 }),
    page(3),
    page(2, { parent: 3 }),
    page(1, { parent: 2 }),
  ])
  const parents = () => state.pages.map(({ parent }) => parent)
  const original = parents()
  assert.equal(close(state, 3, 6, 7), 3)
  assert.deepEqual(order(state), [8, 5, 4, 2, 1])
  assert.deepEqual(parents(), [undefined, 8, 8, undefined, 2])
  assert.equal(restoreCleanup(state), 3)
  assert.deepEqual(parents(), original)
})

test('a cycle among removed ancestors cannot leave a surviving child linked to a closed tab', () => {
  const state = space([page(1), page(2, { parent: 3 }), page(3, { parent: 2 }), page(4, { parent: 3 })])
  assert.equal(close(state, 2, 3), 2)
  assert.equal(state.pages[1].parent, undefined)
  assert.equal(restoreCleanup(state), 2)
  assert.equal(state.pages[3].parent, 3)
})

test('undo restores the strip and empty groups while preserving live navigation and group toggles', () => {
  const writer = page(9, { group: 'notes', view: { draft: '' } })
  const state = space([
    page(2, { pinned: true }),
    page(8, { group: 'atlas' }),
    page(4, { group: 'atlas' }),
    page(1),
    page(6, { group: 'notes' }),
    writer,
    page(3),
  ])
  const atlas = { id: 'atlas', name: 'Atlas', color: 'Teal', collapsed: true }
  const notes = { id: 'notes', name: 'Notes', color: 'Pink', collapsed: false }
  state.tabGroups = [atlas, notes]
  state.groupUndo = { groups: [], order: order(state).map((id) => ({ id })) }
  const original = state.pages.slice()
  assert.equal(close(state, 6, 4, 8), 3)
  assert.equal(state.groupUndo, undefined)
  assert.deepEqual(order(state), [2, 1, 9, 3])
  assert.deepEqual(state.tabGroups, [notes])
  writer.url = 'https://reader.test/draft'
  writer.view.draft = 'An evening at the beach'
  state.tabGroups[0].collapsed = true
  assert.equal(restoreCleanup(state), 3)
  for (const [index, originalPage] of original.entries()) assert.equal(state.pages[index], originalPage)
  assert.deepEqual(state.tabGroups, [atlas, { ...notes, collapsed: true }])
  assert.deepEqual(
    state.pages.map(({ group }) => group),
    [undefined, 'atlas', 'atlas', undefined, 'notes', 'notes', undefined],
  )
  assert.equal(state.pages[5].url, 'https://reader.test/draft')
  assert.equal(state.pages[5].view.draft, 'An evening at the beach')
  assert.equal(restoreCleanup(state), 0)
})

test('all 100 parked tabs are recoverable even though only 20 enter Recently closed', () => {
  const pages = Array.from({ length: 101 }, (_, index) => page(index + 1))
  const state = space(pages.slice())
  const earlier = Array.from({ length: 20 }, (_, index) => record(page(200 + index)))
  state.closed = earlier.slice()
  const recorded = []
  const ids = new Set(order(state).slice(1).reverse())
  assert.equal(
    archiveCleanup(state, ids, (removed) => {
      recorded.push(removed.id)
      return record(removed)
    }),
    100,
  )
  assert.deepEqual(order(state), [1])
  assert.deepEqual(
    recorded,
    Array.from({ length: 20 }, (_, index) => 101 - index),
  )
  assert.deepEqual(recent(state), recorded.map(String))
  assert.equal(restoreCleanup(state), 100)
  assert.deepEqual(state.closed, earlier)
  for (const [index, originalPage] of pages.entries()) assert.equal(state.pages[index], originalPage)
})

test('a second batch replaces undo and preserves the earlier Recently closed stack', () => {
  const state = space()
  state.closed = [record(page(20)), record(page(19))]
  assert.equal(close(state, 3, 2), 2)
  assert.deepEqual(recent(state), ['3', '2', '20', '19'])
  assert.equal(close(state, 4), 1)
  assert.deepEqual(recent(state), ['4', '3', '2', '20', '19'])
  assert.equal(restoreCleanup(state), 1)
  assert.deepEqual(recent(state), ['3', '2', '20', '19'])
  assert.deepEqual(order(state), [1, 4])
  assert.equal(restoreCleanup(state), 0)
})

test('invalid batches leave pages, groups, previous undo and recent entries untouched', () => {
  const state = space([
    page(1),
    page(2),
    page(3, { view: {} }),
    page(4, { home: true, url: '' }),
    page(5, { pinned: true }),
    page(6),
    page(7),
    page(8),
  ])
  state.split = { ids: [6, 7], ratio: 0.5 }
  assert.equal(close(state, 8), 1)
  const before = structuredClone(state)
  for (const ids of [[], [2, 999], [2, 1], [2, 3], [2, 4], [2, 5], [2, 6], [2, 7]]) {
    assert.equal(
      archiveCleanup(state, new Set(ids), () => assert.fail('unexpected recent entry')),
      0,
    )
    assert.deepEqual(state, before)
  }
  assert.equal(restoreCleanup(state), 1)
})

test('changed survivor identities invalidate undo without partially restoring the strip', () => {
  for (const change of [
    (state) => state.pages.pop(),
    (state) => state.pages.push(page(5)),
    (state) => state.pages.push(page(2, { view: { draft: 'Still editing' } })),
    (state) => {
      state.pages[1].id = 5
    },
  ]) {
    const state = space()
    assert.equal(close(state, 2), 1)
    change(state)
    const before = structuredClone(state)
    assert.equal(restoreCleanup(state), 0)
    assert.deepEqual(state, { ...before, cleanupUndo: undefined })
  }
})

test('layout invalidation forgets both kinds of undo and leaves the recent stack intact', () => {
  const state = space()
  assert.equal(close(state, 2), 1)
  state.groupUndo = { groups: [], order: order(state).map((id) => ({ id })) }
  forgetLayout(state)
  assert.equal(state.groupUndo, undefined)
  assert.equal(restoreCleanup(state), 0)
  assert.deepEqual(order(state), [1, 3, 4])
  assert.deepEqual(recent(state), ['2'])
})
