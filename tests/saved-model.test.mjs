import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { sessionName, saveSelection, readSavedSession, reopenSelection } from '../src/saved-model.ts'
import { parseLayouts } from '../src/sessions.ts'

function tab(id, props) {
  return { id, url: 'https://library.test/' + id, title: 'Page ' + id, pinned: false, muted: false, ...props }
}
function collection() {
  const space = { id: 'personal', icon: 'Work', name: 'Design', theme: 'Forest', sleepMinutes: 15 }
  return {
    space,
    pages: [
      tab(17, { pinned: true, parent: 4, muted: true }),
      tab(4, {
        title: '  Travel\u202E\u0000maps   ',
        position: { x: 4, y: 8, secret: true },
        group: 'routes',
        view: {},
        visit: {},
        siteAwake: true,
      }),
      tab(9, { parent: 4, group: 'routes' }),
      tab(13, { parent: 9, group: 'other' }),
      tab(15, { home: true, url: '' }),
      tab(22, { error: 'offline' }),
    ],
    tabGroups: [
      { id: 'routes', name: 'Maps', color: 'Green', collapsed: false },
      { id: 'other', name: 'Trip', color: 'Pink', collapsed: true },
    ],
    active: 13,
    split: { ids: [17, 9], ratio: 0.6 },
  }
}
const ids = [13, 9, 4, 17]
const save = () => saveSelection(collection(), ids, 'Reference')
test('names are short, unambiguous single lines', () => {
  assert.equal(sessionName('  Summer    trips '), 'Summer trips')
  for (const bad of [false, null, {}, ' ', '\t', 'First\nSecond', 'name\u202e', '🎶'.repeat(31)])
    assert.equal(sessionName(bad), '')
  assert.equal(sessionName('a'.repeat(60)).length, 60)
})
test('manual saves keep visual order and only layout metadata, never live webContents, visits or timers', () => {
  const source = collection()
  const before = structuredClone(source)
  const session = saveSelection(source, ids, 'Reference')
  assert.deepEqual(source, before)
  assert.deepEqual(
    session.pages.map((p) => p.id),
    [17, 4, 9, 13],
  )
  assert.deepEqual(
    session.pages[1],
    tab(4, { title: 'Travel  maps', position: { x: 4, y: 8 }, group: 'routes' }),
  )
  assert.deepEqual(session.space, { id: 'personal', name: 'Design', icon: 'Work', theme: 'Forest' })
  assert.deepEqual(session.split, source.split)
  assert.deepEqual(session, readSavedSession(JSON.parse(JSON.stringify(session))))
  source.pages[1].position.x = 900
  source.tabGroups[0].name = 'Changed'
  assert.equal(session.pages[1].position.x, 4)
  assert.equal(session.tabGroups[0].name, 'Maps')
})
test('save and restore reject stale, duplicate, empty, non-web and private selections', () => {
  const source = collection()
  for (const selection of [null, [], [4, 4], [4, 10000], [9, '4'], [15], [22], [15, 9]]) {
    assert.equal(saveSelection(source, selection, 'Work'), undefined)
    assert.equal(reopenSelection(save(), selection, 100), undefined)
  }
  source.space.id = 'private'
  assert.equal(saveSelection(source, [4], 'Work'), undefined)
  source.space.id = 'personal'
  for (const url of [
    'file:///C:/test',
    'elysium://shell',
    'data:text/plain,x',
    'https://user:pass@example.org/',
    '',
  ]) {
    source.pages[1].url = url
    assert.equal(saveSelection(source, [4], 'Work'), undefined)
  }
})
test('selections prune empty groups, missing parents and incomplete splits', () => {
  const source = collection()
  const a = saveSelection(source, [17, 9], 'Pair')
  assert.equal(a.active, 17)
  assert.deepEqual(a.split, source.split)
  assert.equal(a.tabGroups.length, 1)
  assert.equal(a.pages[0].parent, undefined)
  assert.equal(a.pages[1].parent, undefined)
  const b = reopenSelection(save(), [4, 9], 30)
  assert.equal(b.split, null)
  assert.equal(b.active, 30)
  assert.equal(b.pages[1].parent, 30)
  assert.equal(b.tabGroups.length, 1)
})
test('new Space keeps branch direction through pin reorder and another startup restore', () => {
  const session = save()
  const before = structuredClone(session)
  const layout = reopenSelection(session, ids, 100)
  assert.deepEqual(session, before)
  assert.deepEqual(
    layout.pages.map((p) => p.id),
    [103, 100, 101, 102],
  )
  assert.equal(layout.pages[0].parent, 100)
  assert.deepEqual(layout.pages[1].position, { x: 4, y: 8 })
  assert.equal(layout.active, 102)
  assert.equal(layout.pages[2].group, layout.tabGroups[0].id)
  assert.notEqual(layout.tabGroups[0].id, 'routes')
  assert.equal(layout.tabGroups[1].collapsed, true)
  assert.deepEqual(layout.split, { ids: [103, 101], ratio: 0.6 })
  const [restored] = parseLayouts(
    JSON.stringify({ version: 1, layouts: [{ ...layout, id: session.space.id }] }),
    {
      spaces: [session.space],
    },
  )
  assert.equal(restored.pages[0].parent, 100)
  assert.deepEqual(restored.split, layout.split)
  assert.equal(reopenSelection(session, ids, Number.MAX_SAFE_INTEGER), undefined)
})
test('adding to an existing Space avoids name collisions and drops saved canvas coordinates and split', () => {
  const session = save()
  const current = [...session.tabGroups, { ...session.tabGroups[0], id: 'b', name: 'MAPS (2)' }]
  const layout = reopenSelection(session, ids, 90, current)
  assert.deepEqual(
    layout.tabGroups.map((g) => g.name),
    ['Maps (3)', 'Trip (2)'],
  )
  assert.equal(layout.split, null)
  assert.ok(layout.pages.every((p) => !p.position))
  assert.equal(layout.pages[0].parent, 90)
  assert.equal(layout.pages[0].muted, true)
  assert.equal(current.length, 3)
  assert.notEqual(reopenSelection(session, ids, 95, current).tabGroups[0].id, layout.tabGroups[0].id)
})
test('invalid protected records are rejected as a whole, deleted palette IDs are still readable', () => {
  for (const change of [
    (s) => (s.space = null),
    (s) => (s.id = 'invalid'),
    (s) => (s.name = ''),
    (s) => (s.time = Infinity),
    (s) => (s.space.id = 'private'),
    (s) => (s.pages[0].group = 'other'),
    (s) => (s.pages[0].parent = 99),
    (s) => (s.pages[0].parent = 2),
    (s) => (s.pages[0].url = 'about:blank'),
    (s) => (s.pages[0].pinned = 1),
    (s) => (s.pages[1].group = 'missing'),
    (s) => (s.pages[1].position.x = Infinity),
    (s) => s.pages.push(s.pages[0]),
    (s) => s.pages.pop(),
    (s) => s.tabGroups.push(null),
    (s) => (s.tabGroups[0].collapsed = null),
    (s) => (s.tabGroups[0].name = ''),
    (s) => (s.active = -1),
    (s) => (s.split.ids = [17, 17]),
    (s) => (s.split.ratio = 1),
    (s) => (s.split.ids[1] = 100),
    (s) => (s.split = undefined),
    (s) => (s.space.theme = 'missing'),
  ]) {
    const session = save()
    change(session)
    assert.equal(readSavedSession(session), undefined, String(change))
  }
  const session = save()
  session.space.theme = 'custom-' + randomUUID()
  assert.deepEqual(readSavedSession(session), session)
})
test('a large Space can be saved in batches of up to 200 pages', () => {
  const pages = Array.from({ length: 201 }, (_, i) => tab(i + 1))
  const source = { ...collection(), pages, tabGroups: [], split: null }
  const all = pages.map((p) => p.id)
  assert.equal(saveSelection(source, all, 'Work'), undefined)
  assert.equal(saveSelection(source, all.slice(1), 'Work').pages.length, 200)
})
