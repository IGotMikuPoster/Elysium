import assert from 'node:assert/strict'
import test from 'node:test'
import {
  dueForSleep,
  isSleepMinutes,
  memoryRow,
  navigationSnapshot,
  readSleepMinutes,
} from '../src/memory-model.ts'

const now = Date.UTC(2026, 11, 16, 11)
const page = Object.freeze({
  id: 7,
  url: 'https://reader.test/guide?lang=fr#p2',
  lastActive: now - 120 * 60_000,
  home: false,
  parked: false,
  active: false,
  split: false,
  pinned: false,
  keepAwake: false,
  playing: false,
  download: false,
  edited: false,
  loading: false,
  unavailable: false,
  closing: false,
})
const row = (changes) => memoryRow({ ...page, ...changes }, now)
const unsafe = [
  null,
  [page.url],
  { toString: () => page.url },
  '',
  'about:blank',
  'file:///local',
  'data:text/plain,document',
  'https://example.test/\tpath',
  'https://user:pass@example.test/',
  'https://reader.test/' + 'a'.repeat(16_384),
]

test('only explicit timer choices can enable automatic sleep', () => {
  for (const minutes of [0, 15, 30, 60, 120]) {
    assert.ok(isSleepMinutes(minutes))
    assert.equal(readSleepMinutes(minutes), minutes)
    assert.equal(dueForSleep(row(), minutes), minutes !== 0)
  }
  for (const invalid of [null, undefined, '15', true, {}, [60], -1, 1, 14.99, 90, 121, NaN, Infinity]) {
    assert.equal(isSleepMinutes(invalid), false)
    assert.equal(readSleepMinutes(invalid), 0)
    assert.equal(dueForSleep(row(), invalid), false)
  }
})

test('manual sleep is immediate but timer eligibility starts on the full minute', () => {
  assert.deepEqual(row({ lastActive: now }), {
    id: page.id,
    status: 'ready',
    idleMinutes: 0,
    keepAwake: false,
  })
  for (const minutes of [15, 30, 60, 120]) {
    const lastActive = now - minutes * 60_000
    const early = row({ lastActive: lastActive + 1 })
    assert.equal(early.idleMinutes, minutes - 1)
    assert.equal(dueForSleep(early, minutes), false)
    assert.ok(dueForSleep(row({ lastActive }), minutes))
  }
  for (const lastActive of [now + 1, -1, null, NaN, Infinity]) {
    assert.equal(row({ lastActive }).idleMinutes, 0)
  }
  assert.equal(memoryRow(page, Infinity).idleMinutes, 0)
  assert.equal(dueForSleep({ ...row(), idleMinutes: Infinity }, 15), false)
})

test('every protection prevents sleep no matter how long the tab has been idle', () => {
  const protections = {
    closing: 'closing',
    parked: 'sleeping',
    active: 'current',
    split: 'split',
    home: 'new',
    unavailable: 'unavailable',
    pinned: 'pinned',
    siteAwake: 'site',
    keepAwake: 'kept',
    download: 'download',
    playing: 'playing',
    edited: 'edited',
    loading: 'loading',
  }
  for (const [field, expected] of Object.entries(protections)) {
    const tab = row({ [field]: true })
    assert.equal(tab.status, expected)
    assert.equal(dueForSleep(tab, 15), false)
  }
  for (const url of unsafe) assert.equal(row({ url }).status, 'unavailable')
})

test('overlapping states keep their reason and explicit keep-awake choice', () => {
  assert.equal(row({ closing: true, parked: true }).status, 'closing')
  assert.equal(row({ parked: true, active: true, pinned: true }).status, 'sleeping')
  assert.equal(row({ active: true, home: true, url: '' }).status, 'current')
  assert.equal(row({ home: true, url: '' }).status, 'new')
  const current = row({ active: true, split: true, keepAwake: true })
  assert.deepEqual(current, { id: page.id, status: 'current', idleMinutes: 0, keepAwake: true })
  assert.equal(row({ split: true, pinned: true }).status, 'split')
  assert.equal(row({ split: true }).idleMinutes, 0)
  assert.equal(row({ edited: true, keepAwake: true }).status, 'kept')
  assert.equal(row({ edited: true, playing: true }).status, 'playing')
  assert.equal(row({ playing: true, download: true }).status, 'download')
  assert.equal(row({ edited: true, loading: true }).status, 'edited')
})

const link = (i) => ({ url: 'https://reader.test/page/' + i, title: 'Chapter ' + i })

test('only URL and title survive a snapshot, including repeated URLs and an active middle entry', () => {
  const links = [
    link(1),
    { url: page.url, title: 'Guide' },
    link(1),
    { url: 'http://localhost:9000/', title: 'Local' },
  ]
  const entries = Object.freeze(
    links.map((entry) =>
      Object.freeze({
        ...entry,
        extra: 'discard',
        get pageState() {
          throw new Error('The snapshot must not read Chromium page state')
        },
      }),
    ),
  )
  const saved = navigationSnapshot(entries, 1, page.url)
  assert.deepEqual(saved, { entries: links, index: 1 })
  assert.notEqual(saved.entries[1], entries[1])
  const titles = navigationSnapshot(
    [
      { ...link(1), title: ' ' },
      { ...link(2), title: '😀'.repeat(200) },
    ],
    0,
    link(1).url,
  )
  assert.equal(titles.entries[0].title, 'reader.test')
  assert.equal(titles.entries[1].title.length, 256)
})

test('malformed stacks and mismatched or unsafe current addresses fail closed', () => {
  for (const entries of [null, {}, [], [null], [{ url: page.url }], [{ url: [page.url], title: 'A' }]]) {
    assert.equal(navigationSnapshot(entries, 0, page.url), undefined)
  }
  for (const index of [-1, 0.1, 1, NaN, '0', Infinity]) {
    assert.equal(navigationSnapshot([link(1)], index, link(1).url), undefined)
  }
  for (const url of unsafe) assert.equal(navigationSnapshot([{ url, title: 'A' }], 0, url), undefined)
  assert.equal(navigationSnapshot([link(1)], 0, link(1).url + '#section'), undefined)
  assert.equal(navigationSnapshot([link(1), link(2)], 0, link(2).url), undefined)
})

test('unsafe neighbors end each history direction without jumping over missing pages', () => {
  const entries = [
    link(0),
    null,
    link(2),
    link(3),
    link(4),
    { url: 'file:///local', title: 'Local' },
    link(6),
  ]
  assert.deepEqual(navigationSnapshot(entries, 3, link(3).url), { entries: entries.slice(2, 5), index: 1 })
})

test('history bounds preserve the current entry and nearest available neighbors', () => {
  const entries = Array.from({ length: 130 }, (_, i) => link(i))
  for (const index of [0, 1, 24, 25, 65, 108, 129]) {
    const snapshot = navigationSnapshot(entries, index, entries[index].url)
    assert.equal(snapshot.entries.length, 50)
    assert.deepEqual(snapshot.entries[snapshot.index], entries[index])
    const start = index - snapshot.index
    assert.deepEqual(snapshot.entries, entries.slice(start, start + 50))
    if (index === 65) assert.equal(snapshot.index, 25)
  }
  entries[64] = null
  const oneSided = navigationSnapshot(entries, 65, entries[65].url)
  assert.deepEqual(oneSided, { entries: entries.slice(65, 115), index: 0 })
  const long = entries
    .slice(0, 20)
    .map((entry) => ({ ...entry, url: entry.url + '?q=' + 'x'.repeat(16_000) }))
  const saved = navigationSnapshot(long, 10, long[10].url)
  assert.deepEqual(saved, { entries: long.slice(8, 12), index: 2 })
  assert.ok(saved.entries.reduce((size, e) => size + e.url.length + e.title.length, 0) <= 65_536)
})
