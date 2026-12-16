import assert from 'node:assert/strict'
import test from 'node:test'
import { cleanupRows, maxCleanup, searchCleanup, validCleanupRequest } from '../src/cleanup-model.ts'

function tab(id, url, options) {
  return Object.freeze({
    id,
    title: 'Page ' + id,
    url: url ?? 'https://reader.test/' + id,
    parked: false,
    pinned: false,
    muted: false,
    audible: false,
    loading: false,
    ...options,
  })
}

function space(tabs, details = {}, split = null) {
  const memory = tabs.map(({ id, parked }) =>
    Object.freeze({
      id,
      revision: 10 + id,
      status: parked ? 'sleeping' : 'ready',
      idleMinutes: 0,
      keepAwake: false,
      ...details[id],
    }),
  )
  return Object.freeze({
    tabs: Object.freeze(tabs),
    memory: Object.freeze(memory.reverse()),
    active: tabs[0].id,
    split,
    tabGroups: [{ id: 'travel', name: 'Côte d’Azur', color: 'Teal', collapsed: true }],
  })
}

const ids = (rows) => rows.map((row) => row.tab.id)
const selectable = (rows) => ids(rows.filter((row) => row.selectable))
const map = 'https://atlas.test/caf%C3%A9/?page=5&utm_source=map#north'
const journal = 'https://reader.test/journal'

test('duplicate groups use the exact web address, retain every member and follow first strip appearance', () => {
  const input = space([
    tab(30, map),
    tab(29, journal),
    tab(28, map.replace('https:', 'http:')),
    tab(27, map.replace('page=5', 'page=4')),
    tab(26, map.replace('&utm_source=map', '')),
    tab(25, map.replace('#north', '#south')),
    tab(24, map.replace('%C3', '%c3')),
    tab(23, map, { group: 'travel' }),
    tab(22, ''),
    tab(21, ''),
    tab(20, 'file:///local'),
    tab(19, 'file:///local'),
    tab(18, journal),
    tab(17, map),
  ])
  const rows = cleanupRows(input, 'duplicates', 30, 30)
  assert.deepEqual(ids(rows), [30, 23, 17, 29, 18])
  assert.deepEqual(
    rows.map((row) => row.copies),
    [3, 3, 3, 2, 2],
  )
  assert.deepEqual(selectable(rows), [23, 17, 18])
  assert.equal(rows[1].tab, input.tabs[7])
  assert.equal(rows[1].groupName, 'Côte d’Azur')
  assert.equal(rows[1].revision, 33)
  assert.equal(rows[0].status, 'current')
  assert.equal(rows[3].status, 'keeper')
})

test('duplicates retain protected pages, then the most recent, preferring loaded tabs on a tie', () => {
  const input = space(
    [
      tab(1),
      tab(6, journal),
      tab(5, journal, { parked: true }),
      tab(4, journal),
      tab(3, journal),
      tab(2, map),
      tab(7, map, { pinned: true }),
      tab(8, map),
    ],
    { 6: { idleMinutes: 25 }, 8: { status: 'edited' } },
  )
  const rows = cleanupRows(input, 'duplicates', 1, 15)
  assert.deepEqual(selectable(rows), [6, 5, 3, 2])
  assert.deepEqual(
    rows.map((row) => row.status),
    ['ready', 'sleeping', 'keeper', 'ready', 'ready', 'pinned', 'edited'],
  )
  assert.deepEqual(selectable(cleanupRows(input, 'duplicates', 6, 15)), [5, 4, 3, 2])
  const newer = space([tab(1), tab(2, map), tab(3, map, { parked: true })], { 2: { idleMinutes: 5 } })
  assert.deepEqual(selectable(cleanupRows(newer, 'duplicates', 1, 15)), [2])
})

test('a failed or uncertain copy cannot replace the last usable copy, even when protected', () => {
  for (const [options, detail] of [
    [{ loading: true }, {}],
    [{ error: 'Offline' }, {}],
    [{ pinned: true }, { status: 'closing' }],
    [{ siteAwake: true }, { status: 'unavailable' }],
    [{}, { status: 'loading' }],
    [{}, { status: 'unknown' }],
    [{}, { revision: NaN }],
    [{ parked: true }, { status: 'ready' }],
  ]) {
    const input = space([tab(1, map, options), tab(2, map)], { 1: detail })
    for (const active of [1, 3]) {
      const state = active === 1 ? input : space([tab(3), ...input.tabs], { 1: detail })
      const rows = cleanupRows(state, 'duplicates', active, 30)
      assert.deepEqual(selectable(rows), [])
      assert.equal(rows[1].status, 'keeper')
    }
  }
})

test('mixed duplicate groups keep the best usable copy and retain every unavailable row', () => {
  const input = space(
    [
      tab(1),
      tab(2, journal, { error: 'Failed' }),
      tab(3, journal, { parked: true }),
      tab(4, journal),
      tab(5, map, { loading: true }),
      tab(6, map),
    ],
    { 3: { idleMinutes: 5 }, 4: { idleMinutes: 20 }, 6: { status: 'closing' } },
  )
  const rows = cleanupRows(input, 'duplicates', 1, 30)
  assert.deepEqual(selectable(rows), [4])
  assert.deepEqual(
    rows.map((row) => row.status),
    ['unavailable', 'keeper', 'ready', 'loading', 'closing'],
  )
})

test('all, right, other and idle use strip position and preserve both the current tab and menu anchor', () => {
  const input = space([tab(8), tab(12), tab(9, journal), tab(3, journal), tab(5), tab(2)], {
    12: { idleMinutes: 15 },
    9: { idleMinutes: 61 },
    3: { idleMinutes: 14 },
    5: { idleMinutes: 120 },
  })
  const rows = (mode, minutes = 15) => cleanupRows(input, mode, 9, minutes)
  assert.deepEqual(ids(rows('all')), [8, 12, 9, 3, 5, 2])
  assert.deepEqual(selectable(rows('all')), [12, 3, 5, 2])
  assert.deepEqual(ids(rows('others')), [8, 12, 3, 5, 2])
  assert.deepEqual(ids(rows('right')), [3, 5, 2])
  assert.deepEqual(ids(rows('idle')), [12, 9, 5])
  assert.deepEqual(selectable(rows('idle')), [12, 5])
  assert.deepEqual(ids(rows('idle', 120)), [5])
  assert.deepEqual(ids(rows('idle', 0)), [])
  assert.equal(rows('all')[2].status, 'anchor')
  assert.equal(rows('right')[0].copies, 2)
  for (const mode of ['duplicates', 'idle', 'others', 'right', 'all'])
    assert.deepEqual(cleanupRows(input, mode, 999, 15), [])
})

test('active, split, pinned and busy tabs are protected even when parked, muted or reported ready', () => {
  const parked = { parked: true }
  const input = space(
    [
      tab(1),
      tab(2, undefined, parked),
      tab(3),
      tab(4, undefined, { ...parked, pinned: true }),
      tab(5, undefined, { ...parked, siteAwake: true }),
      tab(6, undefined, parked),
      tab(7, undefined, { muted: true, audible: true }),
      tab(8, undefined, { muted: true }),
      tab(9),
      tab(10),
      tab(11, undefined, { loading: true }),
      tab(12, undefined, { error: 'Connection failed' }),
      tab(13, ''),
      tab(14, 'about:blank'),
      tab(15),
      tab(16, undefined, { muted: true }),
      tab(17, undefined, parked),
    ],
    {
      6: { keepAwake: true },
      8: { status: 'playing' },
      9: { status: 'download' },
      10: { status: 'edited' },
      15: { status: 'closing' },
    },
    { ids: [2, 3], ratio: 0.6 },
  )
  const rows = cleanupRows(input, 'all', 1, 30)
  assert.deepEqual(selectable(rows), [16, 17])
  assert.deepEqual(
    rows.map((row) => row.status),
    [
      'current',
      'split',
      'split',
      'pinned',
      'site',
      'kept',
      'playing',
      'playing',
      'download',
      'edited',
      'loading',
      'unavailable',
      'new',
      'unavailable',
      'closing',
      'ready',
      'sleeping',
    ],
  )
})

test('missing, ambiguous, stale and malformed memory snapshots never allow a close', () => {
  const input = space([tab(1), tab(2)])
  const item = input.memory[0]
  for (const memory of [
    undefined,
    {},
    [],
    [null],
    [item, item],
    ...[
      { status: 'other' },
      { status: 'sleeping' },
      { revision: -1 },
      { revision: '0' },
      { revision: 0.1 },
      { idleMinutes: NaN },
      { idleMinutes: Infinity },
      { idleMinutes: -1 },
      { keepAwake: undefined },
    ].map((change) => [{ ...item, ...change }]),
  ]) {
    const row = cleanupRows({ ...input, memory }, 'all', 1, 30)[1]
    assert.equal(row.selectable, false)
    assert.equal(row.status, 'unavailable')
  }
})

test('local search folds accents across title, group, full URL and escaped path without changing the keeper', () => {
  const input = space([
    tab(1),
    tab(2, map),
    tab(3, map, { title: 'Étape vélo', group: 'travel' }),
    tab(4, 'https://reader.test/%zz'),
  ])
  const rows = cleanupRows(input, 'duplicates', 1, 30)
  const filtered = searchCleanup(rows, ' COTE \n VELO\t café PAGE=5 #north ')
  assert.deepEqual(ids(filtered), [3])
  assert.equal(filtered[0], rows[1])
  assert.equal(filtered[0].selectable, true)
  assert.deepEqual(selectable(searchCleanup(rows, 'PAGE 2')), [])
  assert.deepEqual(ids(searchCleanup(rows, 'https://ATLAS caf%c3%a9')), [2, 3])
  assert.deepEqual(searchCleanup(rows, '   '), rows)
  assert.deepEqual(ids(searchCleanup(cleanupRows(input, 'all', 1, 30), '%zz')), [4])
})

test('reviews accept bounded, distinct ID and revision pairs with a supported mode and idle threshold', () => {
  const targets = Array.from({ length: maxCleanup }, (_, i) => ({ id: i + 1, revision: i }))
  const review = { type: 'review', mode: 'duplicates', minutes: 30, targets }
  assert.equal(maxCleanup, 100)
  for (const mode of ['duplicates', 'idle', 'others', 'right', 'all'])
    for (const minutes of [15, 30, 60, 120]) assert.ok(validCleanupRequest({ ...review, mode, minutes }))
  for (const change of [
    { type: 'apply' },
    { token: 'extra' },
    { mode: 'other' },
    { mode: ['idle'] },
    { minutes: '30' },
    { minutes: 0 },
    { minutes: 31 },
    { targets: undefined },
    { targets: [] },
    { targets: [...targets, { id: 101, revision: 0 }] },
    { targets: [targets[0], { id: 1, revision: 2 }] },
    { targets: Array(2) },
    { targets: [null] },
    { targets: [{}] },
    { targets: [{ ...targets[0], url: map }] },
  ])
    assert.equal(validCleanupRequest({ ...review, ...change }), false)
  for (const key of ['id', 'revision']) {
    for (const value of [
      -1,
      0.5,
      NaN,
      Infinity,
      '1',
      Number.MAX_SAFE_INTEGER + 1,
      null,
      undefined,
      ...(key === 'id' ? [0] : []),
    ]) {
      assert.equal(validCleanupRequest({ ...review, targets: [{ ...targets[0], [key]: value }] }), false)
    }
  }
})

test('confirmation and undo accept only the fields needed for that action', () => {
  assert.ok(validCleanupRequest({ type: 'close', token: 'review-1' }))
  assert.ok(validCleanupRequest({ type: 'undo' }))
  for (const value of [
    undefined,
    null,
    3,
    [],
    {},
    'undo',
    Object.create({ type: 'undo' }),
    { type: 'undo', token: 'old' },
    { type: 'close', token: 'review-1', targets: [{ id: 5, revision: 1 }] },
    ...[undefined, null, '', ' ', 'two words', 'x'.repeat(129), 123, []].map((token) => ({
      type: 'close',
      token,
    })),
  ])
    assert.equal(validCleanupRequest(value), false)
})
