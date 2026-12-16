import assert from 'node:assert/strict'
import test from 'node:test'
import {
  historyDay,
  maxVisitChars,
  maxVisitCount,
  maxVisits,
  pruneVisits,
  recentLinks,
  recordVisit,
  searchVisits,
} from '../src/history-model.ts'

const at = (day, hour = 0) => new Date(2026, 2, 30 + day, hour).getTime()
const now = at(0, 15)
const guide = 'https://maps.test:8443/caf%C3%A9/walk?city=Li%C3%A8ge#old%20town'
function visit(id, time, url = guide, title = 'À vélo', count = 1) {
  return Object.freeze({ id, time, url, title, count })
}

test('local dates use calendar boundaries through month, year and clock changes', () => {
  assert.equal(historyDay(new Date(2026, 0, 1).getTime()), '2026-01-01')
  assert.equal(historyDay(new Date(2026, 0, 1).getTime() - 1), '2025-12-31')
  assert.equal(historyDay(new Date(2024, 2, 1).getTime() - 1), '2024-02-29')
  for (const month of [2, 9]) {
    const time = (day) => new Date(2026, month, day).getTime()
    const today = visit('a', time(30))
    const last = visit('b', time(30) - 1)
    const first = visit('c', time(29))
    const start = visit('d', time(24))
    const old = visit('e', time(24) - 1)
    const visits = [today, last, first, start, old]
    const search = (range) => searchVisits(visits, '', range, '', time(30))
    assert.deepEqual(search('today'), [today])
    assert.deepEqual(search('yesterday'), [last, first])
    assert.deepEqual(search('week'), [today, last, first, start])
    assert.deepEqual(pruneVisits(visits, 7, time(30)), search('week'))
  }
})

test('session-only keeps old entries, 7/30/90 days include today and preserve unchanged snapshots', () => {
  const rows = Object.freeze([0, -6, -7, -29, -30, -89, -90].map((day) => visit(String(day), at(day))))
  assert.equal(pruneVisits(rows, 0, now), rows)
  for (const [days, count] of [
    [7, 2],
    [30, 4],
    [90, 6],
  ]) {
    const retained = pruneVisits(rows, days, now)
    assert.deepEqual(retained, rows.slice(0, count))
    assert.equal(pruneVisits(retained, days, now), retained)
  }
  assert.deepEqual(searchVisits(rows, '', 'month', '', now), rows.slice(0, 4))
  assert.deepEqual(searchVisits(rows, '', 'all', '', now), rows)
})

test('repeat visits move to the front, combine only same-day exact URLs and cap counts', () => {
  const yesterday = visit('old', at(0) - 1)
  const original = visit('first', at(0))
  const otherQuery = visit('query', at(0, 1), guide.replace('city=', 'region='))
  const otherFragment = visit('hash', at(0, 2), guide.split('#')[0])
  const prior = Object.freeze([otherFragment, otherQuery, original, yesterday])
  const result = recordVisit(prior, visit('again', now, guide, 'New name'), 7)
  assert.deepEqual(result, [visit('first', now, guide, 'New name', 2), otherFragment, otherQuery, yesterday])
  assert.equal(result[1], otherFragment)
  const many = [visit('frequent', at(0), guide, 'Map', maxVisitCount)]
  assert.equal(recordVisit(many, visit('last', now), 0)[0].count, maxVisitCount)
  assert.deepEqual(
    recentLinks(result),
    [result[0], otherFragment, otherQuery].map(({ title, url }) => ({ title, url })),
  )
})

test('a clock rollback preserves later entries and maintains descending timestamps', () => {
  const tomorrow = visit('tomorrow', at(1))
  const expired = visit('old', at(-7))
  const added = visit('now', now)
  const rows = recordVisit([tomorrow, expired], added, 7)
  assert.deepEqual(rows, [tomorrow, added])
  assert.deepEqual(searchVisits(rows, '', 'today', '', now), [added])
  assert.deepEqual(searchVisits(rows, '', 'month', '', now), [added])
})

test('only valid web visits are recorded, with bounded titles and a host fallback', () => {
  const rows = Object.freeze([visit('earlier', at(-1))])
  for (const url of [
    '',
    'file:///local',
    'https://user:pass@maps.test/',
    'about:blank',
    'data:,text',
    'just text',
  ])
    assert.equal(recordVisit(rows, visit('invalid', now, url), 0), rows)
  for (const invalid of [NaN, Infinity, -5, 0, Number.MAX_SAFE_INTEGER])
    assert.equal(recordVisit(rows, visit('invalid', invalid), 0), rows)
  const empty = recordVisit(rows, visit('empty', now, guide, '   '), 0)
  assert.equal(empty[0].title, 'maps.test:8443')
  const long = recordVisit(rows, visit('long', now, 'http://localhost:9000/', 'a'.repeat(257)), 0)
  assert.equal(long[0].title, 'a'.repeat(256))
})

test('newest rows survive both entry and text limits, including session-only history', () => {
  assert.equal(maxVisits, 2000)
  const rows = Array.from({ length: maxVisits + 1 }, (_, i) =>
    visit(String(i), now - i, 'https://maps.test/' + i),
  )
  assert.deepEqual(pruneVisits(rows, 0, now), rows.slice(0, maxVisits))
  const big = 'https://maps.test/' + 'a'.repeat(16000)
  const large = rows.slice(0, 150).map((row, i) => visit(row.id, row.time, big + i))
  const kept = pruneVisits(large, 90, now)
  const size = (row) => row.id.length + row.url.length + row.title.length
  const total = kept.reduce((sum, row) => sum + size(row), 0)
  assert.ok(total <= maxVisitChars && total + size(large[kept.length]) > maxVisitChars)
  assert.deepEqual(kept, large.slice(0, kept.length))
})

test('search combines folded title, raw and decoded URL, exact host with port and dates', () => {
  const target = visit('a', now)
  const differentPort = visit('b', at(0), guide.replace(':8443', ''))
  const sub = visit('c', at(-1), guide.replace('maps.', 'sub.maps.'))
  const malformed = visit('d', at(-2), 'https://maps.test:8443/%zz/weather', 'Report')
  const old = visit('e', at(-12))
  const rows = Object.freeze([target, differentPort, sub, malformed, old])
  const search = (query, host = '', range = 'all') => searchVisits(rows, query, range, host, now)
  assert.deepEqual(search('  VELO\tCafe\u0301\nliege   town  ', 'MAPS.test:8443', 'week'), [target])
  assert.deepEqual(search('caf%C3%A9/walk', 'maps.test'), [differentPort])
  assert.deepEqual(search('walk', '', 'yesterday'), [sub])
  assert.deepEqual(search('%zz weather'), [malformed])
  assert.deepEqual(search('', 'maps.test:8443'), [target, malformed, old])
  assert.deepEqual(search('walk weather'), [])
  assert.deepEqual(search(''), rows)
})

test('repeat searches reflect late page titles and same-tab address updates', () => {
  const item = { ...visit('a', now) }
  const search = (query) => searchVisits([item], query, 'all', '', now)
  assert.deepEqual(search('velo'), [item])
  item.title = 'Guide'
  assert.deepEqual(search('velo'), [])
  assert.deepEqual(search('guide cafe'), [item])
  item.url = 'https://weather.test/'
  assert.deepEqual(search('cafe'), [])
  assert.deepEqual(search('guide weather'), [item])
})
