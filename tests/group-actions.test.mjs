import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changeGroup, uniqueGroupName } from '../src/group-actions.ts'

function fixture() {
  const pages = Array.from({ length: 8 }, (_, index) => {
    const id = index + 1
    const host = id % 2 ? 'research.test' : 'www.research.test'
    return {
      id,
      url: 'https://' + host + '/' + id,
      title: 'Page ' + id,
      home: false,
      pinned: id === 1,
      view: { draft: '' },
    }
  })
  return { pages, tabGroups: [] }
}

const order = (space) => space.pages.map(({ id }) => id)
const members = (space, group) => space.pages.filter((tab) => tab.group === group).map(({ id }) => id)
function change(space, request) {
  const result = changeGroup(space, request)
  assert.equal(result.error, undefined)
  return result.group
}
function create(space, name, ids) {
  const id = change(space, { type: 'create', ids, name, color: 'Pink' })
  assert.ok(id)
  return id
}
function reject(space, request) {
  const before = structuredClone(space)
  const refs = space.pages.slice()
  assert.ok(changeGroup(space, request).error)
  assert.deepEqual(space, before)
  for (const [i, page] of space.pages.entries()) assert.equal(page, refs[i])
}

test('create, collapse, rename and dissolve a group while retaining every page', () => {
  const space = fixture()
  const id = create(space, '  Marine   biology  ', [5, 2])
  assert.deepEqual(space.tabGroups, [{ id, name: 'Marine biology', color: 'Pink', collapsed: false }])
  assert.deepEqual(order(space), [1, 2, 5, 3, 4, 6, 7, 8])
  change(space, { type: 'toggle', id })
  assert.equal(change(space, { type: 'edit', id, name: 'Field notes', color: 'Teal' }), id)
  assert.deepEqual(space.tabGroups, [{ id, name: 'Field notes', color: 'Teal', collapsed: true }])
  change(space, { type: 'ungroup', id })
  assert.deepEqual(space.tabGroups, [])
  assert.deepEqual(order(space), [1, 2, 5, 3, 4, 6, 7, 8])
  assert.ok(space.pages.every((page) => page.group === undefined))
  change(space, { type: 'undo' })
  assert.deepEqual(space.tabGroups, [{ id, name: 'Field notes', color: 'Teal', collapsed: true }])
  assert.deepEqual(members(space, id), [2, 5])
  reject(space, { type: 'undo' })
})

test('moving an entire group and undoing preserves live views and changes made while browsing', () => {
  const space = fixture()
  const first = create(space, 'Reference', [2, 4])
  const second = create(space, 'Drafts', [5, 7])
  const pages = space.pages.slice()
  const writing = pages.find((page) => page.id === 4)
  const view = writing.view
  assert.equal(change(space, { type: 'move', ids: [4, 2], group: second }), second)
  assert.deepEqual(members(space, second), [5, 7, 2, 4])
  assert.deepEqual(
    space.tabGroups.map((group) => group.id),
    [second],
  )
  assert.equal(
    space.pages.find((page) => page.id === 4),
    writing,
  )
  writing.url = 'https://workshop.test/essay'
  writing.title = 'New essay'
  writing.view.draft = 'An evening at the beach'
  change(space, { type: 'undo' })
  for (const [index, page] of pages.entries()) assert.equal(space.pages[index], page)
  assert.deepEqual(members(space, first), [2, 4])
  assert.deepEqual(members(space, second), [5, 7])
  assert.equal(writing.view, view)
  assert.equal(writing.url, 'https://workshop.test/essay')
  assert.equal(writing.title, 'New essay')
  assert.equal(writing.view.draft, 'An evening at the beach')
  change(space, { type: 'move', ids: [4, 7] })
  assert.deepEqual(members(space, first), [2])
  assert.deepEqual(members(space, second), [5])
})

test('stale or invalid moves cannot partially alter groups or consume undo', () => {
  const space = fixture()
  const group = create(space, 'Literature', [2, 3])
  for (const ids of [[], [5, 9], [4, 4], [1, 4], [5, '4'], null]) reject(space, { type: 'move', ids, group })
  reject(space, { type: 'move', ids: [4], group: 'gone' })
  reject(space, { type: 'create', ids: [2, 9], name: 'Travel', color: 'Slate' })
  reject(space, { type: 'toggle', id: 'gone' })
  reject(space, { type: 'edit', id: 'gone', name: 'Reading', color: 'Teal' })
  reject(space, { type: 'ungroup', id: 'gone' })
  change(space, { type: 'undo' })
  assert.deepEqual(space.tabGroups, [])
  assert.deepEqual(order(space), [1, 2, 3, 4, 5, 6, 7, 8])
})

test('undo rejects changed tab identities and newly pinned members of a prior group', () => {
  const space = fixture()
  const id = create(space, 'Notes', [2, 3])
  change(space, { type: 'ungroup', id })
  space.pages[1].pinned = true
  reject(space, { type: 'undo' })
  space.pages[1].pinned = false
  space.pages[7].id = 32
  reject(space, { type: 'undo' })
  space.pages.pop()
  reject(space, { type: 'undo' })
})

test('group names are unique in a Space and editing validates both color and name', () => {
  const space = fixture()
  const id = create(space, 'Reading list', [3])
  const second = create(space, 'Term paper', [4])
  const duplicate = { name: ' READING  list ', color: 'Blue' }
  reject(space, { type: 'create', ids: [5], ...duplicate })
  reject(space, { type: 'edit', id: second, ...duplicate })
  for (const name of ['', '   ', null, 'a'.repeat(37), 'bad\u202ename', 'bad\x00name']) {
    reject(space, { type: 'edit', id, name, color: 'Blue' })
    reject(space, { type: 'create', ids: [5], name, color: 'Blue' })
  }
  for (const color of ['blue', '#00ff00', '', null]) {
    reject(space, { type: 'edit', id, name: 'Glossary', color })
    reject(space, { type: 'create', ids: [5], name: 'Glossary', color })
  }
  change(space, { type: 'edit', id, ...duplicate })
  assert.equal(space.tabGroups[0].name, 'READING list')
})

test('selected site suggestions use exact hostnames and avoid existing names and hidden home URLs', () => {
  const space = fixture()
  const existing = create(space, 'RESEARCH.TEST', [8])
  space.pages.find((page) => page.id === 2).home = true
  space.pages.find((page) => page.id === 3).url = 'http://Research.test/path'
  assert.equal(space.pages[0].pinned, true)
  change(space, { type: 'sites', sites: [{ host: 'research.test', ids: [3, 5, 7] }] })
  const group = space.tabGroups.find((item) => item.id !== existing)
  assert.equal(group.name, 'research.test (2)')
  assert.deepEqual(members(space, group.id), [3, 5, 7])
  assert.deepEqual(members(space, existing), [8])
  assert.deepEqual(members(space, undefined), [1, 2, 4, 6])
  change(space, { type: 'undo' })
  assert.deepEqual(order(space), [1, 2, 3, 4, 5, 6, 7, 8])
  change(space, {
    type: 'sites',
    sites: [
      { host: 'www.research.test', ids: [4, 6] },
      { host: 'research.test', ids: [3, 5, 7] },
    ],
  })
  assert.deepEqual(
    space.tabGroups.map(({ name }) => name),
    ['research.test (2)', 'www.research.test', 'RESEARCH.TEST'],
  )
  change(space, { type: 'undo' })
  assert.deepEqual(
    space.tabGroups.map(({ id }) => id),
    [existing],
  )
})

test('site suggestions reject stale host membership and invalid batches atomically', () => {
  const space = fixture()
  const first = { host: 'research.test', ids: [3, 5, 7] }
  const second = { host: 'www.research.test', ids: [2, 4, 6, 8] }
  for (const sites of [
    null,
    [],
    [null],
    [first, first],
    [first, { ...second, ids: [2, 4] }],
    [first, { ...second, host: 'different.test' }],
  ]) {
    reject(space, { type: 'sites', sites })
  }
  space.pages[5].url = 'https://redirect.test/'
  reject(space, { type: 'sites', sites: [first, second] })
})

test('long automatic names leave room for a numbered suffix', () => {
  const base = 'a'.repeat(36)
  const taken = [base, ...Array.from({ length: 8 }, (_, index) => 'a'.repeat(32) + ' (' + (index + 2) + ')')]
  const name = uniqueGroupName(
    base + '.example.test',
    taken.map((name) => ({ name })),
  )
  assert.equal(name, 'a'.repeat(31) + ' (10)')
})

test('reordering moves a whole group in either direction and preserves pinned and loose tabs', () => {
  const space = fixture()
  const left = create(space, 'Notes', [2, 3])
  const right = create(space, 'Writing', [5, 6])
  change(space, { type: 'reorder', from: left, to: right })
  assert.deepEqual(order(space), [1, 4, 5, 6, 2, 3, 7, 8])
  assert.deepEqual(
    space.tabGroups.map(({ id }) => id),
    [right, left],
  )
  reject(space, { type: 'reorder', from: 'missing', to: left })
  reject(space, { type: 'reorder', from: right, to: right })
  change(space, { type: 'undo' })
  assert.deepEqual(order(space), [1, 2, 3, 4, 5, 6, 7, 8])
  change(space, { type: 'reorder', from: right, to: left })
  assert.deepEqual(order(space), [1, 5, 6, 2, 3, 4, 7, 8])
  assert.deepEqual(members(space, left), [2, 3])
  assert.deepEqual(members(space, right), [5, 6])
})
