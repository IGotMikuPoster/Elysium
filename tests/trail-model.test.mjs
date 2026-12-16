import assert from 'node:assert/strict'
import test from 'node:test'
import { branchHistory, duplicateHistory, readTrail, validTrailRequest } from '../src/trail-model.ts'

const link = (i) => ({ title: 'Entry ' + i, url: 'https://reader.test/entry/' + i })
const stack = (entries, current) => ({
  length: () => entries.length,
  getActiveIndex: () => current,
  getEntryAtIndex: (i) => entries[i],
})
const snapshot = (entries, current) => readTrail(stack(entries, current), 'snapshot', false, 'all')
const size = (trail) => trail.entries.reduce((sum, entry) => sum + entry.url.length + entry.title.length, 0)

test('a trail keeps repeat visits distinct and never reads or forwards serialized state', () => {
  const links = [link(0), link(1), link(0), link(3)]
  const entries = links.map((entry) =>
    Object.freeze({
      ...entry,
      extra: 'discard',
      get pageState() {
        throw new Error('Page state should be left with Chromium')
      },
    }),
  )
  const trail = readTrail(stack(entries, 2), 'home', true, 'forward')
  assert.deepEqual(trail, {
    id: 'home',
    home: true,
    direction: 'forward',
    current: 2,
    total: 4,
    entries: links.map((item, index) => ({ ...item, index })),
  })
  assert.deepEqual(duplicateHistory(trail), { entries: links, index: 2 })
  assert.deepEqual(branchHistory(trail, 0), { entries: [links[0]], index: 0 })
  assert.deepEqual(branchHistory(trail, 2), { entries: links.slice(0, 3), index: 2 })
  assert.deepEqual(branchHistory(trail, 3), { entries: links, index: 3 })
})

test('empty tabs and invalid native cursors produce no navigable entries', () => {
  const destroyed = () => {
    throw new Error('Tab closed')
  }
  for (const history of [
    null,
    undefined,
    stack([], -1),
    { length: destroyed },
    ...[Infinity, -1, 0.5, '4', NaN].map((value) => ({ length: () => value })),
  ]) {
    const trail = readTrail(history, 'new', true, 'all')
    assert.deepEqual(trail, { id: 'new', entries: [], current: -1, total: 0, home: true, direction: 'all' })
    assert.equal(duplicateHistory(trail), undefined)
    assert.equal(branchHistory(trail, 0), undefined)
  }
  for (const current of [-1, 0.2, 1, '0', Infinity, NaN]) {
    const trail = snapshot([link(1)], current)
    assert.deepEqual(trail.entries, [])
    assert.equal(trail.total, 1)
    assert.equal(trail.current, -1)
  }
  const closed = readTrail({ length: () => 3, getActiveIndex: destroyed }, 'closed', false, 'back')
  assert.equal(closed.current, -1)
  assert.equal(closed.total, 3)
})

test('short, well-formed labels fall back to the host without changing native addresses', () => {
  const url = 'http://localhost:9000/#part-1'
  const trail = snapshot(
    [
      { url, title: '  ' },
      { ...link(1), title: '  Working draft  ' },
      { ...link(2), title: 'x'.repeat(255) + '😀' },
    ],
    1,
  )
  assert.deepEqual(trail.entries[0], { url, title: 'localhost:9000', index: 0 })
  assert.equal(trail.entries[1].title, 'Working draft')
  assert.equal(trail.entries[2].title.length, 256)
  assert.ok(trail.entries[2].title.isWellFormed())
})

test('unavailable and non-web entries leave holes that branches and duplicates cannot cross', () => {
  const entries = [link(0), null, link(2), link(3), link(4), null, link(6), link(7)]
  const history = stack(entries, 3)
  history.getEntryAtIndex = (i) => {
    if (i === 5) throw new Error('Entry no longer available')
    return entries[i]
  }
  const trail = readTrail(history, 'trail', false, 'back')
  assert.deepEqual(
    trail.entries.map((entry) => entry.index),
    [0, 2, 3, 4, 6, 7],
  )
  assert.deepEqual(duplicateHistory(trail), { entries: entries.slice(2, 5), index: 1 })
  assert.deepEqual(branchHistory(trail, 3), { entries: entries.slice(2, 4), index: 1 })
  assert.deepEqual(branchHistory(trail, 7), { entries: entries.slice(6), index: 1 })
  for (const index of [1, 5, 8, 2.5, -1, '3']) assert.equal(branchHistory(trail, index), undefined)
  for (const url of [
    'file:///local',
    'data:text/plain,value',
    'javascript:void(0)',
    'about:blank',
    'https://name:password@reader.test/',
    'https://reader.test/' + 'x'.repeat(16384),
    'bad address',
    ['https://reader.test/'],
    undefined,
  ]) {
    const filtered = snapshot([link(0), { url, title: 'Hidden' }, link(2)], 1)
    assert.equal(filtered.current, 1)
    assert.deepEqual(
      filtered.entries.map((e) => e.index),
      [0, 2],
    )
    assert.equal(duplicateHistory(filtered), undefined)
    assert.deepEqual(branchHistory(filtered, 2), { entries: [link(2)], index: 0 })
  }
})

test('trail and restore limits preserve the closest links at the start, middle and end', () => {
  const entries = Array.from({ length: 170 }, (_, i) => link(i))
  for (const [active, first] of [
    [0, 0],
    [70, 20],
    [169, 70],
  ]) {
    const trail = snapshot(entries, active)
    assert.equal(trail.total, 170)
    assert.equal(trail.entries.length, 100)
    assert.deepEqual(
      trail.entries.map((item) => item.index),
      Array.from({ length: 100 }, (_, i) => first + i),
    )
    const duplicate = duplicateHistory(trail)
    assert.equal(duplicate.entries.length, 50)
    assert.deepEqual(duplicate.entries[duplicate.index], entries[active])
    const branch = branchHistory(trail, first + 99)
    assert.deepEqual(branch, { entries: entries.slice(first + 50, first + 100), index: 49 })
  }
  const long = entries.map((item) => ({ ...item, url: item.url + '?q=' + 'x'.repeat(16000) }))
  const trail = snapshot(long, 70)
  assert.ok(size(trail) <= 256 * 1024)
  assert.deepEqual(
    trail.entries.map((e) => e.index),
    Array.from({ length: 16 }, (_, i) => 62 + i),
  )
  const duplicate = duplicateHistory(trail)
  assert.ok(size(duplicate) <= 65536)
  assert.deepEqual(duplicate, { entries: long.slice(68, 72), index: 2 })
  assert.deepEqual(branchHistory(trail, 70), { entries: long.slice(67, 71), index: 3 })
})

test('native reads stay bounded even for a sparse history with an extreme reported length', () => {
  const reads = []
  const trail = readTrail(
    {
      length: () => Number.MAX_SAFE_INTEGER,
      getActiveIndex: () => 2,
      getEntryAtIndex(i) {
        reads.push(i)
        return i === 2 ? link(2) : null
      },
    },
    'sparse',
    false,
    'all',
  )
  assert.ok(reads.length <= 200)
  assert.ok(reads.every((i) => i >= 0))
  assert.equal(new Set(reads).size, reads.length)
  assert.deepEqual(trail.entries, [{ ...link(2), index: 2 }])
})

test('requests can only select a displayed native index and a supported destination', () => {
  const trail = snapshot([link(0), null, link(2)], 2)
  for (const target of ['current', 'new', 'background', 'split']) {
    assert.equal(validTrailRequest(trail, { index: 2, target }), true)
    assert.equal(validTrailRequest(trail, { index: 0, target }), true)
    assert.equal(validTrailRequest(trail, { index: 1, target }), false)
  }
  for (const input of [
    null,
    undefined,
    1,
    'current',
    [],
    {},
    { index: 0 },
    { target: 'current' },
    { index: 0, target: 'other' },
    { index: 0, target: 'new', url: link(0).url },
    ...[NaN, '0', -1, 3, 0.5, Infinity].map((index) => ({ index, target: 'current' })),
  ])
    assert.equal(validTrailRequest(trail, input), false)
})
