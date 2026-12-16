import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseLayouts, SessionStore } from '../src/sessions.ts'

const field = { id: 'field', name: 'Field notes', color: 'Teal', collapsed: true }
const lab = { id: 'lab', name: 'Lab', color: 'Blue', collapsed: false }
const catalog = { spaces: [{ id: 'personal' }, { id: 'study' }], current: 'personal', restore: true }
const page = (id, fields = {}) => ({ id, url: 'https://reading.test/' + id, ...fields })
const parse = (...layouts) => parseLayouts(JSON.stringify({ version: 1, layouts }), catalog)

test('legacy v1 sessions retain pinned order, active tab and split without group fields', () => {
  const [restored] = parse({
    id: 'personal',
    pages: [page(1), page(2, { pinned: true }), page(3, { muted: true })],
    active: 3,
    split: { ids: [3, 1], ratio: 0.4 },
  })
  assert.deepEqual(
    restored.pages.map((tab) => tab.id),
    [2, 1, 3],
  )
  assert.equal(restored.active, 3)
  assert.equal(restored.pages[2].muted, true)
  assert.deepEqual(restored.split, { ids: [3, 1], ratio: 0.4 })
  assert.equal(Object.hasOwn(restored, 'tabGroups'), false)
  for (const tab of restored.pages) assert.equal(Object.hasOwn(tab, 'group'), false)
})

test('restoring noncontiguous groups preserves split and canvas links by tab ID', () => {
  const position = { x: -180, y: 120 }
  const [restored] = parse({
    id: 'personal',
    tabGroups: [lab, field],
    pages: [
      page(1, { group: field.id }),
      page(2, { group: lab.id, parent: 1 }),
      page(3, { group: field.id, parent: 2, position }),
      page(4, { pinned: true, group: field.id }),
      page(5, { group: lab.id, url: '' }),
    ],
    active: 3,
    split: { ids: [2, 3], ratio: 0.55 },
  })
  assert.deepEqual(restored.tabGroups, [field, lab])
  assert.deepEqual(
    restored.pages.map(({ id, group }) => [id, group]),
    [
      [4, undefined],
      [1, 'field'],
      [3, 'field'],
      [2, 'lab'],
      [5, 'lab'],
    ],
  )
  assert.equal(restored.active, 3)
  assert.deepEqual(restored.split, { ids: [2, 3], ratio: 0.55 })
  assert.equal(restored.pages[2].parent, 2)
  assert.deepEqual(restored.pages[2].position, position)
  assert.equal(restored.pages[3].parent, 1)
  assert.equal(restored.pages[4].url, '')
})

test('bad metadata or filtered pages cannot create dangling groups or discard usable tabs', () => {
  const [restored] = parse({
    id: 'personal',
    tabGroups: [
      null,
      8,
      field,
      { ...lab, color: 'unknown' },
      { ...lab, id: 'blank', name: '  ' },
      { ...lab, id: 'invalid-page' },
      { ...lab, id: 'pinned-only' },
    ],
    pages: [
      page(1, { group: 'field' }),
      page(2, { group: 'lab' }),
      page(3, { group: 'blank' }),
      page(4, { group: 'invalid-page', url: 'file:///local' }),
      page(5, { group: 'pinned-only', pinned: true }),
      page(6, { group: { id: 'field' } }),
      page(7, { group: 'unknown' }),
    ],
    active: 4,
    split: { ids: [3, 4], ratio: 0.55 },
  })
  assert.deepEqual(restored.tabGroups, [field])
  assert.deepEqual(
    restored.pages.map((tab) => tab.id),
    [5, 1, 2, 3, 6, 7],
  )
  assert.deepEqual(
    restored.pages.filter((tab) => tab.group).map((tab) => tab.id),
    [1],
  )
  assert.equal(restored.active, 5)
  assert.equal(restored.split, null)
  for (const tabGroups of [null, {}, 2, 'field', [], [null]]) {
    const [plain] = parse({ id: 'personal', tabGroups, pages: [page(1, { group: 'field' })] })
    assert.equal(plain.pages[0].group, undefined)
    assert.equal(plain.tabGroups, undefined)
  }
})

test('each Space resolves membership only against its own groups, even with repeated IDs', () => {
  const second = { ...lab, id: field.id }
  const [personal, study] = parse(
    {
      id: 'personal',
      tabGroups: [field, lab],
      pages: [page(1, { group: field.id }), page(2, { group: lab.id })],
    },
    { id: 'study', tabGroups: [second], pages: [page(3, { group: field.id }), page(4, { group: lab.id })] },
  )
  assert.deepEqual(personal.tabGroups, [field, lab])
  assert.deepEqual(study.tabGroups, [second])
  assert.equal(study.pages[0].group, field.id)
  assert.equal(study.pages[1].group, undefined)
})

test('group edits use only the protected session file, excluding Private on both write and restore', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'elysium-group-sessions-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const snapshots = []
  const protector = {
    async protect(snapshot) {
      return Buffer.from([snapshots.push(snapshot)])
    },
    async unprotect(data) {
      return snapshots[data[0] - 1]
    },
  }
  const reports = []
  const store = new SessionStore(dir, protector, (error) => reports.push(error))
  const regular = {
    id: 'personal',
    tabGroups: [field],
    pages: [page(1, { group: field.id })],
    active: 1,
    split: null,
  }
  const temporary = {
    id: 'private',
    tabGroups: [lab],
    pages: [page(2, { group: lab.id })],
    active: 2,
    split: null,
  }
  await store.flush([temporary, regular])
  assert.deepEqual(JSON.parse(snapshots[0]), { version: 1, layouts: [regular] })
  assert.deepEqual(readdirSync(dir), ['tabs.session'])
  assert.deepEqual(readFileSync(join(dir, 'tabs.session')), Buffer.from([1]))
  assert.deepEqual(await store.load({ ...catalog, restore: false }), [])
  const [restored] = await store.load(catalog)
  assert.deepEqual(restored.tabGroups, [field])
  assert.equal(restored.pages[0].group, field.id)

  const changed = { ...field, collapsed: false, name: 'Night walks', color: 'Violet' }
  await store.flush([{ ...regular, tabGroups: [changed] }])
  assert.equal(snapshots.length, 2)
  assert.deepEqual((await store.load(catalog))[0].tabGroups, [changed])
  const malformedCatalog = { ...catalog, spaces: [...catalog.spaces, { id: 'private' }] }
  assert.deepEqual(parseLayouts(JSON.stringify({ version: 1, layouts: [temporary] }), malformedCatalog), [])
  store.forget()
  assert.equal(existsSync(join(dir, 'tabs.session')), false)
  assert.deepEqual(reports.filter(Boolean), [])
})
